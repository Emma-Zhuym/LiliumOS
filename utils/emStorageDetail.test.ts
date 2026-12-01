import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DB, openDB } from './db';
import { cleanSeenOrphans, previewBlobCleanup } from './emStorageCleanup';
import { readMemoryStats } from './emMemoryStats';
import { BIG_IMAGE_BYTES, pickTrials, readChatImageStats } from './emChatImageStats';
import { releaseMaintenanceLock, tryAcquireMaintenanceLock } from './maintenanceLock';

const put = async (store: string, rows: any[]) => {
    const db = await openDB();
    await new Promise<void>((r, j) => { const tx = db.transaction(store, 'readwrite'); for (const x of rows) tx.objectStore(store).put(x); tx.oncomplete = () => r(); tx.onerror = () => j(tx.error); });
};
beforeEach(async () => {
    vi.restoreAllMocks();
    localStorage.clear();
    const db = await openDB();
    for (const s of ['blob_assets', 'messages', 'characters', 'memory_links', 'memory_nodes', 'memory_vectors']) {
        await new Promise<void>(r => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => r(); });
    }
});

describe('只清看过的', () => {
    it('留着的、没看过的、清之前又有人用了的都不删', async () => {
        for (const id of ['img_a', 'img_keep', 'img_reused', 'img_unseen']) await DB.putBlobAsset(id, new Blob(['x']));
        expect((await previewBlobCleanup()).orphan.ids.sort()).toEqual(['img_a', 'img_keep', 'img_reused', 'img_unseen']);
        await put('characters', [{ id: 'c', avatar: 'blobref:img_reused' }]);
        expect((await cleanSeenOrphans(['img_a', 'img_reused'])).deleted).toBe(1);
        expect((await DB.listBlobAssetIds()).sort()).toEqual(['img_keep', 'img_reused', 'img_unseen']);
    });
    it('扫不全一张不删，锁会放开；别的维护在跑时不插进去', async () => {
        await DB.putBlobAsset('img_a', new Blob(['x']));
        vi.spyOn(indexedDB, 'databases').mockRejectedValueOnce(new Error('坏了'));
        await expect(cleanSeenOrphans(['img_a'])).rejects.toThrow('坏了');
        expect(await DB.listBlobAssetIds()).toEqual(['img_a']);
        expect(tryAcquireMaintenanceLock('别的')).toBe(true);
        await expect(cleanSeenOrphans(['img_a'])).rejects.toThrow('别的');
        releaseMaintenanceLock();
    });
});

describe('多余的一份 / 只剩这一份', () => {
    it('跟在用的一个字节不差才算多余，大小一样内容不同的不算', async () => {
        const real: Record<string, Blob> = {
            img_used: new Blob(['same!']), img_twin: new Blob(['same!']), img_other: new Blob(['diff!']), img_alone: new Blob(['longer one']), img_alone2: new Blob(['longer one']),
        };
        for (const id of Object.keys(real)) await DB.putBlobAsset(id, real[id]);
        vi.spyOn(DB, 'getBlobAsset').mockImplementation(async id => real[id] ?? null);
        await put('characters', [{ id: 'c', avatar: 'blobref:img_used' }]);
        const p = await previewBlobCleanup();
        expect(p.twins).toEqual(['img_twin']);
        // 两份没人用的彼此一样，也不能两份都当多余
        expect(p.orphan.ids.sort()).toEqual(['img_alone', 'img_alone2', 'img_other', 'img_twin']);
    });
});

describe('记忆拆开数', () => {
    it('条数准（跨页也准），连线按种类数，断了头的单独数', async () => {
        await put('memory_nodes', [{ id: 'a' }, { id: 'b' }]);
        await put('memory_links', Array.from({ length: 4100 }, (_, i) => ({
            id: `l${i}`, sourceId: 'a', targetId: i < 10 ? '没了' : 'b', type: i < 100 ? 'temporal' : 'emotional', strength: 0.3,
        })));
        const s = await readMemoryStats();
        expect(s.stores.find(x => x.store === 'memory_links')!.count).toBe(4100);
        expect(s.links).toEqual([{ label: '情绪相近', count: 4000 }, { label: '时间相邻', count: 100 }]);
        expect(s.danglingLinks).toBe(10);
    });
});

describe('聊天图试压', () => {
    const blobs: Record<string, any> = {};
    const fake = (size: number, type: string) => ({ size, type }) as unknown as Blob;
    beforeEach(() => { vi.spyOn(DB, 'getBlobAsset').mockImplementation(async id => blobs[id] ?? null); });

    it('只算聊天图片消息，只试大图，动图和透明底不算省', async () => {
        const B = BIG_IMAGE_BYTES;
        Object.assign(blobs, {
            img_1: fake(B * 4, 'image/png'), img_2: fake(B * 2, 'image/png'), img_small: fake(1000, 'image/jpeg'),
            img_gif: fake(B * 9, 'image/gif'), img_avatar: fake(B * 9, 'image/png'),
        });
        await put('messages', [
            ...['img_1', 'img_2', 'img_small', 'img_gif'].map((id, i) => ({ id: i + 1, charId: 'c', type: 'image', content: `blobref:${id}` })),
            { id: 8, charId: 'c', type: 'image', content: 'blobref:img_1' },
            { id: 9, charId: 'c', type: 'text', content: 'blobref:img_avatar' },
        ]);
        const write = vi.spyOn(DB, 'putBlobAsset');
        const s = await readChatImageStats(async b => b.size === B * 2
            ? { kind: 'transparent' }
            : { kind: 'ok', trial: { before: b, after: fake(B, 'image/jpeg'), width: 1, height: 1 } });
        expect(s.total.count).toBe(4);
        expect(s.big).toEqual({ count: 2, bytes: B * 6 });
        expect(s).toMatchObject({ tried: 1, skippedTransparent: 1, ratio: 0.5, estimatedSaving: B * 3 });
        expect(s.sample!.before.size).toBe(B * 4);
        expect(write).not.toHaveBeenCalled();
    });
    it('压了反而大的按不压算；都失败就不给估数', async () => {
        Object.assign(blobs, { img_1: fake(BIG_IMAGE_BYTES, 'image/jpeg') });
        await put('messages', [{ id: 1, charId: 'c', type: 'image', content: 'blobref:img_1' }]);
        const bigger = await readChatImageStats(async b => ({ kind: 'ok', trial: { before: b, after: fake(b.size * 2, 'image/jpeg'), width: 1, height: 1 } }));
        expect(bigger).toMatchObject({ ratio: 1, estimatedSaving: 0, sample: null });
        expect(await readChatImageStats(async () => ({ kind: 'failed' }))).toMatchObject({ ratio: null, estimatedSaving: null });
    });
    it('均匀挑', () => {
        expect(pickTrials([1, 2], 10)).toEqual([1, 2]);
        expect(pickTrials(Array.from({ length: 100 }, (_, i) => i), 4)).toEqual([0, 25, 50, 75]);
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB, openDB } from './db';
import { runBlobGc } from './blobGc';
import { rowText } from './emBlobRefSources';
import { planVoiceCleanup, previewBlobCleanup, runVoiceCleanup, VOICE_STALE_MS } from './emStorageCleanup';
import * as cleanup from './emStorageCleanup';

const put = async (store: string, rows: any[]) => {
    const db = await openDB();
    await new Promise<void>((r, j) => { const tx = db.transaction(store, 'readwrite'); for (const x of rows) tx.objectStore(store).put(x); tx.oncomplete = () => r(); tx.onerror = () => j(tx.error); });
};
const clear = async (store: string) => {
    const db = await openDB();
    await new Promise<void>(r => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).clear(); tx.oncomplete = () => r(); });
};
const otherDb = (name: string, row: any) => new Promise<void>((r, j) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('rows', { keyPath: 'id' });
    req.onsuccess = () => { const db = req.result; const tx = db.transaction('rows', 'readwrite'); tx.objectStore('rows').put(row); tx.oncomplete = () => { db.close(); r(); }; };
    req.onerror = () => j(req.error);
});
const dropDb = (name: string) => new Promise<void>(r => { const q = indexedDB.deleteDatabase(name); q.onsuccess = q.onerror = () => r(); });
const blob = () => new Blob(['x']);

beforeEach(async () => {
    for (const s of ['blob_assets', 'characters', 'messages', 'diaries', 'worlds', 'worldbooks', 'assets']) await clear(s);
    await dropDb('LiliumOS_MeetExtra'); await dropDb('Unknown_New_DB');
    localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('清旧图：所有地方都要扫到', () => {
    it('主库里没登记的表、EM 自己的库、以后新开的库，引用了的都不删', async () => {
        for (const id of ['img_diary', 'img_world', 'img_extra', 'img_new', 'img_orphan']) await DB.putBlobAsset(id, blob());
        await put('diaries', [{ id: 'd', cover: 'blobref:img_diary' }]);
        await put('worlds', [{ id: 'w', nested: [{ pic: 'blobref:img_world' }] }]);
        await otherDb('LiliumOS_MeetExtra', { id: 1, html: '<img src="blobref:img_extra">' });
        await otherDb('Unknown_New_DB', { id: 1, m: new Map([['a', 'blobref:img_new']]) });
        const r = await runBlobGc({ minAgeMs: 0 });
        expect(r).toMatchObject({ deleted: 1, aborted: false });
        for (const id of ['img_diary', 'img_world', 'img_extra', 'img_new']) expect(await DB.getBlobAsset(id)).not.toBeNull();
        expect(await DB.getBlobAsset('img_orphan')).toBeNull();
    });

    it('别的库读不了就整轮放弃，一张不删；预览也不给半截结果', async () => {
        await DB.putBlobAsset('img_orphan', blob());
        vi.spyOn(indexedDB, 'databases').mockRejectedValue(new Error('读不了'));
        expect(await runBlobGc({ minAgeMs: 0 })).toMatchObject({ deleted: 0, aborted: true });
        await expect(previewBlobCleanup()).rejects.toThrow('读不了');
        expect(await DB.getBlobAsset('img_orphan')).not.toBeNull();
    });

    it('扫描不会凭空建库', async () => {
        vi.spyOn(indexedDB, 'databases').mockResolvedValue([{ name: 'Ghost_DB', version: 1 }] as any);
        expect((await runBlobGc()).aborted).toBe(false);
        vi.restoreAllMocks();
        expect((await indexedDB.databases()).map(d => d.name)).not.toContain('Ghost_DB');
    });

    it('二进制不展开，Map / Set 展开', () => {
        expect(rowText({ v: new Uint8Array(3), s: new Set(['blobref:img_a']) })).toContain('blobref:img_a');
        expect(rowText({ v: new Uint8Array(3) })).toBe('{"v":""}');
    });

    it('预览的数跟真清的一样：新存的不算、在用的按地方归', async () => {
        const fresh = `b_${Date.now().toString(36)}_0_abcdef`;
        for (const id of ['img_o1', 'img_o2', 'img_chat', 'img_head', fresh]) await DB.putBlobAsset(id, blob());
        await put('messages', [{ id: 1, charId: 'c', content: 'blobref:img_chat' }]);
        await put('characters', [{ id: 'c', avatar: 'blobref:img_head' }]);
        const p = await previewBlobCleanup();
        expect(p.total.count).toBe(5);
        expect(p.orphan.count).toBe(2);
        expect(p.where.map(w => [w.label, w.count]).sort()).toEqual([['Message（聊天）', 1], ['神经链接（角色资料）', 1]]);
        expect((await runBlobGc()).deleted).toBe(2);
        expect((await previewBlobCleanup()).orphan.count).toBe(0);
    });
});

describe('语音只留一份', () => {
    it('没有语音缓存就是空的', async () => {
        expect(await planVoiceCleanup()).toMatchObject({ totalCached: 0, duplicate: { keys: [] }, stale: { keys: [] } });
    });

    it('重复的清、很久没听的清，其余留着，消息里的不动', async () => {
        const now = 10 * VOICE_STALE_MS;
        const audio = (s: string) => new Blob([s], { type: 'audio/mpeg' });
        const rows = [
            { id: 'tts_dup', data: { blob: audio('same!'), lastUsedAt: now } },
            { id: 'tts_size', data: { blob: audio('other'), lastUsedAt: now } },
            { id: 'tts_old', data: { blob: audio('oldold'), lastUsedAt: now - VOICE_STALE_MS - 1 } },
            { id: 'tts_keep', data: { blob: audio('fresh__'), lastUsedAt: now } },
            { id: 'voice_msg_1', data: { blob: audio('same!') } },
        ];
        // fake-indexeddb 不保留 Blob，替掉读取
        const db = await openDB();
        vi.spyOn(db, 'transaction');
        const real = IDBObjectStore.prototype.getAll;
        vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: any, range: any, n?: number) {
            if (this.name !== 'assets' || !range) return real.call(this, range, n);
            const req: any = {};
            setTimeout(() => { req.result = rows.filter(r => r.id >= range.lower && r.id <= range.upper); req.onsuccess?.(); }, 0);
            return req;
        });
        const plan = await planVoiceCleanup(now);
        expect(plan.totalCached).toBe(4);
        expect(plan.duplicate.keys).toEqual(['tts_dup']);
        expect(plan.stale.keys).toEqual(['tts_old']);
        const del = vi.spyOn(DB, 'deleteAsset').mockResolvedValue();
        expect(await runVoiceCleanup(plan)).toBe(2);
        expect(del.mock.calls.map(c => c[0])).toEqual(['tts_dup', 'tts_old']);
    });
});

describe('离线缓存', () => {
    it('不支持时给 null，跨域看不到大小的不算', async () => {
        expect(await cleanup.measureOfflineCache()).toBeNull();
        vi.stubGlobal('caches', { keys: async () => ['a'], open: async () => ({
            keys: async () => ['1', '2'],
            match: async (k: string) => k === '1' ? new Response('12345') : { type: 'opaque' },
        }) });
        expect(await cleanup.measureOfflineCache()).toBe(5);
        vi.unstubAllGlobals();
    });
});

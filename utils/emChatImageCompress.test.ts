import { beforeEach, describe, expect, it } from 'vitest';
import { DB, openDB } from './db';
import { BIG_IMAGE_BYTES } from './emChatImageStats';
import { compressImages, planCompression, restoreOriginals, saveOriginals } from './emChatImageCompress';
import type { DownloadSink } from './emDownloadSink';

const put = async (store: string, rows: any[]) => {
    const db = await openDB();
    await new Promise<void>((r, j) => { const tx = db.transaction(store, 'readwrite'); for (const x of rows) tx.objectStore(store).put(x); tx.oncomplete = () => r(); tx.onerror = () => j(tx.error); });
};
const memSink = async (): Promise<DownloadSink> => {
    const parts: Blob[] = [];
    return { append: async p => { parts.push(new Blob([p])); }, finish: async () => new Blob(parts), abort: async () => {} };
};
const big = (fill: number, type: string) => new Blob([new Uint8Array(BIG_IMAGE_BYTES + 10).fill(fill)], { type });
const bytes = async (b: Blob | null) => new Uint8Array(await b!.arrayBuffer());

beforeEach(async () => {
    const db = await openDB();
    for (const s of ['blob_assets', 'messages']) await new Promise<void>(r => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => r(); });
    await DB.putBlobAsset('img_png', big(1, 'image/png'));
    await DB.putBlobAsset('img_clear', big(2, 'image/png'));
    await DB.putBlobAsset('img_meh', big(3, 'image/png'));
    await DB.putBlobAsset('img_jpg', big(4, 'image/jpeg'));
    await DB.putBlobAsset('img_small', new Blob(['x'], { type: 'image/png' }));
    await DB.putBlobAsset('img_avatar', big(5, 'image/png'));
    await put('messages', ['img_png', 'img_clear', 'img_meh', 'img_jpg', 'img_small'].map((id, i) => ({ id: i + 1, charId: 'c', role: 'assistant', type: 'image', content: `blobref:${id}`, timestamp: i })));
});

// 假压缩：透明底的不压，img_meh 只压到 9 成，其余压成 1 KB
const fake = async (b: Blob) => {
    const first = (await bytes(b))[0];
    if (first === 2) return { kind: 'transparent' as const };
    const size = first === 3 ? Math.floor(b.size * 0.9) : 1024;
    return { kind: 'ok' as const, trial: { before: b, after: new Blob([new Uint8Array(size).fill(9)], { type: 'image/jpeg' }), width: 1, height: 1 } };
};

describe('聊天大图真压', () => {
    it('只挑聊天里 300 KB 以上、不是 JPEG 的；头像不碰', async () => {
        const plan = await planCompression();
        expect(plan.ids.sort()).toEqual(['img_clear', 'img_meh', 'img_png']);
    });

    it('先存原图，压完能换回来，一个字节不差', async () => {
        const plan = await planCompression();
        const original = await bytes(await DB.getBlobAsset('img_png'));
        const saved = await saveOriginals(plan, undefined, memSink);
        expect(saved.count).toBe(3);
        expect(saved.fileName).toMatch(/\.zip$/);

        const r = await compressImages(plan, undefined, fake);
        expect(r).toMatchObject({ replaced: 1, transparent: 1, notWorth: 1, failed: 0 });
        expect((await DB.getBlobAsset('img_png'))!.type).toBe('image/jpeg');
        expect((await DB.getBlobAsset('img_meh'))!.type).toBe('image/png');
        // 再跑一遍：已经是 JPEG 的不再压
        expect((await compressImages(await planCompression(), undefined, fake)).replaced).toBe(0);

        await DB.deleteBlobAsset('img_clear');
        const back = await restoreOriginals(saved.file);
        expect(back).toEqual({ restored: 2, gone: 1 });
        const now = await DB.getBlobAsset('img_png');
        expect(now!.type).toBe('image/png');
        expect(await bytes(now)).toEqual(original);
        expect(await DB.getBlobAsset('img_clear')).toBeNull();
    });

    it('别的 zip 换不回来', async () => {
        const zipjs = await import('@zip.js/zip.js');
        const w = new zipjs.ZipWriter(new zipjs.BlobWriter());
        await w.add('a.txt', new zipjs.TextReader('hi'));
        await expect(restoreOriginals(await w.close())).rejects.toThrow('不是压缩前存的原图包');
    });
});

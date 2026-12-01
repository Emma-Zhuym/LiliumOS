import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { assembleV2Backup, writeV2Backup } from './backupFormat';
import { LAZY_BACKUP_FIELDS, LazyRows, isLazyRows, keepForCheck, rowsForCheck } from './emLazyRows';
import { openZipDirectory } from './emZipDirectory';
import { checkVoiceMessageBlobs, externalizeVoiceMessageBlobs, restoreVoiceMessageBlobs } from './voiceMessageBackup';
import { readBlobsIndex, restoreBlobsFromZip, writeBlobsToZip } from './backupBlobs';
import { clearDownloads, openDownloadSink, STALE_DOWNLOAD_MS } from './emDownloadSink';
import { encodeVectorsForBackup } from './memoryPalace/db';

const limits = { maxLen: 1 << 30, maxItems: 3, hardMaxLen: 1 << 30 };
/** 跟 exportSystem 一样的打包方式：streamFiles + DEFLATE。 */
const pack = (zip: JSZip) => zip.generateAsync({ type: 'uint8array', streamFiles: true, compression: 'DEFLATE' })
    .then(b => new Blob([b as Uint8Array<ArrayBuffer>]));
const lazyOpts = { lazyFields: LAZY_BACKUP_FIELDS, keepRow: keepForCheck };
const manifestOf = async (dir: any) => JSON.parse(await dir.file('manifest.json').async('string'));

beforeEach(async () => {
    const db = await openDB();
    for (const s of ['messages', 'gallery', 'assets', 'memory_vectors', 'characters']) {
        await new Promise<void>(r => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => r(); });
    }
});

describe('openZipDirectory', () => {
    it('读得了我们自己导出的包：中文、二进制、没压缩的条目', async () => {
        const zip = new JSZip();
        zip.file('a.json', '{"名":"阿萌🌷"}');
        const raw = Uint8Array.from({ length: 5000 }, (_, i) => i % 251);
        zip.file('blobs/x', raw, { compression: 'STORE' });
        zip.file('assets/p.png', raw);
        const dir = await openZipDirectory(await pack(zip));
        expect(await dir.file('a.json')!.async('string')).toBe('{"名":"阿萌🌷"}');
        expect(await dir.file('blobs/x')!.async('uint8array')).toEqual(raw);
        expect(new Uint8Array(await (await dir.file('blobs/x')!.blob()).arrayBuffer())).toEqual(raw);
        expect(new Uint8Array(await (await dir.file('assets/p.png')!.blob()).arrayBuffer())).toEqual(raw);
        expect(Buffer.from(await dir.file('assets/p.png')!.async('base64'), 'base64')).toEqual(Buffer.from(raw));
        expect(dir.file('blobs/x')!.size).toBe(5000);
        expect(dir.file('没有')).toBeNull();
        await dir.close();
    });

    it('没下完的包直接说打不开；中间坏了一个字节读的时候能发现', async () => {
        const zip = new JSZip();
        zip.file('blobs/x', new Uint8Array(4000).fill(7), { compression: 'STORE' });
        const blob = await pack(zip);
        await expect(openZipDirectory(blob.slice(0, blob.size - 200))).rejects.toThrow('可能没下完整');

        const bytes = new Uint8Array(await blob.arrayBuffer());
        bytes[2000] ^= 0xff;
        const dir = await openZipDirectory(new Blob([bytes]));
        await expect(dir.file('blobs/x')!.verify()).rejects.toThrow('blobs/x');
        await expect(dir.file('blobs/x')!.async('uint8array')).rejects.toThrow('损坏的备份包');
    });

    it('打开只读目录，不读整个包', async () => {
        const zip = new JSZip();
        zip.file('big', crypto.getRandomValues(new Uint8Array(60_000)), { compression: 'STORE' });
        for (let i = 0; i < 20; i++) zip.file(`pad${i}`, crypto.getRandomValues(new Uint8Array(60_000)), { compression: 'STORE' });
        const blob = await pack(zip);
        let read = 0;
        const slice = Blob.prototype.slice;
        const spy = vi.spyOn(Blob.prototype, 'slice').mockImplementation(function (this: Blob, s?: number, e?: number, t?: string) {
            const out = slice.call(this, s, e, t); read += out.size; return out;
        });
        await openZipDirectory(blob);
        spy.mockRestore();
        expect(read).toBeLessThan(blob.size / 4);
    });
});

describe('大表留在包里，一批一批写', () => {
    const build = async () => {
        const zip = new JSZip();
        const messages = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, charId: 'c1', role: 'user', type: 'text', content: `第${i}句`, timestamp: i }));
        const blob = new Blob([Uint8Array.from([1, 2, 3, 4])], { type: 'audio/mpeg' });
        const assets: any[] = [
            { id: 'wallpaper', data: 'x' }, { id: 'w2', data: 'y' }, { id: 'w3', data: 'z' },
            { id: 'voice_favorite_audio_1', data: { blob } }, { id: 'voice_msg_9', data: { favorite: true, blob } },
        ];
        await externalizeVoiceMessageBlobs(assets, (p, b) => { zip.file(p, b); });
        const { bin, index } = encodeVectorsForBackup(Array.from({ length: 450 }, (_, i) => ({
            memoryId: `m${i}`, charId: 'c1', dimensions: 3, model: 'e', vector: [i, i / 2, -i],
        })) as any);
        await writeV2Backup(zip as any, { characters: [{ id: 'c1', name: '甲' }], messages, assets, galleryImages: [], theme: { hue: 1 } }, { limits, vectors: { bin, index } });
        return { zip, messages };
    };

    it('恢复出来的跟整包摊开恢复的一样，旧数据清干净', async () => {
        const { zip, messages } = await build();
        const db = await openDB();
        await new Promise<void>(r => { const tx = db.transaction('messages', 'readwrite'); tx.objectStore('messages').put({ id: 999, charId: 'old' }); tx.oncomplete = () => r(); });

        const dir = await openZipDirectory(await pack(zip));
        const data: any = await assembleV2Backup(dir as any, await manifestOf(dir), lazyOpts);
        expect(isLazyRows(data.messages)).toBe(true);
        expect(data.messages.length).toBe(8);
        expect(isLazyRows(data.memoryVectors)).toBe(true);
        expect(Array.isArray(data.characters)).toBe(true);
        await checkVoiceMessageBlobs(rowsForCheck(data.assets), p => dir.file(p));

        const items: number[] = [];
        await DB.importFullData(data, {
            beforeWrite: async (root, label) => {
                if (label === '系统资源') await restoreVoiceMessageBlobs(root, async p => dir.file(p)?.async('uint8array') ?? null);
            },
            onProgress: p => { if (p.label === '聊天记录' && p.stage === 'items') { items.push(p.itemDone!); expect(p.itemTotal).toBe(8); } },
        });
        expect(items).toEqual([3, 6, 8]);
        expect(await DB.getRawStoreData('messages')).toEqual(messages);
        const assets = await DB.getRawStoreData('assets');
        expect(assets).toHaveLength(5);
        // fake-indexeddb 会把 Blob 克隆成空对象，这里只要求标记已经换掉
        expect(JSON.stringify(assets)).not.toContain('__sullyChatVoiceBlobV1');
        const vectors: any[] = await DB.getRawStoreData('memory_vectors');
        expect(vectors).toHaveLength(450);
        const v = vectors.find(x => x.memoryId === 'm37').vector;
        expect([...new Float32Array(v.buffer, v.byteOffset, 3)]).toEqual([37, 18.5, -37]);
    });

    it('任何一片坏了都在写库前发现', async () => {
        for (const bad of ['{"不是":"数组"}', '[1,2', '[]']) {
            const { zip } = await build();
            zip.file('stores/messages.002.json', bad);
            const dir = await openZipDirectory(await pack(zip));
            await expect(assembleV2Backup(dir as any, await manifestOf(dir), lazyOpts)).rejects.toThrow('数据未改动');
        }
    });

    it('语音文件缺了也在写库前发现', async () => {
        const { zip } = await build();
        const path = Object.keys(zip.files).find(n => n.startsWith('assets/voice-favorites/') && !zip.files[n].dir)!;
        zip.remove(path);
        const dir = await openZipDirectory(await pack(zip));
        const data: any = await assembleV2Backup(dir as any, await manifestOf(dir), lazyOpts);
        await expect(checkVoiceMessageBlobs(rowsForCheck(data.assets), p => dir.file(p))).rejects.toThrow('缺少语音文件');
    });

    it('异格正文留下来跟进度对', async () => {
        expect(keepForCheck('messages', { charId: 'story-variant:r1' })).toBe(true);
        expect(keepForCheck('messages', { charId: 'c1', metadata: { source: 'story_variant' } })).toBe(true);
        expect(keepForCheck('messages', { charId: 'c1' })).toBe(false);
        const card = { kind: 'card', id: 'k', createdAt: 1, updatedAt: 1, charId: 'c1', variantId: 'v', storyId: 's', profile: { title: 'a', identity: 'a', steelSeal: 'a', patchCost: 'a', openingScene: 'a', openingLine: 'a' } };
        const run = { kind: 'run', id: 'r1', cardId: 'k', createdAt: 1, updatedAt: 1, status: 'active', interactionsUsed: 1, maxInteractions: 50 };
        const data: any = { storyVariants: [card, run], messages: new LazyRows(1, async function* () { yield [{ id: 1 }]; }, []) };
        await expect(DB.importFullData(data)).rejects.toThrow('异格备份缺少正文');
    });

    it('图片二进制照样写回', async () => {
        const zip = new JSZip();
        await writeBlobsToZip(zip as any, ['blobref:b_1'], async () => new Blob([Uint8Array.from([9, 8, 7])], { type: 'image/png' }));
        const dir = await openZipDirectory(await pack(zip));
        const got: any[] = [];
        await restoreBlobsFromZip(dir as any, await readBlobsIndex(dir as any), async (t, b) => { got.push([t, b.type, [...new Uint8Array(await b.arrayBuffer())]]); });
        expect(got).toEqual([['blobref:b_1', 'image/png', [9, 8, 7]]]);
    });
});

describe('边下边存', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    const fakeOpfs = (opts: { free?: number; writable?: boolean; failWrite?: string } = {}) => {
        const files = new Map<string, Uint8Array[]>();
        const dir = {
            getFileHandle: async (name: string) => {
                if (!files.has(name)) files.set(name, []);
                return {
                    ...(opts.writable === false ? {} : { createWritable: async () => ({
                        write: async (b: ArrayBuffer) => {
                            if (opts.failWrite) throw Object.assign(new Error('full'), { name: opts.failWrite });
                            files.get(name)!.push(new Uint8Array(b));
                        },
                        close: async () => {}, abort: async () => {},
                    }) }),
                    getFile: async () => new Blob(files.get(name) as any),
                };
            },
            removeEntry: async (name: string) => { files.delete(name); },
            keys: async function* () { yield* [...files.keys()]; },
        };
        vi.stubGlobal('navigator', { storage: {
            getDirectory: async () => ({ getDirectoryHandle: async () => dir }),
            estimate: async () => ({ quota: opts.free ?? 1e9, usage: 0 }),
        } });
        return files;
    };
    const part = (...n: number[]) => Uint8Array.from(n).buffer;

    it('存进私有文件夹，用完能清，没人用的旧文件才在开机清', async () => {
        const files = fakeOpfs();
        const sink = await openDownloadSink(4, 1_000_000);
        await sink.append(part(1, 2)); await sink.append(part(3, 4));
        expect([...new Uint8Array(await (await sink.finish()).arrayBuffer())]).toEqual([1, 2, 3, 4]);
        expect(files.size).toBe(1);
        await clearDownloads(STALE_DOWNLOAD_MS, 1_000_000 + 60_000);
        expect(files.size).toBe(1);
        await clearDownloads(STALE_DOWNLOAD_MS, 1_000_000 + STALE_DOWNLOAD_MS);
        expect(files.size).toBe(0);
    });

    it('不支持、空间不够时退回内存，结果一样', async () => {
        for (const setup of [() => vi.stubGlobal('navigator', {}), () => fakeOpfs({ free: 3 }), () => fakeOpfs({ writable: false })]) {
            const files = setup() as any;
            const sink = await openDownloadSink(4);
            await sink.append(part(1, 2)); await sink.append(part(3, 4));
            expect([...new Uint8Array(await (await sink.finish()).arrayBuffer())]).toEqual([1, 2, 3, 4]);
            if (files instanceof Map) expect(files.size).toBe(0);
        }
    });

    it('写到一半没空间：说清楚，半截删掉', async () => {
        const files = fakeOpfs({ failWrite: 'QuotaExceededError' });
        const sink = await openDownloadSink(4);
        await expect(sink.append(part(1))).rejects.toThrow('空间不够');
        await sink.abort();
        expect(files.size).toBe(0);
    });
});

/**
 * 聊天里的大图真压（EM 独有，[EM: chat-image-compress]）。
 *
 * 阿萌 2026-12-01 看过试压后定：压。顺序跟清连线一样，先把原图打成一个 zip 存到手机，
 * 存好了才能压；压完觉得不行，用这个 zip 换回原图。
 *
 * - 只压聊天消息里的图、300 KB 以上、不是 JPEG / 动图的；透明底的不压（压成 JPEG 会变黑底）
 * - 压完没小到原来的 8 成就不换
 * - 原地换：id 不变，消息一个字都不改。JPEG 不再压第二遍，所以中途关掉重来不会越压越糊
 */
import { DB } from './db';
import { BIG_IMAGE_BYTES, collectChatImageIds, tryCompress, type CompressOutcome } from './emChatImageStats';
import { openDownloadSink, type DownloadSink } from './emDownloadSink';

export const ORIGINALS_KIND = 'liliumos-chat-image-originals';
/** 压完要小到原来的这个比例以下才换。 */
const WORTH_IT = 0.8;

export interface CompressPlan { ids: string[]; bytes: number }

const shouldCompress = (blob: Blob) =>
    blob.size >= BIG_IMAGE_BYTES && blob.type !== 'image/jpeg' && blob.type !== 'image/gif';

const tick = () => new Promise<void>(r => setTimeout(r, 0));

export async function planCompression(): Promise<CompressPlan> {
    const ids: string[] = [];
    let bytes = 0;
    for (const id of await collectChatImageIds()) {
        const blob = await DB.getBlobAsset(id);
        if (blob && shouldCompress(blob)) { ids.push(id); bytes += blob.size; }
    }
    return { ids, bytes };
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/heic': 'heic', 'image/bmp': 'bmp' };
const extOf = (type: string) => EXT[type] ?? 'bin';

export interface SavedOriginals { file: Blob; fileName: string; count: number }

/** 原图打成 zip（不再压缩，PNG 本来就压过），能写进 OPFS 就边打边写，不在内存里攒。 */
export async function saveOriginals(
    plan: CompressPlan, onProgress?: (done: number, total: number) => void,
    openSink: (expected: number) => Promise<DownloadSink> = openDownloadSink, now = new Date(),
): Promise<SavedOriginals> {
    const zipjs = await import('@zip.js/zip.js');
    const sink = await openSink(plan.bytes);
    const stream = new WritableStream<Uint8Array>({
        write: chunk => sink.append(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer),
    });
    const writer = new zipjs.ZipWriter(stream, { level: 0, useWebWorkers: false });
    const items: { id: string; type: string; name: string }[] = [];
    try {
        for (const [i, id] of plan.ids.entries()) {
            const blob = await DB.getBlobAsset(id);
            if (blob && shouldCompress(blob)) {
                const name = `images/${id}.${extOf(blob.type)}`;
                await writer.add(name, new zipjs.BlobReader(blob));
                items.push({ id, type: blob.type, name });
            }
            onProgress?.(i + 1, plan.ids.length);
            await tick();
        }
        const manifest = { kind: ORIGINALS_KIND, version: 1, savedAt: now.getTime(), note: '压缩前的聊天原图，可在 设置 → 存储空间 换回', items };
        await writer.add('manifest.json', new zipjs.TextReader(JSON.stringify(manifest, null, 1)));
        await writer.close();
        const file = await sink.finish();
        const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        return { file: new Blob([file], { type: 'application/zip' }), fileName: `聊天原图-压缩前-${day}.zip`, count: items.length };
    } catch (e) {
        await sink.abort();
        throw e;
    }
}

export interface CompressResult { replaced: number; savedBytes: number; transparent: number; notWorth: number; failed: number }

export async function compressImages(
    plan: CompressPlan, onProgress?: (done: number, total: number) => void,
    compress: (blob: Blob) => Promise<CompressOutcome> = tryCompress,
): Promise<CompressResult> {
    const r: CompressResult = { replaced: 0, savedBytes: 0, transparent: 0, notWorth: 0, failed: 0 };
    for (const [i, id] of plan.ids.entries()) {
        const before = await DB.getBlobAsset(id);
        if (before && shouldCompress(before)) {
            const out = await compress(before);
            if (out.kind === 'transparent') r.transparent++;
            else if (out.kind === 'failed') r.failed++;
            else if (out.trial.after.size > before.size * WORTH_IT) r.notWorth++;
            else {
                await DB.putBlobAsset(id, out.trial.after);
                r.replaced++;
                r.savedBytes += before.size - out.trial.after.size;
            }
        }
        onProgress?.(i + 1, plan.ids.length);
        await tick();
    }
    return r;
}

/** 用存下来的 zip 换回原图：图还在的才换，已经删了的不加回来。 */
export async function restoreOriginals(file: Blob, onProgress?: (done: number, total: number) => void): Promise<{ restored: number; gone: number }> {
    const zipjs = await import('@zip.js/zip.js');
    const reader = new zipjs.ZipReader(new zipjs.BlobReader(file), { useWebWorkers: false });
    try {
        const entries = await reader.getEntries();
        const byName = new Map(entries.map(e => [e.filename, e]));
        const manifestEntry = byName.get('manifest.json');
        if (!manifestEntry || manifestEntry.directory) throw new Error('这不是压缩前存的原图包');
        const manifest = JSON.parse(await (manifestEntry as any).getData(new zipjs.TextWriter()));
        if (manifest?.kind !== ORIGINALS_KIND || !Array.isArray(manifest.items)) throw new Error('这不是压缩前存的原图包');
        let restored = 0, gone = 0;
        for (const [i, item] of (manifest.items as { id: string; type: string; name: string }[]).entries()) {
            const entry = byName.get(item.name);
            if (!entry || entry.directory || !(await DB.getBlobAsset(item.id))) { gone++; continue; }
            const blob = await (entry as any).getData(new zipjs.BlobWriter(item.type)) as Blob;
            await DB.putBlobAsset(item.id, blob);
            restored++;
            onProgress?.(i + 1, manifest.items.length);
            await tick();
        }
        return { restored, gone };
    } finally {
        await reader.close();
    }
}

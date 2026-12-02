/**
 * 聊天里的大图有多少、压一遍能省多少（EM 独有，存储页用）。
 * 只读：只挑几张在内存里试压，给她看压前压后，原图一个字节不动。真压在 emChatImageCompress.ts。
 */
import { DB } from './db';
import { DEFAULT_PREFIX, extractRefs } from '@rei-standard/blob-store';

export const BIG_IMAGE_BYTES = 300 * 1024;
export const COMPRESS_MAX_SIDE = 2048;
export const COMPRESS_QUALITY = 0.85;
const TRIAL_COUNT = 10;
const PAGE = 200;

export interface ChatImageRow { id: string; size: number; type: string }
export interface ChatImageTrial { before: Blob; after: Blob; width: number; height: number }
export interface ChatImageStats {
    total: { count: number; bytes: number };
    big: { count: number; bytes: number };
    byType: { type: string; count: number; bytes: number }[];
    /** 试压成功的张数；0 = 这台设备压不了。 */
    tried: number;
    /** 有透明底，压成 JPEG 会变黑底，跳过。 */
    skippedTransparent: number;
    /** 试的那几张里，压后 / 压前的字节比（压了反而大的按不压算）。 */
    ratio: number | null;
    estimatedSaving: number | null;
    /** 试的里面最大的那张，给她看前后。 */
    sample: ChatImageTrial | null;
}

/** 大图里按大小均匀挑几张，别只挑最大的（会高估）。 */
export function pickTrials<T>(sortedBySize: T[], n: number): T[] {
    if (sortedBySize.length <= n) return [...sortedBySize];
    return Array.from({ length: n }, (_, i) => sortedBySize[Math.floor(i * sortedBySize.length / n)]);
}

const hasAlpha = (data: Uint8ClampedArray): boolean => {
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
};

export type CompressOutcome = { kind: 'ok'; trial: ChatImageTrial } | { kind: 'transparent' } | { kind: 'failed' };

export async function tryCompress(before: Blob): Promise<CompressOutcome> {
    const url = URL.createObjectURL(before);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const scale = Math.min(1, COMPRESS_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.round(img.naturalWidth * scale), height = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx || !width || !height) return { kind: 'failed' };
        ctx.drawImage(img, 0, 0, width, height);
        if (before.type !== 'image/jpeg' && hasAlpha(ctx.getImageData(0, 0, width, height).data)) return { kind: 'transparent' };
        const after = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', COMPRESS_QUALITY));
        canvas.width = canvas.height = 0; // iPhone 的画布内存要手动放
        return after ? { kind: 'ok', trial: { before, after, width, height } } : { kind: 'failed' };
    } catch {
        return { kind: 'failed' };
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** 聊天消息里图片用到的所有 blob id。 */
export async function collectChatImageIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    let after: IDBValidKey | null = null;
    for (;;) {
        const page: { rows: unknown[]; lastKey: IDBValidKey | null } = await DB.getStoreRowsPage('messages', after, PAGE);
        for (const row of page.rows as any[]) {
            if (row?.type !== 'image' || typeof row.content !== 'string') continue;
            for (const ref of extractRefs(row.content)) ids.add(ref.slice(DEFAULT_PREFIX.length));
        }
        if (page.lastKey === null || page.rows.length < PAGE) return ids;
        after = page.lastKey;
    }
}

export async function readChatImageStats(
    compress: (blob: Blob) => Promise<CompressOutcome> = tryCompress,
    onProgress?: (text: string) => void,
): Promise<ChatImageStats> {
    const ids = await collectChatImageIds();
    const rows: ChatImageRow[] = [];
    for (const id of ids) {
        const blob = await DB.getBlobAsset(id);
        if (blob) rows.push({ id, size: blob.size, type: blob.type || '未知' });
    }
    const sum = (list: ChatImageRow[]) => ({ count: list.length, bytes: list.reduce((n, r) => n + r.size, 0) });
    // 动图压成 JPEG 就不动了
    const big = rows.filter(r => r.size >= BIG_IMAGE_BYTES && r.type !== 'image/gif').sort((a, b) => b.size - a.size);
    const types = new Map<string, ChatImageRow[]>();
    for (const r of rows) types.set(r.type, [...(types.get(r.type) ?? []), r]);

    let tried = 0, skippedTransparent = 0, beforeBytes = 0, afterBytes = 0;
    let sample: ChatImageTrial | null = null;
    const trials = pickTrials(big, TRIAL_COUNT);
    for (const [i, row] of trials.entries()) {
        onProgress?.(`试压 ${i + 1}/${trials.length}`);
        const blob = await DB.getBlobAsset(row.id);
        if (!blob) continue;
        const out = await compress(blob);
        if (out.kind === 'transparent') { skippedTransparent++; beforeBytes += row.size; afterBytes += row.size; }
        if (out.kind !== 'ok') continue;
        tried++;
        beforeBytes += row.size;
        afterBytes += Math.min(row.size, out.trial.after.size);
        if (!sample && out.trial.after.size < row.size) sample = out.trial;
        await new Promise(r => setTimeout(r, 0));
    }
    const bigSum = sum(big);
    const ratio = tried > 0 ? afterBytes / beforeBytes : null;
    return {
        total: sum(rows), big: bigSum,
        byType: [...types].map(([type, list]) => ({ type: type.replace('image/', ''), ...sum(list) })).sort((a, b) => b.bytes - a.bytes),
        tried, skippedTransparent, ratio,
        estimatedSaving: ratio === null ? null : Math.round(bigSum.bytes * (1 - ratio)),
        sample,
    };
}

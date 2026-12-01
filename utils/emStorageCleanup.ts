/**
 * 设置 → 存储空间的「量准」和「清理」（EM 独有，界面在 components/settings/StorageCleanup.tsx）。
 *
 * 清理一律先算给她看再删：previewBlobCleanup 只读；真删走 blobGc.runBlobGc，它会自己重扫一遍。
 */
import { extractRefs, hashBlob, DEFAULT_PREFIX } from '@rei-standard/blob-store';
import { DB, openDB } from './db';
import { iterateLabeledRefChunks } from './blobGc';
import { currentMaintenanceHolder, releaseMaintenanceLock, tryAcquireMaintenanceLock } from './maintenanceLock';
import { categoryOfStore, DATABASE_CATEGORY, STORAGE_CATEGORY_LABELS } from './storageCategories';

/** 跟 SDK 的默认豁免一样：72 小时内新存的不碰。 */
const FRESH_MS = 72 * 3600 * 1000;

export interface BlobCleanupPreview {
    total: { count: number; bytes: number };
    orphan: { count: number; bytes: number; ids: string[] };
    /** 没人用的里面，跟某张在用的图一个字节不差的；其余是只剩这一份的。 */
    twins: string[];
    /** 还被用着的图分别在哪，大的在前；一张图只算在第一个用到它的地方。 */
    where: { label: string; count: number; bytes: number }[];
}

/** SDK 没导出的那个：b_<36 进制毫秒>_…；将来时间当没有。 */
const parseIdTimestamp = (id: string, now: number): number | null => {
    const m = /^b_([0-9a-z]+)_/.exec(id);
    const ts = m ? parseInt(m[1], 36) : NaN;
    return Number.isFinite(ts) && ts <= now + 24 * 3600 * 1000 ? ts : null;
};

const labelOf = (db: string, store: string): string => {
    if (db && DATABASE_CATEGORY[db]) return STORAGE_CATEGORY_LABELS[DATABASE_CATEGORY[db]];
    return STORAGE_CATEGORY_LABELS[categoryOfStore(store)];
};

/** 图在哪、哪些没人用。扫不全会抛，不给半截结果。 */
export async function previewBlobCleanup(now: number = Date.now()): Promise<BlobCleanupPreview> {
    const usedBy = new Map<string, string>();
    for await (const chunk of iterateLabeledRefChunks()) {
        for (const ref of extractRefs(chunk.text)) {
            const id = ref.slice(DEFAULT_PREFIX.length);
            if (!usedBy.has(id)) usedBy.set(id, labelOf(chunk.db, chunk.store));
        }
    }
    const usedIds = [...usedBy.keys()];
    const total = { count: 0, bytes: 0 };
    const orphan = { count: 0, bytes: 0, ids: [] as string[] };
    const where = new Map<string, { label: string; count: number; bytes: number }>();
    const usedBySize = new Map<number, string[]>();
    const orphanSize = new Map<string, number>();
    for (const id of await DB.listBlobAssetIds()) {
        const size = (await DB.getBlobAsset(id))?.size ?? 0;
        total.count++; total.bytes += size;
        const label = usedBy.get(id);
        if (label !== undefined) {
            usedBySize.set(size, [...(usedBySize.get(size) ?? []), id]);
            const row = where.get(label) ?? { label, count: 0, bytes: 0 };
            row.count++; row.bytes += size;
            where.set(label, row);
            continue;
        }
        // 下面三条跟 SDK 的 gc 一致：留着的不算进「能清」
        if (!/^[A-Za-z0-9_]+$/.test(id)) continue;
        const ts = parseIdTimestamp(id, now);
        if (ts !== null && now - ts < FRESH_MS) continue;
        if (usedIds.some(u => u.startsWith(id) || id.startsWith(u))) continue;
        orphan.count++; orphan.bytes += size; orphan.ids.push(id); orphanSize.set(id, size);
    }
    // 大小一样的才算指纹；算不了指纹（读不到）就当只剩这一份
    const twins: string[] = [];
    const hashes = new Map<string, string | null>();
    const hashOf = async (id: string) => {
        if (!hashes.has(id)) {
            const blob = await DB.getBlobAsset(id);
            hashes.set(id, blob ? await hashBlob(blob).catch(() => null) : null);
        }
        return hashes.get(id)!;
    };
    for (const id of orphan.ids) {
        const peers = usedBySize.get(orphanSize.get(id)!) ?? [];
        if (!peers.length) continue;
        const mine = await hashOf(id);
        if (!mine) continue;
        for (const peer of peers) if (await hashOf(peer) === mine) { twins.push(id); break; }
    }
    return { total, orphan, twins, where: [...where.values()].sort((a, b) => b.bytes - a.bytes) };
}

/**
 * 只清她看过、没点「留着」的那几张：清之前重扫一遍，这会儿有人用了的不删。
 * 扫不全会抛，一张不删。
 */
export async function cleanSeenOrphans(seenIds: readonly string[], now: number = Date.now()): Promise<{ deleted: number; bytes: number }> {
    if (!tryAcquireMaintenanceLock('清理没人用的图')) throw new Error(`另一项存储维护（${currentMaintenanceHolder()}）正在进行，请稍后再试。`);
    try {
        const still = new Set((await previewBlobCleanup(now)).orphan.ids);
        let deleted = 0, bytes = 0;
        for (const id of seenIds) {
            if (!still.has(id)) continue;
            bytes += (await DB.getBlobAsset(id))?.size ?? 0;
            await DB.deleteBlobAsset(id);
            deleted++;
        }
        return { deleted, bytes };
    } finally {
        releaseMaintenanceLock();
    }
}

/** 离线缓存实际多大。跨域看不到大小的（开机用的几个样式文件）不算，它们很小。 */
export async function measureOfflineCache(): Promise<number | null> {
    if (typeof caches === 'undefined') return null;
    try {
        let bytes = 0;
        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            for (const req of await cache.keys()) {
                const res = await cache.match(req);
                if (res && res.type !== 'opaque') bytes += (await res.blob()).size;
            }
        }
        return bytes;
    } catch {
        return null;
    }
}

/** 浏览器私有文件夹（恢复备份的中转文件）多大。 */
export async function measurePrivateFiles(): Promise<number | null> {
    try {
        if (!navigator.storage?.getDirectory) return 0;
        const walk = async (dir: any): Promise<number> => {
            let bytes = 0;
            for await (const handle of dir.values()) {
                bytes += handle.kind === 'directory' ? await walk(handle) : (await handle.getFile()).size;
            }
            return bytes;
        };
        return await walk(await navigator.storage.getDirectory());
    } catch {
        return null;
    }
}

// ─── 语音缓存 ───

export const VOICE_STALE_MS = 30 * 24 * 3600 * 1000;

export interface VoiceCleanupPlan {
    /** 消息里已经有同一份的。 */
    duplicate: { keys: string[]; bytes: number };
    /** 只有缓存那一份、30 天没听的。 */
    stale: { keys: string[]; bytes: number };
    totalCached: number;
}

const readAssetRows = async (prefix: string): Promise<{ id: string; data: any }[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const req = db.transaction('assets', 'readonly').objectStore('assets').getAll(IDBKeyRange.bound(prefix, `${prefix}￿`));
        req.onsuccess = () => resolve(req.result as any);
        req.onerror = () => reject(req.error);
    });
};

const sha = async (blob: Blob): Promise<string> =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join(',');

export async function planVoiceCleanup(now: number = Date.now()): Promise<VoiceCleanupPlan> {
    const cached = (await readAssetRows('tts_')).filter(r => r.data?.blob instanceof Blob);
    const plan: VoiceCleanupPlan = { duplicate: { keys: [], bytes: 0 }, stale: { keys: [], bytes: 0 }, totalCached: cached.length };
    if (cached.length === 0) return plan;
    // 大小一样的才算指纹，省得把所有语音都读一遍
    const bySize = new Map<number, Blob[]>();
    for (const row of await readAssetRows('voice_msg_')) {
        const blob = row.data?.blob;
        if (blob instanceof Blob) bySize.set(blob.size, [...(bySize.get(blob.size) ?? []), blob]);
    }
    for (const row of cached) {
        const blob: Blob = row.data.blob;
        const peers = bySize.get(blob.size) ?? [];
        let same = false;
        if (peers.length) {
            const mine = await sha(blob);
            for (const p of peers) if (await sha(p) === mine) { same = true; break; }
        }
        const lastUsed = Number(row.data.lastUsedAt ?? row.data.createdAt);
        const target = same ? plan.duplicate : Number.isFinite(lastUsed) && now - lastUsed > VOICE_STALE_MS ? plan.stale : null;
        if (target) { target.keys.push(row.id); target.bytes += blob.size; }
    }
    return plan;
}

export async function runVoiceCleanup(plan: VoiceCleanupPlan): Promise<number> {
    const keys = [...plan.duplicate.keys, ...plan.stale.keys];
    for (const key of keys) await DB.deleteAsset(key);
    return keys.length;
}

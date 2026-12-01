/** 记忆宫殿每张表多少条、多大；连线再按种类数一遍（EM 独有，只读，存储页用）。 */
import { openDB } from './db';
import { measureValue } from './storageStats';

const PAGE = 2000;
/** 每隔这么多条量一条，按条数放大。 */
const SAMPLE_EVERY = 25;

const LABELS: [string, string][] = [
    ['memory_links', '连线'], ['memory_vectors', '向量'], ['memory_nodes', '记忆正文'],
    ['event_boxes', '事件盒'], ['digest_reports', '消化日志'], ['memory_batches', '记忆批次'],
    ['topic_boxes', '话题盒'], ['anticipations', '期待'], ['room_plates', '门牌'],
];
export const LINK_LABELS: Record<string, string> = {
    temporal: '时间相邻', emotional: '情绪相近', causal: '因果', person: '同一个人', metaphor: '隐喻',
};

export interface MemoryStats {
    stores: { store: string; label: string; count: number; bytes: number }[];
    links: { label: string; count: number }[];
    /** 一头或两头的记忆已经不在了。 */
    danglingLinks: number;
}

const page = (db: IDBDatabase, store: string, after: IDBValidKey | null, limit: number) =>
    new Promise<{ rows: any[]; last: IDBValidKey | null }>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const range = after === null ? undefined : IDBKeyRange.lowerBound(after, true);
        const rows = tx.objectStore(store).getAll(range, limit);
        const keys = tx.objectStore(store).getAllKeys(range, limit);
        tx.oncomplete = () => resolve({ rows: rows.result, last: keys.result.at(-1) ?? null });
        tx.onerror = tx.onabort = () => reject(tx.error || new Error(`读不了 ${store}`));
    });

const allKeys = (db: IDBDatabase, store: string) => new Promise<IDBValidKey[]>((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});

export async function readMemoryStats(onProgress?: (label: string, count: number) => void): Promise<MemoryStats> {
    const db = await openDB();
    const has = (s: string) => db.objectStoreNames.contains(s);
    const nodeIds = new Set<IDBValidKey>(has('memory_nodes') ? await allKeys(db, 'memory_nodes') : []);
    const byType = new Map<string, number>();
    let danglingLinks = 0;
    const stores: MemoryStats['stores'] = [];
    for (const [store, label] of LABELS) {
        if (!has(store)) continue;
        // 向量一条几 KB，一页少读点
        const limit = store === 'memory_vectors' ? 200 : PAGE;
        let after: IDBValidKey | null = null, count = 0, sampled = 0, sampledBytes = 0;
        for (;;) {
            const p: { rows: any[]; last: IDBValidKey | null } = await page(db, store, after, limit);
            for (const row of p.rows) {
                if (count++ % SAMPLE_EVERY === 0) { sampled++; sampledBytes += measureValue(row).bytes; }
                if (store === 'memory_links') {
                    byType.set(row?.type ?? '', (byType.get(row?.type ?? '') ?? 0) + 1);
                    if (!nodeIds.has(row?.sourceId) || !nodeIds.has(row?.targetId)) danglingLinks++;
                }
            }
            onProgress?.(label, count);
            if (p.last === null || p.rows.length < limit) break;
            after = p.last;
            await new Promise(r => setTimeout(r, 0));
        }
        if (count > 0) stores.push({ store, label, count, bytes: Math.round(sampledBytes / sampled * count) });
    }
    return {
        stores: stores.sort((a, b) => b.bytes - a.bytes),
        links: [...byType].map(([type, count]) => ({ label: LINK_LABELS[type] ?? (type || '没写种类'), count })).sort((a, b) => b.count - a.count),
        danglingLinks,
    };
}

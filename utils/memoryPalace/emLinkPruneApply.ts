/**
 * 清理情绪线：真删（EM 独有，[EM: link-prune]）。
 *
 * 阿萌 2026-12-01 看过试算后定：每条记忆留 20 条。顺序是先把要删的存成文件（能导回来），
 * 再分批删；中途关掉也不坏，重新试算一遍、再存再删就是剩下的那些。
 *
 * 删的时候按试算时的计划逐条对：id、两头、种类、强度都对得上，而且在存下来的文件里，才删。
 * 试算之后新长出来的、被加强过的、对不上的，一律不动。
 */
import { openDB } from '../db';
import { LINK_TYPES, idHash, type LinkTable } from './emLinkPrunePlan';

export { idHash };

export const CLEAN_CAP = 20;
export const LINK_FILE_KIND = 'liliumos-memory-links';
const STORE = 'memory_links';
const PAGE = 2000;
/** 计划之后库里插进来或删掉几条，往后找这么多条还能对上。 */
const LOOKAHEAD = 64;

export interface CleanupPlan {
    table: LinkTable;
    indexOf: Map<string, number>;
    /** 1 = 留 */
    keep: Uint8Array;
    doomed: number;
}

interface LinkRow { id: string; sourceId: string; targetId: string; type: string; strength: number }

const tick = () => new Promise<void>(r => setTimeout(r, 0));


function hasHash(sorted: Uint32Array, h: number): boolean {
    let lo = 0, hi = sorted.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] === h) return true;
        if (sorted[mid] < h) lo = mid + 1; else hi = mid - 1;
    }
    return false;
}

/** 按主键顺序一条条跟计划对。试算读连线也是按主键顺序，所以只要往后找。 */
export class PlanMatcher {
    private i = 0;
    /** 对不上计划、原样留着的。 */
    unmatched = 0;
    constructor(private plan: CleanupPlan) {}

    /** true = 计划里要删 */
    doomed(row: LinkRow): boolean {
        const { table, indexOf, keep } = this.plan;
        const s = indexOf.get(row.sourceId), t = indexOf.get(row.targetId), type = LINK_TYPES.indexOf(row.type as any);
        // 试算时有一头不在的线没收进计划，这里也不碰
        if (s === undefined || t === undefined || type < 0) return false;
        const strength = Math.fround(Number(row.strength) || 0), hash = idHash(String(row.id));
        const end = Math.min(table.count, this.i + LOOKAHEAD);
        for (let k = this.i; k < end; k++) {
            if (table.hash[k] !== hash || table.source[k] !== s || table.target[k] !== t || table.type[k] !== type) continue;
            this.i = k + 1;
            if (table.strength[k] !== strength) { this.unmatched++; return false; }
            return !keep[k];
        }
        this.unmatched++;
        return false;
    }
}

const readPage = (db: IDBDatabase, after: IDBValidKey | null) =>
    new Promise<{ rows: LinkRow[]; keys: IDBValidKey[] }>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const range = after === null ? undefined : IDBKeyRange.lowerBound(after, true);
        const rows = tx.objectStore(STORE).getAll(range, PAGE), keys = tx.objectStore(STORE).getAllKeys(range, PAGE);
        tx.oncomplete = () => resolve({ rows: rows.result, keys: keys.result });
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('读不了记忆连线'));
    });

/** 按页翻一遍，每页交出计划里要删的那几条。 */
async function eachDoomed(plan: CleanupPlan, use: (rows: LinkRow[], keys: IDBValidKey[]) => Promise<void>): Promise<PlanMatcher> {
    const db = await openDB();
    const matcher = new PlanMatcher(plan);
    let after: IDBValidKey | null = null;
    for (;;) {
        const page: { rows: LinkRow[]; keys: IDBValidKey[] } = await readPage(db, after);
        const rows: LinkRow[] = [], keys: IDBValidKey[] = [];
        page.rows.forEach((row, k) => { if (matcher.doomed(row)) { rows.push(row); keys.push(page.keys[k]); } });
        await use(rows, keys);
        if (page.rows.length < PAGE) return matcher;
        after = page.keys[page.keys.length - 1];
        await tick();
    }
}

/** 文本一段段压进 gzip，原文不在内存里攒着；没有 CompressionStream 的就存明文。 */
function gzipSink(): { write(text: string): Promise<void>; finish(): Promise<Blob>; gz: boolean } {
    const encoder = new TextEncoder();
    if (typeof CompressionStream === 'undefined') {
        const parts: Blob[] = [];
        return { gz: false, write: async t => { parts.push(new Blob([t])); }, finish: async () => new Blob(parts, { type: 'application/x-ndjson' }) };
    }
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const out: Blob[] = [];
    const reading = (async () => {
        const reader = cs.readable.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            out.push(new Blob([value]));
        }
    })();
    return {
        gz: true,
        write: t => writer.write(encoder.encode(t)),
        finish: async () => { await writer.close(); await reading; return new Blob(out, { type: 'application/gzip' }); },
    };
}

export interface ExportedLinks {
    blob: Blob;
    fileName: string;
    count: number;
    /** 存进文件的那些，排好序的 id 指纹；删的时候只删这里面的。 */
    hashes: Uint32Array;
}

export async function exportDoomed(plan: CleanupPlan, onProgress?: (count: number) => void, now = new Date()): Promise<ExportedLinks> {
    const sink = gzipSink();
    await sink.write(JSON.stringify({ kind: LINK_FILE_KIND, version: 1, exportedAt: now.getTime(), note: '清理前存的情绪线，可在 设置 → 存储空间 导回' }) + '\n');
    let hashes = new Uint32Array(Math.max(1024, plan.doomed));
    let count = 0;
    await eachDoomed(plan, async rows => {
        if (!rows.length) return;
        if (count + rows.length > hashes.length) { const next = new Uint32Array((count + rows.length) * 2); next.set(hashes); hashes = next; }
        let text = '';
        for (const r of rows) {
            hashes[count++] = idHash(r.id);
            text += JSON.stringify({ id: r.id, sourceId: r.sourceId, targetId: r.targetId, type: r.type, strength: r.strength }) + '\n';
        }
        await sink.write(text);
        onProgress?.(count);
    });
    const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    return {
        blob: await sink.finish(),
        fileName: `记忆情绪线-清理前-${day}.jsonl${sink.gz ? '.gz' : ''}`,
        count,
        hashes: hashes.slice(0, count).sort(),
    };
}

export async function deleteDoomed(
    plan: CleanupPlan, saved: Uint32Array, onProgress?: (deleted: number) => void,
): Promise<{ deleted: number; unmatched: number }> {
    const db = await openDB();
    let deleted = 0;
    const matcher = await eachDoomed(plan, async (rows, keys) => {
        const drop = keys.filter((_, k) => hasHash(saved, idHash(rows[k].id)));
        if (!drop.length) return;
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            const store = tx.objectStore(STORE);
            for (const key of drop) store.delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error || new Error('删到一半出错了'));
        });
        deleted += drop.length;
        onProgress?.(deleted);
    });
    return { deleted, unmatched: matcher.unmatched };
}

/** 一行行读文件，gzip 的先解开。 */
async function* fileLines(file: Blob): AsyncGenerator<string> {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    let stream: ReadableStream<Uint8Array> = file.stream();
    if (head[0] === 0x1f && head[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') throw new Error('这个浏览器解不开压缩文件');
        stream = stream.pipeThrough(new DecompressionStream('gzip') as any);
    }
    const reader = stream.getReader(), decoder = new TextDecoder();
    let rest = '';
    for (;;) {
        const { done, value } = await reader.read();
        rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const lines = rest.split('\n');
        rest = done ? '' : lines.pop()!;
        for (const line of lines) if (line.trim()) yield line;
        if (done) return;
    }
}

/** 从存下来的文件导回来：两头记忆都还在、库里没有这条的才加，已有的不覆盖。 */
export async function importLinks(file: Blob, onProgress?: (added: number) => void): Promise<{ added: number; existed: number; skipped: number }> {
    const db = await openDB();
    const nodeIds = await new Promise<Set<string>>((resolve, reject) => {
        const q = db.transaction('memory_nodes').objectStore('memory_nodes').getAllKeys();
        q.onsuccess = () => resolve(new Set(q.result as string[]));
        q.onerror = () => reject(q.error);
    });
    let added = 0, existed = 0, skipped = 0, first = true;
    let batch: LinkRow[] = [];
    const flush = async () => {
        const rows = batch; batch = [];
        if (!rows.length) return;
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            const store = tx.objectStore(STORE);
            for (const row of rows) {
                const req = store.add(row);
                req.onsuccess = () => { added++; };
                req.onerror = e => { e.preventDefault(); e.stopPropagation(); existed++; };
            }
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error || new Error('导到一半出错了'));
        });
        onProgress?.(added);
        await tick();
    };
    for await (const line of fileLines(file)) {
        let row: any;
        try { row = JSON.parse(line); } catch { throw new Error('文件格式不对'); }
        if (first) {
            first = false;
            if (row?.kind !== LINK_FILE_KIND) throw new Error('这不是清理情绪线时存的文件');
            continue;
        }
        const ok = typeof row?.id === 'string' && nodeIds.has(row.sourceId) && nodeIds.has(row.targetId)
            && LINK_TYPES.includes(row.type) && typeof row.strength === 'number';
        if (!ok) { skipped++; continue; }
        batch.push({ id: row.id, sourceId: row.sourceId, targetId: row.targetId, type: row.type, strength: row.strength });
        if (batch.length >= PAGE) await flush();
    }
    if (first) throw new Error('文件是空的');
    await flush();
    return { added, existed, skipped };
}

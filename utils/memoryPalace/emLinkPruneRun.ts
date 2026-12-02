/** 把库里的记忆、连线、向量读出来跑一遍试算。全程只读。 */
import { DB, openDB } from '../db';
import type { MemoryNode, PersonalityStyle } from './types';
import { ensureFloat32 } from './db';
import { emotionalLinkStrength } from './links';
import {
    LINK_TYPES, LinkTable, buildAdjacency, idHash, compareRecall, normalize, planPrune, seedsByVector,
    type PlanNode, type TrialResult,
} from './emLinkPrunePlan';
import { CLEAN_CAP, type CleanupPlan } from './emLinkPruneApply';

export const TRIAL_CAPS = [8, 12, 20] as const;
const TRIAL_RECALLS = 300;

export interface PruneTrial {
    nodes: PlanNode[];
    charName: (charId: string) => string;
    linkCount: number;
    emotionalTotal: number;
    strengthened: number;
    unknown: number;
    dangling: number;
    results: TrialResult[];
    /** 按每条留 20 条真清理用的计划。 */
    cleanup: CleanupPlan;
}

const pageOf = (db: IDBDatabase, store: string, after: IDBValidKey | null, limit: number) =>
    new Promise<{ rows: any[]; last: IDBValidKey | null }>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const range = after === null ? undefined : IDBKeyRange.lowerBound(after, true);
        const rows = tx.objectStore(store).getAll(range, limit), keys = tx.objectStore(store).getAllKeys(range, limit);
        tx.oncomplete = () => resolve({ rows: rows.result, last: keys.result.at(-1) ?? null });
        tx.onerror = tx.onabort = () => reject(tx.error || new Error(`读不了 ${store}`));
    });

async function eachPage(db: IDBDatabase, store: string, limit: number, use: (rows: any[]) => void): Promise<void> {
    let after: IDBValidKey | null = null;
    for (;;) {
        const p: { rows: any[]; last: IDBValidKey | null } = await pageOf(db, store, after, limit);
        use(p.rows);
        if (p.last === null || p.rows.length < limit) return;
        after = p.last;
        await new Promise(r => setTimeout(r, 0));
    }
}

export async function runPruneTrial(onProgress?: (text: string) => void): Promise<PruneTrial> {
    const db = await openDB();
    const raw: Pick<MemoryNode, 'valence' | 'arousal' | 'mood'>[] = [];
    const nodes: PlanNode[] = [];
    const indexOf = new Map<string, number>();
    await eachPage(db, 'memory_nodes', 500, rows => {
        for (const n of rows as MemoryNode[]) {
            indexOf.set(n.id, nodes.length);
            nodes.push({ id: n.id, charId: n.charId, createdAt: n.createdAt, archived: Boolean(n.archived), content: String(n.content ?? '').slice(0, 60) });
            raw.push({ valence: n.valence, arousal: n.arousal, mood: n.mood });
        }
    });
    const table = new LinkTable();
    await eachPage(db, 'memory_links', 5000, rows => {
        for (const l of rows) {
            const s = indexOf.get(l.sourceId), t = indexOf.get(l.targetId), type = LINK_TYPES.indexOf(l.type);
            if (s === undefined || t === undefined || type < 0) table.skipped++;
            else table.push(s, t, Number(l.strength) || 0, type, idHash(String(l.id)));
        }
        onProgress?.(`读连线 ${(table.count + table.skipped).toLocaleString()} 条…`);
    });
    const adj = buildAdjacency(nodes.length, table);
    const pruned = await planPrune(nodes, table, adj,
        (a, b) => emotionalLinkStrength(raw[a], raw[b]), TRIAL_CAPS,
        (done, total) => onProgress?.(`挑要留的 ${done}/${total}`));

    onProgress?.('读向量…');
    const vectors: (Float32Array | null)[] = new Array(nodes.length).fill(null);
    await eachPage(db, 'memory_vectors', 200, rows => {
        for (const v of rows) {
            const i = indexOf.get(v.memoryId);
            if (i !== undefined && v.vector) vectors[i] = normalize(new Float32Array(ensureFloat32(v.vector)));
        }
    });
    const usable = nodes.map((_, i) => i).filter(i => vectors[i] && !nodes[i].archived && adj.start[i + 1] > adj.start[i]);
    const step = Math.max(1, usable.length / TRIAL_RECALLS);
    const seedSets: { node: number; score: number }[][] = [];
    for (let k = 0; Math.floor(k) < usable.length; k += step) {
        const seeds = seedsByVector(usable[Math.floor(k)], vectors, nodes);
        if (seeds.length) seedSets.push(seeds);
        if (seedSets.length % 10 === 0) { onProgress?.(`试着回想 ${seedSets.length} 次…`); await new Promise(r => setTimeout(r, 0)); }
    }
    const chars = await DB.getAllCharacters();
    const style = new Map(chars.map(c => [c.id, ((c as any).personalityStyle || 'emotional') as PersonalityStyle]));
    const names = new Map(chars.map(c => [c.id, c.name]));
    const any = [...pruned.values()][0];
    const chosen = pruned.get(CLEAN_CAP)!;
    return {
        nodes, charName: id => names.get(id) ?? '',
        linkCount: table.count + table.skipped, dangling: table.skipped,
        emotionalTotal: any.emotionalTotal, strengthened: any.strengthened, unknown: any.unknown,
        results: compareRecall(nodes, seedSets, n => style.get(nodes[n].charId) ?? 'emotional', table, adj, pruned),
        cleanup: { table, indexOf, keep: chosen.keep, doomed: chosen.emotionalTotal - chosen.emotionalKept },
    };
}

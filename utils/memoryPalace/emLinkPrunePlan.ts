/**
 * 清理情绪线：先算给她看（EM 独有，只读）。
 *
 * 规则（阿萌 2026-12-01 定）：每条记忆留最强的 K 条情绪线，有一头选中就留；被加强过的、
 * 算不出原来强度的全留；时间线、因果、人物、隐喻一条不动。
 *
 * 近百万条连线不能全变成对象放内存，读一页就压进定长数组。
 */
import type { LinkType, PersonalityStyle } from './types';
import { PERSONALITY_WEIGHTS } from './types';
import { compareEmotional, type EmotionalCandidate } from './emEmotionalLinks';

export const LINK_TYPES: LinkType[] = ['temporal', 'emotional', 'causal', 'person', 'metaphor'];
const EMOTIONAL = LINK_TYPES.indexOf('emotional');
/** 加强一次是 0.05；比算出来的高这么多就当加强过。 */
const STRENGTHENED_BY = 0.04;
const SEEDS = 15;
const EXPAND = 3;
const DECAY = 0.3;

export interface PlanNode {
    id: string;
    charId: string;
    createdAt: number;
    archived: boolean;
    content: string;
}

/** 32 位 FNV-1a。真删时用来认「是不是试算时那一条」，还要两头、种类、强度都对上。 */
export function idHash(id: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
}

/** 按主键顺序存的全部连线。两头都认得的才收。一条 17 字节。 */
export class LinkTable {
    count = 0;
    /** 有一头的记忆不在了、没收进来的。 */
    skipped = 0;
    source = new Uint32Array(1024);
    target = new Uint32Array(1024);
    strength = new Float32Array(1024);
    type = new Uint8Array(1024);
    /** id 的指纹（idHash），试算用不着，真删时认人用。 */
    hash = new Uint32Array(1024);

    push(source: number, target: number, strength: number, type: number, hash = 0) {
        if (this.count === this.source.length) {
            const n = this.count * 2;
            const grow = <T extends Uint32Array | Float32Array | Uint8Array>(old: T): T => {
                const next = new (old.constructor as any)(n) as T;
                next.set(old as any);
                return next;
            };
            this.source = grow(this.source); this.target = grow(this.target);
            this.strength = grow(this.strength); this.type = grow(this.type); this.hash = grow(this.hash);
        }
        const i = this.count++;
        this.source[i] = source; this.target[i] = target; this.strength[i] = strength; this.type[i] = type; this.hash[i] = hash;
    }
}

/** 每条记忆挨着哪些连线：先当起点的、再当终点的，都按主键顺序——跟 getByNodeId 读出来的顺序一样。 */
export function buildAdjacency(nodeCount: number, t: LinkTable): { start: Uint32Array; links: Uint32Array } {
    const out = new Uint32Array(nodeCount), all = new Uint32Array(nodeCount);
    for (let i = 0; i < t.count; i++) { out[t.source[i]]++; all[t.source[i]]++; all[t.target[i]]++; }
    const start = new Uint32Array(nodeCount + 1);
    for (let n = 0; n < nodeCount; n++) start[n + 1] = start[n] + all[n];
    const links = new Uint32Array(start[nodeCount]);
    const so = start.slice(0, nodeCount), ta = start.slice(0, nodeCount);
    for (let n = 0; n < nodeCount; n++) ta[n] += out[n];
    for (let i = 0; i < t.count; i++) { links[so[t.source[i]]++] = i; links[ta[t.target[i]]++] = i; }
    return { start, links };
}

export interface PruneResult {
    /** 1 = 留 */
    keep: Uint8Array;
    emotionalTotal: number;
    emotionalKept: number;
    strengthened: number;
    /** 按现在的心情算不出这条线的原强度（心情改过），一律留。 */
    unknown: number;
}

const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** 一次排好，几档上限一起出。baseStrength：按两头现在的心情算出来的强度，0 = 算不出。 */
export async function planPrune(
    nodes: readonly PlanNode[], t: LinkTable, adj: ReturnType<typeof buildAdjacency>,
    baseStrength: (a: number, b: number) => number, caps: readonly number[],
    onProgress?: (done: number, total: number) => void,
): Promise<Map<number, PruneResult>> {
    const always = new Uint8Array(t.count);
    let emotionalTotal = 0, strengthened = 0, unknown = 0;
    for (let i = 0; i < t.count; i++) {
        if (t.type[i] !== EMOTIONAL) { always[i] = 1; continue; }
        emotionalTotal++;
        const base = baseStrength(t.source[i], t.target[i]);
        if (base <= 0) { always[i] = 1; unknown++; }
        else if (t.strength[i] - base >= STRENGTHENED_BY) { always[i] = 1; strengthened++; }
        if (i % 50000 === 49999) await tick();
    }
    const keeps = new Map(caps.map(c => [c, always.slice()]));
    const maxCap = Math.max(...caps);
    for (let n = 0; n < nodes.length; n++) {
        const list: (EmotionalCandidate & { link: number })[] = [];
        for (let p = adj.start[n]; p < adj.start[n + 1]; p++) {
            const i = adj.links[p];
            if (t.type[i] !== EMOTIONAL) continue;
            const peer = t.source[i] === n ? t.target[i] : t.source[i];
            list.push({ link: i, strength: t.strength[i], gapMs: Math.abs(nodes[n].createdAt - nodes[peer].createdAt), archived: nodes[peer].archived });
        }
        list.sort(compareEmotional);
        for (let rank = 0; rank < Math.min(maxCap, list.length); rank++) {
            for (const [cap, keep] of keeps) if (rank < cap) keep[list[rank].link] = 1;
        }
        if (n % 200 === 199) { onProgress?.(n + 1, nodes.length); await tick(); }
    }
    const results = new Map<number, PruneResult>();
    for (const [cap, keep] of keeps) {
        let emotionalKept = 0;
        for (let i = 0; i < t.count; i++) if (t.type[i] === EMOTIONAL && keep[i]) emotionalKept++;
        results.set(cap, { keep, emotionalTotal, emotionalKept, strengthened, unknown });
    }
    return results;
}

/** 跟 spreadActivation 同一套算法：按分数往下翻（最多 30 条），跳过归档的，凑够 3 条。 */
export function expandRecall(
    seeds: readonly { node: number; score: number }[], t: LinkTable, adj: ReturnType<typeof buildAdjacency>,
    style: PersonalityStyle, keep: Uint8Array | null, nodes: readonly PlanNode[],
): { node: number; score: number }[] {
    const weights = PERSONALITY_WEIGHTS[style] ?? PERSONALITY_WEIGHTS.emotional;
    const seedSet = new Set(seeds.map(s => s.node));
    const activated = new Map<number, number>();
    for (const seed of seeds) {
        for (let p = adj.start[seed.node]; p < adj.start[seed.node + 1]; p++) {
            const i = adj.links[p];
            if (keep && !keep[i]) continue;
            const peer = t.source[i] === seed.node ? t.target[i] : t.source[i];
            if (seedSet.has(peer)) continue;
            const score = seed.score * t.strength[i] * (weights[LINK_TYPES[t.type[i]]] || 0.2) * DECAY;
            if (score > (activated.get(peer) ?? 0)) activated.set(peer, score);
        }
    }
    return [...activated].sort((a, b) => b[1] - a[1]).slice(0, EXPAND * 10)
        .filter(([node]) => !nodes[node].archived).slice(0, EXPAND).map(([node, score]) => ({ node, score }));
}

export interface TrialExample { seed: number; before: number[]; after: number[] }
export interface TrialResult {
    cap: number;
    emotionalKept: number;
    /** 试的轮数；真补进来的总强度不比清前差的轮数；人选也完全一样的轮数。 */
    tried: number;
    notWorse: number;
    sameMemories: number;
    /** 强度差的那些轮里，最差的一轮掉了多少（0–1）。 */
    worstDrop: number;
    examples: TrialExample[];
}

/** 挑几条记忆当「她说到的事」，用向量找出最像的 15 条，再比较清前清后补什么。 */
export function compareRecall(
    nodes: readonly PlanNode[], seedSets: readonly { node: number; score: number }[][], styleOf: (node: number) => PersonalityStyle,
    t: LinkTable, adj: ReturnType<typeof buildAdjacency>, pruned: Map<number, PruneResult>, exampleCount = 12,
): TrialResult[] {
    const before = seedSets.map(s => expandRecall(s, t, adj, styleOf(s[0].node), null, nodes));
    return [...pruned].map(([cap, plan]) => {
        const r: TrialResult = { cap, emotionalKept: plan.emotionalKept, tried: seedSets.length, notWorse: 0, sameMemories: 0, worstDrop: 0, examples: [] };
        const changed: TrialExample[] = [];
        seedSets.forEach((seeds, k) => {
            const a = before[k], b = expandRecall(seeds, t, adj, styleOf(seeds[0].node), plan.keep, nodes);
            const sum = (l: typeof a) => l.reduce((n, x) => n + x.score, 0);
            const sameMem = a.length === b.length && a.every(x => b.some(y => y.node === x.node));
            if (sum(b) >= sum(a) - 1e-6) r.notWorse++;
            else r.worstDrop = Math.max(r.worstDrop, 1 - sum(b) / sum(a));
            if (sameMem) r.sameMemories++;
            else changed.push({ seed: seeds[0].node, before: a.map(x => x.node), after: b.map(x => x.node) });
        });
        const step = Math.max(1, Math.floor(changed.length / exampleCount));
        r.examples = changed.filter((_, i) => i % step === 0).slice(0, exampleCount);
        return r;
    });
}

/** 每条线索：自己 + 最像的 14 条（同一个角色、没归档、维度一样）。分数就用相似度。 */
export function seedsByVector(
    self: number, vectors: readonly (Float32Array | null)[], nodes: readonly PlanNode[],
): { node: number; score: number }[] {
    const v = vectors[self];
    if (!v) return [];
    const scored: { node: number; score: number }[] = [];
    for (let i = 0; i < nodes.length; i++) {
        const w = vectors[i];
        if (i === self || !w || w.length !== v.length || nodes[i].archived || nodes[i].charId !== nodes[self].charId) continue;
        let dot = 0;
        for (let d = 0; d < v.length; d++) dot += v[d] * w[d];
        scored.push({ node: i, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    return [{ node: self, score: 1 }, ...scored.slice(0, SEEDS - 1).filter(s => s.score > 0)];
}

export function normalize(v: Float32Array): Float32Array {
    let n = 0;
    for (const x of v) n += x * x;
    const len = Math.sqrt(n);
    return len > 0 ? v.map(x => x / len) : v;
}

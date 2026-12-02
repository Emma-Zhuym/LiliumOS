import { beforeEach, describe, expect, it } from 'vitest';
import { openDB } from '../db';
import { buildLinks } from './links';
import { spreadActivation } from './activation';
import { DAY_MS, EMOTIONAL_LINK_CAP, topEmotional } from './emEmotionalLinks';
import { LINK_TYPES, LinkTable, buildAdjacency, compareRecall, expandRecall, planPrune, seedsByVector, normalize, type PlanNode } from './emLinkPrunePlan';
import { runPruneTrial } from './emLinkPruneRun';
import { PlanMatcher, deleteDoomed, exportDoomed, idHash, importLinks } from './emLinkPruneApply';

const put = async (store: string, rows: any[]) => {
    const db = await openDB();
    await new Promise<void>((r, j) => { const tx = db.transaction(store, 'readwrite'); for (const x of rows) tx.objectStore(store).put(x); tx.oncomplete = () => r(); tx.onerror = () => j(tx.error); });
};
const all = async (store: string) => {
    const db = await openDB();
    return new Promise<any[]>(r => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
};
beforeEach(async () => {
    const db = await openDB();
    for (const s of ['memory_nodes', 'memory_links', 'memory_vectors', 'characters']) await new Promise<void>(r => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => r(); });
});
const node = (id: string, i: number, extra: any = {}) => ({
    id, charId: 'c', content: `记忆${id}`, room: 'living_room', tags: [], importance: 5, mood: 'happy', embedded: true,
    createdAt: 1.7e12 + i * 2 * DAY_MS, lastAccessedAt: 0, accessCount: 0, ...extra,
}) as any;
const E = LINK_TYPES.indexOf('emotional'), T = LINK_TYPES.indexOf('temporal');
const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };

describe('新记忆的情绪线有上限', () => {
    it('一条新记忆最多连 20 条情绪线，时间线照旧', async () => {
        const old = Array.from({ length: 100 }, (_, i) => node(`o${i}`, i));
        const fresh = node('n', 100);
        const same = node('same', 100, { createdAt: fresh.createdAt - 1000 });
        const links = await buildLinks([fresh], [...old, same]);
        expect(links.filter(l => l.type === 'emotional')).toHaveLength(EMOTIONAL_LINK_CAP);
        expect(links.filter(l => l.type === 'temporal')).toHaveLength(1);
        // 并列时挑隔了一天以上、最近的
        const ids = links.filter(l => l.type === 'emotional').map(l => l.targetId);
        expect(ids).toEqual(Array.from({ length: 20 }, (_, i) => `o${99 - i}`));
    });
    it('同一批互相连不会连两遍，归档的排后面', async () => {
        const batch = [node('a', 1), node('b', 2)];
        const links = (await buildLinks(batch, [])).filter(l => l.type === 'emotional');
        expect(links).toHaveLength(1);
        expect(topEmotional([{ strength: 0.55, gapMs: 9e9, archived: true }, { strength: 0.3, gapMs: 9e9, archived: false }], 1)[0].strength).toBe(0.3);
    });
});

describe('试算', () => {
    const nodesOf = (n: number): PlanNode[] => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, charId: 'c', createdAt: i * DAY_MS * 2, archived: false, content: '' }));
    const randomGraph = (n: number, seed: number) => {
        const rnd = seeded(seed);
        const t = new LinkTable();
        for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
            if (rnd() < 0.6) t.push(a, b, Math.fround(rnd() < 0.5 ? 0.55 : 0.25 + rnd() * 0.3), E);
            if (rnd() < 0.05) t.push(a, b, Math.fround(0.3), T);
        }
        return t;
    };

    it('留 20 条时，15 条以内的回想补进来的强度跟清前一个不差', async () => {
        for (const seed of [1, 2, 3]) {
            const nodes = nodesOf(200), t = randomGraph(200, seed), adj = buildAdjacency(200, t);
            const plan = await planPrune(nodes, t, adj, (_a, _b) => 0.55, [20]);
            const rnd = seeded(seed + 9);
            const sets = Array.from({ length: 200 }, () => {
                const base = Math.floor(rnd() * 185);
                return Array.from({ length: 15 }, (_, k) => ({ node: base + k, score: 1 - k * 0.04 }));
            });
            const [r] = compareRecall(nodes, sets, () => 'emotional', t, adj, plan);
            expect(r.notWorse).toBe(r.tried);
            expect(plan.get(20)!.emotionalKept).toBeLessThan(plan.get(20)!.emotionalTotal / 2);
        }
    });

    it('有归档的记忆时，留 20 条也不比现在差', async () => {
        for (const seed of [4, 5, 6]) {
            const nodes = nodesOf(240); nodes.forEach((n, i) => { n.archived = i % 3 === 0; });
            const t = randomGraph(240, seed), adj = buildAdjacency(240, t);
            const plan = await planPrune(nodes, t, adj, () => 0.55, [20]);
            const live = nodes.map((_, i) => i).filter(i => !nodes[i].archived);
            const sets = Array.from({ length: 120 }, (_, b) => Array.from({ length: 15 }, (_, k) => ({ node: live[b + k], score: 1 - k * 0.04 })));
            const [r] = compareRecall(nodes, sets, () => 'emotional', t, adj, plan);
            expect(r.notWorse).toBe(r.tried);
        }
    });

    it('加强过的、算不准的、别的种类全留', async () => {
        const nodes = nodesOf(60), t = new LinkTable();
        for (let i = 1; i < 60; i++) t.push(0, i, Math.fround(0.55), E);
        t.push(0, 1, Math.fround(0.25), T);
        t.push(58, 59, Math.fround(0.6), E);
        const adj = buildAdjacency(60, t);
        const plan = (await planPrune(nodes, t, adj, (a, b) => (b === 30 ? 0 : a === 58 ? 0.55 : 0.55), [8])).get(8)!;
        expect(plan.strengthened).toBe(1);
        expect(plan.unknown).toBe(1);
        expect(plan.keep[59]).toBe(1);
        expect(plan.keep[29]).toBe(1);
        // 另一头只有这一条线的，算它的最强那条，也留
        expect(plan.emotionalKept).toBe(60);
    });

    it('两头都不缺线时才真的清，有一头选中就留', async () => {
        const nodes = nodesOf(100), t = new LinkTable();
        for (let a = 0; a < 100; a++) for (let b = a + 1; b < 100; b++) t.push(a, b, Math.fround(0.55), E);
        const adj = buildAdjacency(100, t);
        const plan = await planPrune(nodes, t, adj, () => 0.55, [8, 20]);
        expect(plan.get(8)!.emotionalKept).toBeLessThan(800);
        expect(plan.get(20)!.emotionalKept).toBeLessThan(2000);
        for (let n = 0; n < 100; n++) {
            let kept = 0;
            for (let p = adj.start[n]; p < adj.start[n + 1]; p++) kept += plan.get(20)!.keep[adj.links[p]];
            expect(kept).toBeGreaterThanOrEqual(20);
        }
    });

    it('补 3 条的算法跟真的 spreadActivation 结果一样', async () => {
        const ids = Array.from({ length: 30 }, (_, i) => `n${String(i).padStart(2, '0')}`);
        const real = ids.map((id, i) => node(id, i, { archived: i % 4 === 0 }));
        await put('memory_nodes', real);
        const rnd = seeded(5), rows: any[] = [];
        for (let k = 0; k < 200; k++) {
            const a = Math.floor(rnd() * 30), b = Math.floor(rnd() * 30);
            if (a !== b) rows.push({ id: `l${String(k).padStart(4, '0')}`, sourceId: ids[a], targetId: ids[b], type: LINK_TYPES[Math.floor(rnd() * 5)], strength: Math.fround(0.2 + Math.round(rnd() * 4) * 0.1) });
        }
        await put('memory_links', rows);
        const t = new LinkTable();
        for (const l of rows) t.push(ids.indexOf(l.sourceId), ids.indexOf(l.targetId), l.strength, LINK_TYPES.indexOf(l.type));
        const adj = buildAdjacency(30, t);
        for (const style of ['emotional', 'narrative', 'analytical'] as const) {
            const seeds = [3, 9, 17].map((n, i) => ({ node: n, score: 1 - i * 0.1 }));
            const got = await spreadActivation(seeds.map(s => ({ node: real[s.node], finalScore: s.score }) as any), 'c', style);
            expect(expandRecall(seeds, t, adj, style, null, real).map(x => ids[x.node])).toEqual(got.slice(3).map(x => x.node.id));
        }
    });

    it('线索：自己加最像的 14 条，不串角色、不带归档', () => {
        const nodes = nodesOf(20); nodes[1].archived = true; nodes[2].charId = 'x';
        const vecs = nodes.map((_, i) => normalize(new Float32Array([1, i * 0.01])));
        const s = seedsByVector(0, vecs, nodes);
        expect(s).toHaveLength(15);
        expect(s[0]).toEqual({ node: 0, score: 1 });
        expect(s.map(x => x.node)).not.toContain(1);
        expect(s.map(x => x.node)).not.toContain(2);
    });

    it('从库里跑一遍：一条都没改', async () => {
        const real = Array.from({ length: 40 }, (_, i) => node(`n${String(i).padStart(2, '0')}`, i));
        await put('memory_nodes', real);
        await put('memory_vectors', real.map((n, i) => ({ memoryId: n.id, charId: 'c', dimensions: 2, vector: new Uint8Array(new Float32Array([1, i * 0.1]).buffer) })));
        const rows: any[] = [];
        for (let a = 0; a < 40; a++) for (let b = a + 1; b < 40; b++) rows.push({ id: `l${a}_${b}`, sourceId: real[a].id, targetId: real[b].id, type: 'emotional', strength: 0.55 });
        rows.push({ id: 'zz', sourceId: 'gone', targetId: real[0].id, type: 'temporal', strength: 0.3 });
        await put('memory_links', rows);
        const r = await runPruneTrial();
        expect(r).toMatchObject({ linkCount: 781, dangling: 1, emotionalTotal: 780, unknown: 0, strengthened: 0 });
        expect(r.results.map(x => x.cap)).toEqual([8, 12, 20]);
        expect(r.results[2].notWorse).toBe(r.results[2].tried);
        expect(r.results[2].tried).toBeGreaterThan(30);
        expect(await all('memory_links')).toHaveLength(781);
    });
});

describe('真清理', () => {
    const setup = async () => {
        const real = Array.from({ length: 40 }, (_, i) => node(`n${String(i).padStart(2, '0')}`, i));
        await put('memory_nodes', real);
        await put('memory_vectors', real.map((n, i) => ({ memoryId: n.id, charId: 'c', dimensions: 2, vector: new Uint8Array(new Float32Array([1, i * 0.1]).buffer) })));
        const rows: any[] = [];
        for (let a = 0; a < 40; a++) for (let b = a + 1; b < 40; b++) rows.push({ id: `l${String(a).padStart(2, '0')}_${String(b).padStart(2, '0')}`, sourceId: real[a].id, targetId: real[b].id, type: 'emotional', strength: 0.55 });
        rows.push({ id: 't1', sourceId: real[0].id, targetId: real[1].id, type: 'temporal', strength: 0.3 });
        await put('memory_links', rows);
        return { real, rows };
    };

    it('先存文件再删；删的正好是文件里的；导回来跟原来一样', async () => {
        const { rows } = await setup();
        const { cleanup } = await runPruneTrial();
        expect(cleanup.doomed).toBeGreaterThan(0);
        const file = await exportDoomed(cleanup);
        expect(file.count).toBe(cleanup.doomed);
        expect(file.fileName).toMatch(/\.jsonl\.gz$/);
        expect(await all('memory_links')).toHaveLength(rows.length);

        const r = await deleteDoomed(cleanup, file.hashes);
        expect(r).toEqual({ deleted: cleanup.doomed, unmatched: 0 });
        const left = await all('memory_links');
        expect(left).toHaveLength(rows.length - cleanup.doomed);
        expect(left.some(l => l.type === 'temporal')).toBe(true);
        // 每条记忆至少还有 20 条情绪线
        for (let n = 0; n < 40; n++) {
            const id = `n${String(n).padStart(2, '0')}`;
            expect(left.filter(l => l.type === 'emotional' && (l.sourceId === id || l.targetId === id)).length).toBeGreaterThanOrEqual(20);
        }
        // 再算一遍：没有要删的了
        expect((await runPruneTrial()).cleanup.doomed).toBe(0);

        const back = await importLinks(file.blob);
        expect(back).toEqual({ added: cleanup.doomed, existed: 0, skipped: 0 });
        const restored = await all('memory_links');
        expect(restored.sort((a, b) => a.id.localeCompare(b.id))).toEqual([...rows].sort((a, b) => a.id.localeCompare(b.id)));
        // 再导一次：已有的不覆盖、不重复
        expect(await importLinks(file.blob)).toEqual({ added: 0, existed: cleanup.doomed, skipped: 0 });
    });

    it('试算后变了的不删：被加强的、没存进文件的、新长出来的', async () => {
        const { rows } = await setup();
        const { cleanup } = await runPruneTrial();
        const file = await exportDoomed(cleanup);
        const db = await openDB();
        const doomedRows: any[] = [];
        // 找两条计划要删的：一条加强，一条从文件指纹里拿掉
        const m = new PlanMatcher(cleanup);
        for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id))) if (m.doomed(r)) doomedRows.push(r);
        const strengthened = { ...doomedRows[0], strength: 0.6 };
        await put('memory_links', [strengthened, { id: 'l00_00x', sourceId: 'n00', targetId: 'n39', type: 'emotional', strength: 0.55 }]);
        const hashes = file.hashes.filter(h => h !== idHash(doomedRows[1].id));
        const r = await deleteDoomed(cleanup, hashes);
        expect(r.deleted).toBe(cleanup.doomed - 2);
        const left = new Set((await all('memory_links')).map(l => l.id));
        expect(left.has(doomedRows[0].id)).toBe(true);
        expect(left.has(doomedRows[1].id)).toBe(true);
        expect(left.has('l00_00x')).toBe(true);
        void db;
    });

    it('别的文件导不进来', async () => {
        await expect(importLinks(new Blob(['{"kind":"x"}\n']))).rejects.toThrow('不是清理情绪线');
    });
});

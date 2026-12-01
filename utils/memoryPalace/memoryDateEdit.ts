/**
 * 改记忆的日期：单条、多选都走这里（EM 独有，思路参考上游 147b817d）。
 *
 * 年 / 月 / 日三个框，留空 = 每条保留自己原来的；时分秒不动，同一天里的先后顺序不变。
 * 一批里只要有一条会变成不存在的日子（2 月 30 日），整批都不写。
 */
import type { MemoryNode, RemoteVectorConfig } from './types';
import { MemoryNodeDB, MemoryVectorDB } from './db';
import { upsertVector } from './supabaseVector';

export interface DateDraft { year: string; month: string; day: string }
export const EMPTY_DATE_DRAFT: DateDraft = { year: '', month: '', day: '' };

export const hasDateInput = (d: DateDraft): boolean => !!(d.year.trim() || d.month.trim() || d.day.trim());

const part = (raw: string, min: number, max: number, name: string): number | null => {
    const text = raw.trim();
    if (!text) return null;
    const n = Number(text);
    if (!/^\d+$/.test(text) || n < min || n > max) throw new Error(`${name}要填 ${min}–${max} 之间的数字`);
    return n;
};

export function applyDateDraft(timestamp: number, draft: DateDraft): number {
    const year = part(draft.year, 1900, 2999, '年');
    const month = part(draft.month, 1, 12, '月');
    const day = part(draft.day, 1, 31, '日');
    const old = new Date(timestamp);
    const y = year ?? old.getFullYear();
    const m = month ?? old.getMonth() + 1;
    const d = day ?? old.getDate();
    const next = new Date(old);
    next.setFullYear(y, m - 1, d);
    if (next.getFullYear() !== y || next.getMonth() !== m - 1 || next.getDate() !== d) {
        throw new Error(`没有 ${y} 年 ${m} 月 ${d} 日这一天`);
    }
    return next.getTime();
}

/** 没被想起过的记忆，「最后访问」就是它的创建时间，一起跟着改。 */
export function withDate(node: MemoryNode, draft: DateDraft): MemoryNode {
    const createdAt = applyDateDraft(node.createdAt, draft);
    const untouched = !node.accessCount || node.lastAccessedAt === node.createdAt;
    return { ...node, createdAt, lastAccessedAt: untouched ? createdAt : node.lastAccessedAt };
}

export async function updateMemoryDates(ids: Iterable<string>, draft: DateDraft, remote?: RemoteVectorConfig): Promise<MemoryNode[]> {
    if (!hasDateInput(draft)) throw new Error('年、月、日至少填一个');
    const nodes = (await Promise.all([...new Set(ids)].map(id => MemoryNodeDB.getById(id)))).filter((n): n is MemoryNode => !!n);
    const updated = nodes.map(node => withDate(node, draft)); // 先全算完，有一条不对就整批不写
    if (updated.length) await MemoryNodeDB.saveMany(updated);
    if (remote?.enabled && remote.initialized) {
        for (const node of updated) {
            const vec = await MemoryVectorDB.getByMemoryId(node.id);
            if (vec) void upsertVector(remote, node.id, node.charId, vec.vector, node, vec.dimensions, vec.model).catch(() => {});
        }
    }
    return updated;
}

/** 输入框里的灰字：选中的几条这一项都一样就写出来，不一样写「不变」。 */
export function datePlaceholders(nodes: MemoryNode[]): DateDraft {
    const same = (get: (d: Date) => number) => {
        const values = new Set(nodes.map(n => get(new Date(n.createdAt))));
        return values.size === 1 ? String([...values][0]) : '不变';
    };
    return { year: same(d => d.getFullYear()), month: same(d => d.getMonth() + 1), day: same(d => d.getDate()) };
}

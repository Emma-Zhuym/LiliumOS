import { describe, expect, it } from 'vitest';
import { MemoryNodeDB } from './db';
import { applyDateDraft, datePlaceholders, updateMemoryDates } from './memoryDateEdit';
import type { MemoryNode } from './types';

const ts = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 30).getTime();
const node = (id: string, createdAt: number): MemoryNode => ({
    id, charId: 'date_c', content: id, room: 'study', tags: [], importance: 5, mood: 'neutral',
    embedded: true, createdAt, lastAccessedAt: createdAt, accessCount: 0,
});

describe('改记忆日期', () => {
    it('只换填了的，时分不动', () => {
        expect(applyDateDraft(ts(2025, 3, 8, 22), { year: '2024', month: '', day: '' })).toBe(ts(2024, 3, 8, 22));
        expect(applyDateDraft(ts(2025, 3, 8), { year: '', month: '12', day: '1' })).toBe(ts(2025, 12, 1));
    });

    it('不存在的日子、乱填都拒绝', () => {
        expect(() => applyDateDraft(ts(2025, 1, 30), { year: '', month: '2', day: '' })).toThrow('没有 2025 年 2 月 30 日');
        expect(() => applyDateDraft(ts(2025, 1, 30), { year: '', month: '13', day: '' })).toThrow('月');
    });

    it('一批里有一条不行就整批不写；行的话全写', async () => {
        await MemoryNodeDB.saveMany([node('a', ts(2025, 1, 5)), node('b', ts(2025, 1, 30))]);
        await expect(updateMemoryDates(['a', 'b'], { year: '', month: '2', day: '' })).rejects.toThrow();
        expect((await MemoryNodeDB.getById('a'))!.createdAt).toBe(ts(2025, 1, 5));
        await updateMemoryDates(['a', 'b'], { year: '2023', month: '', day: '' });
        const b = (await MemoryNodeDB.getById('b'))!;
        expect([b.createdAt, b.lastAccessedAt]).toEqual([ts(2023, 1, 30), ts(2023, 1, 30)]);
    });

    it('占位提示', () => {
        expect(datePlaceholders([node('a', ts(2025, 1, 5)), node('b', ts(2025, 2, 5))])).toEqual({ year: '2025', month: '不变', day: '5' });
    });
});

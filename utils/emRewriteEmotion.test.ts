import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import { buildRewritePrompt, parseRewrite, rewritableSelection } from './emRewriteBubbles';
import { buildBuffInjection, editBuff, saveInnerState } from './emEmotionEdit';
import { getLastInnerState } from './emotionApply';

const msg = (id: number, role: 'user' | 'assistant', content = `话${id}`, extra = {}) => ({ id, charId: 'c', role, type: 'text', content, timestamp: id, ...extra } as Message);

describe('重写选中的几句', () => {
    const rows = [msg(1, 'user'), msg(2, 'assistant'), msg(3, 'user'), msg(4, 'assistant'), msg(5, 'assistant'), msg(6, 'assistant', '出戏', { metadata: { ooc: true } })];
    it('只认最近一轮里 TA 说的文字', () => {
        expect(rewritableSelection(rows, new Set([5, 4])).map(m => m.id)).toEqual([4, 5]);
        for (const bad of [[2], [2, 4], [3], [6], []]) expect(rewritableSelection(rows, new Set(bad))).toEqual([]);
    });
    it('提示词标出哪句重写、带上她的要求', () => {
        const prompt = buildRewritePrompt([rows[3], rows[4]], [rows[4]], '别反问');
        expect(prompt).toContain('（保留）话4');
        expect(prompt).toContain('【第 1 句，要重写】话5');
        expect(prompt).toContain('别反问');
    });
    it('句数不对、空句都拒绝，指令剥掉', () => {
        expect(parseRewrite('```json\n{"bubbles":["好[[SEND_PHOTO: x]]","嗯"]}\n```', 2)).toEqual(['好', '嗯']);
        expect(() => parseRewrite('{"bubbles":["一"]}', 2)).toThrow();
        expect(() => parseRewrite('{"bubbles":["一","[[X]]"]}', 2)).toThrow('空的');
        expect(() => parseRewrite('随便说说', 1)).toThrow();
    });
});

describe('改情绪', () => {
    afterEach(() => vi.unstubAllGlobals());
    const buffs = [{ id: 'a', name: 'a', label: '委屈', intensity: 2 as const, description: '没等到回复' }, { id: 'b', name: 'b', label: '想念', intensity: 1 as const }];
    it('改一条、删一条，底色跟着剩下的重写', () => {
        const edited = editBuff({ activeBuffs: buffs }, 'a', { label: '有点累', intensity: 3, description: '' });
        expect(edited.activeBuffs![0]).toMatchObject({ label: '有点累', intensity: 3, name: 'a' });
        expect(edited.buffInjection).toContain('有点累 强度 ●●●');
        expect(edited.buffInjection).not.toContain('委屈');
        expect(editBuff({ activeBuffs: [buffs[0]] }, 'a', null)).toEqual({ activeBuffs: [], buffInjection: '' });
        expect(editBuff({ activeBuffs: buffs }, 'a', { label: '  ' }).activeBuffs![0].label).toBe('委屈');
        expect(buildBuffInjection([])).toBe('');
    });
    it('心声存缓存，清空就删', () => {
        const mem = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
        saveInnerState('c', ' 想她 ');
        expect(getLastInnerState('c')).toBe('想她');
        saveInnerState('c', '');
        expect(getLastInnerState('c')).toBe('');
    });
});

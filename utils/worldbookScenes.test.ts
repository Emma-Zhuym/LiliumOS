import { describe, expect, it } from 'vitest';
import { isWorldbookEntryActive, resolveWorldbookEntries, toMountedWorldbook } from './worldbook';
import { groupDisabledFor, normalizeScenes, scenesLabel, toggleScene, WORLDBOOK_SCENES } from './worldbookScenes';
import { ContextBuilder } from './context';

const book = (extra = {}) => ({ id: 'a', title: 't', content: '正文甲', category: '组', createdAt: 1, updatedAt: 1, ...extra });

describe('世界书按场景启用', () => {
    it('没写场景 = 全部；写了只在那几类', () => {
        expect(isWorldbookEntryActive(book(), [], 'meet')).toBe(true);
        expect(isWorldbookEntryActive(book({ scenes: ['meet'] }), [], 'meet')).toBe(true);
        expect(isWorldbookEntryActive(book({ scenes: ['meet'] }), [], 'chat')).toBe(false);
        expect(isWorldbookEntryActive(book({ scenes: [] }), [], 'chat')).toBe(false);
        expect(isWorldbookEntryActive(book({ scenes: ['meet'] }), [])).toBe(true); // 剧情剧场自己挑书，不筛
    });

    it('整组关掉盖过条目自己的开关，重开后条目原样', () => {
        expect(isWorldbookEntryActive(book({ groupDisabled: true }))).toBe(false);
        expect(isWorldbookEntryActive(book({ groupDisabled: undefined, disable: true }))).toBe(false);
    });

    it('挂到角色身上带着这两个字段', () => {
        expect(toMountedWorldbook(book({ groupDisabled: true, scenes: ['meet'] }))).toMatchObject({ groupDisabled: true, scenes: ['meet'] });
    });

    it('buildCoreContext 没声明场景算「其他」', () => {
        const char = { id: 'c', name: '他', mountedWorldbooks: [book({ scenes: ['meet'] })] } as any;
        const user = { name: '她', bio: '' } as any;
        expect(ContextBuilder.buildCoreContext(char, user)).not.toContain('正文甲');
        expect(ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, { worldbookScene: 'meet' })).toContain('正文甲');
        expect(resolveWorldbookEntries(char.mountedWorldbooks, [], '', '', 'call')).toEqual([]);
    });

    it('勾选、显示、组继承', () => {
        const all = WORLDBOOK_SCENES.map(s => s.id);
        expect(normalizeScenes(all)).toBeUndefined();
        expect(toggleScene(undefined, 'chat')).toEqual(all.filter(s => s !== 'chat'));
        expect(toggleScene(all.filter(s => s !== 'chat'), 'chat')).toBeUndefined();
        expect(scenesLabel(['meet', 'chat'])).toBe('私聊、见面');
        expect(groupDisabledFor('组', [book({ groupDisabled: true })])).toBe(true);
        expect(groupDisabledFor('组', [book({ groupDisabled: true }), book()])).toBeUndefined();
        expect(groupDisabledFor('新组', [])).toBeUndefined();
    });
});

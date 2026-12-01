/**
 * 世界书：整组开关 + 只在某些场景生效（EM 独有，思路参考上游 8432381d / 41f214db，按我们的 App 简化成六类）。
 *
 * - `groupDisabled` 是整组关掉，跟条目自己的 `disable` 分开存，重开整组时本来就关着的条目还是关着。
 * - `scenes` 没写 = 全部场景；写了就只在这几类里用。没声明场景的生成入口一律算 `apps`。
 */
export const WORLDBOOK_SCENES = [
    { id: 'chat', label: '私聊', hint: '聊天、烛下、主动消息' },
    { id: 'meet', label: '见面', hint: '见面、番外' },
    { id: 'call', label: '电话', hint: '' },
    { id: 'group', label: '群聊', hint: '' },
    { id: 'tietie', label: '贴贴', hint: '贴贴事后记录' },
    { id: 'apps', label: '其他', hint: '日程、查手机、日记、记忆整理等' },
] as const;

export type WorldbookScene = typeof WORLDBOOK_SCENES[number]['id'];

const ALL = WORLDBOOK_SCENES.map(s => s.id) as WorldbookScene[];

/** 全选存成 undefined，以后加新场景也跟着生效。 */
export function normalizeScenes(scenes: readonly WorldbookScene[] | undefined): WorldbookScene[] | undefined {
    if (!scenes) return undefined;
    const kept = ALL.filter(id => scenes.includes(id));
    return kept.length === ALL.length ? undefined : kept;
}

export function toggleScene(scenes: readonly WorldbookScene[] | undefined, id: WorldbookScene): WorldbookScene[] | undefined {
    const current = scenes ?? ALL;
    return normalizeScenes(current.includes(id) ? current.filter(s => s !== id) : [...current, id]);
}

export function scenesLabel(scenes: readonly WorldbookScene[] | undefined): string {
    if (!scenes) return '全部场景';
    if (scenes.length === 0) return '哪里都不用';
    return WORLDBOOK_SCENES.filter(s => scenes.includes(s.id)).map(s => s.label).join('、');
}

/** 没传场景 = 不筛（剧情剧场这类自己挑书的入口）。 */
export function isInScene(scenes: readonly WorldbookScene[] | undefined, scene: WorldbookScene | undefined): boolean {
    return !scene || !scenes || scenes.includes(scene);
}

/** 往已有的组里加条目时跟着这一组：整组关着，新条目也关着。 */
export function groupDisabledFor(category: string, books: readonly { category?: string; groupDisabled?: boolean }[]): boolean | undefined {
    const rows = books.filter(b => b.category === category);
    return rows.length > 0 && rows.every(b => b.groupDisabled) ? true : undefined;
}

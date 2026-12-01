/**
 * 备份里原来漏掉的几样小东西（2026-12-01，B3-5）。
 *
 * - 聊天白框 CSS 预设、像素小人 / 家园配色：存在 assets 表，完整备份带整张表，
 *   纯文字备份（含每天的自动备份）不带这张表，所以单独挑出来。
 * - 恢复时只补这几行，assets 表其余内容不动；CSS 预设按名字合并，本机独有的留着。
 */
import { DB } from './db';

export interface SmallAssetRow { id: string; data: unknown }

const CSS_PRESETS_ID = 'chrome_css_presets';
const PIXEL_PREFIXES = ['pixel_char_', 'pixel_home_theme_'];
/** 单条上限：有人会把整张图写进 CSS 的 data:，那种跟着完整备份走 */
const MAX_TEXT = 200_000;

interface CssPreset { name: string; code: string }

const isPreset = (p: unknown): p is CssPreset =>
    !!p && typeof (p as CssPreset).name === 'string' && typeof (p as CssPreset).code === 'string';

export const isSmallAssetId = (id: unknown): id is string =>
    typeof id === 'string' && (id === CSS_PRESETS_ID || PIXEL_PREFIXES.some(prefix => id.startsWith(prefix) && id.length > prefix.length));

export const exportSmallAssets = async (): Promise<SmallAssetRow[]> => {
    const rows: SmallAssetRow[] = [];
    const presets = await DB.getAssetRaw(CSS_PRESETS_ID);
    if (Array.isArray(presets)) {
        const kept = presets.filter(isPreset).filter(p => p.code.length <= MAX_TEXT);
        if (kept.length) rows.push({ id: CSS_PRESETS_ID, data: kept });
    }
    for (const prefix of PIXEL_PREFIXES) {
        for (const row of await DB.getAssetsByPrefix(prefix)) {
            if (typeof row.data === 'string' && row.data.length <= MAX_TEXT) rows.push({ id: row.id, data: row.data });
        }
    }
    return rows;
};

export const importSmallAssets = async (raw: unknown): Promise<void> => {
    if (!Array.isArray(raw)) return;
    for (const row of raw as SmallAssetRow[]) {
        if (!row || !isSmallAssetId(row.id)) continue;
        if (row.id === CSS_PRESETS_ID) {
            if (!Array.isArray(row.data)) continue;
            const local = await DB.getAssetRaw(CSS_PRESETS_ID);
            const byName = new Map<string, CssPreset>((Array.isArray(local) ? local.filter(isPreset) : []).map(p => [p.name, p]));
            for (const preset of row.data.filter(isPreset)) byName.set(preset.name, preset);
            await DB.saveAssetRaw(CSS_PRESETS_ID, [...byName.values()]);
        } else if (typeof row.data === 'string') {
            await DB.saveAsset(row.id, row.data);
        }
    }
};

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { exportSmallAssets, importSmallAssets } from './emBackupExtras';
import { exportOocPins, importOocPins, loadOocPins, pinOoc } from './emOoc';
import { importExternalHealthDailySummaries, loadExternalHealthDailySummaries } from './externalHealth';

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => { data.set(k, String(v)); },
        removeItem: (k: string) => { data.delete(k); },
        clear: () => data.clear(),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() { return data.size; },
    });
});

describe('备份补漏', () => {
    it('CSS 预设和像素小人：只挑这几行，恢复按名字合并', async () => {
        await DB.saveAssetRaw('chrome_css_presets', [{ name: '雾', code: 'a{}' }]);
        await DB.saveAsset('pixel_char_user', '{"hair":1}');
        await DB.saveAsset('pixel_home_theme_c1', '{"wall":"x"}');
        await DB.saveAsset('wallpaper', 'big');
        const rows = await exportSmallAssets();
        expect(rows.map(r => r.id).sort()).toEqual(['chrome_css_presets', 'pixel_char_user', 'pixel_home_theme_c1']);

        await DB.saveAssetRaw('chrome_css_presets', [{ name: '本机独有', code: 'b{}' }, { name: '雾', code: 'old' }]);
        await importSmallAssets([...rows, { id: 'wallpaper', data: 'evil' }]);
        expect(await DB.getAssetRaw('chrome_css_presets')).toEqual([{ name: '本机独有', code: 'b{}' }, { name: '雾', code: 'a{}' }]);
        expect(await DB.getAsset('wallpaper')).toBe('big');
    });

    it('钉住的 OOC：只覆盖备份里有的角色，坏数据跳过', () => {
        pinOoc('c1', { id: 1, content: '别写旁白' });
        const saved = exportOocPins();
        expect(Object.keys(saved)).toEqual(['c1']);
        localStorage.clear();
        pinOoc('c2', { id: 2, content: '留着' });
        importOocPins({ ...saved, c3: 'x', c2: [] });
        expect(loadOocPins('c1')[0].text).toBe('别写旁白');
        expect(loadOocPins('c2')[0].text).toBe('留着');
    });

    it('Apple Health 按日归档：同一天留取得更晚的', () => {
        const day = (fetchedAt: string, stepsToday: number) => ({
            source: 'healthsync-home-assistant', summaryKind: 'daily', summaryDate: '2026-11-30', fetchedAt, updatedAt: fetchedAt, stepsToday,
        });
        importExternalHealthDailySummaries({ '2026-11-30': day('2026-12-01T02:00:00Z', 8000), bad: {}, '2026-11-29': null });
        importExternalHealthDailySummaries({ '2026-11-30': day('2026-11-30T02:00:00Z', 10) });
        expect(Object.keys(loadExternalHealthDailySummaries())).toEqual(['2026-11-30']);
        expect(loadExternalHealthDailySummaries()['2026-11-30'].stepsToday).toBe(8000);
    });
});

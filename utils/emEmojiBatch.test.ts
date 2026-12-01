import { describe, expect, it, vi } from 'vitest';
import type { Emoji, EmojiCategory } from '../types';
import { buildEmojiZip, findBrokenEmojis, importEmojiItems, itemsFromFiles, itemsFromZip, uniqueEmojiName } from './emEmojiBatch';

const cats: EmojiCategory[] = [{ id: 'c1', name: '小豆泥', intro: '圆眼睛的小暹罗' }];
const deps = (over = {}) => {
    const saved: any[] = [];
    return { saved, emojis: [] as Emoji[], categories: cats, storeBlob: async (b: Blob) => `blobref:${b.size}`, saveCategory: vi.fn(async () => {}), setDescription: vi.fn(async () => {}),
        saveEmoji: async (...a: any[]) => { saved.push(a); }, ...over };
};

describe('表情包批量', () => {
    it('导出再导入，分组、描述、介绍都回来', async () => {
        const emojis: Emoji[] = [
            { name: '抱抱', url: 'blobref:x', categoryId: 'c1', description: '两只猫抱着' },
            { name: '链接的', url: 'https://a.b/c.gif' }, { name: '丢了', url: 'blobref:gone' },
        ];
        const out = await buildEmojiZip(emojis, cats, async url => (url === 'blobref:x' ? new Blob(['12345'], { type: 'image/gif' }) : null));
        expect([out.local, out.linked, out.missing]).toEqual([1, 1, ['丢了']]);
        const back = await itemsFromZip(await out.blob.arrayBuffer());
        expect(back.items.map(i => [i.name, i.group, i.description, i.blob?.type, i.url])).toEqual([
            ['抱抱', '小豆泥', '两只猫抱着', 'image/gif', undefined], ['链接的', undefined, undefined, undefined, 'https://a.b/c.gif'],
        ]);
        const d = deps({ categories: [] });
        await importEmojiItems(back, d);
        expect(d.saveCategory).toHaveBeenCalledWith(expect.objectContaining({ name: '小豆泥', intro: '圆眼睛的小暹罗' }));
        expect(d.setDescription).toHaveBeenCalledWith('抱抱', '两只猫抱着');
    });

    it('普通 ZIP：文件夹当分组，别的文件跳过', async () => {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        zip.file('狗狗/汪.png', 'x'); zip.file('说明.txt', 'x'); zip.file('__MACOSX/狗狗/._汪.png', 'x');
        const got = await itemsFromZip(await zip.generateAsync({ type: 'uint8array' }));
        expect(got.items.map(i => [i.name, i.group])).toEqual([['汪', '狗狗']]);
        expect(got.skipped).toBe(1);
    });

    it('同名同图跳过、不同图加编号，能停', async () => {
        const d = deps({ emojis: [{ name: '抱抱', url: 'blobref:1' }], targetCategoryId: 'c1' });
        const r = await importEmojiItems({ items: [{ name: '抱抱', blob: new Blob(['a']) }, { name: '抱抱', blob: new Blob(['ab']) }], groups: [], skipped: 0 }, d);
        expect(r).toEqual({ added: 1, same: 1 });
        expect(d.saved).toEqual([['抱抱2', 'blobref:2', 'c1']]);
        const stopped = AbortSignal.abort();
        expect(await importEmojiItems({ items: [{ name: 'x', url: 'https://a' }], groups: [], skipped: 0 }, deps({ signal: stopped }))).toEqual({ added: 0, same: 0 });
    });

    it('名字、挑图、破图', async () => {
        expect(uniqueEmojiName('a:[b].png', new Set())).toBe('a b');
        expect(itemsFromFiles([new File(['x'], 'a.png', { type: 'image/png' }), new File(['x'], 'b.pdf', { type: 'application/pdf' })]).skipped).toBe(1);
        const broken = await findBrokenEmojis([{ name: 'a', url: '1' }, { name: 'b', url: '2' }], async u => { if (u === '2') throw new Error('x'); return true; });
        expect(broken.map(e => e.name)).toEqual(['b']);
    });
});

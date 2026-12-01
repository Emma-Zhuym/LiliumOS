/**
 * 表情包批量导入 / 导出 / 挑出破图（EM 独有，思路参考上游 6ab9afdd / 5940a4c1）。
 *
 * 导入：相册多选，或一个 ZIP（文件夹名 = 分组；自己导出的 ZIP 连描述、「这一组是谁」一起回来）。
 * 图一律存本机；导出时只有链接的那些照链接写进清单。
 */
import type { Emoji, EmojiCategory } from '../types';

export const MAX_FILES = 500;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const INDEX = 'lilium-emojis.json';
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export interface EmojiImportItem { name: string; group?: string; description?: string; blob?: Blob; url?: string }
export interface EmojiImport { items: EmojiImportItem[]; groups: { name: string; intro?: string }[]; skipped: number }

const extOf = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() || '';
/** 名字会写进角色的提示词和 [[SEND_EMOJI: 名字]]，冒号和括号会把格式弄坏。 */
export const cleanEmojiName = (raw: string): string => raw.replace(/\.[a-z0-9]+$/i, '').replace(/[[\]{}<>:：|\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);

/** 同名就加编号，不覆盖已有的。 */
export function uniqueEmojiName(wanted: string, taken: Set<string>): string {
    const base = cleanEmojiName(wanted) || '表情';
    let name = base;
    for (let i = 2; taken.has(name); i += 1) name = `${base}${i}`;
    taken.add(name);
    return name;
}

export function itemsFromFiles(files: File[]): EmojiImport {
    const ok = files.filter(f => (f.type.startsWith('image/') || MIME[extOf(f.name)]) && f.size <= MAX_FILE_BYTES).slice(0, MAX_FILES);
    return { items: ok.map(f => ({ name: cleanEmojiName(f.name), blob: f })), groups: [], skipped: files.length - ok.length };
}

export async function itemsFromZip(data: Blob | ArrayBuffer | Uint8Array): Promise<EmojiImport> {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(data);
    let index: any = null;
    try { const raw = await zip.file(INDEX)?.async('string'); index = raw ? JSON.parse(raw) : null; } catch { /* 清单坏了就当普通 ZIP */ }
    const rows: any[] = Array.isArray(index?.emojis) ? index.emojis : [];
    const byFile = new Map<string, any>(rows.filter(r => r?.file).map(r => [String(r.file), r]));
    const items: EmojiImportItem[] = [];
    let skipped = 0;
    let total = 0;
    for (const [path, entry] of Object.entries(zip.files)) {
        if (entry.dir || path === INDEX || /(^|\/)(__MACOSX|\.)/.test(path)) continue;
        const mime = MIME[extOf(path)];
        if (!mime || items.length >= MAX_FILES) { skipped += 1; continue; }
        // 先看包里登记的大小，别把几百兆解开了才发现
        const declared = Number((entry as any)._data?.uncompressedSize) || 0;
        if (declared > MAX_FILE_BYTES || total + declared > MAX_TOTAL_BYTES) { skipped += 1; continue; }
        const bytes = await entry.async('uint8array');
        total += bytes.byteLength;
        if (bytes.byteLength > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) { skipped += 1; continue; }
        const row = byFile.get(path);
        const parts = path.split('/');
        items.push({
            name: cleanEmojiName(row?.name || parts[parts.length - 1]),
            group: row ? row.group || undefined : parts.length > 1 ? parts[parts.length - 2] : undefined,
            description: typeof row?.description === 'string' ? row.description : undefined,
            blob: new Blob([bytes as BlobPart], { type: mime }),
        });
    }
    for (const row of rows) {
        if (!row?.file && typeof row?.url === 'string' && /^https?:/i.test(row.url)) {
            items.push({ name: cleanEmojiName(row.name || ''), group: row.group || undefined, description: row.description, url: row.url });
        }
    }
    const groups = (Array.isArray(index?.groups) ? index.groups : []).filter((g: any) => typeof g?.name === 'string');
    return { items, groups, skipped };
}

export async function buildEmojiZip(emojis: Emoji[], categories: EmojiCategory[], loadBlob: (url: string) => Promise<Blob | null>): Promise<{ blob: Blob; local: number; linked: number; missing: string[] }> {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const nameOf = new Map(categories.map(c => [c.id, c.name]));
    const rows: any[] = [];
    const missing: string[] = [];
    const used = new Set<string>();
    let local = 0;
    let linked = 0;
    for (const e of emojis) {
        const group = e.categoryId ? nameOf.get(e.categoryId) : undefined;
        const base = { name: e.name, ...(group ? { group } : {}), ...(e.description ? { description: e.description } : {}) };
        if (/^https?:/i.test(e.url)) { rows.push({ ...base, url: e.url }); linked += 1; continue; }
        const blob = await loadBlob(e.url).catch(() => null);
        if (!blob) { missing.push(e.name); continue; }
        const ext = Object.entries(MIME).find(([, m]) => m === blob.type)?.[0] || 'png';
        const dir = (group || '').replace(/[\\/]/g, ' ').trim();
        const file = `${dir ? `${dir}/` : ''}${uniqueEmojiName(e.name.replace(/[\\/]/g, ' '), used)}.${ext}`;
        zip.file(file, await blob.arrayBuffer(), { compression: 'STORE' });
        rows.push({ ...base, file });
        local += 1;
    }
    const ids = new Set(emojis.map(e => e.categoryId));
    zip.file(INDEX, JSON.stringify({ emojis: rows, groups: categories.filter(c => ids.has(c.id)).map(c => ({ name: c.name, ...(c.intro ? { intro: c.intro } : {}) })) }, null, 1));
    return { blob: await zip.generateAsync({ type: 'blob' }), local, linked, missing };
}

export interface ImportDeps {
    emojis: Emoji[];
    categories: EmojiCategory[];
    /** 没写分组的放这里；undefined = 默认组 */
    targetCategoryId?: string;
    storeBlob: (blob: Blob) => Promise<string>;
    saveCategory: (category: EmojiCategory) => Promise<void>;
    saveEmoji: (name: string, url: string, categoryId?: string) => Promise<void>;
    setDescription: (name: string, description: string) => Promise<void>;
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
}

/** 同一组里同名同图的跳过；同名不同图加编号。停下时已经导入的留着。 */
export async function importEmojiItems(data: EmojiImport, deps: ImportDeps): Promise<{ added: number; same: number }> {
    const taken = new Set(deps.emojis.map(e => e.name));
    const byName = new Map(deps.emojis.map(e => [e.name, e.url]));
    const idByName = new Map(deps.categories.map(c => [c.name, c.id]));
    let added = 0;
    let same = 0;
    for (const [i, item] of data.items.entries()) {
        if (deps.signal?.aborted) break;
        let categoryId = deps.targetCategoryId;
        if (item.group) {
            if (!idByName.has(item.group)) {
                const category: EmojiCategory = { id: `cat-${Date.now()}-${i}`, name: item.group, intro: data.groups.find(g => g.name === item.group)?.intro };
                await deps.saveCategory(category);
                idByName.set(item.group, category.id);
            }
            categoryId = idByName.get(item.group);
            if (categoryId === 'default') categoryId = undefined;
        }
        const url = item.blob ? await deps.storeBlob(item.blob) : item.url!;
        if (byName.get(cleanEmojiName(item.name)) === url) {
            same += 1;
        } else {
            const name = uniqueEmojiName(item.name, taken);
            await deps.saveEmoji(name, url, categoryId);
            if (item.description) await deps.setDescription(name, item.description);
            byName.set(name, url);
            added += 1;
        }
        deps.onProgress?.(i + 1, data.items.length);
    }
    return { added, same };
}

/** 显示不出来的。断网时不查——那时候链接图全都会「坏」。 */
export async function findBrokenEmojis(emojis: Emoji[], canShow: (url: string) => Promise<boolean>, onProgress?: (done: number, total: number) => void, concurrency = 6): Promise<Emoji[]> {
    const broken: Emoji[] = [];
    let next = 0;
    let done = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, emojis.length) }, async () => {
        while (next < emojis.length) {
            const emoji = emojis[next++];
            if (!(await canShow(emoji.url).catch(() => false))) broken.push(emoji);
            onProgress?.(++done, emojis.length);
        }
    }));
    return broken;
}

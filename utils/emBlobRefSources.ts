/**
 * 图片引用的补充扫描面（EM 独有，blobGc.ts 的 [EM: blob-gc-all-stores] 接线）。
 *
 * 上游的孤儿清理只扫一份写死的 17 张表。EM 自己的库（番外、朋友圈、小厨房、烛下…）和主库里
 * 没登记的表都不在里面，真跑起来，只被这些地方引用的图会被当成没人用删掉，删了找不回来。
 * 所以这里反过来：本站所有库、所有表都扫一遍，只排除确定装不了令牌的两张。
 *
 * 任何一步出错都直接抛：读不全就一张都不删。
 */
import { openDB } from './db';
import { DATABASE_CATEGORY } from './storageCategories';

const MAIN_DB = 'AetherOS_Data';
/** 图片本体；向量字节（几十 MB，里面不会有文字）。 */
const SKIP_MAIN_STORES = new Set(['blob_assets', 'memory_vectors']);
const PAGE = 200;

/** 整行转成文字；二进制不展开，Map / Set 要展开（直接 stringify 是空的，等于漏扫）。 */
export function rowText(row: unknown): string | null {
    const text = JSON.stringify(row, (_k, v) => {
        if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return '';
        if (v instanceof Map) return [...v.entries()];
        if (v instanceof Set) return [...v];
        return v;
    });
    return typeof text === 'string' ? text : null;
}

function readPage(db: IDBDatabase, store: string, after: IDBValidKey | null): Promise<{ rows: unknown[]; last: IDBValidKey | null }> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const range = after === null ? undefined : IDBKeyRange.lowerBound(after, true);
        const rowsReq = tx.objectStore(store).getAll(range, PAGE);
        const keysReq = tx.objectStore(store).getAllKeys(range, PAGE);
        tx.oncomplete = () => resolve({ rows: rowsReq.result, last: keysReq.result.at(-1) ?? null });
        tx.onerror = tx.onabort = () => reject(tx.error || new Error(`读不了 ${store}`));
    });
}

async function* scanStore(db: IDBDatabase, store: string): AsyncGenerator<string> {
    let after: IDBValidKey | null = null;
    for (;;) {
        const page: { rows: unknown[]; last: IDBValidKey | null } = await readPage(db, store, after);
        for (const row of page.rows) {
            const text = rowText(row);
            if (text !== null) yield text;
        }
        if (page.last === null || page.rows.length < PAGE) return;
        after = page.last;
    }
}

/** 打开已有的库；不存在返回 null（不能顺手建一个空的），打不开就抛。 */
function openExisting(name: string): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(name);
        let created = false;
        req.onupgradeneeded = () => { created = true; req.transaction?.abort(); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => (created ? resolve(null) : reject(req.error || new Error(`打不开 ${name}`)));
    });
}

async function databaseNames(): Promise<string[]> {
    if (typeof indexedDB.databases === 'function') {
        return (await indexedDB.databases()).map(d => d.name).filter((n): n is string => !!n);
    }
    return Object.keys(DATABASE_CATEGORY);
}

export interface RefChunk { db: string; store: string; text: string }

/** 主库里 skip 之外的所有表 + 其他所有库 + sessionStorage。 */
export async function* iterateExtraRefChunks(skip: ReadonlySet<string>): AsyncGenerator<RefChunk> {
    const main = await openDB();
    for (const store of Array.from(main.objectStoreNames)) {
        if (skip.has(store) || SKIP_MAIN_STORES.has(store)) continue;
        for await (const text of scanStore(main, store)) yield { db: MAIN_DB, store, text };
    }
    for (const name of await databaseNames()) {
        if (name === MAIN_DB) continue;
        const db = await openExisting(name);
        if (!db) continue;
        try {
            for (const store of Array.from(db.objectStoreNames)) {
                for await (const text of scanStore(db, store)) yield { db: name, store, text };
            }
        } finally {
            db.close();
        }
    }
    if (typeof sessionStorage !== 'undefined') {
        const values: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) values.push(sessionStorage.getItem(sessionStorage.key(i)!) ?? '');
        for (const text of values) yield { db: '', store: 'sessionStorage', text };
    }
}

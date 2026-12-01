/**
 * 云端备份边下边存（EM 独有，[EM: restore-streaming]）。
 *
 * 原来每一片都攒在内存里、下完才拼，1 GB 的备份手机撑不住。能用浏览器的私有文件夹（OPFS）
 * 就一片一片写进去，下完拿到的是磁盘上的文件；不支持的系统（iOS 26 以下）或空间不够时退回内存。
 * 这个文件只是中转，恢复完就删；恢复到一半被关掉留下的，下次打开 App 时清。
 */
const DIR = 'em-restore-download';
/** 比这个还旧的中转文件一定没人在用了。 */
export const STALE_DOWNLOAD_MS = 6 * 60 * 60 * 1000;

export interface DownloadSink {
    /** 按顺序追加一片。 */
    append(part: ArrayBuffer): Promise<void>;
    finish(): Promise<Blob>;
    /** 下载失败时调用，把写了一半的删掉。 */
    abort(): Promise<void>;
}

const memorySink = (): DownloadSink => {
    let parts: Blob[] = [];
    return {
        // 逐片转成 Blob：浏览器可以把它挪出 JS 内存，比攒一串 ArrayBuffer 强。
        append: async (part) => { parts.push(new Blob([part])); },
        finish: async () => new Blob(parts, { type: 'application/zip' }),
        abort: async () => { parts = []; },
    };
};

const opfsRoot = async (): Promise<FileSystemDirectoryHandle | null> => {
    try {
        if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
        return await navigator.storage.getDirectory();
    } catch {
        return null;
    }
};

export async function openDownloadSink(expectedSize: number, now: number = Date.now()): Promise<DownloadSink> {
    const root = await opfsRoot();
    if (!root) return memorySink();

    const name = `${now}-${Math.random().toString(36).slice(2, 8)}.zip`;
    let dir: FileSystemDirectoryHandle;
    let writable: FileSystemWritableFileStream;
    let handle: FileSystemFileHandle;
    try {
        dir = await root.getDirectoryHandle(DIR, { create: true });
        const estimate = await navigator.storage.estimate?.();
        if (estimate?.quota !== undefined && estimate.usage !== undefined
            && estimate.quota - estimate.usage < expectedSize * 1.1) return memorySink();
        handle = await dir.getFileHandle(name, { create: true });
        if (typeof handle.createWritable !== 'function') {
            await dir.removeEntry(name).catch(() => {});
            return memorySink();
        }
        writable = await handle.createWritable();
    } catch {
        return memorySink();
    }

    let written = 0;
    const drop = async () => {
        await writable.abort().catch(() => {});
        await dir.removeEntry(name).catch(() => {});
    };
    return {
        append: async (part) => {
            try {
                await writable.write(part);
                written += part.byteLength;
            } catch (e: any) {
                throw new Error(e?.name === 'QuotaExceededError'
                    ? '设备空间不够，备份没下完。腾出一些空间再试，数据未改动。'
                    : `备份存到本机时失败：${e?.message || e}`);
            }
        },
        finish: async () => {
            await writable.close();
            const file = await handle.getFile();
            if (file.size !== written) throw new Error('备份存到本机后大小不符，请重新下载。');
            return file;
        },
        abort: drop,
    };
}

/** 删中转文件。恢复结束传 0 全删；开机只清确定没人用的旧文件。 */
export async function clearDownloads(olderThanMs = 0, now: number = Date.now()): Promise<void> {
    const root = await opfsRoot();
    if (!root) return;
    try {
        const dir = await root.getDirectoryHandle(DIR);
        const names: string[] = [];
        for await (const name of (dir as any).keys()) names.push(name);
        for (const name of names) {
            const at = Number(name.split('-')[0]);
            if (Number.isFinite(at) && now - at < olderThanMs) continue;
            await dir.removeEntry(name).catch(() => {});
        }
    } catch { /* 没有这个文件夹 */ }
}

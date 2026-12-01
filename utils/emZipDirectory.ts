/**
 * 恢复备份用的 zip 读取器（EM 独有，OSContext 的 [EM: restore-streaming] 接线）。
 *
 * JSZip.loadAsync 会先把整个 zip 读进内存，1 GB 的备份在手机上很可能直接被系统杀掉。
 * 这里只读 zip 末尾的目录，要哪个文件才读哪一段；文件本身一直留在磁盘上。
 * 对外长得跟 JSZip 的读端一样（file(name).async(type)），调用方不用改写法。
 */
import { blobToBase64Chunked } from './githubGitBackup';

export interface ZipDirectoryFile {
    name: string;
    dir: boolean;
    /** 解压后的字节数，来自目录，不用读内容。 */
    size: number;
    async(type: 'string' | 'base64'): Promise<string>;
    async(type: 'uint8array'): Promise<Uint8Array>;
    /** 没压缩的条目直接切原文件，不进内存；压缩过的才解出来。 */
    blob(): Promise<Blob>;
    /** 从头读一遍核对校验码，内容边读边丢。 */
    verify(): Promise<void>;
}

export interface ZipDirectory {
    files: Record<string, ZipDirectoryFile>;
    file(name: string): ZipDirectoryFile | null;
    close(): Promise<void>;
}

const READ = { useWebWorkers: false, checkSignature: true } as const;

export async function openZipDirectory(source: Blob): Promise<ZipDirectory> {
    const zipjs = await import('@zip.js/zip.js');
    const reader = new zipjs.ZipReader(new zipjs.BlobReader(source), { useWebWorkers: false });
    const files: Record<string, ZipDirectoryFile> = Object.create(null);

    const broken = (name: string, e: unknown) =>
        new Error(`损坏的备份包：${name} 读不出来（${(e as Error)?.message || e}）。`);

    try {
        for (const entry of await reader.getEntries()) {
            if (entry.directory) continue;
            const name = entry.filename;
            const bytes = async () => {
                try {
                    return await entry.getData(new zipjs.Uint8ArrayWriter(), READ);
                } catch (e) { throw broken(name, e); }
            };
            const storedSlice = async (): Promise<Blob | null> => {
                if (entry.compressionMethod !== 0 || entry.encrypted) return null;
                // 数据紧跟在条目自己的头后面：固定 30 字节 + 文件名 + 附加字段。
                const head = new DataView(await source.slice(entry.offset, entry.offset + 30).arrayBuffer());
                if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return null;
                const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
                const slice = source.slice(start, start + entry.uncompressedSize);
                return slice.size === entry.uncompressedSize ? slice : null;
            };
            const read = async (type: 'string' | 'base64' | 'uint8array'): Promise<any> => {
                if (type === 'uint8array') return bytes();
                const data = await bytes();
                return type === 'string'
                    ? new TextDecoder().decode(data)
                    : blobToBase64Chunked(new Blob([data as Uint8Array<ArrayBuffer>]));
            };
            files[name] = {
                name,
                dir: false,
                size: entry.uncompressedSize,
                async: read,
                blob: async () => (await storedSlice()) ?? new Blob([await bytes() as Uint8Array<ArrayBuffer>]),
                verify: async () => {
                    try {
                        await entry.getData(new WritableStream(), READ);
                    } catch (e) { throw broken(name, e); }
                },
            };
        }
    } catch (e) {
        await reader.close().catch(() => {});
        throw new Error(`打不开这个备份包，可能没下完整或不是 zip（${(e as Error)?.message || e}），数据未改动。`);
    }

    return {
        files,
        file: (name) => files[name] ?? null,
        close: () => reader.close().then(() => {}, () => {}),
    };
}

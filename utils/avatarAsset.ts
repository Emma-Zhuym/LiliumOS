import { DB } from './db';

export const AVATAR_ASSET_PREFIX = 'asset:';

/** 解析单个头像引用：asset:uuid → base64，其他原样返回 */
export async function resolveAvatarRef(src: string): Promise<string> {
    if (!src.startsWith(AVATAR_ASSET_PREFIX)) return src;
    return (await DB.getAsset(src)) || '';
}


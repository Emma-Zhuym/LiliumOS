/**
 * 彼方图书馆：改 / 删一条批注（EM 独有，思路参考上游 0f33cd29）。
 *
 * 批注落库时，同一轮的动态卡（vr_card）里也抄了一份摘要，会跟着聊天记录进上下文；
 * 只改书里那条，TA 还会记得改之前的话，所以卡上的摘要一起改。回应它的批注留着，只是不再指向它。
 */
import type { Message, VRCardMeta, VRNovelAnnotation } from '../../types';
import { DB } from '../db';

/** 跟 runSession 落卡时的截法一致。 */
export const annotationExcerpt = (content: string): string => (content.length > 60 ? `${content.slice(0, 60)}…` : content);

/** 这张卡抄了这条批注就返回改好的 content / metadata，没抄返回 null。next 为 null = 删掉。 */
export function syncAnnotationCard(message: Message, before: VRNovelAnnotation, next: string | null): { content: string; metadata: VRCardMeta } | null {
    const meta = message.metadata as VRCardMeta | undefined;
    if ((message.type as string) !== 'vr_card' || !meta || meta.room !== 'library' || meta.novelId !== before.novelId || message.charId !== before.authorId) return null;
    const refs = meta.annotationRefs || [];
    const old = annotationExcerpt(before.content);
    const at = refs.findIndex(r => r.segIdx === before.segIdx && r.text === old);
    if (at < 0) return null;
    const annotationRefs = next === null ? refs.filter((_, i) => i !== at) : refs.map((r, i) => (i === at ? { ...r, text: annotationExcerpt(next) } : r));
    const annotationExcerpts = annotationRefs.map(r => r.text);
    const head = message.content.replace(/\n批注：\n[\s\S]*$/, '');
    return {
        content: annotationExcerpts.length ? [head, '批注：', ...annotationExcerpts.map(t => `· ${t}`)].join('\n') : head,
        metadata: { ...meta, annotationRefs, annotationExcerpts },
    };
}

/** 改（next 有字）或删（null）。返回这本书最新的批注。 */
export async function changeAnnotation(before: VRNovelAnnotation, next: string | null): Promise<VRNovelAnnotation[]> {
    const text = next === null ? null : next.trim();
    if (text === '') throw new Error('批注不能是空的；想去掉就删除');
    const all = await DB.getVRAnnotations(before.novelId);
    if (text === null) {
        await DB.deleteVRAnnotation(before.id);
        for (const a of all) if (a.targetAnnotationId === before.id) await DB.saveVRAnnotation({ ...a, targetAnnotationId: undefined });
    } else {
        await DB.saveVRAnnotation({ ...before, content: text });
    }
    if (before.authorId !== 'user') {
        for (const message of await DB.getMessagesByCharId(before.authorId, true)) {
            const synced = syncAnnotationCard(message, before, text);
            if (!synced) continue;
            await DB.updateMessage(message.id, synced.content);
            await DB.updateMessageMetadata(message.id, () => synced.metadata);
            break; // 一条批注只属于一轮
        }
    }
    return DB.getVRAnnotations(before.novelId);
}

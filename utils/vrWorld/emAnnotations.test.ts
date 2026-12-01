import { describe, expect, it } from 'vitest';
import type { Message, VRNovelAnnotation } from '../../types';
import { syncAnnotationCard } from './emAnnotations';

const ann = { id: 'a', novelId: 'n', segIdx: 3, authorId: 'c', authorName: '他', content: '这里写得好', createdAt: 1 } as VRNovelAnnotation;
const card = {
    id: 1, charId: 'c', type: 'vr_card', role: 'assistant', timestamp: 1, content: '「彼方 · 图书馆」\n他读了书\n批注：\n· 这里写得好\n· 另一句',
    metadata: { vrCard: true, room: 'library', novelId: 'n', activity: '', annotationExcerpts: ['这里写得好', '另一句'], annotationRefs: [{ segIdx: 3, text: '这里写得好' }, { segIdx: 4, text: '另一句' }] },
} as unknown as Message;

describe('批注改了，动态卡跟着改', () => {
    it('改', () => {
        const out = syncAnnotationCard(card, ann, '算了')!;
        expect(out.content).toBe('「彼方 · 图书馆」\n他读了书\n批注：\n· 算了\n· 另一句');
        expect(out.metadata.annotationRefs![0]).toEqual({ segIdx: 3, text: '算了' });
    });
    it('删到一条不剩，批注那段也去掉', () => {
        const one = { ...card, content: '头\n批注：\n· 这里写得好', metadata: { ...card.metadata, annotationRefs: [{ segIdx: 3, text: '这里写得好' }] } } as Message;
        expect(syncAnnotationCard(one, ann, null)!.content).toBe('头');
    });
    it('不是这条的不动', () => {
        expect(syncAnnotationCard(card, { ...ann, segIdx: 9 }, 'x')).toBeNull();
        expect(syncAnnotationCard({ ...card, charId: 'd' }, ann, 'x')).toBeNull();
    });
});

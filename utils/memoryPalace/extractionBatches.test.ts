import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../types';
import {
    clearExtractionFailure, EXTRACTION_BATCH_CHARS, EXTRACTION_CARD_CHARS, EXTRACTION_MAX_FAILS, EXTRACTION_RETRY_MS,
    ExtractionCutError, extractionMessageText, isExtractionCoolingDown, noteExtractionFailure,
    runExtractionBatch, splitExtractionBatches,
} from './extractionBatches';

const msg = (id: number, content: string, extra: Partial<Message> = {}): Message => (
    { id, charId: 'c', role: 'assistant', type: 'text', content, timestamp: 1, ...extra } as Message
);

describe('记忆提取分批', () => {
    it('长正文整条读，卡片只读开头', () => {
        expect(extractionMessageText(msg(1, '长'.repeat(900)), '他', '她')).toContain('长'.repeat(900));
        const card = msg(2, '网'.repeat(5000), { type: 'webpage_card' as any });
        expect(extractionMessageText(card, '他', '她').length).toBeLessThanOrEqual(EXTRACTION_CARD_CHARS);
    });

    it('按字数分批，不拆不丢，单条超长自成一批', () => {
        const rows = [msg(1, 'a'.repeat(15_000)), msg(2, 'b'.repeat(15_000)), msg(3, 'c'.repeat(EXTRACTION_BATCH_CHARS + 5)), msg(4, 'd')];
        const batches = splitExtractionBatches(rows, '他', '她');
        expect(batches.map(b => b.map(m => m.id))).toEqual([[1], [2], [3], [4]]);
    });

    it('条数也有上限', () => {
        const rows = Array.from({ length: 600 }, (_, i) => msg(i + 1, '嗯'));
        expect(splitExtractionBatches(rows, '他', '她').map(b => b.length)).toEqual([250, 250, 100]);
    });

    it('输出被截断就对半切，顺序不变', async () => {
        const rows = [1, 2, 3, 4].map(id => msg(id, 'x'));
        const run = vi.fn(async (part: Message[]) => {
            if (part.length > 2) throw new ExtractionCutError();
            return part.map(m => m.id);
        });
        expect(await runExtractionBatch(rows, run)).toEqual([[1, 2], [3, 4]]);
    });

    it('别的错误照抛，不重试', async () => {
        const run = vi.fn(async () => { throw new Error('502'); });
        await expect(runExtractionBatch([msg(1, 'x'), msg(2, 'y')], run)).rejects.toThrow('502');
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe('同一批一直失败', () => {
    beforeEach(() => {
        const mem = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => { mem.set(k, v); },
            removeItem: (k: string) => { mem.delete(k); },
        });
    });

    it('失败后歇半小时，够次数就放行并清掉', () => {
        for (let i = 1; i < EXTRACTION_MAX_FAILS; i++) expect(noteExtractionFailure('c', 7, 1000)).toBe(false);
        expect(isExtractionCoolingDown('c', 1000 + EXTRACTION_RETRY_MS - 1)).toBe(true);
        expect(isExtractionCoolingDown('c', 1000 + EXTRACTION_RETRY_MS)).toBe(false);
        expect(noteExtractionFailure('c', 7, 2000)).toBe(true);
        expect(isExtractionCoolingDown('c', 2000)).toBe(false);
    });

    it('换了一批重新数；成功就清', () => {
        noteExtractionFailure('c', 7, 1000);
        noteExtractionFailure('c', 7, 1000);
        noteExtractionFailure('c', 7, 1000);
        expect(noteExtractionFailure('c', 99, 1000)).toBe(false);
        clearExtractionFailure('c');
        expect(isExtractionCoolingDown('c', 1000)).toBe(false);
    });
});

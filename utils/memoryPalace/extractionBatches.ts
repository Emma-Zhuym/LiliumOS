/**
 * 记忆提取怎么分批（EM 独有，思路参考上游 50999a30）。
 *
 * 原来每条消息只读前 600 字（见面长文后半段进不了记忆），一批固定 250 条；
 * 模型报错、JSON 坏掉、输出写到一半被截断都当成「没有记忆」，别的批次成功时水位照样推过去，
 * 这一批就再也没人整理。现在：
 *   - 正文整条读；卡片（网页、视频字幕这类）仍只读开头，它们动辄几千上万字；
 *   - 按实际字数分批；
 *   - 一批失败就停在那里，前面整理好的照常入库，水位只推到失败那批之前，下次接着来。
 */
import type { Message } from '../../types';
import { formatMessageForPrompt } from '../messageFormat';

/** 一批最多这么多字 / 这么多条（条数太多模型会偷懒只提几条）。 */
export const EXTRACTION_BATCH_CHARS = 24_000;
export const EXTRACTION_BATCH_MESSAGES = 250;
/** 卡片类消息读多少字。 */
export const EXTRACTION_CARD_CHARS = 600;

export function extractionMessageText(message: Message, charName: string, userLabel: string): string {
    const text = formatMessageForPrompt(message, charName, userLabel);
    const type = message.type as string | undefined;
    const isCard = !!type && type !== 'text' && type !== 'voice';
    return isCard ? text.slice(0, EXTRACTION_CARD_CHARS) : text;
}

export function splitExtractionBatches(messages: Message[], charName: string, userLabel: string): Message[][] {
    const batches: Message[][] = [];
    let batch: Message[] = [];
    let chars = 0;
    for (const message of messages) {
        const size = extractionMessageText(message, charName, userLabel).length + 30; // 30 = 行首时间戳
        if (batch.length && (chars + size > EXTRACTION_BATCH_CHARS || batch.length >= EXTRACTION_BATCH_MESSAGES)) {
            batches.push(batch);
            batch = [];
            chars = 0;
        }
        batch.push(message);
        chars += size;
    }
    if (batch.length) batches.push(batch);
    return batches;
}

/** 输出没写完：把这一批对半切开再试，比原样重试有用。 */
export class ExtractionCutError extends Error {
    constructor() {
        super('记忆提取的输出没写完就被截断了');
        this.name = 'ExtractionCutError';
    }
}

/** 一批最多对半切几层（250 条 → 最小约 30 条）。 */
const MAX_SPLIT_DEPTH = 3;

/** 跑一批；输出被截断就对半切开分别跑，按原顺序返回结果。别的错误照抛。 */
export async function runExtractionBatch<T>(
    batch: Message[],
    extract: (messages: Message[]) => Promise<T>,
    depth = 0,
): Promise<T[]> {
    try {
        return [await extract(batch)];
    } catch (error) {
        if (!(error instanceof ExtractionCutError) || batch.length < 2 || depth >= MAX_SPLIT_DEPTH) throw error;
        const mid = Math.ceil(batch.length / 2);
        const head = await runExtractionBatch(batch.slice(0, mid), extract, depth + 1);
        const tail = await runExtractionBatch(batch.slice(mid), extract, depth + 1);
        return [...head, ...tail];
    }
}

// ─── 同一批一直失败怎么办 ─────────────────────────────
//
// 有的批次会一直过不去（内容被模型拒绝之类）。每轮聊天都重试会一直烧额度，永远停着又会让后面的
// 记忆都进不来：同一批失败后隔半小时再试，连着失败 4 次就跳过它、把消息号报出来，
// 可以用记忆宫殿的「手动选区总结」换个模型补。

const FAIL_KEY = (charId: string) => `em_extraction_fail_v1:${charId}`;
export const EXTRACTION_RETRY_MS = 30 * 60 * 1000;
export const EXTRACTION_MAX_FAILS = 4;

interface ExtractionFailure { firstId: number; count: number; at: number }

function readFailure(charId: string): ExtractionFailure | null {
    try {
        const raw = localStorage.getItem(FAIL_KEY(charId));
        return raw ? JSON.parse(raw) as ExtractionFailure : null;
    } catch { return null; }
}

/** 记一次失败；返回 true 表示这批已经失败够多次，该跳过了。 */
export function noteExtractionFailure(charId: string, firstId: number, now = Date.now()): boolean {
    const prev = readFailure(charId);
    const count = prev?.firstId === firstId ? prev.count + 1 : 1;
    const giveUp = count >= EXTRACTION_MAX_FAILS;
    try {
        if (giveUp) localStorage.removeItem(FAIL_KEY(charId));
        else localStorage.setItem(FAIL_KEY(charId), JSON.stringify({ firstId, count, at: now }));
    } catch { /* 记不下就当没失败过 */ }
    return giveUp;
}

export function clearExtractionFailure(charId: string): void {
    try { localStorage.removeItem(FAIL_KEY(charId)); } catch { /* 无妨 */ }
}

/** 自动整理刚失败过，先歇一会。 */
export function isExtractionCoolingDown(charId: string, now = Date.now()): boolean {
    const prev = readFailure(charId);
    return !!prev && now - prev.at < EXTRACTION_RETRY_MS;
}

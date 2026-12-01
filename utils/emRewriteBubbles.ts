/**
 * 多选最近一轮里的几句，写一句要求让 TA 重写（EM 独有，思路参考上游 b532cb92 / fde17574）。
 *
 * - 只能选最近一轮里 TA 说的文字：更早的已经被后面的话接着聊了，改了前后对不上。
 * - 先给预览，她点「换上」才写库；不点就什么都不变。
 * - 只换文字：里面的指令（发照片、约定、转账…）一律剥掉，不会再执行一遍。
 */
import type { APIConfig, CharacterProfile, Message } from '../types';
import { buildChatRequestPayload, type BuildChatPayloadInput } from './chatRequestPayload';
import { loadCharacterContextRange } from './chatContextRange';
import { extractContent, extractJson, safeFetchJson } from './safeApi';
import { ChatParser } from './chatParser';
import { isOocMessage } from './emOoc';

const isRewritable = (m: Message): boolean =>
    m.role === 'assistant' && m.type === 'text' && !!m.content?.trim() && !isOocMessage(m) && m.metadata?.source !== 'deep_talk';

/** 最近一轮：最后一条她说的话之后，TA 说的全部。 */
export function latestTurn(messages: Message[]): Message[] {
    const rows = [...messages].sort((a, b) => a.id - b.id);
    const lastUser = rows.map(m => m.role).lastIndexOf('user');
    return rows.slice(lastUser + 1).filter(m => m.role === 'assistant');
}

/** 选中的能不能重写；能就按顺序返回。 */
export function rewritableSelection(messages: Message[], selected: ReadonlySet<number>): Message[] {
    if (selected.size === 0) return [];
    const turn = latestTurn(messages);
    const rows = turn.filter(m => selected.has(m.id) && isRewritable(m));
    return rows.length === selected.size ? rows : [];
}

export function buildRewritePrompt(turn: Message[], targets: Message[], wish: string): string {
    const ids = targets.map(m => m.id);
    const lines = turn.map(m => {
        const n = ids.indexOf(m.id);
        const text = m.type === 'text' ? m.content : `（${m.type}）`;
        return n >= 0 ? `【第 ${n + 1} 句，要重写】${text}` : `（保留）${text}`;
    });
    const bilingual = targets.some(m => m.content.includes('%%BILINGUAL%%'));
    return `[系统: 你刚才这一轮是这样回的：
${lines.join('\n')}

标了「要重写」的 ${targets.length} 句，对方想让你换一种说法。${wish.trim() ? `对方的要求：${wish.trim()}` : '对方没写要求，你对照前面的聊天想想这几句差在哪，换成更像你会说的。'}
只重写这几句，跟保留的那几句要接得上；不要提「重写」这件事，不要带任何 [[指令]]。${bilingual ? '原来带 %%BILINGUAL%% 的，重写后也要按「原文\\n%%BILINGUAL%%\\n译文」写。' : ''}
只输出 JSON：{"bubbles":["第 1 句","第 2 句"]}，正好 ${targets.length} 句，顺序不变。]`;
}

/** 模型给的对不上就抛错，不猜。 */
export function parseRewrite(raw: string, count: number): string[] {
    const parsed = extractJson(raw, { silent: true });
    const list = Array.isArray(parsed) ? parsed : parsed?.bubbles;
    if (!Array.isArray(list) || list.length !== count || list.some(v => typeof v !== 'string')) {
        throw new Error('TA 给的句数对不上，再试一次');
    }
    const clean = list.map((v: string) => ChatParser.sanitize(v.replace(/\[\[[\s\S]*?\]\]/g, '')).trim());
    if (clean.some(v => !v)) throw new Error('有一句是空的，再试一次');
    return clean;
}

export async function generateRewrite(input: {
    settings: Omit<BuildChatPayloadInput, 'historyMsgs' | 'contextLimit'>;
    api: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'> & { temperature?: number };
    messages: Message[];
    targets: Message[];
    wish: string;
    signal: AbortSignal;
}): Promise<string[]> {
    const { api, targets } = input;
    if (!api.baseUrl || !api.model) throw new Error('还没配好聊天 API');
    const turn = latestTurn(input.messages);
    const char: CharacterProfile = { ...input.settings.char };
    const history = (await loadCharacterContextRange(char)).messages.filter(m => m.id < turn[0].id);
    const payload = await buildChatRequestPayload({
        ...input.settings, char, historyMsgs: history, contextLimit: Math.max(1, history.length), mcpChatActiveOverride: false,
    });
    input.signal.throwIfAborted();
    const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        signal: input.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey || 'sk-none'}` },
        body: JSON.stringify({
            model: api.model, stream: false, max_tokens: 8000, temperature: api.temperature ?? 0.85,
            messages: [...payload.fullMessages, { role: 'user', content: buildRewritePrompt(turn, targets, input.wish) }],
        }),
    }, 0, 0, { appId: 'chat', charId: char.id, charName: char.name, purpose: '重写几句' });
    input.signal.throwIfAborted();
    return parseRewrite(extractContent(data), targets.length);
}

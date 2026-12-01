/**
 * 模型运行器（设计第 5 节）。
 *
 * 对心跳来说，不同的「大脑」只是同一个插头：run(input) → { ok, output } | { ok:false, error }。
 * 这一版只实现 API 运行器（OpenAI 兼容 /chat/completions）。Codex 那条路留空——
 * 没接就如实说没接，绝不在角色的大脑失灵时偷偷换一个（设计第 5 节的硬性要求）。
 */

import { fetchLlm } from './anthropic.mjs';
import { readCredential } from './credentials.mjs';
import { parseMomentReactions } from './moments.mjs';

const JSON_BLOCK = /```(?:json)?\s*([\s\S]*?)```/i;
const ROLEPLAY_REFUSAL_RE = /\b(?:I\s+(?:can(?:not|'t)|won't)\s+(?:roleplay|pretend|adopt)|not\s+designed\s+for\s+(?:this\s+kind\s+of\s+)?roleplay)\b|(?:不能|无法|不会)(?:扮演|假装|进行角色扮演)/i;

/**
 * 工作往来（episode）：一小段和同事的对话，外加「手头正在推进的事」的一句进展。
 *
 * 它是**附赠**的：写坏了只丢这一段，不能连累这一跳原本的 action / activity / reason
 * ——模型多带一层嵌套结构，偶尔掉格式是常态，不该因此整跳作废。
 */
const EPISODE_CHANNELS = new Set(['group', 'dm', 'email']);

/**
 * 对方的名字。模型偶尔把 with 写成 {name, relation} 对象，原样 String() 出来就是「[object Object]」
 * （实测卫斯理品酒会那条，宋星冉的名字整个没了）。
 */
const nameOf = value => {
    const raw = value && typeof value === 'object' ? (value.name ?? value.who ?? '') : (value ?? '');
    return String(raw).trim().slice(0, 40);
};

const parseEpisodeFields = raw => {
    if (!raw || typeof raw !== 'object') return null;
    if (!EPISODE_CHANNELS.has(raw.channel)) return null;
    const withWho = nameOf(raw.with);
    if (!withWho) return null;
    const lines = (Array.isArray(raw.lines) ? raw.lines : [])
        .map(line => ({ who: String(line?.who ?? '').trim().slice(0, 24), text: String(line?.text ?? '').trim().slice(0, 400) }))
        .filter(line => line.who && line.text)
        .slice(0, 8);
    if (lines.length === 0) return null;

    const episode = { channel: raw.channel, with: withWho, lines };
    if (raw.channel === 'email') {
        const subject = String(raw.subject ?? '').trim().slice(0, 80);
        if (subject) episode.subject = subject;
    }
    const thread = raw.thread;
    if (thread && typeof thread === 'object') {
        const title = String(thread.title ?? '').trim().slice(0, 40);
        if (title) {
            episode.thread = {
                ...(thread.id ? { id: String(thread.id).trim().slice(0, 64) } : {}),
                title,
                summary: String(thread.summary ?? '').trim().slice(0, 200),
                status: thread.status === 'done' ? 'done' : 'open',
            };
        }
    }
    return episode;
};

/**
 * 话兜那句（tellLater，pocket.mjs）：工作往来和生活小事都可以带。
 * 给阿萌的礼物不收——惊喜要藏住，攒成「想跟 ta 说的话」迟早说漏。
 */
const withTellLater = (parsed, raw) => {
    if (!parsed || parsed.kind === 'gift') return parsed;
    const tell = String(raw?.tellLater ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!tell) return parsed;
    // 这句能放多久（pocket.mjs 的 soon / today / days）；不认识的不收，由程序按字面定
    const fresh = ['soon', 'today', 'days'].includes(raw?.tellLaterFresh) ? raw.tellLaterFresh : null;
    return { ...parsed, tellLater: tell, ...(fresh ? { tellLaterFresh: fresh } : {}) };
};

export const parseEpisode = raw => withTellLater(parseEpisodeFields(raw), raw);

/**
 * 私人生活里的一件小事（life）：和朋友家人聊几句、点外卖、网购、发朋友圈。
 * 和 episode 一样是附赠的：写坏了只丢这一段。
 */
const LIFE_KINDS = new Set(['chat', 'social', 'delivery', 'order', 'moment', 'gift', 'xhs']);
const LIFE_GROUPS = new Set(['friend', 'family', 'school', 'online', 'other']);
const MOMENT_GROUPS = new Set(['family', 'friend', 'work', 'school', 'service', 'online', 'other']);

/**
 * 约定（plan）：做什么 + 模型写的自然语言时间。这里只收字面，时间由心跳按时区解析（planTime.mjs），
 * 解析不了整条 plan 丢掉——但不连累 life 其余部分。
 */
const parsePlan = raw => {
    if (!raw || typeof raw !== 'object') return null;
    const what = String(raw.what ?? '').trim().slice(0, 40);
    const at = String(raw.at ?? '').trim().slice(0, 40);
    return what && at ? { what, at } : null;
};

const parseLifeLines = raw => (Array.isArray(raw) ? raw : [])
    .map(line => ({ who: String(line?.who ?? '').trim().slice(0, 24), text: String(line?.text ?? '').trim().slice(0, 400) }))
    .filter(line => line.who && line.text)
    .slice(0, 8);

/** 网购的配送档：跟 shopping.mjs 的 SHIP_KINDS 一致。 */
const SHIP = new Set(['same_day', 'next_day', 'standard']);

const parseLifeFields = raw => {
    if (!raw || typeof raw !== 'object' || !LIFE_KINDS.has(raw.kind)) return null;
    const withWho = nameOf(raw.with);
    const detail = String(raw.detail ?? '').trim().slice(0, 400);
    const value = String(raw.value ?? '').trim().slice(0, 20);
    // 和朋友约了以后的事：只有聊天和社交这两种会带
    const plan = raw.kind === 'chat' || raw.kind === 'social' ? parsePlan(raw.plan) : null;
    if (raw.kind === 'chat' || raw.kind === 'social') {
        const lines = parseLifeLines(raw.lines);
        // 聊天就是那几句话；社交是「做了什么」，那几句约人的话可有可无
        if (!withWho || (raw.kind === 'chat' ? lines.length === 0 : !detail)) return null;
        const relation = String(raw.relation ?? '').trim().slice(0, 20);
        return {
            kind: raw.kind, with: withWho,
            ...(raw.kind === 'social' ? { detail } : {}),
            ...(lines.length ? { lines } : {}),
            ...(relation ? { relation } : {}),
            ...(LIFE_GROUPS.has(raw.group) ? { group: raw.group } : {}),
            ...(plan ? { plan } : {}),
            // 真出门了大概多久（分钟）；夹范围在心跳的 withOuting
            ...(raw.kind === 'social' && raw.outing != null ? { outing: raw.outing } : {}),
        };
    }
    if (raw.kind === 'moment') {
        if (!detail) return null;
        // 亲友的评论、虚拟赞数、屏蔽分组和动态一起写（设计 4.5.1）；写坏的字段丢掉，不连累动态本身
        const comments = (Array.isArray(raw.comments) ? raw.comments : [])
            .map(c => ({ who: String(c?.who ?? '').trim().slice(0, 24), relation: String(c?.relation ?? '').trim().slice(0, 12), text: String(c?.text ?? '').trim().slice(0, 200) }))
            .filter(c => c.who && c.text)
            .slice(0, 5)
            .map(c => (c.relation ? c : { who: c.who, text: c.text }));
        const likes = Number(raw.likes);
        const hide = [...new Set((Array.isArray(raw.hide) ? raw.hide : []).map(String).filter(g => MOMENT_GROUPS.has(g)))];
        return {
            kind: 'moment', detail,
            ...(comments.length ? { comments } : {}),
            ...(raw.likes !== undefined && Number.isFinite(likes) && likes >= 0 ? { likes: Math.min(999, Math.round(likes)) } : {}),
            ...(hide.length ? { hide } : {}),
        };
    }
    // 逛小红书：detail 是刷的时候的反应；picks 只收编号和一句话，换成真实笔记是心跳那边的事（withXhsFeed）
    if (raw.kind === 'xhs') {
        if (!detail) return null;
        const picks = (Array.isArray(raw.picks) ? raw.picks : [])
            .map(pick => ({
                index: Number(pick?.index),
                note: String(pick?.note ?? '').trim().slice(0, 120),
                like: pick?.like === true,
                fav: pick?.fav === true,
            }))
            .filter(pick => Number.isInteger(pick.index) && pick.index > 0)
            .slice(0, 3)
            .map(({ index, note, like, fav }) => ({ index, ...(note ? { note } : {}), ...(like ? { like } : {}), ...(fav ? { fav } : {}) }));
        // 转发给阿萌：编号 + 配的一两句话，两样缺一样就当没转发
        const shareIndex = Number(raw.share?.index);
        const shareText = String(raw.share?.text ?? '').trim().slice(0, 200);
        const share = Number.isInteger(shareIndex) && shareIndex > 0 && shareText ? { index: shareIndex, text: shareText } : null;
        return { kind: 'xhs', detail, ...(picks.length ? { picks } : {}), ...(share ? { share } : {}) };
    }
    // 给阿萌买东西：with 是店名或商品名；via 分网购 / 外卖；惊喜不惊喜由 TA 自己定
    if (raw.kind === 'gift') {
        if (!withWho) return null;
        const note = String(raw.note ?? '').trim().slice(0, 120);
        return {
            kind: 'gift', with: withWho, via: raw.via === 'food' ? 'food' : 'net', surprise: raw.surprise === true,
            ...(detail ? { detail } : {}), ...(value ? { value } : {}), ...(note ? { note } : {}),
            ...(raw.via !== 'food' && SHIP.has(raw.ship) ? { ship: raw.ship } : {}),
        };
    }
    // 外卖 / 网购：with 是店名或商品名；网购再带上选的配送（当天达 / 次日达 / 普通快递）
    if (!withWho) return null;
    return {
        kind: raw.kind, with: withWho, ...(detail ? { detail } : {}), ...(value ? { value } : {}),
        ...(raw.kind === 'order' && SHIP.has(raw.ship) ? { ship: raw.ship } : {}),
    };
};

/**
 * 两层容错解析：先当整段 JSON 读，不行再从 ``` 代码块 / 第一个花括号里捞。
 * 各家模型对 response_format 的支持参差不齐，掉格式是常态，不是异常。
 */
/** 消息正文该叫 text，但实测各家模型常写成 message / content / reply——意思明明白白，不该因此把想发的话丢掉。 */
const TEXT_KEYS = ['text', 'message', 'content', 'reply'];
const pickText = source => {
    for (const key of TEXT_KEYS) {
        const value = source?.[key];
        if (typeof value === 'string' && value.trim()) return value;
    }
    return '';
};

/**
 * 整段 JSON 解析失败后的兜底：直接按字段名把值抠出来。
 *
 * 实测最常见的坏法是值里带了没转义的英文双引号——「她发了个"蹭"过来」——整段 JSON 就作废了，
 * 可里面的内容其实完整。这里不去「修 JSON」，而是认准已知的几个字段名，
 * 每个字段的值取到下一个字段名出现之前。episode 是嵌套结构，读不准，直接不要（它本来就是附赠的）。
 */
const FIELD_RE = /"(action|activity|reason|urge|text|message|content|reply)"\s*:\s*"/g;
export const salvageFields = raw => {
    // 嵌套结构（episode / life）读不准，截掉不要；取两者里先出现的那个位置。
    const cut = ['"episode"', '"life"'].map(key => raw.indexOf(key)).filter(at => at >= 0);
    const text = cut.length ? raw.slice(0, Math.min(...cut)) : raw;
    const hits = [];
    FIELD_RE.lastIndex = 0;
    let match;
    while ((match = FIELD_RE.exec(text))) {
        hits.push({ key: match[1], keyStart: match.index, valueStart: match.index + match[0].length });
    }
    if (hits.length === 0) return null;
    const out = {};
    hits.forEach((hit, index) => {
        const next = hits[index + 1];
        const closing = text.lastIndexOf('}');
        const end = next ? next.keyStart : (closing > hit.valueStart ? closing : text.length);
        out[hit.key] = text.slice(hit.valueStart, end)
            .replace(/"\s*,?\s*$/, '')
            .replace(/\\n/g, '\n')
            .replace(/\\"/g, '"')
            .trim();
    });
    return out;
};

/**
 * 字段名后面漏了冒号和引号：实测模型会把 `"text": "刚醒…"` 写成 `"text刚醒…"`，整段 JSON 作废，
 * 那一跳本来要发的消息就丢了（2026-09-30 抓到的解析失败里三次有两次是这个）。
 * 只修键的位置（紧跟在 { 或 , 后面），正文里恰好以 text 开头的字不会被误改。
 */
const MISSING_COLON_RE = /([{,]\s*)"(action|activity|reason|urge|text|message|content|reply)(?=[^"\s:])/g;
export const repairMissingColons = raw => raw.replace(MISSING_COLON_RE, '$1"$2": "');

// 跟 drives.mjs 的 SELF_LABELS 一致（runner 不引心思引擎）
const SELF_EVENT_LABELS = new Set(['work_trouble', 'work_win', 'friend_fun', 'tired_day', 'bored', 'new_thing', 'lonely_day', 'old_memory']);

const toOutput = (parsed, { inferMissingAction = false } = {}) => {
    const body = pickText(parsed);
    const declaredAction = parsed?.action;
    // 部分 OpenAI 兼容代理会忽略 strict json_schema：其余字段和嵌套 life 都完整，
    // 却单独漏掉顶层 action。没有正文时，这一跳仍然只是过自己的生活（noop）；
    // 有正文时才按 message 收。必须至少出现一个已知心跳字段，不能把任意 JSON 当成功。
    const hasHeartbeatPayload = parsed && typeof parsed === 'object'
        && ['activity', 'reason', 'urge', 'episode', 'life', 'moments']
            .some(key => Object.prototype.hasOwnProperty.call(parsed, key));
    const action = inferMissingAction
        && (declaredAction === undefined || declaredAction === null || declaredAction === '')
        && hasHeartbeatPayload
        ? (body.trim() ? 'message' : 'noop')
        : declaredAction;
    if (action !== 'noop' && action !== 'message') return null;
    if (action === 'message' && !body.trim()) return null;
    const episode = parseEpisode(parsed.episode);
    const life = parseLife(parsed.life);
    const moments = parseMomentReactions(parsed.moments);
    return {
        ...(episode ? { episode } : {}),
        ...(life ? { life } : {}),
        ...(moments ? { moments } : {}),
        action,
        activity: String(parsed.activity ?? '').slice(0, 120),
        reason: String(parsed.reason ?? '').slice(0, 500),
        urge: parsed.urge === 'later' || parsed.urge === 'now' ? parsed.urge : 'none',
        ...(action === 'message' ? { text: body.slice(0, 2000) } : {}),
        // 你们此刻在不在一块（心思系统用）；不认识的不收
        ...(['together', 'today', 'far', 'unknown'].includes(parsed.together) ? { together: parsed.together } : {}),
        // 心思系统用的自我经历标签：只收认识的，最多三个
        ...(Array.isArray(parsed.selfEvents)
            ? { selfEvents: parsed.selfEvents.filter(label => SELF_EVENT_LABELS.has(label)).slice(0, 3) }
            : {}),
    };
};

export const parseHeartbeatOutput = raw => {
    const original = String(raw ?? '').trim();
    const text = repairMissingColons(original);
    if (!text) return { ok: false, error: '模型没有返回内容' };
    const candidates = [text];
    const block = text.match(JSON_BLOCK);
    if (block) candidates.push(block[1]);
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

    for (const candidate of candidates) {
        let parsed;
        try {
            parsed = JSON.parse(candidate);
        } catch {
            continue;
        }
        // 只有 JSON 本身完整可解析时才推断漏写的 action；残缺文本的字段兜底不能猜，
        // 否则半截输出里恰好有 activity 也会被误收成成功。
        const output = toOutput(parsed, { inferMissingAction: true });
        if (output) return { ok: true, output };
    }
    // 整段读不了：按字段名把值抠出来（多半是值里有没转义的引号）。
    const salvaged = salvageFields(text);
    const output = salvaged && toOutput(salvaged);
    if (output) return { ok: true, output };
    // 带上原文：调用方在排查开关打开时才会落库，平时直接丢掉。
    const error = ROLEPLAY_REFUSAL_RE.test(original)
        ? '模型拒绝执行角色心跳（没有返回 JSON）'
        : '模型输出解析不出合法的心跳结果';
    // 拒绝、掉格式多半是这一次的运气（中转偶尔套上别的身份、输出被截断），隔几分钟再试常常就好了
    return { ok: false, error, raw: original, retryable: true };
};

/**
 * 取出这轮回复的正文。
 *
 * 各家代理给 content 的形状不一：字符串是常见的，Claude 系经过代理时常常是
 * `[{type:'thinking',...},{type:'text',text:'{...}'}]`。整个 JSON.stringify 会把真正的
 * JSON 转义成字符串塞进数组里，两层容错都捞不出来——这是解析失败里耗时特别长的那一类。
 * 所以数组按块取 text 拼起来，thinking / reasoning 块丢掉。
 */
export const extractContentText = content => {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map(block => (typeof block === 'string' ? block : block?.text ?? ''))
            .filter(Boolean)
            .join('\n')
            .trim();
    }
    if (content && typeof content === 'object' && typeof content.text === 'string') return content.text;
    return content === null || content === undefined ? '' : JSON.stringify(content);
};

/** baseUrl 可能已经带 /chat/completions，也可能只给到 /v1，两种都收。 */
export const chatCompletionsUrl = baseUrl => {
    const trimmed = String(baseUrl).replace(/\/+$/, '');
    return /\/chat\/completions$/.test(trimmed) ? trimmed : `${trimmed}/chat/completions`;
};

export const createApiRunner = ({ config, fetchImpl = fetch }) => ({
    async run({ charId, credRef, system, user, schema, timeoutMs = 120_000 }) {
        const cred = readCredential(config, credRef);
        if (!cred) return { ok: false, error: `角色 ${charId} 还没有配 API 凭据（credRef=${credRef ?? '空'}）` };

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetchLlm(fetchImpl, chatCompletionsUrl(cred.baseUrl), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${cred.apiKey}`,
                },
                body: JSON.stringify({
                    model: cred.model,
                    messages: [
                        { role: 'system', content: system },
                        { role: 'user', content: user },
                    ],
                    // 支持的就按 schema 出；不支持的这个字段会被忽略，靠上面的容错解析兜底。
                    response_format: {
                        type: 'json_schema',
                        json_schema: { name: 'heartbeat', strict: true, schema },
                    },
                    temperature: 0.8,
                }),
                signal: controller.signal,
            });
            if (!response.ok) {
                const detail = await response.text().catch(() => '');
                // 正文可能带 Key 或整段提示词，只留状态码和很短的一截。
                // 5xx / 429 是对面忙（实测「system cpu overloaded」），过几分钟再试；
                // 404 也补：转接 AI Studio 网页的渠道会时好时坏地回「Ambiguous request」（2026-10-19 实测，同一渠道几分钟后又通了）；
                // 401 / 403（Key 错、额度用完）再试也一样，别白白多跑
                return {
                    ok: false,
                    error: `模型返回 ${response.status}：${detail.slice(0, 200)}`,
                    retryable: response.status >= 500 || response.status === 429 || response.status === 404,
                };
            }
            const data = await response.json();
            const message = data?.choices?.[0]?.message;
            // 有的代理把正文放在 reasoning_content 之外的 content 里，两个都可能为空，
            // 这时候把整条 message 交给容错解析，至少能从原文里捞出 JSON。
            const text = extractContentText(message?.content) || extractContentText(message);
            return parseHeartbeatOutput(text);
        } catch (error) {
            if (error?.name === 'AbortError') return { ok: false, error: 'timeout', retryable: true };
            // 网络没通（fetch failed）：多半是一会儿的事
            return { ok: false, error: String(error?.message || error).slice(0, 200), retryable: true };
        } finally {
            clearTimeout(timer);
        }
    },
});

/** Codex 那条路还没接：明确拒绝，不回退到别的大脑。 */
export const createCodexRunnerStub = () => ({
    async run() {
        return { ok: false, error: 'codex 运行器还没接入（1c 只做 API 角色）' };
    },
});

export const parseLife = raw => withTellLater(parseLifeFields(raw), raw);

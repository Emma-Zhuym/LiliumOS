/**
 * Claude 官方接口直连 + 提示词缓存（EM 独有，思路参考上游 c1dcae6f）。手机和 mini 共用这一份。
 *
 * 全 App 的请求都是 OpenAI 格式（/chat/completions）。地址是 api.anthropic.com，或者预设地址以 /messages 结尾时，
 * 在发出去那一刻换成 Anthropic 的 Messages 格式，回来再换回去，调用方什么都不用改。别的地址原样放行。
 *
 * - 开头的 system 进顶层 system；历史之后的 system（此刻状态、规矩）留在原位，包成一段说明跟在她的话后面，
 *   前面那一大截才稳定、缓存才读得到。缓存点打在：工具、system、第一段说明之前的最后一条历史。
 * - 采样参数一律不带（新模型带了就 400）；思考按模型换成 adaptive 或旧的预算写法；不做预填。
 * - 工具循环里要把 TA 上一轮的原始内容块（含签名思考）原样带回，放在 message.anthropic_content。
 */

const VERSION = '2023-06-01';
const CACHE = { type: 'ephemeral' };

export const isAnthropicUrl = raw => {
    let url;
    try { url = new URL(String(raw)); } catch { return false; }
    if (!/\/(?:chat\/completions|models)\/?$/.test(url.pathname)) return false;
    return url.hostname === 'api.anthropic.com' || /\/messages\/(?:chat\/completions|models)\/?$/.test(url.pathname);
};

export const anthropicUrl = raw => {
    const url = new URL(String(raw));
    const models = /\/models\/?$/.test(url.pathname);
    let base = url.pathname.replace(/\/(?:chat\/completions|models)\/?$/, '').replace(/\/messages$/, '').replace(/\/+$/, '');
    if (!base) base = '/v1';
    url.pathname = `${base}/${models ? 'models' : 'messages'}`;
    return url.href;
};

/** 4.6 起用 adaptive；更老的只认 budget_tokens。认不出版本的按新的算。 */
export const usesAdaptiveThinking = model => {
    const m = String(model || '').toLowerCase().match(/(?:opus|sonnet|haiku|fable|mythos)[-.](\d{1,2})(?!\d)(?:[-.](\d{1,2})(?!\d))?/);
    if (!m) return !/claude-[123]\b|claude-3/.test(String(model || '').toLowerCase());
    const major = Number(m[1]);
    const minor = Number(m[2] || 0);
    return major > 4 || (major === 4 && minor >= 6);
};

const toBlocks = content => {
    if (content === null || content === undefined || content === '') return [];
    if (typeof content === 'string') return content.trim() ? [{ type: 'text', text: content }] : [];
    if (!Array.isArray(content)) return [{ type: 'text', text: JSON.stringify(content) }];
    return content.flatMap(part => {
        if (typeof part === 'string') return part.trim() ? [{ type: 'text', text: part }] : [];
        if (part?.type === 'text') return part.text?.trim() ? [{ type: 'text', text: part.text }] : [];
        if (part?.type === 'image_url') {
            const link = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url;
            const data = /^data:(image\/(?:jpeg|png|gif|webp));base64,([\s\S]+)$/i.exec(link || '');
            if (data) return [{ type: 'image', source: { type: 'base64', media_type: data[1].toLowerCase(), data: data[2] } }];
            if (/^https?:/i.test(link || '')) return [{ type: 'image', source: { type: 'url', url: link } }];
            return [{ type: 'text', text: '（一张发不出来的图）' }];
        }
        return [];
    });
};

const textOf = content => toBlocks(content).map(b => b.text || '').filter(Boolean).join('\n');

const parseArgs = raw => {
    if (raw && typeof raw === 'object') return raw;
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
};

export const toAnthropicRequest = body => {
    const system = [];
    const messages = [];
    let historyEnd = null;
    let sawNote = false;
    const push = (role, blocks) => {
        if (!blocks.length) return;
        const last = messages[messages.length - 1];
        if (last?.role === role) last.content.push(...blocks);
        else messages.push({ role, content: [...blocks] });
        if (!sawNote) historyEnd = blocks[blocks.length - 1];
    };
    for (const m of body.messages || []) {
        if (m.role === 'system' || m.role === 'developer') {
            if (!messages.length) { system.push(...toBlocks(m.content)); continue; }
            const text = textOf(m.content);
            if (!text) continue;
            sawNote = true;
            push('user', [{ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` }]);
        } else if (m.role === 'tool') {
            push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: textOf(m.content) || '（空）' }]);
        } else if (m.role === 'assistant') {
            push('assistant', Array.isArray(m.anthropic_content) ? structuredClone(m.anthropic_content) : [
                ...toBlocks(m.content),
                ...(m.tool_calls || []).map(c => ({ type: 'tool_use', id: c.id, name: c.function?.name, input: parseArgs(c.function?.arguments) })),
            ]);
        } else {
            push('user', toBlocks(m.content));
        }
    }
    // 第一条必须是 user；最后一条不能是 assistant（预填会 400）
    if (messages[0]?.role !== 'user') messages.unshift({ role: 'user', content: [{ type: 'text', text: '（接着之前的对话）' }] });
    if (messages[messages.length - 1].role === 'assistant') messages.push({ role: 'user', content: [{ type: 'text', text: '（对方还没说话，轮到你）' }] });
    if (sawNote) system.push({ type: 'text', text: '对话里 <system-reminder> 包着的是程序给你的说明，不是对方说的话；照着做，不要提到它。' });

    const schema = body.response_format?.json_schema?.schema;
    if (body.response_format?.type === 'json_schema' || body.response_format?.type === 'json_object') {
        system.push({ type: 'text', text: `只输出一个 JSON，不要代码块和别的话。${schema ? `\n格式（JSON Schema）：${JSON.stringify(schema)}` : ''}` });
    }
    const tools = (body.tools || []).filter(t => t.type === 'function' && t.function?.name).map(t => ({
        name: t.function.name, description: t.function.description || '', input_schema: t.function.parameters || { type: 'object', properties: {} },
    }));
    if (tools.length) tools[tools.length - 1].cache_control = CACHE;
    if (system.length) system[system.length - 1].cache_control = CACHE;
    if (historyEnd && !/thinking/.test(historyEnd.type)) historyEnd.cache_control = CACHE;

    const model = String(body.model || '').replace(/-thinking$/i, ''); // 中转站的约定后缀，官方不认
    const adaptive = usesAdaptiveThinking(model);
    const wanted = body.thinking || body.extra_body?.thinking;
    const wantsThinking = !!wanted && wanted.type !== 'disabled';
    const asked = body.max_tokens ?? body.max_completion_tokens ?? 8000;
    // 新模型常开思考，思考也占输出上限，8000 容易写一半被截
    const maxTokens = adaptive ? Math.max(asked, 16000) : asked;
    const request = { model, max_tokens: maxTokens, messages, stream: body.stream === true };
    if (system.length) request.system = system;
    if (tools.length) request.tools = tools;
    if (tools.length && (body.tool_choice === 'none' || body.tool_choice === 'auto')) request.tool_choice = { type: body.tool_choice };
    if (body.stop) request.stop_sequences = [].concat(body.stop);
    if (wantsThinking && adaptive) {
        request.thinking = { type: 'adaptive', display: 'summarized' };
        if (['low', 'medium', 'high'].includes(body.reasoning_effort)) request.output_config = { effort: body.reasoning_effort };
    } else if (wantsThinking && maxTokens > 1100) {
        request.thinking = { type: 'enabled', budget_tokens: Math.min(4000, maxTokens - 1) };
        if (request.thinking.budget_tokens < 1024) delete request.thinking;
    }
    return request;
};

const FINISH = { tool_use: 'tool_calls', max_tokens: 'length', model_context_window_exceeded: 'length', refusal: 'content_filter' };
const finishOf = reason => FINISH[reason] || 'stop';

export const toOpenAiUsage = (usage = {}) => {
    const read = usage.cache_read_input_tokens || 0;
    const write = usage.cache_creation_input_tokens || 0;
    const prompt = (usage.input_tokens || 0) + read + write;
    const completion = usage.output_tokens || 0;
    return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, prompt_tokens_details: { cached_tokens: read }, cache_creation_input_tokens: write };
};

const assistantMessage = blocks => {
    const thinking = blocks.filter(b => b.type === 'thinking').map(b => b.thinking || '').filter(Boolean).join('\n');
    const calls = blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
    return {
        role: 'assistant',
        content: blocks.filter(b => b.type === 'text').map(b => b.text).join(''),
        ...(thinking ? { reasoning_content: thinking } : {}),
        ...(calls.length ? { tool_calls: calls, anthropic_content: blocks } : {}),
    };
};

export const fromAnthropicMessage = data => ({
    id: data.id, object: 'chat.completion', model: data.model,
    choices: [{ index: 0, finish_reason: finishOf(data.stop_reason), message: assistantMessage(data.content || []) }],
    usage: toOpenAiUsage(data.usage),
});

const errorText = error => [error?.message, error?.type && `[${error.type}]`].filter(Boolean).join(' ') || 'Anthropic 返回错误';

/** SSE 逐段换成 OpenAI 的 chunk。没等到 message_stop 就断了算失败，别当写完了。 */
export const convertStream = response => {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const blocks = [];
    const json = [];
    const toolIndex = new Map();
    let meta = {};
    let usage = {};
    let stopReason = null;
    let stopped = false;
    let buffer = '';
    const chunk = (delta, finish = null) => encoder.encode(`data: ${JSON.stringify({
        id: meta.id, object: 'chat.completion.chunk', model: meta.model,
        choices: [{ index: 0, delta, finish_reason: finish }],
        ...(finish ? { usage: toOpenAiUsage(usage) } : {}),
    })}\n\n`);
    const handle = (event, controller) => {
        const i = event.index;
        if (event.type === 'error') throw new Error(`API Error: ${errorText(event.error)}`);
        if (event.type === 'message_start') {
            meta = event.message || {};
            usage = { ...meta.usage };
            controller.enqueue(chunk({ role: 'assistant' }));
        } else if (event.type === 'content_block_start') {
            blocks[i] = structuredClone(event.content_block);
            json[i] = '';
            if (blocks[i].type === 'tool_use') {
                toolIndex.set(i, toolIndex.size);
                controller.enqueue(chunk({ tool_calls: [{ index: toolIndex.get(i), id: blocks[i].id, type: 'function', function: { name: blocks[i].name, arguments: '' } }] }));
            }
        } else if (event.type === 'content_block_delta') {
            const d = event.delta || {};
            if (d.type === 'text_delta') { blocks[i].text = (blocks[i].text || '') + d.text; controller.enqueue(chunk({ content: d.text })); }
            else if (d.type === 'thinking_delta') { blocks[i].thinking = (blocks[i].thinking || '') + d.thinking; controller.enqueue(chunk({ reasoning_content: d.thinking })); }
            else if (d.type === 'signature_delta') blocks[i].signature = (blocks[i].signature || '') + d.signature;
            else if (d.type === 'input_json_delta') {
                json[i] += d.partial_json;
                controller.enqueue(chunk({ tool_calls: [{ index: toolIndex.get(i), function: { arguments: d.partial_json } }] }));
            }
        } else if (event.type === 'content_block_stop') {
            if (blocks[i]?.type === 'tool_use') blocks[i].input = parseArgs(json[i]);
        } else if (event.type === 'message_delta') {
            usage = { ...usage, ...event.usage };
            stopReason = event.delta?.stop_reason ?? stopReason;
        } else if (event.type === 'message_stop') {
            stopped = true;
            const full = blocks.filter(Boolean);
            controller.enqueue(chunk(toolIndex.size ? { anthropic_content: full } : {}, finishOf(stopReason)));
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        }
    };
    const reader = response.body.getReader();
    const stream = new ReadableStream({
        async start(controller) {
            try {
                for (;;) {
                    const { value, done } = await reader.read();
                    buffer += decoder.decode(value, { stream: !done });
                    const lines = buffer.split('\n');
                    buffer = done ? '' : lines.pop();
                    for (const line of lines) if (line.startsWith('data:')) handle(JSON.parse(line.slice(5)), controller);
                    if (done) break;
                }
                if (!stopped) throw new Error('Claude 的回复中途断了，没收到结尾');
                controller.close();
            } catch (error) {
                controller.error(error);
                reader.cancel().catch(() => {});
            }
        },
        cancel: reason => reader.cancel(reason),
    });
    return new Response(stream, { status: response.status, headers: { 'content-type': 'text/event-stream' } });
};

/** 一律走这里发：是 Claude 的地址就转换，不是就原样发。不重试、不换线路。 */
export const fetchLlm = async (transport, resource, init = {}) => {
    const raw = typeof resource === 'string' ? resource : resource?.url ?? String(resource);
    if (!isAnthropicUrl(raw)) return transport(resource, init);
    const method = String(init.method || 'GET').toUpperCase();
    const isModels = /\/models\/?$/.test(new URL(raw).pathname);
    if (method === 'POST' ? isModels || typeof init.body !== 'string' : !isModels) return transport(resource, init);
    const headers = new Headers(init.headers);
    const key = headers.get('x-api-key') || (headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    headers.delete('authorization');
    headers.set('x-api-key', key);
    headers.set('anthropic-version', VERSION);
    if (typeof window !== 'undefined') headers.set('anthropic-dangerous-direct-browser-access', 'true');
    if (method !== 'POST') return transport(anthropicUrl(raw), { ...init, headers });
    const request = toAnthropicRequest(JSON.parse(init.body));
    const response = await transport(anthropicUrl(raw), { ...init, method, headers, body: JSON.stringify(request) });
    if (!response.ok) return response;
    if ((response.headers.get('content-type') || '').includes('event-stream')) return convertStream(response);
    const data = await response.json();
    if (data?.type === 'error') {
        return new Response(JSON.stringify({ error: { message: errorText(data.error) } }), { status: 502, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify(fromAnthropicMessage(data)), { status: response.status, headers: { 'content-type': 'application/json' } });
};

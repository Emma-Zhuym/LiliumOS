import test from 'node:test';
import assert from 'node:assert/strict';
import { anthropicUrl, convertStream, fetchLlm, isAnthropicUrl, toAnthropicRequest, usesAdaptiveThinking } from './anthropic.mjs';

test('只认官方地址和 /messages 结尾的中转', () => {
    assert.equal(isAnthropicUrl('https://api.anthropic.com/v1/chat/completions'), true);
    assert.equal(isAnthropicUrl('https://relay.example/v1/messages/chat/completions'), true);
    assert.equal(isAnthropicUrl('https://relay.example/v1/chat/completions'), false);
    assert.equal(isAnthropicUrl('https://api.anthropic.com/v1/files'), false);
    assert.equal(anthropicUrl('https://api.anthropic.com/chat/completions'), 'https://api.anthropic.com/v1/messages');
    assert.equal(anthropicUrl('https://r.example/x/messages/chat/completions'), 'https://r.example/x/messages');
    assert.equal(anthropicUrl('https://api.anthropic.com/v1/models'), 'https://api.anthropic.com/v1/models');
});

test('哪些模型用 adaptive', () => {
    for (const m of ['claude-opus-5-5', 'claude-sonnet-4-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-7']) assert.equal(usesAdaptiveThinking(m), true, m);
    for (const m of ['claude-haiku-4-5', 'claude-sonnet-4-5-20250929', 'claude-opus-4-20250514', 'claude-3-5-sonnet-20241022']) assert.equal(usesAdaptiveThinking(m), false, m);
});

test('system、末尾说明、缓存点、采样参数、预填', () => {
    const r = toAnthropicRequest({
        model: 'claude-opus-5-5-thinking', temperature: 0.8, top_p: 0.9, max_tokens: 8000, thinking: { type: 'enabled', budget_tokens: 4000 }, reasoning_effort: 'medium',
        messages: [
            { role: 'system', content: '人设' }, { role: 'assistant', content: '早' }, { role: 'user', content: '在吗' }, { role: 'user', content: '喂' },
            { role: 'system', content: '现在八点' },
        ],
    });
    assert.equal(r.model, 'claude-opus-5-5');
    assert.equal('temperature' in r || 'top_p' in r, false);
    assert.deepEqual(r.thinking, { type: 'adaptive', display: 'summarized' });
    assert.deepEqual(r.output_config, { effort: 'medium' });
    assert.equal(r.max_tokens, 16000);
    assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user']);
    const last = r.messages[2].content;
    assert.deepEqual(last.map(b => b.text), ['在吗', '喂', '<system-reminder>\n现在八点\n</system-reminder>']);
    assert.ok(last[1].cache_control);
    assert.equal(last[2].cache_control, undefined);
    assert.ok(r.system.at(-1).cache_control);
    assert.equal(toAnthropicRequest({ model: 'claude-haiku-5-5', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }).messages.at(-1).role, 'user');
});

test('老模型用预算，图片和工具来回', () => {
    const r = toAnthropicRequest({
        model: 'claude-haiku-4-5', max_tokens: 3000, thinking: { type: 'enabled' },
        tools: [{ type: 'function', function: { name: 'look', parameters: { type: 'object' } } }],
        messages: [
            { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }] },
            { role: 'assistant', content: 'x', tool_calls: [], anthropic_content: [{ type: 'thinking', thinking: 't', signature: 's' }, { type: 'tool_use', id: '1', name: 'look', input: {} }] },
            { role: 'tool', tool_call_id: '1', content: '结果' },
        ],
    });
    assert.deepEqual(r.thinking, { type: 'enabled', budget_tokens: 2999 });
    assert.equal(r.messages[0].content[0].source.media_type, 'image/png');
    assert.equal(r.messages[1].content[0].signature, 's');
    assert.equal(r.messages[2].content[0].tool_use_id, '1');
    assert.equal(r.tools[0].name, 'look');
});

test('请求头、回包换回 OpenAI 格式、缓存用量', async () => {
    let seen;
    const transport = async (url, init) => {
        seen = { url, headers: new Headers(init.headers), body: JSON.parse(init.body) };
        return new Response(JSON.stringify({
            id: 'm', type: 'message', model: 'claude-opus-5-5', stop_reason: 'tool_use',
            content: [{ type: 'thinking', thinking: '想', signature: 'g' }, { type: 'text', text: '好' }, { type: 'tool_use', id: 't', name: 'look', input: { a: 1 } }],
            usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5, output_tokens: 7 },
        }), { headers: { 'content-type': 'application/json' } });
    };
    const res = await fetchLlm(transport, 'https://api.anthropic.com/v1/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer k' }, body: JSON.stringify({ model: 'claude-opus-5-5', messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(seen.headers.get('x-api-key'), 'k');
    assert.equal(seen.headers.get('authorization'), null);
    const data = await res.json();
    const { message, finish_reason } = data.choices[0];
    assert.equal(finish_reason, 'tool_calls');
    assert.equal(message.content, '好');
    assert.equal(message.reasoning_content, '想');
    assert.equal(message.tool_calls[0].function.arguments, '{"a":1}');
    assert.equal(message.anthropic_content.length, 3);
    assert.equal(data.usage.prompt_tokens, 105);
    assert.equal(data.usage.prompt_tokens_details.cached_tokens, 90);
});

const sse = events => {
    const bytes = new TextEncoder().encode(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
    return new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } }));
};

test('流式：切碎的中文也拼得回来，没收到结尾算断', async () => {
    const events = [
        { type: 'message_start', message: { id: 'm', model: 'c', usage: { input_tokens: 3 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '你好呀' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
        { type: 'message_stop' },
    ];
    const text = await convertStream(sse(events)).text();
    const chunks = text.split('\n\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)));
    assert.equal(chunks.map(c => c.choices[0].delta.content || '').join(''), '你好呀');
    assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop');
    assert.equal(chunks.at(-1).usage.total_tokens, 7);
    assert.ok(text.endsWith('data: [DONE]\n\n'));
    await assert.rejects(convertStream(sse(events.slice(0, 4))).text(), /断了/);
});

test('别的地址原样放行', async () => {
    const init = { method: 'POST', body: '{}' };
    let args;
    await fetchLlm(async (...a) => { args = a; return new Response('{}'); }, 'https://relay.example/v1/chat/completions', init);
    assert.deepEqual(args, ['https://relay.example/v1/chat/completions', init]);
});

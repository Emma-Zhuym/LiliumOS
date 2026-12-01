// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { stripMemoryDates } from './emMemoryDates';
import { normalizeVoiceTags } from './sanitize';
import { parseSnippet } from './searchSnippet';
import { toolTurnContinuation } from './toolCallCompat';
import { formatMemoryDateWithDistance } from './memoryPalace/memoryDate';

describe('见面关时间感知：记忆里的日期抹掉', () => {
    it('程序标注的日期去掉，正文留着', () => {
        const d = formatMemoryDateWithDistance(Date.now());
        const text = `(${d}, 重要性: 7)\n她说想看雪\n- [${d}] 一起做饭（剩余 3 天）\n_整合回忆_ (${d}, 重要性 8, 已压缩 2 次)\n昨天〔2026年9月15日〕下雨`;
        const out = stripMemoryDates(text);
        expect(out).not.toMatch(/\d{4}年|距今|今天|剩余/);
        for (const keep of ['(重要性: 7)', '她说想看雪', '- 一起做饭', '(重要性 8, 已压缩 2 次)', '昨天下雨']) expect(out).toContain(keep);
    });
});

describe('字幕写进语音里', () => {
    it('挪到语音后面，属性保留', () => {
        expect(normalizeVoiceTags('<语音 emotion="happy">Hi<字幕>你好</字幕></语音>')).toBe('<语音 emotion="happy">Hi</语音>\n<字幕>你好</字幕>');
    });
    it('本来就规范的不动', () => {
        const ok = '<语音>Hi</语音>\n<字幕>你好</字幕>';
        expect(normalizeVoiceTags(ok)).toBe(ok);
    });
});

describe('其余', () => {
    it('搜索摘要只留文字和加粗', () => {
        expect(parseSnippet('a <strong>b</strong><img src=x onerror=alert(1)><script>x</script>c')).toEqual([
            { text: 'a ', bold: false }, { text: 'b', bold: true }, { text: 'c', bold: false },
        ]);
    });
    it('后端给过思考才带回', () => {
        expect(toolTurnContinuation({ reasoning_content: '想' })).toEqual({ reasoning_content: '想' });
        expect(toolTurnContinuation({ content: 'x' })).toEqual({});
    });
});

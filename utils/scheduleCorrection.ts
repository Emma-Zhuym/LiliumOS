// [EM-START: schedule-correction]
/**
 * 日程「哪里错了 → 带着这句话重新生成」（阿萌 2026-12-07）。
 *
 * 起因：聊天里写清楚了「我明天考试」，日程却一遍遍写成今天考，单纯重新生成怎么刷都改不掉。
 * 一是模型拿聊天里的「明天 / 今天」直接对今天的日期，没按那句话是哪天说的去折算；
 * 二是角色开了自定义时区时，「今天」是角色那边的日历日，可能已经是阿萌那边的明天了，提示词没说清。
 *
 * 纠正写在当天的日程上（DailySchedule.corrections），之后同一天换风格、调密度、改作息、
 * 再点重新生成都会继续带着，不会一刷又错回去。跨天就自然不带了。
 */

import type { DailySchedule } from '../types';

export const SCHEDULE_CORRECTION_MAX_LEN = 300;
export const SCHEDULE_CORRECTIONS_KEEP = 5;

/** 把新的一句纠正并进已有的，去空去重，只留最近几条。 */
export const mergeScheduleCorrections = (existing: string[] | undefined, next?: string): string[] => {
    const all = [...(existing || [])];
    const trimmed = next?.trim().slice(0, SCHEDULE_CORRECTION_MAX_LEN);
    if (trimmed) all.push(trimmed);
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const item of all) {
        const t = item.trim();
        if (!t || seen.has(t)) continue;
        seen.add(t);
        deduped.push(t);
    }
    return deduped.slice(-SCHEDULE_CORRECTIONS_KEEP);
};

/** 同一天的旧日程才继承纠正；跨天的旧话不该管今天。 */
export const carriedCorrections = (previous: DailySchedule | null | undefined, today: string): string[] =>
    previous && previous.date === today ? (previous.corrections || []) : [];

/**
 * 写进生成提示词的日期规则。每次都带：聊天里的相对日期要按那条消息自己的日期算。
 * differentTimeZone：角色开了自定义时区且和本机不同（双城时钟已在开头「当前时间」里，这里只指过去）。
 */
export const buildScheduleDateAnchor = (today: string, userName: string, differentTimeZone: boolean): string => {
    const lines = [
        `### 日期对齐（先看这个）`,
        `下面说的「今天」= ${today}（${chineseDateKey(today)}）。`,
        `聊天记录里「今天 / 明天 / 后天 / 昨天 / 下周X」这类说法，按**那条消息自己的日期**折算成具体哪一天，再和 ${today} 比：`,
        `- 前一天说的「明天」才是今天；今天说的「明天」是明天，今天的日程里只能写成「明天要……」的准备或惦记，不能写成今天在做。`,
        `- 「${userName}」的考试、面试、出行之类的安排也一样，日子对不上就别挪到今天。`,
        `- 记忆宫殿里的📌便利贴和记忆写了具体日期的，以那个日期为准；方括号里的是记下这条的日期，不是事情发生的日期。`,
        // 2026-12-07：错日程「停车场等萌萌考完」注入聊天 → 角色回「在车上晒太阳」→ 重新生成又拿这句当证据补回整套考试。
        `- 「${userName}」的安排只看 ${userName} 自己说的、便利贴和记忆。你自己今天在聊天里说的「我在干嘛」，是照着之前那版日程说的，那版可能就是错的——不能拿来证明 ${userName} 今天有什么安排。`,
    ];
    if (differentTimeZone) {
        lines.push(`- 「${userName}」和你不在同一个时区（两边的钟见开头「当前时间」）。ta 说的「今天 / 明天」按 ta 那边的日历算，先换成具体日期，再看落在你这边的哪一天。`);
    }
    return `${lines.join('\n')}\n`;
};

const chineseDateKey = (key: string): string => {
    const [y, m, d] = key.split('-').map(Number);
    return y && m && d ? `${y}年${m}月${d}日` : key;
};

/**
 * 逼模型先把日期写出来再排日程（2026-12-07：只给规则、只给纠正，模型照样把明天的考试排成今天）。
 * 先写「这件事是几号、是不是今天」，后面的 slot 就得跟自己写下的对上；结果也显示给阿萌看，
 * 一眼分得清是日期算错了，还是根本没理纠正。
 */
export const buildDateCheckInstruction = (today: string, userName: string): string => `
### 输出要求补充：先对日期
输出的 JSON **第一个字段**必须是 "dateCheck"（数组，最多 6 条），然后才是其它字段。
把聊天记录、便利贴、记忆、「${userName}」的纠正里提到的**有具体日子的安排**（考试、上班、约会、出行、截止日……，${userName}的和你自己的都算）逐条写成：
"事情 → 具体日期 YYYY-MM-DD → 今天 / 不是今天"，例如 "${userName}考试 → 2026-12-08 → 不是今天"。今天是 ${today}。
写完 dateCheck 再排 slots：标了「不是今天」的事，slots 里不许写成今天在做。没有这类安排就写空数组 []。
`;

/** 从模型输出里取 dateCheck，只收字符串，截短，最多 6 条。 */
export const parseDateCheck = (raw: unknown): string[] =>
    Array.isArray(raw)
        ? raw.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim().slice(0, 120)).slice(0, 6)
        : [];

/** 纠正单独作为一条 system 消息发：埋在几万字的 user prompt 末尾，长上下文时容易被淹掉。 */
export const buildCorrectionSystemMessage = (corrections: string[], userName: string): string =>
    corrections.length === 0 ? '' : `生成日程时必须遵守「${userName}」亲口给出的以下更正，它们优先于聊天记录、记忆和你自己的推断：\n${corrections.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;

/** 用户指出的错误 + 上一版的样子。放在 prompt 最后，离输出最近，模型最不容易忽略。 */
export const buildScheduleCorrectionBlock = (
    corrections: string[],
    previous: DailySchedule | null | undefined,
    userName: string,
): string => {
    if (corrections.length === 0) return '';
    const prevLines = previous?.slots?.length
        ? previous.slots.map(s => `- ${s.startTime} ${s.activity}${s.description ? `：${s.description}` : ''}`).join('\n')
        : '';
    return `

## 「${userName}」指出上一版日程有错，这次必须改正
${corrections.map((c, i) => `${i + 1}. ${c}`).join('\n')}

以上是「${userName}」亲口说的事实，优先级高于你从聊天记录里的推断。逐条改正，不要再犯；没被指出的部分可以保留原来的安排。
注意：你今天在聊天里说过的自己在做什么（比如在车上、在等人），是照着下面这版错日程说的，**不算证据**，跟着错的那部分一起改掉，别再顺着它把错的安排补回来。${prevLines ? `\n\n上一版日程（有错，仅供对照）：\n${prevLines}` : ''}
`;
};
// [EM-END: schedule-correction]

/**
 * 「情绪相近」连线的上限（EM 独有，links.ts 的 [EM: emotional-link-cap]）。
 *
 * 原来每条新记忆跟所有心情差不多的旧记忆都连，没有上限：阿萌 4,144 条记忆连出 88.7 万条（2026-12-01）。
 * 连线只用来在直接找到的（平时最多 15 条）之外补 3 条联想，所以每条留最强的 20 条就够：
 * 最坏情况下 14 条的另一头已经被找出来，还剩 6 条，比要补的 3 条多。
 *
 * 强度常常并列（同一种心情就是同一个数）。并列时优先隔了一天以上、时间最近的：
 * 一天内的归「时间相邻」管，情绪线该带出「另一次这样的心情」。
 */
export const EMOTIONAL_LINK_CAP = 20;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface EmotionalCandidate {
    strength: number;
    /** 两头相隔多久，毫秒，不分先后。 */
    gapMs: number;
    /** 另一头归档了，补不进来。 */
    archived: boolean;
}

/** 排在前面的先留。强度按千分之一算并列，免得浮点尾数定输赢。 */
export function compareEmotional(a: EmotionalCandidate, b: EmotionalCandidate): number {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    const sa = Math.round(a.strength * 1000), sb = Math.round(b.strength * 1000);
    if (sa !== sb) return sb - sa;
    const na = a.gapMs < DAY_MS, nb = b.gapMs < DAY_MS;
    if (na !== nb) return na ? 1 : -1;
    return a.gapMs - b.gapMs;
}

export function topEmotional<T extends EmotionalCandidate>(list: T[], cap = EMOTIONAL_LINK_CAP): T[] {
    return [...list].sort(compareEmotional).slice(0, cap);
}

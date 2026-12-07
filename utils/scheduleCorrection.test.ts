import { describe, expect, it } from 'vitest';
import type { DailySchedule } from '../types';
import {
    SCHEDULE_CORRECTIONS_KEEP,
    buildScheduleCorrectionBlock,
    buildScheduleDateAnchor,
    carriedCorrections,
    mergeScheduleCorrections,
} from './scheduleCorrection';

const schedule = (date: string, corrections?: string[]): DailySchedule => ({
    id: `c_${date}`, charId: 'c', date, generatedAt: 0, corrections,
    slots: [{ startTime: '09:00', activity: '陪她去考场', description: '她今天考试' }],
});

describe('scheduleCorrection', () => {
    it('merges, trims, dedupes and keeps the latest few', () => {
        expect(mergeScheduleCorrections(['a'], '  b ')).toEqual(['a', 'b']);
        expect(mergeScheduleCorrections(['a'], 'a')).toEqual(['a']);
        expect(mergeScheduleCorrections(undefined, '   ')).toEqual([]);
        const many = Array.from({ length: 8 }, (_, i) => `x${i}`);
        expect(mergeScheduleCorrections(many, 'last')).toHaveLength(SCHEDULE_CORRECTIONS_KEEP);
        expect(mergeScheduleCorrections(many, 'last').at(-1)).toBe('last');
    });

    it('only carries corrections from the same day', () => {
        expect(carriedCorrections(schedule('2026-12-07', ['明天考试']), '2026-12-07')).toEqual(['明天考试']);
        expect(carriedCorrections(schedule('2026-12-06', ['明天考试']), '2026-12-07')).toEqual([]);
        expect(carriedCorrections(null, '2026-12-07')).toEqual([]);
    });

    it('correction block lists the user words and the previous slots', () => {
        const block = buildScheduleCorrectionBlock(['我是明天考试'], schedule('2026-12-07'), '阿萌');
        expect(block).toContain('1. 我是明天考试');
        expect(block).toContain('09:00 陪她去考场：她今天考试');
        expect(buildScheduleCorrectionBlock([], schedule('2026-12-07'), '阿萌')).toBe('');
    });

    it('date anchor mentions time zone only when they differ', () => {
        expect(buildScheduleDateAnchor('2026-12-07', '阿萌', false)).toContain('2026-12-07');
        expect(buildScheduleDateAnchor('2026-12-07', '阿萌', false)).not.toContain('时区');
        expect(buildScheduleDateAnchor('2026-12-07', '阿萌', true)).toContain('时区');
    });
});

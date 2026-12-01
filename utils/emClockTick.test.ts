import { describe, expect, it } from 'vitest';
import { keepSameMinute } from './emClockTick';

describe('keepSameMinute', () => {
    const at = (hours: number, minutes: number, day = 'Mon') => ({ hours, minutes, day });

    it('分钟没变时还给同一个对象，不触发重画', () => {
        const prev = at(9, 30);
        expect(keepSameMinute(prev, at(9, 30))).toBe(prev);
    });

    it('分、时、星期任意一个变了就用新的', () => {
        const prev = at(9, 30);
        for (const next of [at(9, 31), at(10, 30), at(9, 30, 'Tue')]) {
            expect(keepSameMinute(prev, next)).toBe(next);
        }
    });
});

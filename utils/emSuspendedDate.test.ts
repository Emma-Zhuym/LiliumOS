import { afterEach, describe, expect, it } from 'vitest';
import { getSuspendedDate, resumableDate, setSuspendedDate, type SuspendedDate } from './emSuspendedDate';

const date = { charId: 'a', charName: '他', cameFromChat: false, peekStatus: '', state: {} as any, draft: '没写完', lastAssistant: 'x' } as SuspendedDate;

describe('见面挂起', () => {
    afterEach(() => setSuspendedDate(null));
    it('从桌面或同一个角色进来就回去，去别的角色 / 剧情番外不恢复', () => {
        expect(resumableDate(null, false)).toBeNull();
        setSuspendedDate(date);
        expect(resumableDate(null, false)).toBe(date);
        expect(resumableDate('a', false)).toBe(date);
        expect(resumableDate('b', false)).toBeNull();
        expect(resumableDate(null, true)).toBeNull();
        setSuspendedDate(null);
        expect(getSuspendedDate()).toBeNull();
    });
});

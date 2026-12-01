import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import { createMessageWindow, WINDOW_TAIL } from './emMessageWindow';

const row = (id: number, content = `${id}`) => ({ id, content } as Message);

describe('回复期间的消息窗口', () => {
    it('第二次起只读尾巴，结果和整窗重读一样', async () => {
        let rows = Array.from({ length: 300 }, (_, i) => row(i + 1));
        const recent = vi.fn(async (n: number) => rows.slice(-n));
        const read = createMessageWindow(recent);
        await read();
        rows = [...rows, row(301), row(302)].map(m => (m.id === 298 ? row(298, '改了') : m));
        expect(await read()).toEqual(rows.slice(-200));
        expect(recent.mock.calls.map(c => c[0])).toEqual([200, WINDOW_TAIL]);
    });

    it('尾巴接不上就整窗重读', async () => {
        let rows = Array.from({ length: 10 }, (_, i) => row(i + 1));
        const recent = vi.fn(async (n: number) => rows.slice(-n));
        const read = createMessageWindow(recent);
        await read();
        rows = Array.from({ length: 300 }, (_, i) => row(i + 1));
        expect(await read()).toEqual(rows.slice(-200));
    });
});

/**
 * 见面挂起（EM 独有，思路参考上游 03889c9c；「离开提醒」没要）。
 *
 * 见面中途切去别的 App，这场见面留在内存里，顶上一条「见面中」，点一下回到原来的画面、
 * 没写完的话也在。点「离开」或返回退出才算结束。只在内存：刷新以后靠原来的存档「继续上次」。
 */
import { useSyncExternalStore } from 'react';
import type { DateState } from '../types';

export interface SuspendedDate {
    charId: string;
    charName: string;
    cameFromChat: boolean;
    peekStatus: string;
    state: DateState;
    draft: string;
    /** 挂起时画面上最后一条 TA 的话，回来后一样就不重播 */
    lastAssistant: string;
    /** 挂起时还没回来的那次回复 */
    pending?: Promise<unknown>;
}

let current: SuspendedDate | null = null;
const listeners = new Set<() => void>();

export function setSuspendedDate(next: SuspendedDate | null): void {
    if (current === next) return;
    current = next;
    listeners.forEach(fn => fn());
}

export const getSuspendedDate = (): SuspendedDate | null => current;

/** 打开见面时：指定了别的角色、或要去剧情 / 番外，就不恢复。 */
export function resumableDate(requestedCharId: string | null | undefined, otherSurface: boolean): SuspendedDate | null {
    if (!current || otherSurface) return null;
    return requestedCharId && requestedCharId !== current.charId ? null : current;
}

export function useSuspendedDate(): SuspendedDate | null {
    return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getSuspendedDate, () => null);
}

import type { VirtualTime } from '../types';

/**
 * 系统时钟只精确到分钟。每秒都换一个新对象，会让所有 useOS() 的界面跟着重画，
 * 所以分钟没变就还给原来那个对象，React 会跳过这次更新。
 */
export const keepSameMinute = (prev: VirtualTime, next: VirtualTime): VirtualTime =>
    prev.hours === next.hours && prev.minutes === next.minutes && prev.day === next.day ? prev : next;

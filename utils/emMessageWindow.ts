/**
 * 回复一条条落库时，界面要的「最近 200 条」不用每条都从库里重读（EM 独有，思路参考上游 fd7e762f）。
 *
 * 一轮回复里第一次读满一整窗，之后只读最后几十条再接上。读到的结果和整窗重读一样；
 * 更早的消息在这几秒里被改、被删不会反映出来，一轮结束时本来就会整窗读一次。
 */
import type { Message } from '../types';

export const WINDOW_TAIL = 40;

export function createMessageWindow(recent: (limit: number) => Promise<Message[]>, size = 200): () => Promise<Message[]> {
    let cached: Message[] = [];
    return async () => {
        if (cached.length > 0) {
            const tail = await recent(WINDOW_TAIL);
            const first = tail[0]?.id;
            // 尾巴跟上次接得上才拼；接不上（中间一下多出几十条）就整窗重读
            if (first != null && cached.some(m => m.id === first)) {
                cached = [...cached.filter(m => m.id < first), ...tail].slice(-size);
                return cached;
            }
        }
        cached = await recent(size);
        return cached;
    };
}

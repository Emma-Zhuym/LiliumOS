/**
 * 手动改 TA 当前的情绪和心声（EM 独有，思路参考上游 9470c4f2 的角色名片情绪编辑）。
 *
 * 情绪 API 判错时她自己改。改完按剩下的情绪重新拼一段「情绪底色」给下一轮——原来那段是模型写的，
 * 还按旧的说，跟改过的会打架。之后的情绪评估照样可以写新的。
 */
import type { CharacterBuff, CharacterProfile } from '../types';
import { lastInnerStateKey } from './emotionApply';

export const EMOTION_LABEL_MAX = 20;
export const EMOTION_TEXT_MAX = 300;

const DOTS: Record<1 | 2 | 3, string> = { 1: '●○○（淡淡的）', 2: '●●○（明显）', 3: '●●●（很强）' };

export function buildBuffInjection(buffs: CharacterBuff[]): string {
    if (buffs.length === 0) return '';
    return ['### [当前情绪底色]', ...buffs.map(b => `- ${b.label} 强度 ${DOTS[b.intensity]}${b.description?.trim() ? `：${b.description.trim()}` : ''}`)].join('\n');
}

export function editBuff(char: Pick<CharacterProfile, 'activeBuffs'>, id: string, patch: Partial<Pick<CharacterBuff, 'label' | 'description' | 'intensity'>> | null): Pick<CharacterProfile, 'activeBuffs' | 'buffInjection'> {
    const activeBuffs = (char.activeBuffs || []).flatMap(b => {
        if (b.id !== id) return [b];
        if (!patch) return [];
        const label = (patch.label ?? b.label).trim().slice(0, EMOTION_LABEL_MAX) || b.label;
        return [{ ...b, ...patch, label, description: (patch.description ?? b.description ?? '').trim().slice(0, EMOTION_TEXT_MAX) || undefined }];
    });
    return { activeBuffs, buffInjection: buildBuffInjection(activeBuffs) };
}

/** 改心声：查手机、桌面读的是这份缓存，聊天下一轮靠事件接住。空 = 删掉。 */
export function saveInnerState(charId: string, text: string): void {
    const innerState = text.trim().slice(0, EMOTION_TEXT_MAX);
    try {
        if (innerState) localStorage.setItem(lastInnerStateKey(charId), innerState);
        else localStorage.removeItem(lastInnerStateKey(charId));
    } catch { /* 存不下就只改这一轮 */ }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('emotion-innerstate-updated', { detail: { charId, innerState, edited: true } }));
    }
}

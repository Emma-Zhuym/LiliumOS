/** 长按顶栏的情绪标签：改名字、强度、说明，或者删掉；顺手能改 TA 这会儿的心声。 */
import React, { useEffect, useState } from 'react';
import type { CharacterBuff } from '../../types';
import { F, HUE, R, STATUS } from '../../utils/clayTokens';
import { EMOTION_LABEL_MAX, EMOTION_TEXT_MAX } from '../../utils/emEmotionEdit';
import { getLastInnerState } from '../../utils/emotionApply';
import ClayDialog from '../os/ClayDialog';

const field: React.CSSProperties = { padding: '10px 12px', borderRadius: R.input, border: `1px solid ${F.borderSoft}`, background: F.surface, color: F.textPrimary, fontSize: 15, lineHeight: '22px' };
const label: React.CSSProperties = { fontSize: 13, color: F.textSecondary };
const LEVELS: [1 | 2 | 3, string][] = [[1, '淡淡的'], [2, '明显'], [3, '很强']];

const EmotionEditSheet: React.FC<{
    charId: string;
    buff: CharacterBuff | null;
    onClose: () => void;
    onSave: (id: string, patch: Pick<CharacterBuff, 'label' | 'description' | 'intensity'>, innerState: string | null) => void;
    onDelete: (id: string) => void;
}> = ({ charId, buff, onClose, onSave, onDelete }) => {
    const [name, setName] = useState('');
    const [text, setText] = useState('');
    const [level, setLevel] = useState<1 | 2 | 3>(2);
    const [inner, setInner] = useState('');
    const [innerBefore, setInnerBefore] = useState('');
    const [confirming, setConfirming] = useState(false);

    useEffect(() => {
        if (!buff) return;
        const current = getLastInnerState(charId);
        setName(buff.label); setText(buff.description || ''); setLevel(buff.intensity); setInner(current); setInnerBefore(current); setConfirming(false);
    }, [buff, charId]);

    if (!buff) return null;
    return (
        <ClayDialog isOpen title="改 TA 的情绪" onClose={onClose}>
            <div className="flex flex-col" style={{ gap: 12 }}>
                <label className="flex flex-col" style={{ gap: 4 }}><span style={label}>情绪</span>
                    <input value={name} maxLength={EMOTION_LABEL_MAX} onChange={e => setName(e.target.value)} className="w-full outline-none" style={field} /></label>
                <div className="flex" role="radiogroup" aria-label="强度" style={{ gap: 8 }}>
                    {LEVELS.map(([value, title]) => (
                        <button key={value} type="button" role="radio" aria-checked={level === value} onClick={() => setLevel(value)} className="flex-1 clay-press"
                            style={{ minHeight: 44, borderRadius: R.button, fontSize: 14, fontWeight: 600, background: level === value ? HUE.blue.tint : F.surfaceSunken, color: level === value ? HUE.blue.ink : F.textSecondary }}>{title}</button>
                    ))}
                </div>
                <label className="flex flex-col" style={{ gap: 4 }}><span style={label}>为什么、是什么样的</span>
                    <textarea value={text} rows={3} maxLength={EMOTION_TEXT_MAX} onChange={e => setText(e.target.value)} className="w-full outline-none resize-none" style={field} /></label>
                <label className="flex flex-col" style={{ gap: 4 }}><span style={label}>这会儿心里的话（清空就是删掉）</span>
                    <textarea value={inner} rows={4} maxLength={EMOTION_TEXT_MAX} onChange={e => setInner(e.target.value)} className="w-full outline-none resize-none" style={field} /></label>
                <div className="flex" style={{ gap: 8 }}>
                    <button type="button" className="flex-1 clay-press" style={{ minHeight: 44, borderRadius: R.button, background: F.surfaceSunken, color: STATUS.danger.main, fontSize: 15, fontWeight: 600 }}
                        onClick={() => { if (confirming) { onDelete(buff.id); onClose(); } else setConfirming(true); }}>{confirming ? '确认删掉' : '删掉这条'}</button>
                    <button type="button" className="flex-1 clay-press" disabled={!name.trim()} style={{ minHeight: 44, borderRadius: R.button, background: HUE.blue.main, color: F.surface, fontSize: 15, fontWeight: 600 }}
                        onClick={() => { onSave(buff.id, { label: name, description: text, intensity: level }, inner === innerBefore ? null : inner); onClose(); }}>存好</button>
                </div>
            </div>
        </ClayDialog>
    );
};

export default EmotionEditSheet;

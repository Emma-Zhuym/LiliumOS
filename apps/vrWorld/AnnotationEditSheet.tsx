/** 图书馆批注：改一句，或者删掉；那一轮的动态卡跟着改。 */
import React, { useEffect, useState } from 'react';
import type { VRNovelAnnotation } from '../../types';
import { F, HUE, R, STATUS } from '../../utils/clayTokens';
import { changeAnnotation } from '../../utils/vrWorld/emAnnotations';
import ClayDialog from '../../components/os/ClayDialog';

const btn: React.CSSProperties = { minHeight: 44, borderRadius: R.button, fontSize: 15, fontWeight: 600 };

const AnnotationEditSheet: React.FC<{
    annotation: VRNovelAnnotation | null;
    authorName: string;
    onClose: () => void;
    onChanged: (all: VRNovelAnnotation[]) => void;
}> = ({ annotation, authorName, onClose, onChanged }) => {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => { setText(annotation?.content || ''); setConfirming(false); setError(''); setBusy(false); }, [annotation]);
    if (!annotation) return null;
    const apply = async (next: string | null) => {
        setBusy(true); setError('');
        try { onChanged(await changeAnnotation(annotation, next)); onClose(); } catch (e: any) { setError(e?.message || '没改成'); setBusy(false); }
    };
    return (
        <ClayDialog isOpen title={`${authorName}的批注`} onClose={onClose}>
            <div className="flex flex-col" style={{ gap: 12 }}>
                <textarea value={text} rows={5} aria-label="批注" onChange={e => setText(e.target.value)} className="w-full outline-none resize-none"
                    style={{ padding: '10px 12px', borderRadius: R.input, border: `1px solid ${F.borderSoft}`, background: F.surface, color: F.textPrimary, fontSize: 15, lineHeight: '23px' }} />
                {error && <p role="status" style={{ margin: 0, fontSize: 13, color: STATUS.danger.main }}>{error}</p>}
                <div className="flex" style={{ gap: 8 }}>
                    <button type="button" disabled={busy} className="flex-1 clay-press" style={{ ...btn, background: F.surfaceSunken, color: STATUS.danger.main }} onClick={() => (confirming ? void apply(null) : setConfirming(true))}>{confirming ? '确认删掉' : '删掉'}</button>
                    <button type="button" disabled={busy || !text.trim() || text === annotation.content} className="flex-1 clay-press disabled:opacity-40" style={{ ...btn, background: HUE.blue.main, color: F.surface }} onClick={() => void apply(text)}>存好</button>
                </div>
            </div>
        </ClayDialog>
    );
};

export default AnnotationEditSheet;

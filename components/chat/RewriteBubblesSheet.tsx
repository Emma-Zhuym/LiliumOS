/** 重写选中的几句：写要求 → 看新旧对照 → 换上 / 留着原来的 / 再来一次。 */
import React, { useEffect, useRef, useState } from 'react';
import type { Message } from '../../types';
import { F, HUE, R, STATUS } from '../../utils/clayTokens';
import ClayDialog from '../os/ClayDialog';

const show = (text: string) => text.replace(/\s*%%BILINGUAL%%\s*/g, '\n').replace(/<\/?(?:语音|字幕)[^>]*>/g, '');

const btn = (primary: boolean): React.CSSProperties => ({
    minHeight: 44, padding: '0 14px', borderRadius: R.button, fontSize: 15, fontWeight: 600, flex: 1,
    background: primary ? HUE.blue.main : F.surfaceSunken, color: primary ? F.surface : F.textPrimary,
});

const RewriteBubblesSheet: React.FC<{
    targets: Message[];
    onClose: () => void;
    generate: (wish: string, signal: AbortSignal) => Promise<string[]>;
    accept: (texts: string[]) => Promise<void>;
}> = ({ targets, onClose, generate, accept }) => {
    const [wish, setWish] = useState('');
    const [result, setResult] = useState<string[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const running = useRef<AbortController | null>(null);
    const open = targets.length > 0;

    useEffect(() => {
        if (!open) return;
        setWish(''); setResult(null); setError(''); setBusy(false);
        return () => { running.current?.abort(); running.current = null; };
    }, [open]);

    const run = async () => {
        running.current?.abort();
        const controller = new AbortController();
        running.current = controller;
        setBusy(true); setError('');
        try {
            const texts = await generate(wish, controller.signal);
            if (!controller.signal.aborted) setResult(texts);
        } catch (e: any) {
            if (!controller.signal.aborted) setError(e?.message || '没写出来，再试一次');
        } finally {
            if (!controller.signal.aborted) setBusy(false);
        }
    };

    const take = async () => {
        if (!result) return;
        setBusy(true); setError('');
        try { await accept(result); onClose(); } catch (e: any) { setError(e?.message || '没换成'); setBusy(false); }
    };

    return (
        <ClayDialog isOpen={open} title={`重写 ${targets.length} 句`} onClose={onClose}>
            <div className="flex flex-col" style={{ gap: 12 }}>
                {targets.map((m, i) => (
                    <div key={m.id} className="flex flex-col" style={{ gap: 6 }}>
                        <div style={{ padding: '8px 12px', borderRadius: R.bigCard, background: F.surfaceSunken, fontSize: 14, lineHeight: '21px', color: result ? F.textTertiary : F.textPrimary, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{show(m.content)}</div>
                        {result && <div style={{ padding: '8px 12px', borderRadius: R.bigCard, background: HUE.blue.tint, fontSize: 14, lineHeight: '21px', color: F.textPrimary, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{show(result[i])}</div>}
                    </div>
                ))}
                <textarea value={wish} onChange={e => setWish(e.target.value)} rows={3} disabled={busy} aria-label="想怎么改"
                    placeholder="想怎么改？比如「别反问我」「再直接一点」。不写就让 TA 自己想"
                    className="w-full outline-none resize-none"
                    style={{ padding: '10px 12px', borderRadius: R.input, border: `1px solid ${F.borderSoft}`, background: F.surface, color: F.textPrimary, fontSize: 15, lineHeight: '22px' }} />
                {error && <p role="status" style={{ margin: 0, fontSize: 13, color: STATUS.danger.main }}>{error}</p>}
                <div className="flex" style={{ gap: 8 }}>
                    {result && !busy && <button type="button" className="clay-press" style={btn(false)} onClick={onClose}>留着原来的</button>}
                    <button type="button" className="clay-press" style={btn(!result)} onClick={() => busy ? (running.current?.abort(), setBusy(false)) : void run()}>
                        {busy ? '停下' : result ? '再来一次' : '让 TA 重写'}
                    </button>
                    {result && !busy && <button type="button" className="clay-press" style={btn(true)} onClick={() => void take()}>换上</button>}
                </div>
            </div>
        </ClayDialog>
    );
};

export default RewriteBubblesSheet;

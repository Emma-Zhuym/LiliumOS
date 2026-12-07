// [EM-START: schedule-correction]
/**
 * 日程卡下面的「哪里不对？」：阿萌写一句哪里错了，带着这句话重新生成。
 * 写过的话存在当天日程的 corrections 上，同一天再重新生成也会继续带着。
 */
import React, { useState } from 'react';
import { F, HUE, R } from '../../utils/clayTokens';
import { SCHEDULE_CORRECTION_MAX_LEN } from '../../utils/scheduleCorrection';

interface Props {
    corrections: string[];
    /** 模型这次写下的「哪件事是几号、是不是今天」 */
    dateCheck?: string[];
    isGenerating: boolean;
    onSubmit: (text: string) => Promise<boolean>;
}

const ScheduleCorrectionBox: React.FC<Props> = ({ corrections, dateCheck = [], isGenerating, onSubmit }) => {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState('');
    const [failed, setFailed] = useState(false);

    const submit = async () => {
        const text = draft.trim();
        if (!text || isGenerating) return;
        setFailed(false);
        const ok = await onSubmit(text);
        if (ok) {
            setDraft('');
            setOpen(false);
        } else {
            setFailed(true);
        }
    };

    return (
        <div className="mt-3 p-3" style={{ background: HUE.purple.tint, border: `1px solid ${HUE.purple.soft}`, borderRadius: R.panel }}>
            {!open ? (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    disabled={isGenerating}
                    className="w-full text-left disabled:opacity-60"
                >
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-xs font-bold" style={{ color: HUE.purple.ink }}>哪里不对？</p>
                            <p className="mt-1 text-[10px] leading-relaxed" style={{ color: HUE.purple.ink }}>
                                {corrections.length
                                    ? `今天已纠正 ${corrections.length} 处，重新生成都会带着`
                                    : '说一句哪里错了，按你说的重新生成'}
                            </p>
                        </div>
                        <span className="shrink-0 px-2 py-1 text-[10px] font-bold" style={{ background: F.surfaceRaised, color: HUE.purple.ink, borderRadius: R.small }}>
                            纠正
                        </span>
                    </div>
                </button>
            ) : (
                <div>
                    <div className="mb-2 flex items-start justify-between gap-3">
                        <p className="text-xs font-bold" style={{ color: HUE.purple.ink }}>哪里不对？</p>
                        <button type="button" onClick={() => { setOpen(false); setFailed(false); }} className="shrink-0 text-[11px] font-bold" style={{ color: HUE.purple.ink }}>收起</button>
                    </div>
                    {dateCheck.length > 0 && (
                        <div className="mb-2 p-2" style={{ background: F.surfaceRaised, borderRadius: R.small }}>
                            <p className="text-[10px] font-bold" style={{ color: F.textSecondary }}>这一版它是这么理解日期的</p>
                            <ul className="mt-1 space-y-0.5">
                                {dateCheck.map((c, i) => (
                                    <li key={i} className="text-[10px] leading-relaxed" style={{ color: F.textSecondary }}>{c}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {corrections.length > 0 && (
                        <p className="mb-1 text-[10px] font-bold" style={{ color: HUE.purple.ink }}>你纠正过的</p>
                    )}
                    {corrections.length > 0 && (
                        <ul className="mb-2 space-y-1">
                            {corrections.map((c, i) => (
                                <li key={i} className="text-[10px] leading-relaxed" style={{ color: HUE.purple.ink }}>· {c}</li>
                            ))}
                        </ul>
                    )}
                    <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        maxLength={SCHEDULE_CORRECTION_MAX_LEN}
                        placeholder="例如：我是明天（12月8日）考试，不是今天"
                        className="h-20 w-full resize-none border p-3 text-xs leading-relaxed outline-none"
                        style={{ background: F.surfaceRaised, borderColor: HUE.purple.soft, color: F.textPrimary, borderRadius: R.input }}
                        disabled={isGenerating}
                    />
                    <div className="mt-2 flex items-center justify-between gap-3">
                        <span className="text-[10px]" style={{ color: failed ? HUE.red.ink : HUE.purple.ink }}>
                            {failed ? '没生成成功，稍后再试一次' : `${draft.length}/${SCHEDULE_CORRECTION_MAX_LEN}`}
                        </span>
                        <button
                            type="button"
                            onClick={submit}
                            disabled={isGenerating || !draft.trim()}
                            className="px-3 py-2 text-[11px] font-bold text-white disabled:opacity-60"
                            style={{ background: HUE.purple.main, borderRadius: R.button }}
                        >
                            {isGenerating ? '生成中…' : '按这个重新生成'}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ScheduleCorrectionBox;
// [EM-END: schedule-correction]

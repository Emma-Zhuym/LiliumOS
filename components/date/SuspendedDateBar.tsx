/** 顶上那条「见面中 · TA」，点一下回到见面。 */
import React from 'react';
import { AppID } from '../../types';
import { useOS } from '../../context/OSContext';
import { F, HUE } from '../../utils/clayTokens';
import { useSuspendedDate } from '../../utils/emSuspendedDate';

const SuspendedDateBar: React.FC<{ below: boolean }> = ({ below }) => {
    const { activeApp, openApp, setActiveCharacterId } = useOS();
    const date = useSuspendedDate();
    if (!date || activeApp === AppID.Date) return null;
    return (
        <button type="button" className="absolute left-0 w-full z-[55] flex items-center justify-center active:opacity-80"
            onClick={() => { setActiveCharacterId(date.charId); openApp(AppID.Date); }}
            style={{ top: `calc(max(1.75rem, var(--chrome-top, 1.5rem))${below ? ' + 1.75rem' : ''})`, minHeight: 28, gap: 8, background: HUE.rose.main, color: F.surface, fontSize: 12, fontWeight: 600 }}>
            <span>见面中 · {date.charName}</span>
            <span style={{ opacity: 0.8 }}>点一下回去</span>
        </button>
    );
};

export default SuspendedDateBar;

/** 世界书「在哪里用」：六类场景多选，全选 = 全部（含以后新加的）。 */
import React from 'react';
import { Check } from '@phosphor-icons/react';
import { F, HUE, R } from '../../utils/clayTokens';
import { WORLDBOOK_SCENES, toggleScene, type WorldbookScene } from '../../utils/worldbookScenes';

const WorldbookScenePicker: React.FC<{
    value: WorldbookScene[] | undefined;
    onChange: (next: WorldbookScene[] | undefined) => void;
}> = ({ value, onChange }) => (
    <div className="flex flex-col" style={{ border: `1px solid ${F.borderSoft}`, borderRadius: R.bigCard, overflow: 'hidden', background: F.surface }}>
        {WORLDBOOK_SCENES.map((scene, i) => {
            const on = !value || value.includes(scene.id);
            return (
                <button key={scene.id} type="button" role="checkbox" aria-checked={on} onClick={() => onChange(toggleScene(value, scene.id))}
                    className="flex items-center text-left active:opacity-60" style={{ minHeight: 48, padding: '8px 14px', gap: 10, borderTop: i ? `1px solid ${F.divider}` : undefined }}>
                    <span className="flex-1 min-w-0">
                        <span className="block" style={{ fontSize: 14, color: on ? F.textPrimary : F.textTertiary }}>{scene.label}</span>
                        {scene.hint && <span className="block" style={{ fontSize: 12, color: F.textTertiary }}>{scene.hint}</span>}
                    </span>
                    <Check size={18} weight="bold" color={on ? HUE.indigo.main : 'transparent'} />
                </button>
            );
        })}
    </div>
);

export const WorldbookSwitch: React.FC<{ on: boolean; label: string; onToggle: () => void }> = ({ on, label, onToggle }) => (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={e => { e.stopPropagation(); onToggle(); }}
        className="shrink-0 grid place-items-center" style={{ width: 52, height: 44 }}>
        <span style={{ width: 40, height: 24, padding: 2, borderRadius: R.pill, background: on ? HUE.indigo.main : F.borderStrong, transition: 'background 160ms' }}>
            <span style={{ display: 'block', width: 20, height: 20, borderRadius: R.pill, background: F.surface, transform: on ? 'translateX(16px)' : undefined, transition: 'transform 160ms' }} />
        </span>
    </button>
);

export default WorldbookScenePicker;

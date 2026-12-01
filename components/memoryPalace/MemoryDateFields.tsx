/** 记忆改日期的三个框：年 / 月 / 日，留空不变。 */
import React from 'react';
import { F, R } from '../../utils/clayTokens';
import { datePlaceholders, type DateDraft } from '../../utils/memoryPalace/memoryDateEdit';
import type { MemoryNode } from '../../utils/memoryPalace/types';

const FIELDS: [keyof DateDraft, string][] = [['year', '年'], ['month', '月'], ['day', '日']];

const MemoryDateFields: React.FC<{ nodes: MemoryNode[]; value: DateDraft; onChange: (next: DateDraft) => void }> = ({ nodes, value, onChange }) => {
    const hints = datePlaceholders(nodes);
    return (
        <div className="flex" style={{ gap: 8 }}>
            {FIELDS.map(([key, label]) => (
                <label key={key} className="flex items-center flex-1 min-w-0" style={{ gap: 4, fontSize: 13, color: F.textSecondary }}>
                    <input value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.value })} placeholder={hints[key]} inputMode="numeric" aria-label={`改成哪${label}`}
                        className="w-full min-w-0 text-center outline-none"
                        style={{ height: 40, padding: '0 6px', borderRadius: R.input, border: `1px solid ${F.borderSoft}`, background: F.surface, color: F.textPrimary, fontSize: 15 }} />
                    {label}
                </label>
            ))}
        </div>
    );
};

export default MemoryDateFields;

/** 没人用的旧图缩略图：点一张就留着不清（[EM: storage-cleanup]）。 */
import React, { useEffect, useState } from 'react';
import { DB } from '../../utils/db';
import { F, R } from '../../utils/clayTokens';

const OrphanThumbs: React.FC<{ ids: string[]; kept: ReadonlySet<string>; onToggle: (id: string) => void }> = ({ ids, kept, onToggle }) => {
    const [urls, setUrls] = useState<Record<string, string>>({});
    const key = ids.join(',');
    useEffect(() => {
        let alive = true;
        const made: string[] = [];
        void (async () => {
            for (const id of key.split(',')) {
                const blob = await DB.getBlobAsset(id).catch(() => null);
                if (!alive) return;
                if (!blob) continue;
                const url = URL.createObjectURL(blob);
                made.push(url);
                setUrls(prev => ({ ...prev, [id]: url }));
            }
        })();
        return () => { alive = false; made.forEach(u => URL.revokeObjectURL(u)); setUrls({}); };
    }, [key]);

    return (
        <div className="grid grid-cols-3" style={{ gap: 8, padding: 16 }}>
            {ids.map((id, i) => {
                const keep = kept.has(id);
                return (
                    <button key={id} type="button" aria-pressed={keep} aria-label={`第 ${i + 1} 张，${keep ? '留着' : '会清掉'}`}
                        onClick={() => onToggle(id)} className="relative overflow-hidden"
                        style={{ aspectRatio: '1 / 1', padding: 0, border: `1px solid ${F.borderSoft}`, borderRadius: R.small, background: F.surfaceSunken }}>
                        {urls[id] && <img src={urls[id]} alt="" loading="lazy" decoding="async" className="w-full h-full object-contain" />}
                        {keep && <span className="absolute bottom-0 left-0 right-0" style={{ background: F.surface, color: F.textPrimary, fontSize: 12, lineHeight: '20px', textAlign: 'center' }}>留着</span>}
                    </button>
                );
            })}
        </div>
    );
};

export default OrphanThumbs;

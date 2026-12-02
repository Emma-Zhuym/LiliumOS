/** 存储页：聊天大图试压（下面接真压）、记忆宫殿拆开数（[EM: storage-cleanup]）。 */
import React, { useEffect, useRef, useState } from 'react';
import { readChatImageStats, tryCompress, type ChatImageStats } from '../../utils/emChatImageStats';
import { readMemoryStats, type MemoryStats } from '../../utils/emMemoryStats';
import { formatBytes } from '../../utils/storageStats';
import { F, R } from '../../utils/clayTokens';
import { Group, Row, resultSub } from './SettingsParts';
import LinkPruneTrial from './LinkPruneTrial';
import ChatImageCompress from './ChatImageCompress';

const Shot: React.FC<{ blob: Blob; caption: string }> = ({ blob, caption }) => {
    const [url, setUrl] = useState('');
    useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
    return (
        <figure style={{ margin: 0 }}>
            {url && <img src={url} alt={caption} className="w-full block" style={{ borderRadius: R.small, border: `1px solid ${F.borderSoft}` }} />}
            <figcaption style={{ fontSize: 12, lineHeight: '20px', color: F.textTertiary }}>{caption}</figcaption>
        </figure>
    );
};

const StorageDetailGroups: React.FC = () => {
    const [images, setImages] = useState<ChatImageStats | null>(null);
    const [memory, setMemory] = useState<MemoryStats | null>(null);
    const [busy, setBusy] = useState<{ what: 'images' | 'memory'; text: string } | null>(null);
    const [error, setError] = useState<{ what: 'images' | 'memory'; text: string } | null>(null);
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const run = async (what: 'images' | 'memory') => {
        setBusy({ what, text: '正在数…' }); setError(null);
        const progress = (text: string) => { if (alive.current) setBusy({ what, text }); };
        try {
            if (what === 'images') {
                const r = await readChatImageStats(tryCompress, progress);
                if (alive.current) setImages(r);
            } else {
                const r = await readMemoryStats((label, n) => progress(`${label} ${n} 条…`));
                if (alive.current) setMemory(r);
            }
        } catch (e) {
            if (alive.current) setError({ what, text: e instanceof Error ? e.message : String(e) });
        } finally {
            if (alive.current) setBusy(null);
        }
    };
    const sub = (what: 'images' | 'memory', idle: string) =>
        busy?.what === what ? busy.text : error?.what === what ? resultSub({ tone: 'bad', text: `没数完：${error.text}` }) : idle;

    return (
        <>
            <Group title="聊天里的图" foot="挑几张在内存里试压，原图不动。">
                <Row title={images ? '重新试' : '试试压缩能省多少'} sub={sub('images', images ? '' : '只看不改，要十几秒') || undefined}
                    tone="link" disabled={busy !== null} onClick={() => void run('images')} />
                {images?.byType.map(t => <Row key={t.type} title={t.type.toUpperCase()} sub={`${t.count} 张`} value={formatBytes(t.bytes)} />)}
                {images && <Row title="300 KB 以上的" sub={`${images.big.count} 张`} value={formatBytes(images.big.bytes)} />}
                {images && (images.estimatedSaving !== null
                    ? <Row title="压完估计能省" sub={`试了 ${images.tried} 张，压后约 ${Math.round((images.ratio ?? 1) * 100)}%${images.skippedTransparent ? `，${images.skippedTransparent} 张透明底不压` : ''}`} value={`约 ${formatBytes(images.estimatedSaving)}`} />
                    : <Row title={images.big.count ? '这几张没试成' : '没有要压的大图'} sub={images.skippedTransparent ? `${images.skippedTransparent} 张是透明底` : undefined} />)}
                {images?.sample && (
                    <div className="flex flex-col" style={{ gap: 12, padding: 16 }}>
                        <Shot blob={images.sample.before} caption={`压前 ${formatBytes(images.sample.before.size)}`} />
                        <Shot blob={images.sample.after} caption={`压后 ${formatBytes(images.sample.after.size)} · ${images.sample.width}×${images.sample.height}`} />
                    </div>
                )}
            </Group>
            {images && <ChatImageCompress onDone={() => setImages(null)} />}

            <Group title="记忆宫殿" foot="大小是抽样估的，条数是准的。数据库给连线建的索引不算在里面。">
                <Row title={memory ? '重新数' : '拆开数一下'} sub={sub('memory', memory ? '' : '只看不改') || undefined}
                    tone="link" disabled={busy !== null} onClick={() => void run('memory')} />
                {memory?.stores.map(s => <Row key={s.store} title={s.label} sub={`${s.count.toLocaleString()} 条`} value={`约 ${formatBytes(s.bytes)}`} />)}
                {memory?.links.map(l => <Row key={l.label} title={`连线 · ${l.label}`} value={`${l.count.toLocaleString()} 条`} />)}
                {memory && memory.danglingLinks > 0 && <Row title="连线 · 记忆已经不在了" value={`${memory.danglingLinks.toLocaleString()} 条`} />}
            </Group>

            <LinkPruneTrial />
        </>
    );
};

export default StorageDetailGroups;

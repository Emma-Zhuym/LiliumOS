/**
 * 存储空间页的「没人用的旧图」和「语音缓存」（[EM: storage-cleanup]）。
 * 都是先算给她看，点第二下才删。语音缓存一条都没有时整组不出现。
 */
import React, { useEffect, useRef, useState } from 'react';
import { cleanSeenOrphans, planVoiceCleanup, previewBlobCleanup, runVoiceCleanup, type BlobCleanupPreview, type VoiceCleanupPlan } from '../../utils/emStorageCleanup';
import { formatBytes } from '../../utils/storageStats';
import { Group, Row, resultSub } from './SettingsParts';
import OrphanThumbs from './OrphanThumbs';
import StorageDetailGroups from './StorageDetailGroups';

type Busy = 'scan' | 'clean' | 'voice' | null;
const WHERE_LIMIT = 8;

/** 只剩这一份的默认留着，要清得她自己点。 */
const uniqueOf = (p: BlobCleanupPreview | null): ReadonlySet<string> => {
    if (!p) return new Set();
    const twins = new Set(p.twins);
    return new Set(p.orphan.ids.filter(id => !twins.has(id)));
};

const StorageCleanup: React.FC<{ onCleaned: () => Promise<void> | void }> = ({ onCleaned }) => {
    const [preview, setPreview] = useState<BlobCleanupPreview | null>(null);
    const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
    const [voice, setVoice] = useState<VoiceCleanupPlan | null>(null);
    const [armed, setArmed] = useState<'image' | 'voice' | null>(null);
    const [busy, setBusy] = useState<Busy>(null);
    const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
    const [voiceMessage, setVoiceMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        planVoiceCleanup().then(p => { if (alive.current) setVoice(p); }).catch(() => { /* 读不到就不显示这组 */ });
        return () => { alive.current = false; };
    }, []);

    const fail = (what: string, e: unknown) => ({ tone: 'bad' as const, text: `${what}：${e instanceof Error ? e.message : String(e)}` });

    const scan = async () => {
        setBusy('scan'); setMessage(null); setArmed(null);
        try {
            const next = await previewBlobCleanup();
            if (alive.current) { setPreview(next); setKept(uniqueOf(next)); }
        } catch (e) {
            if (alive.current) setMessage(fail('没扫完，什么都没动', e));
        } finally {
            if (alive.current) setBusy(null);
        }
    };

    const clean = async () => {
        if (armed !== 'image') { setArmed('image'); return; }
        setBusy('clean'); setArmed(null);
        try {
            const result = await cleanSeenOrphans(targets);
            const next = await previewBlobCleanup().catch(() => null);
            if (!alive.current) return;
            setPreview(next);
            setKept(uniqueOf(next));
            setMessage({ tone: 'ok', text: `清了 ${result.deleted} 张，约 ${formatBytes(result.bytes)}。上面的总量要过一会儿才降` });
            await onCleaned();
        } catch (e) {
            if (alive.current) setMessage(fail('没清成', e));
        } finally {
            if (alive.current) setBusy(null);
        }
    };

    const cleanVoice = async () => {
        if (!voice) return;
        if (armed !== 'voice') { setArmed('voice'); return; }
        setBusy('voice'); setArmed(null);
        try {
            const n = await runVoiceCleanup(await planVoiceCleanup());
            const next = await planVoiceCleanup();
            if (!alive.current) return;
            setVoice(next);
            setVoiceMessage({ tone: 'ok', text: `清了 ${n} 条` });
            await onCleaned();
        } catch (e) {
            if (alive.current) setVoiceMessage(fail('没清成', e));
        } finally {
            if (alive.current) setBusy(null);
        }
    };

    const uniques = preview ? [...uniqueOf(preview)] : [];
    const targets = preview ? preview.orphan.ids.filter(id => !kept.has(id)) : [];
    const toggleKeep = (id: string) => {
        setArmed(null);
        setKept(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
    };

    const voiceCount = voice ? voice.duplicate.keys.length + voice.stale.keys.length : 0;
    const voiceBytes = voice ? voice.duplicate.bytes + voice.stale.bytes : 0;

    return (
        <>
            <Group title="图片" testId="storage-cleanup"
                foot="换过的头像、删掉的图、合并过的重复图，原图会一直留着。清之前会把所有 App 都翻一遍，三天内新存的不碰。点图切换留不留。没人用的图不在备份里，删了找不回来。">
                <Row title={busy === 'scan' ? '正在翻…' : preview ? '重新算一遍' : '看看图都在哪'}
                    sub={message ? resultSub(message) : preview ? undefined : '先算，不会删'}
                    tone="link" disabled={busy !== null} onClick={() => void scan()} />
                {preview && <Row title="没人用的旧图" value={preview.orphan.count ? `${preview.orphan.count} 张 · ${formatBytes(preview.orphan.bytes)}` : '没有'} />}
                {preview && preview.twins.length > 0 && <Row title="多余的一份" sub="一模一样的图还在用，清了看不出来" value={`${preview.twins.length} 张`} />}
                {preview && preview.twins.length > 0 && <OrphanThumbs ids={preview.twins} kept={kept} onToggle={toggleKeep} />}
                {preview && uniques.length > 0 && <Row title="只剩这一份" sub="没有一样的在用，默认留着；不要的点一下" value={`${uniques.length} 张`} />}
                {preview && uniques.length > 0 && <OrphanThumbs ids={uniques} kept={kept} onToggle={toggleKeep} />}
                {preview && preview.orphan.count > 0 && (
                    <Row title={busy === 'clean' ? '清理中…' : armed === 'image' ? `确定清掉这 ${targets.length} 张，找不回来` : targets.length ? `清掉没标「留着」的 ${targets.length} 张` : '都留着，没有要清的'}
                        tone="danger" disabled={busy !== null || targets.length === 0} onClick={() => void clean()} />
                )}
                {preview && armed === 'image' && <Row title="先不清" tone="link" onClick={() => setArmed(null)} />}
                {preview?.where.slice(0, WHERE_LIMIT).map(w => (
                    <Row key={w.label} title={w.label} sub={`${w.count} 张在用`} value={formatBytes(w.bytes)} />
                ))}
            </Group>

            <StorageDetailGroups />

            {voice && voice.totalCached > 0 && (
                <Group title="角色语音缓存" foot="消息里已经有同一份的会清掉；只有缓存这一份的，30 天没听才清，想再听要重新合成。">
                    <Row title={busy === 'voice' ? '清理中…' : armed === 'voice' ? `确定清掉这 ${voiceCount} 条` : '清理'}
                        sub={voiceMessage ? resultSub(voiceMessage) : `共 ${voice.totalCached} 条，重复 ${voice.duplicate.keys.length} 条，很久没听 ${voice.stale.keys.length} 条`}
                        value={voiceCount ? formatBytes(voiceBytes) : '不用清'}
                        tone="danger" disabled={busy !== null || voiceCount === 0} onClick={() => void cleanVoice()} />
                    {armed === 'voice' && <Row title="先不清" tone="link" onClick={() => setArmed(null)} />}
                </Group>
            )}
        </>
    );
};

export default StorageCleanup;

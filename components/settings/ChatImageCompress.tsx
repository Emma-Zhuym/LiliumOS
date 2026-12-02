/** 聊天大图真压和换回原图（[EM: chat-image-compress]）。先存原图包，存好才能压。 */
import React, { useEffect, useRef, useState } from 'react';
import { compressImages, planCompression, restoreOriginals, saveOriginals, type CompressPlan, type SavedOriginals } from '../../utils/emChatImageCompress';
import { clearDownloads } from '../../utils/emDownloadSink';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { formatBytes } from '../../utils/storageStats';
import { Group, Row, resultSub } from './SettingsParts';

type Note = { tone: 'ok' | 'bad'; text: string } | null;

const ChatImageCompress: React.FC<{ onDone: () => void }> = ({ onDone }) => {
    const [plan, setPlan] = useState<CompressPlan | null>(null);
    const [saved, setSaved] = useState<SavedOriginals | null>(null);
    const [stored, setStored] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState('');
    const [note, setNote] = useState<Note>(null);
    const alive = useRef(true);
    const picker = useRef<HTMLInputElement>(null);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const progress = (verb: string) => (done: number, total: number) => { if (alive.current) setBusy(`${verb} ${done}/${total}，先别切走`); };
    const guard = async (label: string, work: () => Promise<Note>) => {
        setBusy(label); setNote(null);
        try {
            const n = await work();
            if (alive.current) setNote(n);
        } catch (e) {
            if (alive.current) setNote({ tone: 'bad', text: e instanceof Error ? e.message : String(e) });
        } finally {
            if (alive.current) setBusy('');
        }
    };

    const prepare = () => guard('正在找要压的图…', async () => {
        const p = await planCompression();
        if (!p.ids.length) return { tone: 'ok', text: '没有要压的大图了' };
        const s = await saveOriginals(p, progress('打包原图'));
        if (alive.current) { setPlan(p); setSaved(s); setStored(false); }
        return null;
    });

    // 存到手机要单独点一下：系统分享面板只认手指刚点过的那一下
    const store = () => saved && guard('', async () => {
        const how = await shareOrDownloadBlob({ blob: saved.file, fileName: saved.fileName, shareTitle: '聊天原图（压缩前）' });
        if (how === 'cancelled') return { tone: 'bad', text: '没存上，再点一次' };
        if (alive.current) setStored(true);
        return { tone: 'ok', text: '确认原图包存好了（比如在「文件」App 里能看到），再点下面开始压' };
    });

    const run = () => {
        if (!plan || !saved) return;
        if (!confirming) { setConfirming(true); return; }
        setConfirming(false);
        void guard('正在压…', async () => {
            const r = await compressImages(plan, progress('压了'));
            if (alive.current) { setPlan(null); setSaved(null); setStored(false); onDone(); }
            await clearDownloads();
            const skipped = [r.transparent && `${r.transparent} 张透明底`, r.notWorth && `${r.notWorth} 张压了省不多`, r.failed && `${r.failed} 张打不开`].filter(Boolean).join('、');
            return { tone: 'ok', text: `压好了 ${r.replaced} 张，省了 ${formatBytes(r.savedBytes)}${skipped ? `；没动：${skipped}` : ''}` };
        });
    };

    const restore = (file: File | undefined) => file && guard('正在换回…', async () => {
        const r = await restoreOriginals(file, progress('换回'));
        onDone();
        return { tone: 'ok', text: `换回了 ${r.restored} 张原图${r.gone ? `；${r.gone} 张已经删了，没加回来` : ''}` };
    });

    return (
        <Group title="真压聊天大图" foot="先把原图打成一个包存到手机，再压。压成 JPEG、长边最多 2048，透明底的和压了省不多的不动；聊天记录一个字不改。不满意就用原图包换回来。">
            {busy && <Row title={busy} />}
            {note && <Row title={resultSub(note)} />}
            {!saved && <Row title="① 打包原图" sub="300 KB 以上、不是 JPEG 的那些" tone="link" disabled={!!busy} onClick={() => void prepare()} />}
            {saved && plan && (
                <Row title={stored ? '① 再存一份' : '① 存到手机'} sub={`${saved.fileName} · ${saved.count} 张 · ${formatBytes(saved.file.size)}`}
                    tone="link" disabled={!!busy} onClick={() => void store()} />
            )}
            {saved && plan && (
                <Row title={confirming ? `确定压 ${plan.ids.length} 张？再点一次` : '② 开始压'} sub={stored ? undefined : '先存好原图包才能压'}
                    tone="danger" disabled={!stored || !!busy} onClick={run} />
            )}
            <Row title="用原图包换回来" sub="选压缩前存的那个 zip" tone="link" disabled={!!busy} onClick={() => picker.current?.click()} />
            <input ref={picker} type="file" accept=".zip,application/zip" className="hidden" onChange={e => { void restore(e.target.files?.[0]); e.target.value = ''; }} />
        </Group>
    );
};

export default ChatImageCompress;

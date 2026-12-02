/** 记忆连线：真清理和导回（[EM: link-prune]）。先存文件再删；文件随时能导回来。 */
import React, { useEffect, useRef, useState } from 'react';
import { deleteDoomed, exportDoomed, importLinks, CLEAN_CAP, type CleanupPlan, type ExportedLinks } from '../../utils/memoryPalace/emLinkPruneApply';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { Group, Row, resultSub } from './SettingsParts';

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

type Note = { tone: 'ok' | 'bad'; text: string } | null;

const LinkPruneApply: React.FC<{ plan: CleanupPlan | null; onDone: () => void }> = ({ plan, onDone }) => {
    const [file, setFile] = useState<ExportedLinks | null>(null);
    const [saved, setSaved] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState('');
    const [note, setNote] = useState<Note>(null);
    const alive = useRef(true);
    const picker = useRef<HTMLInputElement>(null);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    // 重新试算后计划换了，之前存的文件和确认都作废
    useEffect(() => { setFile(null); setSaved(false); setConfirming(false); }, [plan]);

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

    const prepare = () => plan && guard('正在整理…', async () => {
        const f = await exportDoomed(plan, n => { if (alive.current) setBusy(`整理了 ${n.toLocaleString()} 条…`); });
        if (alive.current) setFile(f);
        return null;
    });

    // 存到手机要单独点一下：系统分享面板只认手指刚点过的那一下
    const save = () => file && guard('', async () => {
        const how = await shareOrDownloadBlob({ blob: file.blob, fileName: file.fileName, shareTitle: '记忆情绪线（清理前）' });
        if (how === 'cancelled') return { tone: 'bad', text: '没存上，再点一次' };
        if (alive.current) setSaved(true);
        return { tone: 'ok', text: '确认文件存好了（比如在「文件」App 里能看到），再点下面开始删' };
    });

    const remove = () => {
        if (!plan || !file) return;
        if (!confirming) { setConfirming(true); return; }
        setConfirming(false);
        void guard('正在删…', async () => {
            const r = await deleteDoomed(plan, file.hashes, n => { if (alive.current) setBusy(`删了 ${n.toLocaleString()} / ${file.count.toLocaleString()} 条，先别切走`); });
            if (alive.current) { setFile(null); setSaved(false); onDone(); }
            return { tone: 'ok', text: `删完了 ${r.deleted.toLocaleString()} 条${r.unmatched ? `；试算后变过的 ${r.unmatched.toLocaleString()} 条没动` : ''}。可以再试算一次对数字` };
        });
    };

    const restore = (picked: File | undefined) => picked && guard('正在导回…', async () => {
        const r = await importLinks(picked, n => { if (alive.current) setBusy(`导回了 ${n.toLocaleString()} 条…`); });
        return { tone: 'ok', text: `导回了 ${r.added.toLocaleString()} 条${r.existed ? `，${r.existed.toLocaleString()} 条本来就在` : ''}${r.skipped ? `，${r.skipped.toLocaleString()} 条的记忆已经不在了没导` : ''}` };
    });

    return (
        <Group title={`真清理（每条留 ${CLEAN_CAP} 条）`}
            foot="先存一份要删的，再删。中途关掉也不坏：重新试算、再存再删，就是剩下的那些（第一份文件里全都有）。删的时候只删试算时就在、之后没变过的线。">
            {busy && <Row title={busy} />}
            {note && <Row title={resultSub(note)} />}
            {plan && plan.doomed > 0 && !file && (
                <Row title="① 整理要删的线" sub={`${plan.doomed.toLocaleString()} 条情绪线，存成一个文件，以后能导回来`} tone="link" disabled={!!busy} onClick={() => void prepare()} />
            )}
            {plan && plan.doomed === 0 && <Row title="没有要删的了" />}
            {file && (
                <Row title={saved ? '① 再存一份' : '① 存到手机'} sub={`${file.fileName} · ${mb(file.blob.size)}`} tone="link" disabled={!!busy} onClick={() => void save()} />
            )}
            {file && (
                <Row title={confirming ? `确定删 ${file.count.toLocaleString()} 条？再点一次` : '② 开始删'}
                    sub={saved ? undefined : '先存好文件才能删'} tone="danger" disabled={!saved || !!busy} onClick={remove} />
            )}
            <Row title="从文件导回来" sub="选清理前存的那个文件，已有的不覆盖" tone="link" disabled={!!busy} onClick={() => picker.current?.click()} />
            <input ref={picker} type="file" className="hidden" onChange={e => { void restore(e.target.files?.[0]); e.target.value = ''; }} />
        </Group>
    );
};

export default LinkPruneApply;

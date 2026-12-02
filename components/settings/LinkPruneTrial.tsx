/** 记忆连线：先试算，下面接真清理（[EM: emotional-link-cap]）。 */
import React, { useEffect, useRef, useState } from 'react';
import { runPruneTrial, type PruneTrial } from '../../utils/memoryPalace/emLinkPruneRun';
import { F } from '../../utils/clayTokens';
import { Group, Row, resultSub } from './SettingsParts';
import LinkPruneApply from './LinkPruneApply';

const pct = (a: number, b: number) => (b > 0 ? `${(a / b * 100).toFixed(a === b ? 0 : 1)}%` : '—');

const LinkPruneTrial: React.FC = () => {
    const [trial, setTrial] = useState<PruneTrial | null>(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [shown, setShown] = useState(false);
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const run = async () => {
        setBusy('正在读…'); setError('');
        try {
            const r = await runPruneTrial(t => { if (alive.current) setBusy(t); });
            if (alive.current) setTrial(r);
        } catch (e) {
            if (alive.current) setError(e instanceof Error ? e.message : String(e));
        } finally {
            if (alive.current) setBusy('');
        }
    };

    const pick = trial?.results.find(r => r.cap === 20);
    const text = (n: number) => `${new Date(trial!.nodes[n].createdAt).toLocaleDateString('zh-CN')} ${trial!.nodes[n].content}`;
    const lines = (ids: number[]) => ids.length ? ids.map(n => <div key={n}>· {text(n)}</div>) : <div>· 没有</div>;

    return (<>
        <Group title="清理情绪连线（试算）" foot="只算不删。拿一部分记忆当「你说到的事」，按向量找出 15 条，再看清前清后会补哪 3 条。真聊天时还有日期、人名那些路，跟这里不完全一样。">
            <Row title={trial ? '重新试算' : '试算一下'} sub={busy || (error ? resultSub({ tone: 'bad', text: `没算完：${error}` }) : trial ? undefined : '只算不删，可能要一两分钟')}
                tone="link" disabled={!!busy} onClick={() => void run()} />
            {trial && <Row title="情绪线" value={`${trial.emotionalTotal.toLocaleString()} 条`} />}
            {trial && <Row title="被加强过的，全留" value={`${trial.strengthened.toLocaleString()} 条`} />}
            {trial && trial.unknown > 0 && <Row title="心情改过、算不准的，全留" value={`${trial.unknown.toLocaleString()} 条`} />}
            {trial?.results.map(r => (
                <Row key={r.cap} title={`每条留 ${r.cap} 条`}
                    sub={`试了 ${r.tried} 次回想：补进来的不比现在差 ${pct(r.notWorse, r.tried)}，连人选都一样 ${pct(r.sameMemories, r.tried)}${r.worstDrop > 0.0005 ? `，最差一次掉 ${(r.worstDrop * 100).toFixed(1)}%` : ''}`}
                    value={`剩 ${r.emotionalKept.toLocaleString()}`} />
            ))}
            {pick && pick.examples.length > 0 && <Row title={shown ? '收起例子' : `看 ${pick.examples.length} 组例子（留 20 条）`} tone="link" onClick={() => setShown(v => !v)} />}
            {shown && pick?.examples.map(ex => (
                <div key={ex.seed} className="flex flex-col" style={{ gap: 4, padding: 16, fontSize: 13, lineHeight: '19px', color: F.textSecondary }}>
                    <div style={{ color: F.textPrimary }}>{trial!.charName(trial!.nodes[ex.seed].charId)} 想到：{text(ex.seed)}</div>
                    <div style={{ color: F.textTertiary }}>现在补</div>{lines(ex.before)}
                    <div style={{ color: F.textTertiary }}>清后补</div>{lines(ex.after)}
                </div>
            ))}
        </Group>
        <LinkPruneApply plan={trial?.cleanup ?? null} onDone={() => setTrial(null)} />
    </>);
};

export default LinkPruneTrial;

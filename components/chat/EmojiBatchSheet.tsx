/** 表情包批量：导入（相册多选 / ZIP）、导出、挑出破图。 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Emoji, EmojiCategory } from '../../types';
import { useOS } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { getBlobForRef, isBlobRef, putImageBlobDeduped, dataUrlToBlob } from '../../utils/blobRef';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { F, HUE, R, STATUS } from '../../utils/clayTokens';
import { buildEmojiZip, findBrokenEmojis, importEmojiItems, itemsFromFiles, itemsFromZip, type EmojiImport } from '../../utils/emEmojiBatch';
import ClayDialog from '../os/ClayDialog';

const row: React.CSSProperties = { minHeight: 48, padding: '0 14px', borderRadius: R.button, background: F.surfaceSunken, color: F.textPrimary, fontSize: 15, fontWeight: 600, textAlign: 'left' };
const note: React.CSSProperties = { margin: 0, fontSize: 13, lineHeight: '19px', color: F.textTertiary };

const loadBlob = async (url: string): Promise<Blob | null> => (isBlobRef(url) ? getBlobForRef(url) : url.startsWith('data:') ? dataUrlToBlob(url) : null);

const canShow = async (url: string): Promise<boolean> => {
    if (isBlobRef(url)) return !!(await getBlobForRef(url));
    return new Promise(resolve => {
        const img = new Image();
        const timer = setTimeout(() => { img.src = ''; resolve(false); }, 15_000);
        img.onload = () => { clearTimeout(timer); resolve(true); };
        img.onerror = () => { clearTimeout(timer); resolve(false); };
        img.referrerPolicy = 'no-referrer';
        img.src = url;
    });
};

const EmojiBatchSheet: React.FC<{
    open: boolean;
    onClose: () => void;
    emojis: Emoji[];
    categories: EmojiCategory[];
    activeCategoryId: string;
    /** 库变了：重读表情、通知快照 */
    onChanged: () => Promise<void>;
}> = ({ open, onClose, emojis, categories, activeCategoryId, onChanged }) => {
    const { addToast } = useOS();
    const [pending, setPending] = useState<EmojiImport | null>(null);
    const [busy, setBusy] = useState('');
    const [broken, setBroken] = useState<Emoji[] | null>(null);
    const [confirming, setConfirming] = useState(false);
    const imagesRef = useRef<HTMLInputElement>(null);
    const zipRef = useRef<HTMLInputElement>(null);
    const stop = useRef<AbortController | null>(null);
    const groupName = categories.find(c => c.id === activeCategoryId)?.name || '默认';
    const inGroup = useMemo(() => emojis.filter(e => (e.categoryId || 'default') === activeCategoryId), [emojis, activeCategoryId]);

    useEffect(() => { if (!open) { stop.current?.abort(); setPending(null); setBroken(null); setConfirming(false); setBusy(''); } }, [open]);

    const guard = async (label: string, work: () => Promise<void>) => {
        setBusy(label);
        try { await work(); } catch (error) { addToast((error as Error)?.message || '没做成', 'error'); } finally { setBusy(''); }
    };

    const pick = (data: EmojiImport) => {
        if (data.items.length === 0) { addToast('里面没有能用的图片', 'error'); return; }
        setPending(data);
    };

    const runImport = () => guard('正在导入…', async () => {
        if (!pending) return;
        stop.current = new AbortController();
        const { added, same } = await importEmojiItems(pending, {
            emojis, categories, targetCategoryId: activeCategoryId === 'default' ? undefined : activeCategoryId, signal: stop.current.signal,
            storeBlob: async blob => (await putImageBlobDeduped(blob)).token,
            saveCategory: category => DB.saveEmojiCategory(category),
            saveEmoji: (name, url, categoryId) => DB.saveEmoji(name, url, categoryId),
            setDescription: (name, text) => DB.setEmojiDescription(name, text),
            onProgress: (done, total) => setBusy(`正在导入 ${done}/${total}`),
        }).finally(() => onChanged());
        setPending(null);
        addToast(`导入了 ${added} 个${same ? `，${same} 个已经有了` : ''}`, 'success');
    });

    const runExport = (list: Emoji[], name: string) => guard('正在打包…', async () => {
        const { blob, linked, missing } = await buildEmojiZip(list, categories, loadBlob);
        const result = await shareOrDownloadBlob({ blob, fileName: `表情包-${name}-${list.length}.zip` });
        if (result !== 'cancelled') addToast(`打包好了${linked ? `，其中 ${linked} 个只有链接` : ''}${missing.length ? `，${missing.length} 个图已经不在了没带上` : ''}`, 'success');
    });

    const runCheck = () => guard('正在检查…', async () => {
        if (!navigator.onLine) throw new Error('现在没网，链接图全都会显示不出来，连上再查');
        setBroken(await findBrokenEmojis(emojis, canShow, (done, total) => setBusy(`正在检查 ${done}/${total}`)));
        setConfirming(false);
    });

    const runClean = () => guard('正在删除…', async () => {
        if (!broken) return;
        for (const emoji of broken) await DB.deleteEmoji(emoji.name);
        await onChanged();
        addToast(`删掉了 ${broken.length} 个破图`, 'success');
        setBroken(null);
    });

    return (
        <ClayDialog isOpen={open} title="表情包批量" onClose={onClose}>
            <div className="flex flex-col" style={{ gap: 10 }}>
                <input ref={imagesRef} type="file" accept="image/*" multiple className="hidden" onChange={e => { pick(itemsFromFiles(Array.from(e.target.files || []))); e.target.value = ''; }} />
                <input ref={zipRef} type="file" accept=".zip,application/zip" className="hidden" onChange={e => {
                    const file = e.target.files?.[0]; e.target.value = '';
                    if (file) void guard('正在打开…', async () => pick(await itemsFromZip(file)));
                }} />
                {busy ? (
                    <>
                        <p role="status" style={{ ...note, color: F.textPrimary, padding: '12px 0' }}>{busy}</p>
                        {busy.startsWith('正在导入') && <button type="button" className="clay-press" style={{ ...row, textAlign: 'center' }} onClick={() => stop.current?.abort()}>停下（已经导入的留着）</button>}
                    </>
                ) : pending ? (
                    <>
                        <p style={note}>{pending.items.length} 个，没带分组的放进「{groupName}」。名字能改，角色按名字挑表情。{pending.skipped ? `有 ${pending.skipped} 个不是图片或太大，没要。` : ''}</p>
                        <div className="flex flex-col" style={{ gap: 6, maxHeight: '46dvh', overflowY: 'auto' }}>
                            {pending.items.map((item, i) => (
                                <div key={i} className="flex items-center" style={{ gap: 10 }}>
                                    <Thumb blob={item.blob} url={item.url} />
                                    <input value={item.name} aria-label="表情名字" onChange={e => setPending({ ...pending, items: pending.items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                                        className="flex-1 min-w-0 outline-none" style={{ height: 40, padding: '0 10px', borderRadius: R.input, border: `1px solid ${F.borderSoft}`, background: F.surface, fontSize: 15, color: F.textPrimary }} />
                                    {item.group && <span className="shrink-0" style={{ fontSize: 12, color: F.textTertiary }}>{item.group}</span>}
                                </div>
                            ))}
                        </div>
                        <button type="button" className="clay-press" style={{ ...row, textAlign: 'center', background: HUE.blue.main, color: F.surface }} onClick={() => void runImport()}>导入 {pending.items.length} 个</button>
                        <button type="button" className="clay-press" style={{ ...row, textAlign: 'center' }} onClick={() => setPending(null)}>算了</button>
                    </>
                ) : broken ? (
                    <>
                        <p style={note}>{broken.length ? `有 ${broken.length} 个显示不出来。图床可能只是暂时连不上，不着急就先留着；删掉只删表情库里的，发过的聊天记录不动。` : '都显示得出来。'}</p>
                        {broken.length > 0 && <p style={{ ...note, color: F.textPrimary, maxHeight: '30dvh', overflowY: 'auto' }}>{broken.map(e => e.name).join('、')}</p>}
                        {broken.length > 0 && <button type="button" className="clay-press" style={{ ...row, textAlign: 'center', color: STATUS.danger.main }} onClick={() => (confirming ? void runClean() : setConfirming(true))}>{confirming ? `确认删掉这 ${broken.length} 个` : '删掉这些'}</button>}
                        <button type="button" className="clay-press" style={{ ...row, textAlign: 'center' }} onClick={() => setBroken(null)}>返回</button>
                    </>
                ) : (
                    <>
                        <button type="button" className="clay-press" style={row} onClick={() => imagesRef.current?.click()}>从相册选图导入</button>
                        <button type="button" className="clay-press" style={row} onClick={() => zipRef.current?.click()}>导入 ZIP</button>
                        <button type="button" className="clay-press disabled:opacity-40" style={row} disabled={inGroup.length === 0} onClick={() => void runExport(inGroup, groupName)}>导出「{groupName}」（{inGroup.length} 个）</button>
                        <button type="button" className="clay-press disabled:opacity-40" style={row} disabled={emojis.length === 0} onClick={() => void runExport(emojis, '全部')}>导出全部（{emojis.length} 个）</button>
                        <button type="button" className="clay-press disabled:opacity-40" style={row} disabled={emojis.length === 0} onClick={() => void runCheck()}>找出显示不出来的</button>
                        <p style={note}>ZIP 里的文件夹名就是分组。图存在本机，导出的 ZIP 也带上描述和「这一组是谁」。</p>
                    </>
                )}
            </div>
        </ClayDialog>
    );
};

const Thumb: React.FC<{ blob?: Blob; url?: string }> = ({ blob, url }) => {
    const [src, setSrc] = useState(url || '');
    useEffect(() => {
        if (!blob) return;
        const object = URL.createObjectURL(blob);
        setSrc(object);
        return () => URL.revokeObjectURL(object);
    }, [blob]);
    return <img src={src || undefined} alt="" loading="lazy" className="shrink-0 object-contain" style={{ width: 40, height: 40, borderRadius: R.small, background: F.surfaceSunken }} />;
};

export default EmojiBatchSheet;

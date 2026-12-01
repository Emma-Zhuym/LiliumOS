/**
 * 整合回忆的长度（纯逻辑，单测直接跑）。
 *
 * [EM: summary-keep-full] 太长时请模型精简一次，只有真变短了才采用；精简失败就留完整原文，
 * 不再砍到 900 字加「……」——砍掉的是事实。思路参考上游 32f5fef2。
 */
export async function enforceSummaryLengthBudget(
    content: string,
    recompress: (text: string) => Promise<string | null>,
    softMaxChars: number,
): Promise<string> {
    if (content.length <= softMaxChars) return content;
    let shorter = '';
    try {
        shorter = (await recompress(content))?.trim() || '';
    } catch {
        // 精简只是锦上添花，失败不影响保存
    }
    return shorter && shorter.length < content.length ? shorter : content;
}

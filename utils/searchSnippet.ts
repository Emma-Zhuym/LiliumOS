export interface SnippetSegment { text: string; bold: boolean }

/**
 * 搜索摘要是第三方接口给的 HTML，直接塞进页面等于让它跑脚本。
 * 用惰性文档解析（不加载图片、不执行脚本），只留文字和加粗。思路参考上游 5bf2f82f。
 */
export function parseSnippet(html: string | null | undefined): SnippetSegment[] {
    if (!html) return [];
    const out: SnippetSegment[] = [];
    const walk = (parent: Node, bold: boolean) => parent.childNodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.nodeValue || '';
            const last = out[out.length - 1];
            if (last && last.bold === bold) last.text += text;
            else if (text) out.push({ text, bold });
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            const tag = (node as Element).localName;
            if (tag !== 'script' && tag !== 'style') walk(node, bold || tag === 'strong' || tag === 'b');
        }
    });
    walk(new DOMParser().parseFromString(html, 'text/html').body, false);
    return out;
}

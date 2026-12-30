import type { SelectionData } from "./annotations";

function clean(s: string) {
	return s.replace(/\s+/g, " ").trim();
}
function passage(node: Node) {
	const el = node instanceof Element ? node : node.parentElement;
	return el?.closest<HTMLElement>(
		"#post-container .markdown-content [data-passage]",
	);
}
export function readSelection(): { data: SelectionData; rect: DOMRect } | null {
	const sel = window.getSelection();
	if (!sel || sel.isCollapsed || sel.rangeCount !== 1) return null;
	const r = sel.getRangeAt(0);
	const el = passage(r.startContainer);
	if (!el || passage(r.endContainer) !== el) return null;
	const quote = clean(r.toString());
	if (!quote || quote.length > 300) return null;
	const text = clean(el.innerText);
	const before = document.createRange();
	before.selectNodeContents(el);
	before.setEnd(r.startContainer, r.startOffset);
	const offset = clean(before.toString()).length;
	let position = text.indexOf(quote, offset);
	if (position === -1 || position > offset + 1) {
		position = text.indexOf(quote);
		if (position < 0 || text.indexOf(quote, position + 1) !== -1) return null;
	}
	const rect = r.getBoundingClientRect();
	if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight)
		return null;
	return { rect, data: { passage: el.id, quote, position, text } };
}

/** Keep the text intact. Highlighting must not rewrite Markdown or displace links. */
export function highlightQuote(
	el: HTMLElement,
	position: number,
	quote: string,
): void {
	if (!("highlights" in CSS) || typeof Highlight === "undefined") return;
	const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
	const locations: { node: Node; at: number }[] = [];
	let node = walker.nextNode();
	let text = "";
	while (node) {
		const content = node.textContent ?? "";
		for (let i = 0; i < content.length; i++) {
			const char = content[i];
			if (/\s/.test(char)) {
				if (!text || text.endsWith(" ")) continue;
				text += " ";
			} else text += char;
			locations.push({ node, at: i });
		}
		node = walker.nextNode();
	}
	if (!text.startsWith(quote, position)) return;
	const first = locations[position];
	const last = locations[position + quote.length - 1];
	if (!first || !last) return;
	const range = new Range();
	range.setStart(first.node, first.at);
	range.setEnd(last.node, last.at + 1);
	CSS.highlights.set("yb-quote", new Highlight(range));
}

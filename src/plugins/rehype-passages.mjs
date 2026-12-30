import { SKIP, visit } from "unist-util-visit";

function plain(node) {
	if (node.type === "text") return node.value;
	if (
		node.type !== "element" ||
		node.properties?.hidden ||
		node.properties?.ariaHidden === "true"
	)
		return "";
	const cls = node.properties?.className ?? [];
	if (
		node.tagName === "annotation" ||
		cls.includes("anchor") ||
		cls.includes("katex-html") ||
		cls.includes("sr-only")
	)
		return "";
	const separator = ["tr", "table", "br"].includes(node.tagName) ? " " : "";
	return (node.children ?? []).map(plain).join(separator);
}

/** Keep the location and extract tied to the same rendered paragraph. */
export function rehypePassages() {
	return (tree, file) => {
		if (!file.data.astro?.frontmatter) return;
		const used = new Set();
		const blocks = [];
		let section = "";
		let serial = 0;
		visit(tree, "element", (node) => {
			if (node.properties?.id) used.add(node.properties.id);
		});
		visit(tree, "element", (node) => {
			node.properties ??= {};
			const props = node.properties;
			if (
				props.hidden ||
				props.ariaHidden === "true" ||
				props.dataPagefindIgnore !== undefined ||
				props["data-pagefind-ignore"] !== undefined ||
				[
					"script",
					"style",
					"pre",
					"code",
					"svg",
					"template",
					"iframe",
					"nav",
					"aside",
					"form",
					"button",
					"textarea",
				].includes(node.tagName)
			)
				return SKIP;
			if (/^h[1-6]$/.test(node.tagName)) {
				section = plain(node).trim().slice(0, 120);
				return SKIP;
			}
			if (!["p", "li", "tr", "figcaption"].includes(node.tagName)) return;
			if (
				node.tagName === "li" &&
				node.children?.some((c) => ["p", "li", "ol", "ul"].includes(c.tagName))
			)
				return;
			const text = plain(node).replace(/\s+/g, " ").trim();
			if (!text) return SKIP;
			if (!props.id) {
				do {
					props.id = `yb-p-${++serial}`;
				} while (used.has(props.id));
				used.add(props.id);
			}
			props["data-passage"] = "";
			blocks.push({ id: String(props.id), section, text: text.slice(0, 3500) });
			return SKIP;
		});
		file.data.astro.frontmatter.yukiPassages = blocks;
	};
}

import { slug as anchor } from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString as text } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";
import { visit } from "unist-util-visit";

export type PostRef = {
	href: string;
	kind: "image" | "link" | "wiki" | "citation";
	line: number;
	column: number;
};
export type SourcePost = { slug: string; repoPath: string; title: string };
export type SourceBlock = {
	kind: "heading" | "paragraph";
	text: string;
	line: number;
};
export function parseSource(source: string): {
	refs: PostRef[];
	blocks: SourceBlock[];
} {
	const refs: PostRef[] = [];
	const blocks: SourceBlock[] = [];
	const tree = fromMarkdown(source, {
		extensions: [gfm()],
		mdastExtensions: [gfmFromMarkdown()],
	});
	const defs = new Map<string, string>();
	visit(tree, "definition", (node) => {
		defs.set(node.identifier, node.url);
	});
	let bibliography = false;
	visit(tree, (node, _index, parent) => {
		const start = node.position?.start;
		if (!start) return;
		const { line, column } = start;
		if (node.type === "heading" || node.type === "paragraph") {
			const value = text(node, {
				includeHtml: false,
				includeImageAlt: false,
			}).trim();
			if (node.type === "heading")
				bibliography =
					/^(?:\d+\.?\s*)?(?:参考(?:文献|资料|链接)|引用|延伸阅读|references|bibliography)/i.test(
						value,
					);
			if (value) blocks.push({ kind: node.type, text: value, line });
		}
		if (
			node.type === "image" ||
			node.type === "link" ||
			node.type === "imageReference" ||
			node.type === "linkReference"
		) {
			const href = "url" in node ? node.url : defs.get(node.identifier);
			if (href)
				refs.push({
					href,
					kind: node.type.startsWith("image")
						? "image"
						: bibliography
							? "citation"
							: "link",
					line,
					column,
				});
		} else if (
			node.type === "text" &&
			parent?.type !== "link" &&
			parent?.type !== "linkReference"
		) {
			for (const match of node.value.matchAll(
				/!?\[\[([^[\]\n|]+)(?:\|[^\]\n]*)?\]\]/g,
			)) {
				const before = node.value.slice(0, match.index).split("\n");
				refs.push({
					kind: "wiki",
					href: match[1].trim(),
					line: line + before.length - 1,
					column:
						(before.length === 1 ? column : 1) + (before.at(-1)?.length ?? 0),
				});
			}
		} else if (node.type === "html") {
			const html = node.value.replace(
				/<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi,
				(s) => s.replace(/[^\n]/g, " "),
			);
			for (const match of html.matchAll(
				/<(img|a|source|video|image)\b[^>]*?\s(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi,
			)) {
				const before = html.slice(0, match.index).split("\n");
				refs.push({
					kind: match[1].toLowerCase() === "a" ? "link" : "image",
					href: match[2].replaceAll("&amp;", "&"),
					line: line + before.length - 1,
					column:
						(before.length === 1 ? column : 1) + (before.at(-1)?.length ?? 0),
				});
			}
		}
	});
	return { refs, blocks };
}

export function decodePath(path: string): string {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}
export function postPath(slug: string): string {
	return `/posts/${slug.split("/").map(encodeURIComponent).join("/")}/`;
}

// Resolve Obsidian aliases and normal Markdown links against the *public* list.
// Never consult a private title to complete an ambiguous or missing reference.
export function resolver(
	posts: SourcePost[],
	site: string,
): (from: string, ref: PostRef) => URL | null {
	const names = new Map<string, string | null>();
	for (const { slug, title, repoPath } of posts) {
		const path = repoPath
			.replace(/^.*?src\/content\/posts\//, "")
			.replace(/\.mdx?$/, "");
		for (const name of new Set([
			path,
			path.replace(/\/index$/, ""),
			path.split("/").at(-1),
			title,
		])) {
			if (name)
				names.set(
					name,
					names.has(name) && names.get(name) !== slug ? null : slug,
				);
		}
	}
	for (const p of posts) names.set(p.slug, p.slug);
	return (from, ref) => {
		try {
			if (ref.kind !== "wiki")
				return new URL(ref.href, new URL(postPath(from), site));
			const [page, heading] = ref.href.split("#");
			const key = decodePath(page)
				.trim()
				.replace(/^\.?\/|\.mdx?$/gi, "")
				.replace(/^posts\//, "");
			const target = key ? names.get(key) : from;
			if (!target) return null;
			return new URL(
				postPath(target) + (heading ? `#${anchor(heading.trim())}` : ""),
				site,
			);
		} catch {
			return null;
		}
	};
}
export function localSlug(url: URL | null, site: string): string | null {
	if (!url || url.hostname !== new URL(site).hostname) return null;
	const path = decodePath(url.pathname).match(/^\/posts\/(.+?)\/?$/);
	return path ? path[1] : null;
}

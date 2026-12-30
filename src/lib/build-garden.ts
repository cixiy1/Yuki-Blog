import { gardenStages } from "../config/gardenConfig";
import type { ArticleNode, Edge, Graph, Maturity } from "./garden";
import { localSlug, parseSource, postPath, resolver } from "./post-source";
import { publicContent } from "./public-content";

export type GardenInput = {
	id: string;
	filePath?: string;
	body?: string;
	data: {
		title: string;
		published: Date;
		draft?: boolean;
		password?: string;
		visibility?: string;
		tags: string[];
		description?: string;
		maturity?: Maturity;
		references?: string[];
		sourceLink?: string;
	};
};
function publication(url: URL) {
	const path = url.pathname.toLowerCase().replace(/\/+$/, "");
	if (/(^|\.)arxiv\.org$/i.test(url.hostname))
		return `arxiv:${path.replace(/^\/(abs|pdf)\//, "").replace(/(?:v\d+)?(?:\.pdf)?$/i, "")}`;
	if (/(^|\.)doi\.org$/i.test(url.hostname)) return `doi:${path}`;
	return url.hostname.toLowerCase() + path;
}
export function buildGarden(rawPosts: GardenInput[], site: string): Graph {
	const posts = rawPosts.filter((p) => publicContent(p.data));
	const nodes: ArticleNode[] = posts.map(({ id, data }) => ({
		slug: id,
		title: data.title,
		date: data.published.toISOString().slice(0, 10),
		tags: [...new Set(data.tags.map((t) => t.trim()).filter(Boolean))],
		stage:
			data.maturity ??
			(Object.hasOwn(gardenStages, id) ? gardenStages[id] : null),
		catalogued: !data.maturity && Object.hasOwn(gardenStages, id),
		summary: data.description ?? "",
		url: postPath(id),
	}));
	const find = resolver(
		posts.map((p) => ({
			slug: p.id,
			repoPath: p.filePath ?? "",
			title: p.data.title,
		})),
		site,
	);
	const slugs = new Set(nodes.map((p) => p.slug));
	const tags = new Map<string, Set<string>>();
	const papers = new Map<string, Set<string>>();
	const pairs = new Map<string, Edge>();
	function edge(x: string, y: string) {
		const [a, b] = [x, y].sort();
		const key = JSON.stringify([a, b]);
		const item = pairs.get(key) ?? { a, b, tags: [], citations: 0, links: [] };
		pairs.set(key, item);
		return item;
	}
	function add(index: Map<string, Set<string>>, key: string, id: string) {
		if (!key) return;
		if (!index.has(key)) index.set(key, new Set());
		index.get(key)?.add(id);
	}
	for (const { id, data, body } of posts) {
		for (const tag of data.tags) add(tags, tag.trim(), id);
		const refs = parseSource(body ?? "").refs;
		for (const href of [...(data.references ?? []), data.sourceLink ?? ""]) {
			if (!href) continue;
			if (slugs.has(href))
				refs.push({
					href: postPath(href),
					kind: "citation",
					line: 0,
					column: 0,
				});
			else if (/^(https?:\/\/|\/posts\/)/i.test(href))
				refs.push({ href, kind: "citation", line: 0, column: 0 });
		}
		for (const ref of refs) {
			if (ref.kind === "image") continue;
			const resolved = find(id, ref);
			if (!resolved || !["http:", "https:"].includes(resolved.protocol))
				continue;
			const target = localSlug(resolved, site);
			if (target && slugs.has(target) && target !== id) {
				const pair = edge(id, target);
				if (!pair.links.includes(id)) pair.links.push(id);
			} else if (
				resolved.hostname !== new URL(site).hostname &&
				resolved.pathname !== "/" &&
				(ref.kind === "citation" ||
					/(?:^|\.)(?:arxiv\.org|doi\.org|aclanthology\.org)$/i.test(
						resolved.hostname,
					))
			) {
				add(papers, publication(resolved), id);
			}
		}
	}
	function join(
		index: Map<string, Set<string>>,
		apply: (pair: Edge, value: string) => void,
	) {
		for (const [key, ids] of index) {
			const entries = [...ids];
			for (let a = 0; a < entries.length; a++)
				for (let b = a + 1; b < entries.length; b++)
					apply(edge(entries[a], entries[b]), key);
		}
	}
	join(tags, (pair, tag) => pair.tags.push(tag));
	join(papers, (pair) => pair.citations++);
	return { nodes, edges: [...pairs.values()] };
}

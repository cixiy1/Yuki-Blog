export type Maturity = "seed" | "growing" | "mature" | "archived";
export const stages: Record<Maturity, { name: string; meaning: string }> = {
	seed: { name: "萌芽", meaning: "初步想法，尚待检验" },
	growing: { name: "生长", meaning: "研究或实践仍在进行" },
	mature: { name: "成熟", meaning: "已有完整论证或可复核结果" },
	archived: { name: "归档", meaning: "停止维护，保留历史记录" },
};
export type ArticleNode = {
	slug: string;
	title: string;
	date: string;
	tags: string[];
	stage: Maturity | null;
	catalogued: boolean;
	summary: string;
	url: string;
};
export type Edge = {
	a: string;
	b: string;
	tags: string[];
	citations: number;
	links: string[];
};
export type Graph = { nodes: ArticleNode[]; edges: Edge[] };
export type EdgeType = "all" | "link" | "tag" | "citation";
export function matches(edge: Edge, type: EdgeType): boolean {
	return (
		type === "all" ||
		!!(type === "link"
			? edge.links.length
			: type === "tag"
				? edge.tags.length
				: edge.citations)
	);
}
export function neighbors(
	graph: Graph,
	slug: string,
): { node: ArticleNode; edge: Edge; score: number }[] {
	const bySlug = new Map(graph.nodes.map((node) => [node.slug, node]));
	return graph.edges
		.filter((e) => e.a === slug || e.b === slug)
		.flatMap((e) => {
			const node = bySlug.get(e.a === slug ? e.b : e.a);
			return node
				? [
						{
							node,
							edge: e,
							score:
								e.links.length * 10 +
								Math.min(e.citations, 2) * 3 +
								e.tags.length,
						},
					]
				: [];
		})
		.sort(
			(a, b) =>
				b.score - a.score ||
				b.node.date.localeCompare(a.node.date) ||
				a.node.slug.localeCompare(b.node.slug),
		);
}
export function relationship(edge: Edge, slug: string): string {
	return [
		edge.links.includes(slug) ? "本文引用" : "",
		edge.links.some((n) => n !== slug) ? "引用本文" : "",
		edge.citations ? `共同文献 ${edge.citations} 篇` : "",
		edge.tags.length ? edge.tags.slice(0, 2).join(" · ") : "",
	]
		.filter(Boolean)
		.join(" / ");
}

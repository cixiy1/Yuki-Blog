import type { Graph } from "./garden";
export interface Point {
	id: string;
	x: number;
	y: number;
	count: number;
}
export function positions(
	graph: Graph,
	focus: string,
	width: number,
	height: number,
): Point[] {
	const { nodes, edges } = graph;
	const midX = width / 2;
	const midY = height / 2;
	const margin = width < 520 ? 32 : 45;
	if (!nodes.length) return [];
	const degree = new Map<string, number>();
	for (const { a, b } of edges)
		for (const s of [a, b]) degree.set(s, (degree.get(s) ?? 0) + 1);
	const points = nodes.map(({ slug }, i) => {
		const angle = focus
			? ((i - 1) / Math.max(1, nodes.length - 1)) * Math.PI * 2 - Math.PI / 2
			: i * 2.399963;
		const r =
			slug === focus
				? 0
				: focus
					? 0.81
					: 0.8 * Math.sqrt((i + 1) / nodes.length);
		return {
			id: slug,
			x: midX + (midX - margin) * Math.cos(angle) * r,
			y: midY + (midY - margin) * Math.sin(angle) * r,
			count: degree.get(slug) ?? 0,
		};
	});
	if (focus || nodes.length === 1) return points;
	// Deterministic relaxation, with no timers, network dependency or per-frame work.
	const byId = new Map(points.map((p) => [p.id, p]));
	const pairs = edges.map((edge) => ({
		a: byId.get(edge.a),
		b: byId.get(edge.b),
		strong: edge.links.length || edge.citations,
	}));
	const target = Math.min(
		112,
		Math.sqrt((width * height) / points.length) * 0.8,
	);
	for (let step = 0; step < 96; step++) {
		const v = points.map((p) => ({
			x: (midX - p.x) * 0.025,
			y: (midY - p.y) * 0.025,
		}));
		const velocity = new Map(points.map((p, i) => [p, v[i]]));
		function move(a: Point, b: Point, force: (length: number) => number) {
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const length = Math.max(0.1, Math.hypot(dx, dy));
			const weight = force(length) / length;
			const va = velocity.get(a);
			const vb = velocity.get(b);
			if (va && vb) {
				va.x += dx * weight;
				va.y += dy * weight;
				vb.x -= dx * weight;
				vb.y -= dy * weight;
			}
		}
		for (let i = 0; i < points.length; i++)
			for (let j = 0; j < i; j++)
				move(
					points[i],
					points[j],
					(d) =>
						-Math.min(
							20,
							14000 / (d * d) + Math.max(0, target * 0.8 - d) * 0.38,
						),
				);
		for (const { a, b, strong } of pairs)
			if (a && b)
				move(
					a,
					b,
					(d) => Math.max(0, d - target * 0.7) * (strong ? 0.09 : 0.044),
				);
		const cool = 1 - step / 110;
		points.forEach((p, i) => {
			p.x += cool * v[i].x;
			p.y += cool * v[i].y;
		});
	}
	if (points.length <= 4) {
		for (const p of points) {
			p.x = Math.max(margin, Math.min(width - margin, p.x));
			p.y = Math.max(margin, Math.min(height - margin, p.y));
		}
	} else {
		for (const [axis, size] of [
			["x", width],
			["y", height],
		] as const) {
			const lo = Math.min(...points.map((point) => point[axis]));
			const hi = Math.max(...points.map((point) => point[axis]));
			if (hi === lo) continue;
			for (const point of points)
				point[axis] =
					margin + ((point[axis] - lo) / (hi - lo)) * (size - margin * 2);
		}
	}
	// Restore tap spacing when a narrow viewport compresses a large cluster.
	const gap = Math.min(
		38,
		Math.sqrt(
			(Math.max(1, width - margin * 2) * Math.max(1, height - margin * 2)) /
				points.length,
		) * 0.7,
	);
	const within = (v: number, size: number) =>
		Math.max(margin, Math.min(size - margin, v));
	for (let step = 0; step < 26; step++)
		for (let i = 1; i < points.length; i++)
			for (let j = 0; j < i; j++) {
				const a = points[i];
				const b = points[j];
				const dx = b.x - a.x;
				const dy = b.y - a.y;
				const d = Math.max(0.01, Math.hypot(dx, dy));
				if (d >= gap) continue;
				const delta = (gap - d) / d / 2;
				a.x = within(a.x - delta * dx, width);
				b.x = within(b.x + delta * dx, width);
				a.y = within(a.y - delta * dy, height);
				b.y = within(b.y + delta * dy, height);
			}
	return points;
}

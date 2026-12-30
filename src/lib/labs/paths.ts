export const cols = 17;
export const rows = 10;
export const start: number = cols * 5 + 1;
export const goal: number = cols * 4 + 15;
export const barrier: readonly number[] = [
	...[1, 2, 3, 4, 5, 6, 7, 8].map((r) => r * cols + 5),
	...[0, 1, 2, 3, 4, 5, 6].map((r) => r * cols + 10),
	...[7, 8, 9].map((r) => r * cols + 13),
];
export type Algorithm = "astar" | "dijkstra";
export type Step = { cell: number; opened: number[] };
export type Route = { path: number[]; steps: Step[] };
function distance(cell: number, end: number) {
	return (
		Math.abs((cell % cols) - (end % cols)) +
		Math.abs(Math.floor(cell / cols) - Math.floor(end / cols))
	);
}
export function explore(
	walls: Set<number>,
	algo: Algorithm,
	source: number = start,
	end: number = goal,
): Route {
	if (
		[source, end].some(
			(i) => !Number.isInteger(i) || i < 0 || i >= cols * rows || walls.has(i),
		)
	)
		return { path: [], steps: [] };
	const cost = Array<number>(cols * rows).fill(Number.POSITIVE_INFINITY);
	const parent = Array<number>(cols * rows).fill(-1);
	const queue = new Set([source]);
	const steps: Step[] = [];
	const priority = (n: number) =>
		cost[n] + (algo === "astar" ? distance(n, end) : 0);
	cost[source] = 0;
	while (queue.size) {
		const cell = [...queue].sort(
			(a, b) =>
				priority(a) - priority(b) ||
				distance(a, end) - distance(b, end) ||
				a - b,
		)[0];
		queue.delete(cell);
		const opened: number[] = [];
		steps.push({ cell, opened });
		if (cell === end) {
			const path = [];
			for (let k = end; k !== -1; k = parent[k]) path.push(k);
			return { steps, path: path.reverse() };
		}
		for (const k of [cell + 1, cell - 1, cell + cols, cell - cols]) {
			if (
				k < 0 ||
				k >= cols * rows ||
				distance(cell, k) !== 1 ||
				walls.has(k) ||
				cost[k] <= cost[cell] + 1
			)
				continue;
			parent[k] = cell;
			cost[k] = cost[cell] + 1;
			queue.add(k);
			opened.push(k);
		}
	}
	return { steps, path: [] };
}

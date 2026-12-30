// Marginal values from the public Go2 log analysis. Request IDs were
// not paired. Their sum is a scenario input and not an end-to-end quantile.
export const timingPresets: readonly [string, number, number][] = [
	["按中位数", 1.01, 1.07],
	["按 P95", 1.36, 1.53],
	["理想同步", 0, 0],
];
export type Coordinate = [right: number, forward: number];
export type Observation = {
	age: number;
	captured: Coordinate;
	current: Coordinate;
	error: number;
	bearing: number;
	path: Coordinate[];
};
function position(t: number, speed: number): Coordinate {
	return [2.85 * Math.sin((speed * t) / 2.85 - 0.85), 5];
}
export function observe(
	time: number,
	vision: number,
	decision: number,
	speed: number,
	obstacle: boolean,
): Observation {
	const age = vision + decision;
	const captured = position(time - age, speed);
	const current = position(time, speed);
	const delta = Math.abs(current[0] - captured[0]);
	const bearing =
		(Math.abs(Math.atan2(current[0], 5) - Math.atan2(captured[0], 5)) * 180) /
		Math.PI;
	const path: Coordinate[] = [[0, 0]];
	// The obstacle occupies [-.65,.65] x [2,3]. Bend the polyline when its
	// straight segment would cross the rectangle expanded by a small margin.
	if (obstacle && (Math.abs(captured[0]) * 1.7) / 5 < 0.95) {
		const x = captured[0] < 0 ? -1.1 : 1.1;
		path.push([x, 1.65], [x, 3.35]);
	}
	path.push(captured);
	return { age, captured, current, error: delta, bearing, path };
}

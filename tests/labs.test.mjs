import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { labs } from "../src/config/labsConfig.ts";
import { decodeCampus, landmarks, viewport } from "../src/lib/labs/campus.ts";
import { observe } from "../src/lib/labs/navigation.ts";
import {
	barrier,
	cols,
	explore,
	goal,
	rows,
	start,
} from "../src/lib/labs/paths.ts";

test("实验目录中的演示均有独立页面、源码和录屏", () => {
	const ids = labs.map(({ id }) => id);
	assert.equal(new Set(ids).size, ids.length);
	for (const { id, source } of labs) {
		assert.ok(source.length > 0);
		for (const file of [
			`src/pages/labs/${id}.astro`,
			`public/assets/labs/${id}.mp4`,
			...source,
		]) {
			assert.ok(statSync(file).size > 0, file);
		}
	}
});

test("derived campus contains valid quantized triangles, rejects corrupted headers and supports portrait view", () => {
	const b = gunzipSync(readFileSync("public/assets/labs/north-campus.bin"));
	const mesh = decodeCampus(
		b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
	);
	assert.equal(mesh.length, b.readUInt32LE(4) * 12);
	assert.ok(mesh.length > 2000000);
	assert.ok(
		landmarks.every((loc) =>
			viewport(loc, 364, 410).every((v) => v > 0 && Number.isFinite(v)),
		),
	);
	assert.throws(() => decodeCampus(new ArrayBuffer(10)), /invalid_header/);
	const sample = new Uint32Array([0x31434259, 0x7fffffff, 1]);
	assert.throws(() => decodeCampus(sample.buffer), /invalid_size/);
});
test("simulated navigation separates stationary, synchronous and stale observations", () => {
	assert.equal(observe(3, 1, 1, 0, true).error, 0);
	assert.equal(observe(3, 0, 0, 1, true).error, 0);
	const view = observe(3.6, 1.01, 1.07, 1, true);
	assert.equal(view.age, 2.08);
	assert.ok(view.error > 0 && view.error <= 2.08);
	assert.ok(view.path.length === 4 && view.bearing > 0);
	assert.equal(observe(3.6, 1.01, 1.07, 1, false).path.length, 2);
});
function breadthFirst(walls) {
	const q = [[start, 0]];
	const seen = new Set([start]);
	for (const [i, g] of q) {
		if (i === goal) return g;
		const x = i % cols;
		const y = Math.floor(i / cols);
		for (const [u, v] of [
			[x - 1, y],
			[x + 1, y],
			[x, y - 1],
			[x, y + 1],
		]) {
			const cell = u + cols * v;
			if (
				u < 0 ||
				u >= cols ||
				v < 0 ||
				v >= rows ||
				walls.has(cell) ||
				seen.has(cell)
			)
				continue;
			seen.add(cell);
			q.push([cell, g + 1]);
		}
	}
	return -1;
}
test("Dijkstra and A* agree with independent BFS on disconnected, empty and 100 seeded boards", () => {
	let seed = 55;
	const maps = [
		new Set(barrier),
		new Set(),
		new Set([start - 1, start + 1, start + cols, start - cols]),
	];
	for (let m = 0; m < 100; m++) {
		const walls = new Set();
		for (let i = 0; i < cols * rows; i++) {
			seed = (48271 * seed) % 2147483647;
			if (seed / 2147483647 < 0.28 && i !== start && i !== goal) walls.add(i);
		}
		maps.push(walls);
	}
	for (const walls of maps) {
		const answer = breadthFirst(walls);
		for (const algo of ["astar", "dijkstra"]) {
			const { path, steps } = explore(walls, algo);
			assert.equal(path.length - 1, answer);
			assert.equal(new Set(steps.map((s) => s.cell)).size, steps.length);
			for (let j = 1; j < path.length; j++) {
				const a = path[j - 1];
				const b = path[j];
				assert.ok(!walls.has(b));
				assert.equal(
					Math.abs((a % cols) - (b % cols)) +
						Math.abs(Math.floor(a / cols) - Math.floor(b / cols)),
					1,
				);
			}
		}
	}
});

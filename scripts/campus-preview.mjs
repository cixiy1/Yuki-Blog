/**
 * Optional offline conversion of the author's uncompressed 北校区.glb (December
 * 2026). Only the simplified geometry and per-face colors ship with the blog.
 * node scripts/campus-preview.mjs /path/to/北校区.glb
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import sharp from "sharp";

const raw = readFileSync(process.argv[2]);
const length = raw.readUInt32LE(12);
const start = 28 + length;
const doc = JSON.parse(raw.toString("utf8", 20, 20 + length));
if (
	raw.toString("ascii", 0, 4) !== "glTF" ||
	doc.asset.version !== "2.0" ||
	doc.nodes.some((n) => n.rotation || n.matrix || n.scale) ||
	doc.bufferViews.some((v) => v.byteStride)
)
	throw new Error(
		"Expected the full, uncompressed campus model with translation-only nodes",
	);
function read(index) {
	const a = doc.accessors[index];
	const view = doc.bufferViews[a.bufferView];
	const Type = {
		5121: Uint8Array,
		5123: Uint16Array,
		5125: Uint32Array,
		5126: Float32Array,
	}[a.componentType];
	return new Type(
		raw.buffer,
		raw.byteOffset + start + (view.byteOffset || 0) + (a.byteOffset || 0),
		view.byteLength / Type.BYTES_PER_ELEMENT,
	);
}
const size = 20;
const out = Buffer.alloc(1200000 * size + 8);
out.write("YBC1");
let count = 0;
const clamp = (n, hi = 255) => Math.min(hi, Math.max(0, Math.round(n)));
function triangle(a, b, c, rgb) {
	if (
		a[0] < -162 ||
		a[0] > 630 ||
		a[2] < -96 ||
		a[2] > 1194 ||
		b[0] < -162 ||
		b[0] > 630 ||
		b[2] < -96 ||
		b[2] > 1194 ||
		c[0] < -162 ||
		c[0] > 630 ||
		c[2] < -96 ||
		c[2] > 1194
	)
		return;
	const offset = 8 + size * count;
	let pos = offset;
	for (const [x, y, z] of [a, b, c]) {
		out.writeInt16LE(Math.round((x - 200) * 40), pos);
		out.writeInt16LE(Math.round(y * 40), pos + 2);
		out.writeInt16LE(Math.round((z - 550) * 40), pos + 4);
		pos += 6;
	}
	const [r, g, b0] = rgb.map((c) => clamp(c));
	out.writeUInt16LE(
		((r >> 3) << 11) | ((g >> 2) << 5) | (b0 >> 3),
		offset + 18,
	);
	count++;
}
// Reconstruct a coarser continuous ground surface by sampling the source mesh.
// The texture is used only to estimate each triangle's mean surface color.
const cell = 6;
const ground = new Map();
const surface = new Map();
const xCoords = new Set();
const trees = new Map();
let texture;
async function readGround(p, pos) {
	if (!texture) {
		const i =
			doc.materials[p.material].pbrMetallicRoughness.baseColorTexture.index;
		const v = doc.bufferViews[doc.images[doc.textures[i].source].bufferView];
		texture = await sharp(
			raw.subarray(start + v.byteOffset, start + v.byteOffset + v.byteLength),
		)
			.removeAlpha()
			.raw()
			.toBuffer({ resolveWithObject: true });
	}
	const uv = read(p.attributes.TEXCOORD_0);
	for (let i = 0; i < pos.length / 3; i++) {
		const x = pos[i * 3];
		const y = pos[i * 3 + 1];
		const z = pos[i * 3 + 2];
		if (!surface.has(z)) surface.set(z, new Map());
		surface.get(z).set(x, [y, uv[i * 2], uv[i * 2 + 1]]);
		xCoords.add(x);
	}
}
function interpolate(arr, value) {
	const i = arr.findIndex((n) => n >= value);
	const a = arr[i - 1];
	const b = arr[i];
	return [a, b, (value - a) / (b - a)];
}
function renderGround() {
	const {
		data,
		info: { width, height },
	} = texture;
	const xs = [...xCoords].sort((a, b) => a - b);
	const zs = [...surface.keys()].sort((a, b) => a - b);
	for (let col = -27; col <= 105; col++)
		for (let row = -16; row <= 199; row++) {
			const x = col * cell;
			const z = row * cell;
			const [l, r, u] = interpolate(xs, x);
			const [t, b, v] = interpolate(zs, z);
			const top = surface.get(t);
			const bottom = surface.get(b);
			const [y, tx, tz] = [0, 1, 2].map(
				(i) =>
					(1 - u) * ((1 - v) * top.get(l)[i] + v * bottom.get(l)[i]) +
					u * ((1 - v) * top.get(r)[i] + v * bottom.get(r)[i]),
			);
			const j =
				(clamp(tz * height, height - 1) * width +
					clamp(tx * width, width - 1)) *
				3;
			const tint = [data[j], data[j + 1], data[j + 2]];
			ground.set(col * 1000 + row, {
				p: [x, y - 0.24, z],
				rgb: tint.map((c, idx) => c * 0.55 + [93, 118, 118][idx]),
			});
		}
	for (let x = -27; x < 105; x++)
		for (let z = -16; z < 199; z++) {
			const i = x * 1000 + z;
			const [a, b, c, d] = [i, i + 1, i + 1000, i + 1001].map((key) =>
				ground.get(key),
			);
			if (!a || !b || !c || !d) continue;
			const rgb = a.rgb.map(
				(v, k) => 0.25 * (v + b.rgb[k] + c.rgb[k] + d.rgb[k]),
			);
			triangle(a.p, b.p, c.p, rgb);
			triangle(b.p, d.p, c.p, rgb);
		}
}
function sampleTrees(pos) {
	for (let i = 0; i < pos.length; i += 15) {
		const x = pos[i];
		const y = pos[i + 1];
		const z = pos[i + 2];
		if (x < -147 || x > 605 || z < -80 || z > 1172 || y < 3) continue;
		const k = Math.round(x / 9) * 1000 + Math.round(z / 9);
		if (!trees.has(k) || trees.get(k)[1] < y) trees.set(k, [x, y, z]);
	}
}
function renderTrees() {
	for (const [x, y, z] of trees.values()) {
		const base =
			ground.get(Math.round(x / cell) * 1000 + Math.round(z / cell))?.p[1] ?? 0;
		const h = y - base;
		if (h < 3) continue;
		const r = Math.min(6.2, h * 0.39);
		const center = y - r * 0.92;
		const ring = [
			[x - r, center, z],
			[x, center, z + r],
			[x + r, center, z],
			[x, center, z - r],
		];
		const tint = 10 * Math.sin(x + z * 1.3);
		for (let i = 0; i < 4; i++) {
			const light = tint + [6, -15, 2, 20][i];
			triangle(
				ring[i],
				ring[(i + 1) % 4],
				[x, y, z],
				[80 + light, 145 + light, 126 + light],
			);
			triangle(
				ring[i],
				ring[(i + 1) % 4],
				[x, Math.max(base, center - r), z],
				[61 + light, 113 + light, 105 + light],
			);
		}
	}
}
// The original athletics surface is a flat quad shaded at runtime. Rebuild
// the lane geometry so that it remains legible in a color-only mesh.
function athletics(dx, dz) {
	const white = [243, 249, 240];
	const pt = (x, z, y) => [dx + x, y, dz + z];
	function strip(x, z, w, h, color, y = 0.32) {
		const a = pt(x - w / 2, z - h / 2, y);
		const b = pt(x + w / 2, z - h / 2, y);
		const c = pt(x - w / 2, z + h / 2, y);
		const d = pt(x + w / 2, z + h / 2, y);
		triangle(a, b, c, color);
		triangle(b, d, c, color);
	}
	function ring(inner, outer, straight, color, y) {
		const xy = (r, i) => {
			const u = (Math.PI * 2 * i) / 96;
			return pt(
				Math.cos(u) * r,
				Math.sin(u) * r + (i > 48 ? -straight : straight),
				y,
			);
		};
		for (let i = 0; i < 96; i++) {
			const arc = i >= 48 ? -straight : straight;
			const pos = (r, j) => {
				const a = xy(r, j);
				a[2] = dz + Math.sin((Math.PI * 2 * j) / 96) * r + arc;
				return a;
			};
			const a = pos(inner, i);
			const b = pos(outer, i);
			const c = pos(inner, i + 1);
			const d = pos(outer, i + 1);
			triangle(a, b, c, color);
			triangle(b, d, c, color);
		}
		if (straight)
			for (const sign of [-1, 1])
				strip(
					(sign * (inner + outer)) / 2,
					0,
					outer - inner,
					straight * 2,
					color,
					y,
				);
	}
	strip(0, 0, 110, 202, [131, 176, 151], 0.12);
	ring(0, 47.4, 42.195, [205, 100, 85], 0.15);
	ring(0, 36.4, 42.195, [100, 163, 121], 0.175);
	for (let j = 0; j <= 9; j++)
		ring(36.35 + 1.22 * j, 36.54 + 1.22 * j, 42.195, [242, 200, 188], 0.25);
	for (let j = 0; j < 14; j++)
		strip(
			0,
			7.5 * j - 48.75,
			68,
			7.5,
			j % 2 ? [86, 157, 115] : [97, 168, 119],
			0.2,
		);
	ring(9, 9.37, 0, white, 0.32);
	strip(0, 0, 68, 0.38, white);
	for (const sign of [-1, 1]) {
		strip(34 * sign, 0, 0.4, 105, white);
		strip(0, 52.5 * sign, 68, 0.4, white);
		for (const [w, h] of [
			[40.32, 16.5],
			[18.32, 5.5],
		]) {
			strip(0, (52.5 - h) * sign, w, 0.4, white);
			for (const side of [-1, 1])
				strip(w * 0.5 * side, (52.5 - h * 0.5) * sign, 0.4, h, white);
		}
	}
}
const palette = {
	brick: [201, 126, 106],
	window: [62, 102, 120],
	glass: [95, 140, 152],
	metal: [117, 142, 146],
	stone: [181, 197, 195],
	wood: [159, 124, 94],
	roof: [153, 174, 182],
	water: [78, 169, 182],
	bush: [84, 158, 139],
	pavers: [215, 206, 199],
	square: [197, 204, 205],
};
async function visit(index, offset = [0, 0, 0]) {
	const node = doc.nodes[index];
	if (node.children) {
		for (const id of node.children) await visit(id, node.translation ?? offset);
		return;
	}
	const mesh = doc.meshes[node.mesh];
	const [dx, dy, dz] = offset;
	for (const p of mesh.primitives) {
		const pos = read(p.attributes.POSITION);
		if (mesh.name.includes("· relief ·")) {
			await readGround(p, pos);
			continue;
		}
		if (
			/· (?:groves|roadTrees|gateTrees|woodland|nature|academicPlanting) ·/.test(
				mesh.name,
			)
		) {
			sampleTrees(pos);
			continue;
		}
		if (
			/· (?:indoor|indoorWood|deskItems|land|lamps|hallFittings|residenceDoors|streetDetail|beds)\b/.test(
				mesh.name,
			)
		)
			continue;
		const indices = read(p.indices);
		const color =
			p.attributes.COLOR_0 === undefined ? null : read(p.attributes.COLOR_0);
		const material = doc.materials[p.material].name.split(" ")[0];
		if (material === "track" && mesh.name.includes(" track ·")) {
			athletics(dx, dz);
			continue;
		}
		const minArea = mesh.name.includes("· walks ·")
			? 2.5
			: material === "window" || material === "glass"
				? 0.19
				: 0.86;
		const court =
			mesh.name.includes("courts · sport · print") && indices.length < 180;
		const pick = (i) => [
			pos[i] + dx,
			pos[i + 1] + dy + (court ? 0.08 : 0),
			pos[i + 2] + dz,
		];
		for (let n = 0; n < indices.length; n += 3) {
			const a = indices[n] * 3;
			const b = indices[n + 1] * 3;
			const c = indices[n + 2] * 3;
			const x = pos[b] - pos[a];
			const y = pos[b + 1] - pos[a + 1];
			const z = pos[b + 2] - pos[a + 2];
			const u = pos[c] - pos[a];
			const v = pos[c + 1] - pos[a + 1];
			const w = pos[c + 2] - pos[a + 2];
			const nx = y * w - z * v;
			const ny = z * u - x * w;
			const nz = x * v - y * u;
			const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
			if (len < minArea * 2) continue;
			const light = 0.82 + (0.24 * (ny * 0.9 - nx * 0.45 - nz * 0.32)) / len;
			const i = indices[n] * 4;
			const rgb =
				(court ? [93, 161, 150] : palette[material]) ??
				(color
					? [0, 1, 2].map(
							(j) =>
								0.85 * 255 * (color[i + j] / 255) ** 0.455 + [25, 34, 42][j],
						)
					: [196, 205, 202]);
			triangle(
				pick(a),
				pick(b),
				pick(c),
				rgb.map((v) => v * light),
			);
		}
	}
}
for (const i of doc.scenes[0].nodes) {
	if (!/^0[1-8] /.test(doc.nodes[i].name)) continue;
	await visit(i);
}
const built = count;
renderGround();
const land = count - built;
renderTrees();
out.writeUInt32LE(count, 4);
const bytes = gzipSync(out.subarray(0, 8 + count * size), { level: 9 });
console.log({
	built,
	land,
	trees: count - built - land,
	count,
	bytes: bytes.length,
});
writeFileSync("public/assets/labs/north-campus.bin", bytes);

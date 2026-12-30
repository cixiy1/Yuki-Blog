export type Camera = {
	x: number;
	z: number;
	yaw: number;
	pitch: number;
	span: number;
};
export const landmarks: ReadonlyArray<Camera & { name: string }> = [
	{ name: "操场", x: 184, z: 714, yaw: -0.57, pitch: 0.71, span: 322 },
	{ name: "图书馆", x: 164, z: 226, yaw: 0.68, pitch: 0.58, span: 164 },
	{ name: "生活区", x: 302, z: 918, yaw: 0.57, pitch: 0.65, span: 246 },
	{ name: "教学区", x: 65, z: 910, yaw: -0.61, pitch: 0.72, span: 202 },
	{ name: "全校", x: 213, z: 549, yaw: 1.57, pitch: 1.06, span: 895 },
];
export function decodeCampus(raw: ArrayBuffer): Int16Array {
	const data = new DataView(raw);
	if (raw.byteLength < 8 || data.getUint32(0) !== 0x59424331)
		throw new Error("invalid_header");
	const count = data.getUint32(4, true);
	if (!count || count > 1100000 || raw.byteLength !== count * 20 + 8)
		throw new Error("invalid_size");
	const vertices = new Int16Array(count * 12);
	for (let i = 0; i < count; i++) {
		const base = i * 20 + 8;
		const color = data.getUint16(base + 18, true);
		for (let j = 0; j < 3; j++) {
			const k = i * 12 + j * 4;
			const offset = base + j * 6;
			vertices[k] = data.getInt16(offset, true);
			vertices[k + 1] = data.getInt16(offset + 2, true);
			vertices[k + 2] = data.getInt16(offset + 4, true);
			vertices[k + 3] = color;
		}
	}
	return vertices;
}
export async function fetchCampus(signal: AbortSignal): Promise<Int16Array> {
	const res = await fetch("/assets/labs/north-campus.bin", { signal });
	if (!res.ok || !res.body) throw new Error("model_unavailable");
	const bytes = await new Response(
		res.body.pipeThrough(new DecompressionStream("gzip")),
	).arrayBuffer();
	return decodeCampus(bytes);
}

export type Viewer = { draw: (camera: Camera) => void; dispose: () => void };
const vertex = `
 attribute vec3 point;
 attribute float rgb;
 uniform vec3 target;
 uniform vec4 turn;
 uniform vec2 scale;
 varying vec3 shade;
 void main(){
  vec3 p=point*.025-target;
  float x=dot(p.xz,turn.xy);
  float z=dot(p.xz,vec2(-turn.y,turn.x));
  float up=p.y*turn.z-z*turn.w;
  float depth=-(z*turn.z+p.y*turn.w)*.00062;
  gl_Position=vec4(x*scale.x,up*scale.y,depth,1.);
  vec3 tint=vec3(floor(rgb/2048.)/31.,mod(floor(rgb/32.),64.)/63.,mod(rgb,32.)/31.);
  shade=mix(tint,vec3(.905,.946,.947),clamp(depth*1.4,0.,.38));
 }`;
const fragment = `precision mediump float;varying vec3 shade;
 void main(){gl_FragColor=vec4(shade,1.);}`;
export function viewport(
	camera: Camera,
	width: number,
	height: number,
): [number, number] {
	const ratio = Math.max(0.1, width / height);
	const span = camera.span;
	const fit = Math.max(span, (span * (span > 750 ? 1.49 : 0.86)) / ratio);
	return [2 / fit / ratio, 2 / fit];
}
export function createViewer(
	canvas: HTMLCanvasElement,
	vertices: Int16Array,
): Viewer {
	const gl = canvas.getContext("webgl", {
		antialias: true,
		alpha: false,
		preserveDrawingBuffer: true,
	});
	if (!gl) return softwareViewer(canvas, vertices);
	const prog = gl.createProgram();
	if (!prog) throw new Error("no_program");
	for (const [type, code] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("no_shader");
		gl.shaderSource(shader, code);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			throw new Error(gl.getShaderInfoLog(shader) ?? "compile");
		gl.attachShader(prog, shader);
		gl.deleteShader(shader);
	}
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
	gl.useProgram(prog);
	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
	const pos = gl.getAttribLocation(prog, "point");
	const col = gl.getAttribLocation(prog, "rgb");
	gl.enableVertexAttribArray(pos);
	gl.vertexAttribPointer(pos, 3, gl.SHORT, false, 8, 0);
	gl.enableVertexAttribArray(col);
	gl.vertexAttribPointer(col, 1, gl.UNSIGNED_SHORT, false, 8, 6);
	const target = gl.getUniformLocation(prog, "target");
	const turn = gl.getUniformLocation(prog, "turn");
	const scale = gl.getUniformLocation(prog, "scale");
	gl.enable(gl.DEPTH_TEST);
	gl.clearColor(0.88, 0.933, 0.931, 1);
	canvas.dataset.renderer = "webgl";
	const size = vertices.length / 4;
	return {
		draw(camera) {
			const ratio = Math.min(devicePixelRatio || 1, 2);
			const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
			const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, w, h);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.uniform3f(target, camera.x - 200, 13, camera.z - 550);
			gl.uniform2f(scale, ...viewport(camera, w, h));
			gl.uniform4f(
				turn,
				Math.cos(camera.yaw),
				Math.sin(camera.yaw),
				Math.cos(camera.pitch),
				Math.sin(camera.pitch),
			);
			gl.drawArrays(gl.TRIANGLES, 0, size);
		},
		dispose() {
			gl.deleteBuffer(buffer);
			gl.deleteProgram(prog);
		},
	};
}

// Software depth buffer for browsers without WebGL. Draw only when the view changes.
function softwareViewer(
	canvas: HTMLCanvasElement,
	vertices: Int16Array,
): Viewer {
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("no_canvas");
	canvas.dataset.renderer = "canvas";
	return {
		draw(cam) {
			const ratio = Math.min(1.5, 950 / Math.max(canvas.clientWidth, 1));
			const w = Math.max(1, Math.floor(canvas.clientWidth * ratio));
			const h = Math.max(1, Math.floor(canvas.clientHeight * ratio));
			canvas.width = w;
			canvas.height = h;
			const img = ctx.createImageData(w, h);
			const pixels = new Uint32Array(img.data.buffer);
			pixels.fill(0xffedeee1);
			const depth = new Float32Array(w * h).fill(Number.NEGATIVE_INFINITY);
			const x = new Float32Array(3);
			const y = new Float32Array(3);
			const z = new Float32Array(3);
			const cy = Math.cos(cam.yaw);
			const sy = Math.sin(cam.yaw);
			const cp = Math.cos(cam.pitch);
			const sp = Math.sin(cam.pitch);
			const factor = (viewport(cam, w, h)[1] * h) / 2;
			for (let i = 0; i < vertices.length; i += 12) {
				for (let j = 0; j < 3; j++) {
					const k = i + j * 4;
					const dx = vertices[k] * 0.025 + 200 - cam.x;
					const dz = vertices[k + 2] * 0.025 + 550 - cam.z;
					const dy = vertices[k + 1] * 0.025 - 13;
					const r = dz * cy - dx * sy;
					x[j] = w * 0.5 + (dx * cy + dz * sy) * factor;
					y[j] = h * 0.5 + (r * sp - dy * cp) * factor;
					z[j] = r * cp + dy * sp;
				}
				const left = Math.max(0, Math.ceil(Math.min(x[0], x[1], x[2])));
				const right = Math.min(w - 1, Math.floor(Math.max(x[0], x[1], x[2])));
				if (left > right) continue;
				const top = Math.max(0, Math.ceil(Math.min(y[0], y[1], y[2])));
				const bottom = Math.min(h - 1, Math.floor(Math.max(y[0], y[1], y[2])));
				if (top > bottom) continue;
				const a = x[1] - x[0];
				const b = y[1] - y[0];
				const c = x[2] - x[0];
				const d = y[2] - y[0];
				const det = a * d - b * c;
				if (Math.abs(det) < 0.0001) continue;
				const col = vertices[i + 3] & 65535;
				const rgba =
					0xff000000 |
					((col & 31) << 19) |
					((col & 2016) << 5) |
					((col >> 8) & 248);
				for (let row = top; row <= bottom; row++)
					for (let col = left; col <= right; col++) {
						const u = ((col - x[0]) * d - (row - y[0]) * c) / det;
						const v = ((row - y[0]) * a - (col - x[0]) * b) / det;
						if (u < 0 || v < 0 || u + v > 1) continue;
						const p = row * w + col;
						const q = z[0] + (z[1] - z[0]) * u + (z[2] - z[0]) * v;
						if (depth[p] < q) {
							depth[p] = q;
							pixels[p] = rgba;
						}
					}
			}
			ctx.putImageData(img, 0, 0);
		},
		dispose() {},
	};
}

<script lang="ts">
import { onMount } from "svelte";
import {
	type Camera,
	createViewer,
	fetchCampus,
	landmarks,
	type Viewer,
} from "@/lib/labs/campus";

let canvas: HTMLCanvasElement;
let selected = $state(0);
let camera = $state<Camera>({ ...landmarks[0] });
let active = $state(false);
let triangles = $state(0);
let error = $state(false);
let frame = 0;
let viewer: Viewer | undefined;
let drag: { x: number; y: number; pitch: number; yaw: number } | null = null;
const clamp = (v: number, l: number, r: number) => Math.max(l, Math.min(r, v));
function refresh() {
	if (!viewer || frame) return;
	frame = requestAnimationFrame(() => {
		frame = 0;
		viewer?.draw(camera);
	});
}
function select(i: number) {
	selected = i;
	camera = { ...landmarks[i] };
	refresh();
}
function move(yaw: number, pitch = 0) {
	camera.yaw = yaw;
	camera.pitch = clamp(camera.pitch + pitch, 0.16, 1.55);
	refresh();
}
function zoom(scale: number) {
	camera.span = clamp(camera.span * scale, 48, 1300);
	refresh();
}
function start(e: PointerEvent) {
	if (e.button !== 0) return;
	canvas.focus({ preventScroll: true });
	canvas.setPointerCapture(e.pointerId);
	drag = { x: e.clientX, y: e.clientY, pitch: camera.pitch, yaw: camera.yaw };
}
function orbit(e: PointerEvent) {
	if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
	camera.pitch = drag.pitch;
	move(drag.yaw + (e.clientX - drag.x) * 0.007, (e.clientY - drag.y) * 0.006);
}
function key(e: KeyboardEvent) {
	switch (e.key) {
		case "ArrowLeft":
			move(camera.yaw - 0.16);
			break;
		case "ArrowRight":
			move(camera.yaw + 0.16);
			break;
		case "ArrowUp":
			move(camera.yaw, 0.1);
			break;
		case "ArrowDown":
			move(camera.yaw, -0.1);
			break;
		case "=":
		case "+":
			zoom(0.84);
			break;
		case "-":
			zoom(1.2);
			break;
		case "Home":
			select(selected);
			break;
		default:
			return;
	}
	e.preventDefault();
}
onMount(() => {
	const ctrl = new AbortController();
	const resize = new ResizeObserver(refresh);
	resize.observe(canvas);
	fetchCampus(ctrl.signal)
		.then((data) => {
			if (ctrl.signal.aborted) return;
			triangles = data.length / 12;
			viewer = createViewer(canvas, data);
			viewer.draw(camera);
			active = true;
		})
		.catch(() => {
			if (!ctrl.signal.aborted) error = true;
		});
	return () => {
		cancelAnimationFrame(frame);
		ctrl.abort();
		resize.disconnect();
		viewer?.dispose();
		viewer = undefined;
	};
});
</script>
<div class="campus lab">
 <div class="actions" aria-label="观察位置">
 {#each landmarks as point,i}<button class="soft-btn" aria-pressed={i===selected} onclick={()=>select(i)}>{point.name}</button>{/each}
 </div>
 <div class="viewport">
  <canvas aria-label="北校区模型。按方向键旋转，按加减键缩放，Home 键复位。" tabindex="0" role="application" bind:this={canvas} onkeydown={key} onpointerdown={start} onpointermove={orbit} onlostpointercapture={()=>drag=null}></canvas>
  {#if !active}<div class="loading">
   {#if error}<p>无法读取三维模型。<a href="https://gdmec.yiyu14.top/">打开完整校园漫游 ↗</a></p>{:else}正在载入校园模型…{/if}
  </div>{/if}
  {#if active}
   <div class="axis" aria-hidden="true"><span style:transform={"rotate("+(-camera.yaw)+"rad)"}>↑</span>北</div>
   <div class="map-name">{landmarks[selected].name} · 俯角 {Math.round(camera.pitch*180/Math.PI)}°</div>
  {/if}
 </div>
 <div class="toolbar">
  <div class="actions">
   <button class="soft-btn" aria-label="向左旋转" onclick={()=>move(camera.yaw-.35)}>↶</button>
   <button class="soft-btn" aria-label="向右旋转" onclick={()=>move(camera.yaw+.35)}>↷</button>
   <button class="soft-btn" aria-label="放大" onclick={()=>zoom(.78)}>＋</button>
   <button class="soft-btn" aria-label="缩小" onclick={()=>zoom(1.28)}>−</button>
   <button class="action-link" onclick={()=>select(selected)}>复位</button>
  </div>
  <p class="meta">拖动旋转与俯仰{active?" · "+triangles.toLocaleString("zh-CN")+" 个三角面":""}</p>
 </div>
</div>
<style>
.viewport{position:relative;border-radius:.95rem;background:var(--faint);overflow:hidden;margin:1rem 0}
canvas{display:block;width:100%;height:clamp(23rem,48vw,33rem);touch-action:none;cursor:grab}
canvas:active{cursor:grabbing}
canvas:focus-visible{outline:2px solid var(--primary);outline-offset:-3px}
.axis,.map-name{pointer-events:none;position:absolute;background:#f8ffffe8;color:#27464a;padding:.24rem .66rem;border-radius:.5rem;display:flex;align-items:center;font-size:.85rem;top:.9rem;gap:.45rem;line-height:1.8}
.map-name{left:.9rem}
.axis{right:.9rem}
.axis span{font-size:1.2rem;line-height:1;font-weight:650}
.loading{position:absolute;inset:0;display:grid;place-items:center}
.toolbar{display:flex;justify-content:space-between;flex-wrap:wrap;align-items:center;gap:.7rem}
.toolbar .soft-btn{font-size:1.12rem;line-height:1.1;min-width:2.5rem}
.toolbar .action-link{font-size:.92rem;padding-inline:.45rem}
@media(max-width:500px){.campus .actions{gap:.4rem}.actions .soft-btn{padding:.39rem .63rem}}
</style>

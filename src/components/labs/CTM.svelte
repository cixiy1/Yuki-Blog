<script lang="ts">
import { onMount } from "svelte";

const options = [
	["神经元图谱", "ctm-neuron-atlas/map", 1000],
	["作答时机", "ctm-readiness/replay", 550],
	["权重更新", "ctm-head-learning/lab-1", 420],
	["查询参数", "ctm-head-learning/lab-2", 460],
	["多头配合", "ctm-head-learning/lab-3", 440],
	["训练保存点", "ctm-head-learning/lab-4", 530],
	["切断注意力头", "ctm-head-learning/lab-5", 420],
] as const;
let index = $state(0);
let frame: HTMLIFrameElement;
let current = $derived(options[index]);
let src = $derived(`/embeds/${current[1]}.html`);
function measure() {
	frame?.contentWindow?.postMessage({ type: "article-embed:measure" }, "*");
}
onMount(() => {
	function resize(event: MessageEvent) {
		if (
			!frame ||
			!event.source ||
			event.source !== frame.contentWindow ||
			event.data?.type !== "article-embed:height" ||
			!Number.isFinite(event.data.height)
		)
			return;
		frame.height = String(
			Math.min(4800, Math.max(80, Math.ceil(event.data.height))),
		);
	}
	window.addEventListener("message", resize);
	measure();
	return () => window.removeEventListener("message", resize);
});
</script>
<div class="ctm lab">
 <div class="filter-bar">
  <label for="lab-ctm">选择实验</label>
  <select id="lab-ctm" bind:value={index}>
   {#each options as entry,i}<option value={i}>{entry[0]}</option>{/each}
  </select>
  <a class="text-link meta" data-no-swup href={src} target="_blank" rel="noopener noreferrer">独立窗口 ↗</a>
 </div>
 {#key src}<iframe bind:this={frame} {src} title={current[0]} sandbox="allow-scripts" width="100%" height={current[2]} onload={measure}></iframe>{/key}
</div>
<style>
.ctm .filter-bar{font-size:.93rem;gap:.7rem 1rem}
a{margin-left:auto}
iframe{display:block;border-radius:.85rem;background:#f7fafa;width:100%;margin-top:1.1rem}
</style>

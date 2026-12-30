<script lang="ts">
import { onDestroy } from "svelte";
import {
	type Algorithm,
	barrier,
	cols,
	explore,
	goal,
	rows,
	start,
} from "@/lib/labs/paths";

const algorithms = [
	["astar", "A*"],
	["dijkstra", "Dijkstra"],
] as const;
let chosen = $state<Algorithm>("astar");
let blocks = $state([...barrier]);
let walls = $derived(new Set(blocks));
let runs = $derived({
	astar: explore(walls, "astar"),
	dijkstra: explore(walls, "dijkstra"),
});
let route = $derived(runs[chosen]);
let end = $derived(route.steps.length);
let time = $state<number | null>(null);
let step = $derived(time ?? end);
let shown = $derived(route.steps.slice(0, step));
let visited = $derived(new Set(shown.map((s) => s.cell)));
let frontier = $derived(new Set(shown.flatMap((s) => s.opened)));
let path = $derived(new Set(step === end ? route.path : []));
let timer = $state<ReturnType<typeof setInterval> | null>(null);
let index = $state(start);
let grid: HTMLDivElement;
function stop() {
	if (timer !== null) clearInterval(timer);
	timer = null;
}
function skip(n: number | null) {
	stop();
	time = n === null ? null : Math.min(end, Math.max(n, 0));
}
function change(i: number) {
	if (i === start || i === goal) return;
	skip(null);
	index = i;
	blocks = walls.has(i) ? blocks.filter((n) => n !== i) : [...blocks, i];
}
function play() {
	if (timer !== null) {
		stop();
		return;
	}
	if (step >= end) time = 0;
	timer = setInterval(() => {
		time = Math.min(step + 1, end);
		if (time >= end) stop();
	}, 65);
}
function seek(e: KeyboardEvent) {
	const delta = (
		{ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols } as Record<
			string,
			number
		>
	)[e.key];
	if (!delta) return;
	e.preventDefault();
	const next = index + delta;
	if (
		next < 0 ||
		next >= rows * cols ||
		Math.abs((index % cols) - (next % cols)) > 1
	)
		return;
	index = next;
	grid.querySelectorAll("button")[index]?.focus();
}
onDestroy(stop);
</script>

<div class="lab paths">
 <div class="actions picker">
  {#each algorithms as [key,label]}
   <button class="soft-btn" aria-pressed={key===chosen} onclick={()=>{skip(null);chosen=key}}>{label}</button>
  {/each}
  <button class="action-link" onclick={()=>{skip(null);blocks=[]}}>清空障碍</button>
  <button class="action-link" onclick={()=>{skip(null);blocks=[...barrier]}}>复位</button>
 </div>
 <div class="board" style:--cols={cols} bind:this={grid}>
  {#each Array.from({length:cols*rows},(_,i)=>i) as i}
   {@const fixed=i===start||i===goal}
   <button class:endpoint={fixed} class:wall={walls.has(i)} class:open={frontier.has(i)} class:done={visited.has(i)}
    class:route={path.has(i)} class:current={step<end&&shown.at(-1)?.cell===i}
    aria-label={i===start?"起点":i===goal?"终点":`第 ${Math.floor(i/cols)+1} 行第 ${i%cols+1} 列${walls.has(i)?"，障碍":""}`}
    aria-disabled={fixed} tabindex={i===index?0:-1} onfocus={()=>index=i} onkeydown={seek} onclick={()=>change(i)}>
    {i===start?"起":i===goal?"终":""}
   </button>
  {/each}
 </div>
 <div class="legend meta">
  <span><i class="wall"></i>障碍</span><span><i class="done"></i>已展开</span>
  <span><i class="open"></i>待展开</span><span><i class="route"></i>路径</span>
  <span>点击格子增删障碍</span>
 </div>
 <div class="play">
  <button class="soft-btn" onclick={play}>{timer!==null?"暂停":step===end?"回放":"继续"}</button>
  <button class="action-link" onclick={()=>skip(step-1)} disabled={!step} aria-label="上一步">←</button>
  <input aria-label="搜索进度" type="range" min="0" max={end} value={step} oninput={e=>skip(+e.currentTarget.value)}/>
  <button class="action-link" onclick={()=>skip(step+1)} disabled={step===end} aria-label="下一步">→</button>
  <span>{step} / {end}</span>
 </div>
 <div class="comparison">
  {#each algorithms as [key,label]}
   <div class:selected={chosen===key}>
    <strong>{label}</strong>
    <span>{runs[key].path.length?`最短 ${runs[key].path.length-1} 步`:"无可行路径"}</span>
    <span class="meta">共展开 {runs[key].steps.length} 格</span>
   </div>
  {/each}
 </div>
</div>
<style>
.paths{font-size:.94rem}
.picker button:nth-child(3){margin-left:auto}
.picker .action-link{font-size:.9rem;padding:.25rem .4rem}
.board{display:grid;grid-template-columns:repeat(var(--cols),1fr);gap:clamp(.1rem,.24vw,.26rem);margin:1.15rem auto .9rem;max-width:46rem}
.board button,.legend i{border-radius:clamp(2px,.4vw,5px);background:color-mix(in srgb,var(--muted-ink) 9%,transparent);aspect-ratio:1}
.board .wall,.legend .wall{background:var(--muted-ink)}
.board .open,.legend .open{background:color-mix(in srgb,#6e8fcc 27%,var(--card-bg))}
.board .done,.legend .done{background:color-mix(in srgb,var(--primary) 26%,var(--card-bg))}
.board .route,.legend .route{background:color-mix(in srgb,var(--action) 76%,var(--card-bg))}
.board .current,.board .endpoint{background:var(--action);color:var(--card-bg);font-weight:650;font-size:clamp(.68rem,1.55vw,.98rem);cursor:default}
.board button:hover,.board button:focus-visible{outline:2px solid var(--action);outline-offset:0}
.legend,.legend span,.play,.comparison,.comparison div{display:flex;gap:.6rem 1.2rem;flex-wrap:wrap;align-items:center}
.legend span{gap:.4rem}
.legend i{display:inline-block;width:.9rem}
.play{margin:1.1rem 0;flex-wrap:nowrap;gap:.8rem;font-variant-numeric:tabular-nums}
.play .action-link{padding:.3rem;font-size:1.2rem}
input{flex:1;accent-color:var(--action);min-width:0}
.play span{font-size:.85rem}
.comparison{gap:.7rem}
.comparison div{padding:.8rem;flex:1;justify-content:space-around;font-size:.9rem}
.selected{background:var(--faint);color:var(--action);border-radius:.8rem}
@media(max-width:580px){.comparison div{display:grid;gap:.2rem}.picker{gap:.3rem}.picker .action-link{padding:.15rem}.picker .soft-btn{padding:.42rem .58rem}.play{gap:.35rem}.legend{font-size:.8rem;gap:.38rem .75rem}}
</style>

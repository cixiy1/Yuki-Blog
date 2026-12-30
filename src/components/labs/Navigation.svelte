<script lang="ts">
import { onDestroy } from "svelte";
import { type Coordinate, observe, timingPresets } from "@/lib/labs/navigation";

let vision = $state(1.01);
let decision = $state(1.07);
let speed = $state(1);
let time = $state(3.6);
let obstacle = $state(true);
let tick = $state(0);
let view = $derived(observe(time, vision, decision, speed, obstacle));
const point = ([x, z]: Coordinate) => [250 + x * 52, 338 - z * 52];
let actual = $derived(point(view.current));
let past = $derived(point(view.captured));
function pause() {
	cancelAnimationFrame(tick);
	tick = 0;
}
function toggle() {
	if (tick) {
		pause();
		return;
	}
	if (time >= 12) time = 0;
	const start = performance.now() - time * 1000;
	const run = (now: number) => {
		time = Math.min(12, Math.max(0, (now - start) / 1000));
		tick = time >= 12 ? 0 : requestAnimationFrame(run);
	};
	tick = requestAnimationFrame(run);
}
onDestroy(() => {
	if (tick) pause();
});
</script>

<div class="lab navigation">
 <div class="actions">
  {#each timingPresets as [title,a,b]}
   <button class="soft-btn" aria-pressed={vision===a&&decision===b} onclick={()=>{vision=a;decision=b}}>{title}</button>
  {/each}
  <label class="obstacle"><input type="checkbox" bind:checked={obstacle}/> 加入障碍</label>
 </div>
 <div class="stage">
  <div>
   <svg viewBox="0 0 500 390" role="img" aria-label="机器人前方的扇形视野、横移目标与通往旧观测位置的模拟路线">
    <defs>
     <pattern id="nav-grid" x="42" y="26" width="52" height="52" patternUnits="userSpaceOnUse"><path d="M52 0H0V52" stroke="currentColor" opacity=".14" fill="none"/></pattern>
    </defs>
    <rect x="0" width="500" height="390" fill="url(#nav-grid)"/>
    <path d="M250 338L72 84A310 310 0 0 1 428 84Z" fill="var(--primary)" opacity=".08"/>
    <path d="M72 84L250 338 428 84M161 211A155 155 0 0 1 339 211M116 148A232 232 0 0 1 384 148" stroke="var(--action)" opacity=".5" fill="none" stroke-dasharray="4 6"/>
    <path d="M98 78H402" stroke="var(--muted-ink)" stroke-dasharray="3 6"/>
    <g font-size="15" fill="currentColor"><text x="18" y="80">5 m</text><text x="18" y="290">1 m</text></g>
    {#if obstacle}
     <rect x="216" y="182" width="68" height="52" rx="7" fill="var(--muted-ink)"/>
     <text x="250" y="214" fill="var(--card-bg)" font-size="16" text-anchor="middle">障碍</text>
    {/if}
    <line x1="250" y1="338" x2={actual[0]} y2={actual[1]} stroke="var(--primary)" stroke-dasharray="3 5" stroke-width="1.8"/>
    <polyline points={view.path.map(p=>point(p).join(",")).join(" ")} fill="none" stroke="var(--action)" stroke-width="3.8" stroke-linejoin="round"/>
    <path d={"M"+past.join(" ")+"L"+actual.join(" ")} stroke="#b96460" stroke-width="2.5"/>
    <circle cx={past[0]} cy="78" r="10" stroke="var(--action)" stroke-width="3" fill="var(--card-bg)"/>
    <circle cx={actual[0]} cy="78" r="7.5" fill="#ba5b59"/>
    <g transform="translate(250,338)" fill="var(--ink)">
     <rect x="-11" y="-19" width="22" height="38" rx="6"/>
     {#each [-1,1] as side}
      <rect x={side*15-3} y="-15" width="6" height="12" rx="3"/>
      <rect x={side*15-3} y="4" width="6" height="12" rx="3"/>
     {/each}
     <path d="M-5 -9L0 -14 5 -9" stroke="var(--card-bg)" stroke-width="2" fill="none"/>
    </g>
    <text x="250" y="379" text-anchor="middle" font-size="15" fill="currentColor">Go2</text>
   </svg>
   <div class="legend meta"><span>○ 拍摄时位置</span><span>● 当前位置</span><span>━ 规划路线</span></div>
  </div>
  <div class="controls">
   <div class="metrics" aria-label="模拟结果">
    <div><p class="meta">观测时龄</p><strong>{view.age.toFixed(2)} s</strong></div>
    <div><p class="meta">位置偏差</p><strong>{view.error.toFixed(2)} m</strong></div>
    <div><p class="meta">方位角偏差</p><strong>{view.bearing.toFixed(1)}°</strong></div>
   </div>
   <label>视觉描述 <output>{vision.toFixed(2)} s</output>
    <input type="range" min="0" max="2.2" step=".01" aria-label="视觉描述耗时" bind:value={vision}/>
   </label>
   <label>决策 <output>{decision.toFixed(2)} s</output>
    <input type="range" min="0" max="2.2" step=".01" aria-label="决策耗时" bind:value={decision}/>
   </label>
   <label>目标最大横移速度 <output>{speed.toFixed(1)} m/s</output>
    <input type="range" min="0" max="2" step=".1" aria-label="目标最大横移速度" bind:value={speed}/>
   </label>
   <p class="meta">机器人位置固定，目标在前方 5 米处往复横移。青色路线根据拍摄时的位置计算。</p>
  </div>
 </div>
 <div class="play">
  <button class="soft-btn" onclick={toggle}>{tick?"暂停":"播放"}</button>
  <input type="range" min="0" max="12" step=".01" aria-label="模拟时刻" value={time} oninput={e=>{pause();time=+e.currentTarget.value}}/>
  <span>{time.toFixed(1)} / 12 s</span>
 </div>
 <p class="meta">视觉描述共 58 条样本，带命令的决策共 35 条。两组预设分别取各阶段的中位数和 P95，模拟值按串行处理相加。</p>
</div>
<style>
.navigation{font-size:.94rem;font-variant-numeric:tabular-nums}
.obstacle{margin-left:auto;white-space:nowrap}
.stage{display:grid;grid-template-columns:1.22fr 1fr;gap:2rem;margin-top:1.1rem;align-items:center}
svg{display:block;background:var(--faint);width:100%;border-radius:1rem}
.legend,.metrics,.play{display:flex;align-items:center;justify-content:space-between;gap:.65rem}
.legend{justify-content:center;margin-top:.65rem;flex-wrap:wrap;color:var(--action)}
.legend span:nth-child(2){color:#b35855}
.controls{display:grid;gap:1.1rem}
.metrics{border-bottom:1px solid var(--line-divider);padding:0 0 1.1rem}
.metrics strong{color:var(--ink);font-size:clamp(1.07rem,1.8vw,1.31rem)}
output{float:right;color:var(--muted-ink)}
input{accent-color:var(--action);cursor:pointer}
input[type=range]{display:block;min-width:0;width:100%;margin-top:.55rem}
.play{margin:1.35rem 0 .8rem;gap:1rem}
.play span,.play button{white-space:nowrap}
.play input{margin:0}
@media(max-width:760px){.stage{grid-template-columns:1fr;gap:.75rem}.controls{gap:.65rem}.obstacle{margin-left:0}.navigation .soft-btn{font-size:.85rem;padding:.42rem .59rem}.legend{font-size:.82rem}.metrics{padding-bottom:.7rem}}
</style>

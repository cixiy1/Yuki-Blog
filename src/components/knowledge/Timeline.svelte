<script lang="ts">
import { onMount, tick } from "svelte";
import { accountLifecycle } from "@/lib/account-lifecycle";
import {
	type ManualEntry,
	type MomentItem,
	manualKinds,
	sortTimeline,
	type TimelineKind,
	timelineLabels,
} from "@/lib/timeline";

type Group = { key: string; title: string; events: MomentItem[] };
let { events, groups }: { events: MomentItem[]; groups: Group[] } = $props();
let project = $state("");
let year = $state("");
let kind = $state("");
let uid = $state<number | null>(null);
let manual = $state<ManualEntry[]>([]);
let message = $state("");
let editing = $state<ManualEntry | null>(null);
let editor = $state<HTMLFormElement>();
let busy = $state(false);
let generation = 0;
const endpoint = "/api/me/timeline";
let group = $derived(groups.find((g) => g.key === project));
let all = $derived(
	group?.events ?? sortTimeline<MomentItem>([...events, ...manual]),
);
let kinds = $derived(
	(Object.keys(timelineLabels) as TimelineKind[]).filter((k) =>
		all.some((e) => e.kind === k),
	),
);
let years = $derived([...new Set(all.map((i) => i.date.slice(0, 4)))]);
let filtered = $derived(
	all.filter(
		(i) => (!kind || kind === i.kind) && (!year || i.date.startsWith(year)),
	),
);
let sections = $derived(
	years
		.map((y) => ({
			year: y,
			items: filtered.filter((i) => i.date.startsWith(y)),
		}))
		.filter((s) => s.items.length),
);
function own(item: MomentItem): item is ManualEntry {
	return "own" in item && !!item.own;
}
function reset() {
	generation++;
	uid = null;
	manual = [];
	editing = null;
	message = "";
	busy = false;
}
async function refresh() {
	const token = ++generation;
	try {
		const response = await fetch(endpoint, { cache: "no-store" });
		if (!response.ok) throw new Error();
		const payload = await response.json();
		if (token !== generation) return;
		if (uid !== payload.uid) editing = null;
		uid = payload.uid;
		manual = payload.entries;
		message = "";
	} catch {
		if (token !== generation) return;
		reset();
		message = "暂时无法读取手动记录。仍可查看公开文章与项目。";
	}
}
async function edit(item?: ManualEntry) {
	editing = item
		? { ...item }
		: {
				id: 0,
				version: 0,
				kind: "life",
				own: true,
				date: new Date().toLocaleDateString("sv-SE"),
				title: "",
				note: "",
				href: "",
				visible: false,
			};
	message = "";
	await tick();
	editor?.querySelector("input")?.focus();
	editor?.scrollIntoView({ block: "center" });
}
async function save(remove = false) {
	if (!editing || busy || !uid) return;
	if (remove && !confirm("删除这条记录？此操作无法撤销。")) return;
	if (
		!remove &&
		editing.visible &&
		!confirm("这条记录将在站点时间轴公开，所有访客都能看到。确定公开吗？")
	)
		return;
	const owner = uid;
	busy = true;
	try {
		const response = await fetch(endpoint, {
			method: remove ? "DELETE" : "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...editing, uid }),
		});
		if (owner !== uid) return;
		if (response.status === 401 || response.status === 403) {
			reset();
			return;
		}
		if (response.status === 409) {
			await refresh();
			message = "记录已有变动。请从时间轴重新打开并核对后再保存。";
			return;
		}
		if (!response.ok) {
			message = "保存失败。请检查日期、标题和链接。";
			return;
		}
		editing = null;
		kind = year = "";
		await refresh();
	} catch {
		message = "网络暂不可用，请稍后重试。";
	} finally {
		busy = false;
	}
}
function choose() {
	year = kind = "";
	editing = null;
	const next = new URL(location.href);
	if (project) next.searchParams.set("project", project);
	else next.searchParams.delete("project");
	history.replaceState(history.state, "", next);
}
onMount(() => {
	const param = new URLSearchParams(location.search).get("project");
	project = groups.find((g) => g.key === param)?.key ?? "";
	return accountLifecycle(refresh, reset);
});
</script>

<div class="timeline">
 <div class="filter-bar">
  <select aria-label="项目" bind:value={project} onchange={choose}>
   <option value="">个人成长</option>
   {#each groups as g}<option value={g.key}>{g.title}</option>{/each}
  </select>
  <select aria-label="年份" bind:value={year}>
   <option value="">所有年份</option>
   {#each years as y}<option>{y}</option>{/each}
  </select>
  <select aria-label="类型" bind:value={kind}>
   <option value="">所有类型</option>
   {#each kinds as k}<option value={k}>{timelineLabels[k]}</option>{/each}
  </select>
  {#if uid&&!group&&!editing}<button class="action-link" onclick={()=>edit()}>＋ 补充记录</button>{/if}
 </div>
 <p class="intro meta">
  {#if group}
   项目日期取自本站收录时间。{#if group.events.some(e=>e.kind==="log"||e.kind==="release")}版本与近期开发日志来自公开仓库，按发布或更新时间排列。{/if}
  {:else}
   {#if kind==="competition"}比赛资料包含通知和组队信息，参赛与获奖情况以原文为准。
   {:else if kind==="technology"}按技术标签在公开记录中首次出现的日期排列。
   {:else}选择项目可查看版本和开发日志。技术标签按首次出现的时间记录。{/if}
  {/if}
 </p>
 {#if editing&&uid&&!group}
  <form class="section-line" bind:this={editor} onsubmit={e=>{e.preventDefault();save()}}>
   <h3>{editing.id?"编辑记录":"补充记录"}</h3>
   <label>标题<input required maxlength="110" class="field" bind:value={editing.title}/></label>
   <div class="filter-bar">
    <input aria-label="日期" type="date" class="field" required bind:value={editing.date}/>
    <select aria-label="记录类型" bind:value={editing.kind}>{#each manualKinds as k}<option value={k}>{timelineLabels[k]}</option>{/each}</select>
   </div>
   <label>说明<textarea class="field" rows="2" maxlength="400" bind:value={editing.note}></textarea></label>
   <label>原始记录链接（选填）<input type="url" class="field" maxlength="500" pattern="https://.*" placeholder="https://" bind:value={editing.href}/></label>
   <label><input type="checkbox" bind:checked={editing.visible}/> 在时间轴公开，未勾选时仅自己可见</label>
   <div class="actions">
    <button type="submit" class="soft-btn" disabled={busy}>保存</button>
    <button type="button" disabled={busy} onclick={()=>editing=null}>取消</button>
    {#if editing.id}<button class="remove" disabled={busy} type="button" onclick={()=>save(true)}>删除</button>{/if}
   </div>
  </form>
 {/if}
 {#if message}<p class="meta" role="status">{message}</p>{/if}
 {#each sections as s}
  <section class="section-line">
   <header><h3>{s.year}</h3><span class="meta">{s.items.length} 条记录</span></header>
   <ol>
    {#each s.items as event}
     <li>
      <time datetime={event.date}>{event.date.slice(5)}</time>
      <span class="type">{timelineLabels[event.kind]}</span>
      <div class="event">
       {#if event.href}<a href={event.href} rel="noopener noreferrer">{event.title}{event.href.startsWith("https:")?" ↗":""}</a>
       {:else}{event.title}{/if}
       {#if event.note}<p class="meta">{event.note}</p>{/if}
       {#if own(event)}
       <div class="actions meta">
        <span>{event.visible?"已公开":"仅自己可见"}</span>
        <button class="action-link" onclick={()=>edit(event)}>编辑</button>
       </div>
       {/if}
      </div>
     </li>
    {/each}
   </ol>
  </section>
 {:else}<p class="section-line">这个时间段没有符合条件的记录。</p>{/each}
</div>

<style>
.timeline{font-variant-numeric:tabular-nums}
.filter-bar select:first-child{flex:1;min-width:8.2rem}
.intro{margin:1rem 0 1.45rem}
header{display:flex;gap:.85rem;align-items:baseline;margin-bottom:1rem}
header h3{letter-spacing:.02em}
li{display:grid;grid-template-columns:4.2rem 4.6rem minmax(0,1fr);gap:.25rem .8rem;align-items:baseline;position:relative;padding:.73rem 0 .73rem 1.45rem;}
li::before,li::after{content:"";position:absolute;left:.3rem;top:1.57rem;background:var(--line-divider)}
li:not(:last-child):before{width:1px;height:100%}
li::after{width:.46rem;height:.46rem;border-radius:50%;transform:translate(-40%,-50%);box-shadow:0 0 0 .25rem var(--card-bg);background:color-mix(in srgb,var(--primary) 50%,var(--card-bg))}
li:hover::after,li:first-child::after{background:var(--primary)}
time,.type{font-size:.86rem;color:var(--muted-ink)}
.type{color:var(--action)}
.event{line-height:1.65;color:var(--ink)}
.event .meta{margin-top:.3rem}
form{display:grid;gap:.85rem;font-size:.93rem}
.field{display:block;margin-top:.2rem;width:100%}
.remove{margin-left:auto;color:var(--muted-ink)}
@media(max-width:640px){
 .filter-bar select:first-child{flex-basis:100%}
 .filter-bar select{flex:1}
 li{grid-template-columns:3.4rem 1fr}
 .event{grid-column:1/-1}
}
</style>

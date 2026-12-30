<script lang="ts">
import { onMount } from "svelte";
import { accountLifecycle } from "@/lib/account-lifecycle";
import {
	type AnnualPreview,
	allSections,
	type ReportSection,
	restrictReport,
	sectionNames,
} from "@/lib/annual-report";
import AnnualSummary from "./AnnualSummary.svelte";

const endpoint = "/api/year";
let data = $state.raw<AnnualPreview | null>(null);
let selected = $state<ReportSection[]>([]);
let checking = $state(false);
let link = $state("");
let field: HTMLInputElement;
let status = $state("");
let busy = $state(false);
let guest = $state(false);
let error = $state("");
let confirming = $state(false);
let ticket = 0;
function reset() {
	ticket++;
	data = null;
	selected = [];
	checking = false;
	confirming = false;
	busy = false;
	link = "";
	status = "";
	guest = true;
	error = "";
}
async function load(year = data?.report.year) {
	if (busy) return;
	const t = ++ticket;
	try {
		const r = await fetch(endpoint + (year ? `?year=${year}` : ""), {
			cache: "no-store",
		});
		if (t !== ticket) return;
		if (r.status === 401 || r.status === 403) {
			reset();
			return;
		}
		if (!r.ok) throw new Error();
		const next: AnnualPreview = await r.json();
		if (t !== ticket) return;
		const changed =
			next.uid !== data?.uid || data?.report.year !== next.report.year;
		if (changed || next.active?.version !== data?.active?.version) {
			selected = [];
			link = "";
			checking = false;
			confirming = false;
			status = "";
		} else if (checking && data?.fingerprint !== next.fingerprint) {
			checking = false;
			status = "报告内容有变化，请重新预览。";
		}
		guest = false;
		data = next;
		error = "";
	} catch {
		if (t === ticket) {
			reset();
			guest = false;
			error = "暂时无法读取年度报告。";
		}
	}
}
async function update(method: "PUT" | "DELETE") {
	if (!data || busy || (method === "PUT" && (!checking || !selected.length)))
		return;
	const current = data;
	const year = current.report.year;
	const t = ++ticket;
	busy = true;
	status = "";
	error = "";
	try {
		const r = await fetch(endpoint, {
			method,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				uid: current.uid,
				year,
				version: current.active?.version,
				previous: current.active?.version ?? "",
				fingerprint: current.fingerprint,
				sections: selected,
			}),
		});
		if (t !== ticket) return;
		if (r.status === 401 || r.status === 403) {
			reset();
			return;
		}
		if (r.status === 409) {
			busy = false;
			checking = false;
			confirming = false;
			await load(year);
			if (data?.uid === current.uid)
				status = "报告或分享状态有变化，请重新确认。";
			return;
		}
		if (!r.ok) throw new Error();
		const result = await r.json();
		if (t !== ticket) return;
		if (method === "PUT") {
			link = `${location.origin}/me/report/#${result.token}`;
			data = {
				...current,
				active: {
					sections: result.sections,
					version: result.version,
					created: new Date().toISOString(),
				},
			};
			status = "已生成分享链接。请在离开页面前复制，重新生成会使旧链接失效。";
		} else {
			link = "";
			status = "已撤销分享，原链接已失效。";
			data = { ...current, active: null };
		}
		selected = [];
		checking = false;
		confirming = false;
	} catch {
		if (t === ticket) error = "无法确认操作结果，请刷新后核对分享状态。";
	} finally {
		if (t === ticket) busy = false;
	}
}
async function copy() {
	try {
		await navigator.clipboard.writeText(link);
		status = "已复制分享链接。";
	} catch {
		field?.select();
		status = "已选中链接，请手动复制。";
	}
}
onMount(() => accountLifecycle(() => void load(), reset));
</script>
<div class="reports">
 {#if error}<p role="alert">{error} <button class="text-link" onclick={()=>load()}>刷新</button></p>{/if}
 {#if guest}
  <p class="intro">年度报告默认只有你能看。登录后可先预览，再选择要分享的栏目。</p>
  <a data-no-swup href="/login/?next=%2Fme%2Fyear%2F" class="text-link">登录查看报告 ↗</a>
 {:else if data}
  <div class="filter-bar">
   <label>年份
    <select aria-label="年份" disabled={busy} value={data.report.year} onchange={e=>load(Number(e.currentTarget.value))}>
     {#each data.available as year}<option value={year}>{year}</option>{/each}
    </select>
   </label>
   <span class="meta">{checking?"分享预览 · 访客只能看到下方内容":"个人预览 · 当前页面仅你可见"}</span>
  </div>
  {#if data.active&&!checking}
   <div class="active">
    <p class="meta">已分享　{data.active.sections.map(k=>sectionNames[k]).join("、")}</p>
    {#if confirming}
     <button class="text-link" disabled={busy} onclick={()=>update("DELETE")}>确认撤销</button>
     <button class="text-link" disabled={busy} onclick={()=>confirming=false}>取消</button>
    {:else}
     <button class="text-link" onclick={()=>confirming=true}>撤销分享</button>
    {/if}
   </div>
   {#if link}
    <div class="filter-bar share-url">
     <input type="text" aria-label="分享链接" readonly bind:this={field} value={link}/>
     <button class="soft-btn" onclick={copy}>复制链接</button>
     <a class="text-link" data-no-swup rel="noopener noreferrer" target="_blank" href={link}>查看公开页 ↗</a>
    </div>
   {/if}
  {/if}
  <div class="sharing">
   {#if checking}
    <p class="meta">任何持有链接的人都能查看所选内容。新文章和之后的阅读记录不会自动加入。{data.active?"新链接将替换旧链接。":""}</p>
    <div class="actions">
     <button class="soft-btn" disabled={busy} onclick={()=>checking=false}>返回选择</button>
     <button class="soft-btn action" disabled={busy} onclick={()=>update("PUT")}>{data.active?"确认替换链接":"确认生成链接"}</button>
    </div>
   {:else}
    <p class="meta">选择要分享的栏目。私密文章、加密文章和私人笔记始终排除，阅读统计不含篇名。</p>
    <div class="actions">
     {#each allSections as part}
      <label><input type="checkbox" value={part} bind:group={selected}/>{sectionNames[part]}</label>
     {/each}
     <button class="soft-btn" disabled={!selected.length||busy} onclick={()=>{checking=true;confirming=false;status=""}}>预览分享内容</button>
    </div>
   {/if}
   {#if status}<p role="status" class="meta">{status}</p>{/if}
  </div>
  <AnnualSummary report={checking?restrictReport(data.report,selected):data.report}/>
 {:else if !error}<p class="meta">正在整理年度记录…</p>{/if}
</div>
<style>
.filter-bar,.actions,.active{display:flex;align-items:center;gap:.72rem 1.2rem;flex-wrap:wrap}
.reports .filter-bar select{width:auto;min-width:6.5rem}
.filter-bar label,.actions label{display:inline-flex;align-items:center;gap:.55rem;font-size:.94rem}
input[type=checkbox]{accent-color:var(--action);width:1rem;height:1rem}
.actions label{cursor:pointer;min-height:2rem}
.actions,.active,.share-url,[role=status]{margin-top:.9rem}
.active,.share-url{font-size:.9rem}
.sharing{margin:1rem 0 1.6rem}
.action,.sharing .soft-btn:not(:disabled){color:var(--action);background:var(--btn-regular-bg);font-weight:600}
.actions .soft-btn:last-child{margin-left:auto}
[role=status]{color:var(--action)}
@media(max-width:540px){.actions{gap:.45rem .82rem}.actions label{font-size:.88rem}.actions .soft-btn:last-child{margin-left:0}.filter-bar{gap:.65rem}}
</style>

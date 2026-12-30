<script lang="ts">
import { onMount, tick } from "svelte";
import { researchTopics } from "@/config/researchConfig";
import {
	type Corpus,
	type DocumentRecord,
	type Evidence,
	passageUrl,
	type Result,
} from "@/lib/discovery";
import { type Answer, StudyIndex } from "@/lib/retrieval";

let { supplements }: { supplements: DocumentRecord[] } = $props();
const prompts = [
	"Yuki 对 CTM 持续认知有什么看法？做过哪些相关实验？",
	"机器狗的视觉决策耗时是多少？",
	"改变训练批次顺序有什么影响？",
];
const titles: Record<Evidence["kind"], string> = {
	proposal: "作者观点与设想",
	observation: "实验观察",
	method: "研究方法与计划",
	limit: "结论边界",
	excerpt: "相关原文",
};
let query = $state("");
let asked = $state(false);
let tag = $state("");
let topic = $state("");
let from = $state("");
let to = $state("");
let filters = $state(false);
let pending = $state(false);
let error = $state("");
let active = $state(false);
let answer = $state.raw<Answer | null>(null);
let results = $state.raw<Result[]>([]);
let limit = $state(8);
let tags = $state.raw<string[]>([]);
let submitted = $state("");
let input: HTMLInputElement;
let articleIndex: StudyIndex | null = null;
let otherIndex: StudyIndex;
let etag = "";
let revision = 0;
let timer: ReturnType<typeof setTimeout>;
let fetcher: AbortController | undefined;

function forget() {
	revision++;
	clearTimeout(timer);
	fetcher?.abort();
	articleIndex = null;
	etag = "";
	tags = [];
	answer = null;
	results = [];
	pending = false;
}
async function load(show = false) {
	const attempt = ++revision;
	fetcher?.abort();
	fetcher = new AbortController();
	const headers: HeadersInit =
		etag && articleIndex ? { "If-None-Match": etag } : {};
	if (show) {
		pending = true;
		error = "";
		results = [];
		answer = null;
	}
	try {
		const res = await fetch("/api/passages.json", {
			cache: "no-store",
			headers,
			signal: fetcher.signal,
		});
		if (attempt !== revision) return;
		if (res.status !== 304) {
			if (!res.ok) throw new Error();
			const { documents }: Corpus = await res.json();
			if (attempt !== revision) return;
			etag = res.headers.get("ETag") ?? "";
			articleIndex = new StudyIndex(documents);
			tags = [
				...new Set([...documents, ...supplements].flatMap((d) => d.tags)),
			].sort((a, b) => a.localeCompare(b, "zh-CN"));
		}
		if (!articleIndex) throw new Error();
		error = "";
		if (active && (show || res.status !== 304)) compute();
	} catch {
		if (attempt !== revision) return;
		forget();
		error = "暂时读不到最新公开索引，已清除旧结果。";
	} finally {
		if (attempt === revision) pending = false;
	}
}
function compute() {
	if (!articleIndex) return;
	const scope = { tag, topic, from, to };
	if (from && to && from > to) {
		error = "起始日应早于或等于截止日。";
		answer = null;
		results = [];
		return;
	}
	submitted = query.trim();
	limit = 8;
	if (asked) {
		answer = articleIndex.answer(submitted, scope);
		results = [];
	} else {
		answer = null;
		const extra = otherIndex.search(submitted, scope);
		results = [...articleIndex.search(submitted, scope), ...extra].sort(
			(a, b) =>
				b.score - a.score ||
				b.document.published.localeCompare(a.document.published),
		);
	}
}
function run() {
	clearTimeout(timer);
	active = !!query.trim() || (!asked && !!(tag || topic || from || to));
	if (!active) {
		answer = null;
		error = "";
		results = [];
		return;
	}
	load(true);
}
function type() {
	clearTimeout(timer);
	revision++;
	fetcher?.abort();
	pending = false;
	answer = null;
	results = [];
	active = false;
	error = "";
	if (!asked) timer = setTimeout(run, 320);
}
function mode(ask: boolean) {
	asked = ask;
	run();
	input.focus({ preventScroll: true });
}
function prompt(text: string) {
	query = text;
	asked = true;
	run();
}
function reset() {
	from = to = topic = tag = "";
	run();
}
onMount(() => {
	const params = new URLSearchParams(location.search);
	query = (params.get("q") || "").slice(0, 200);
	asked = params.get("mode") === "ask";
	otherIndex = new StudyIndex(supplements);
	active = !!query.trim();
	load(active);
	const visible = () => {
		if (document.hidden) forget();
		else load(active);
	};
	const hide = () => forget();
	const restore = (e: PageTransitionEvent) => {
		if (e.persisted) load(active);
	};
	document.addEventListener("visibilitychange", visible);
	window.addEventListener("pagehide", hide);
	window.addEventListener("pageshow", restore);
	const check = setInterval(() => {
		if (!document.hidden && active && !pending) load();
	}, 60000);
	return () => {
		clearInterval(check);
		document.removeEventListener("visibilitychange", visible);
		window.removeEventListener("pagehide", hide);
		window.removeEventListener("pageshow", restore);
		forget();
	};
});
</script>

<div class="discovery">
 <div class="actions modes">
  <button class="soft-btn" aria-pressed={!asked} onclick={()=>mode(false)}>站内搜索</button>
  <button class="soft-btn" aria-pressed={asked} onclick={()=>mode(true)}>博客问答</button>
  <button class="action-link" aria-expanded={filters} onclick={()=>{filters=!filters;if(filters&&!articleIndex)load()}}>筛选{tag||topic||from||to?" · 已启用":""} {filters?"−":"＋"}</button>
 </div>
 <form onsubmit={e=>{e.preventDefault();run()}}>
  <div class="query">
   <input class="field" bind:this={input} aria-label={asked?"向博客提问":"站内搜索"} bind:value={query} type="search" maxlength="200" autocomplete="off"
    oninput={type} placeholder={asked?"输入想核对的问题":"搜索文章、项目或实验"}/>
   <button class="soft-btn" type="submit" disabled={asked&&!query.trim()}>{asked?"提问":"搜索"}</button>
  </div>
  {#if filters}
   <div class="filter-bar">
    <select bind:value={topic} aria-label="研究方向" onchange={()=>tick().then(run)}>
     <option value="">全部研究方向</option>
     {#each researchTopics as t}<option value={t.slug}>{t.label}</option>{/each}
    </select>
    <select bind:value={tag} aria-label="标签" onchange={()=>tick().then(run)}>
     <option value="">全部标签</option>
     {#each tags as t}<option value={t}>{t}</option>{/each}
    </select>
    <label>从 <input type="date" lang="zh-CN" class="field" aria-label="起始日" bind:value={from} onchange={()=>tick().then(run)}/></label>
    <label>至 <input type="date" lang="zh-CN" class="field" aria-label="截止日" bind:value={to} onchange={()=>tick().then(run)}/></label>
    <button type="button" class="action-link" onclick={reset}>清空筛选</button>
   </div>
  {/if}
 </form>
 <p class="meta detail">{asked?"从公开文章中提取原文并标明出处。问题在浏览器内处理。":"结合关键词、近义概念与站内词语共现查找相关段落。"}</p>
 {#if error}
  <div class="section-line" role="alert">{error} <button class="text-link" onclick={()=>load(true)}>重试</button></div>
 {:else if pending}
  <p class="section-line meta" role="status">正在核对公开索引…</p>
 {:else if !active}
  <section class="prompts section-line">
   <h3>从一个问题开始</h3>
   {#each prompts as text}<button class="action-link" onclick={()=>prompt(text)}>{text}</button>{/each}
  </section>
 {:else if asked&&answer}
  <div class="answer" aria-live="polite">
   {#each Object.entries(titles) as [status,label]}
    {@const entries=answer.lines.filter(line=>line.kind===status)}
    {#if entries.length}
     <section class="section-line" data-kind={status}>
      <h3>{label}</h3>
      {#each entries as line}
       <article>
        <h4>{line.subject}</h4>
        <blockquote>{line.quote}</blockquote>
        <a data-no-swup class="text-link meta" href={passageUrl(line.document,line.passage)}>{line.document.title} ↗</a>
       </article>
      {/each}
     </section>
    {/if}
   {/each}
   {#if answer.gap}<p class="gap note" role="status">{answer.gap}</p>{/if}
   <button class="action-link" onclick={()=>mode(false)}>查看相关搜索结果 →</button>
  </div>
 {:else if !asked}
  <div class="hits">
   <p class="meta" role="status">{results.length} 条结果</p>
   {#each results.slice(0,limit) as hit}
    {@const doc=hit.document}
    <a class="section-line hit" href={passageUrl(doc,hit.passage)} data-no-swup={!doc.extraPath||undefined}>
     <div class="kicker">{[doc.published,doc.category,hit.passage.section].filter(Boolean).join(" · ")}</div>
     <h3>{doc.title}</h3>
     <p>{articleIndex?.snippet(hit,submitted)}</p>
    </a>
   {:else}
    <p class="section-line">没有匹配的公开内容。请尝试其他关键词或调整筛选条件。</p>
   {/each}
   {#if results.length>limit}<button class="soft-btn" onclick={()=>limit+=8}>显示更多</button>{/if}
  </div>
 {/if}
</div>
<style>
.discovery .actions{margin-bottom:1rem}
.modes .action-link{margin-left:auto;font-size:.9rem}
.query{display:flex;align-items:stretch;gap:.7rem}
.query .field{min-height:3.15rem;flex:1;font-size:1rem}
.query .soft-btn{padding-inline:1.35rem;background:var(--action);color:var(--card-bg);font-weight:600}
.discovery .filter-bar{margin-top:.9rem;font-size:.88rem}
.filter-bar select{flex:1;max-width:13rem}
.filter-bar label{display:flex;align-items:center;gap:.4rem;min-width:0}
.discovery .filter-bar input{font-size:.82rem;width:8.85rem;padding-inline:.47rem}
.detail{margin:.8rem 0 1.45rem}
.prompts button{display:block;text-align:left;font-size:.96rem;margin-top:1.1rem;line-height:1.7}
.hits>.meta{margin-bottom:.6rem}
.hit{display:block}
.hit h3{font-size:1.24rem;margin:.45rem 0}
.hit:hover h3{color:var(--action)}
.hit p{color:var(--prose);line-height:1.85}
.answer h3{font-size:1.28rem}
.answer article{margin-top:1.1rem}
.answer article+article{margin-top:1.65rem}
.answer blockquote{margin:.4rem 0;line-height:1.86}
.answer .text-link{font-size:.88rem}
.answer .section-line{padding-bottom:1.6rem}
@media(max-width:640px){
 .query .soft-btn{padding-inline:.95rem}
 .discovery .filter-bar input{width:100%;flex:1}
 .filter-bar label,.filter-bar select{flex:1 1 45%}
 .discovery .filter-bar .action-link{margin-top:.4rem}
}
</style>

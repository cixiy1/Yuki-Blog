<script lang="ts">
import { onMount } from "svelte";
import { accountLifecycle } from "@/lib/account-lifecycle";
import {
	displaySource,
	kinds,
	type Notification,
	type SubscriptionChoice,
	type SubscriptionPage,
	sourceId,
} from "@/lib/subscriptions";

const path = "/api/me/subscriptions";
const categories = ["author", "topic", "tag"] as const;
let data = $state.raw<SubscriptionPage | null>(null);
let guest = $state(false);
let busy = $state(false);
let error = $state("");
let status = $state("");
let kind = $state<keyof typeof kinds>("topic");
let query = $state("");
let tab = $state<"unread" | "all" | "mine">("all");
let count = $state(12);
let limit = $state(12);
let initial = true;
let ticket = 0;
let active = $derived(data?.choices.filter((c) => c.active) ?? []);
let choices = $derived(
	(data?.choices ?? [])
		.filter(
			(c) =>
				c.kind === kind &&
				displaySource(c).toLowerCase().includes(query.trim().toLowerCase()),
		)
		.toSorted(
			(a, b) =>
				b.count - a.count ||
				displaySource(a).localeCompare(displaySource(b), "zh-CN"),
		),
);
let unread = $derived(data?.matches.filter((m) => m.unread) ?? []);
let visible = $derived(tab === "unread" ? unread : (data?.matches ?? []));
function clear() {
	ticket++;
	busy = false;
	data = null;
	guest = true;
	initial = true;
	query = "";
	error = "";
	status = "";
	tab = "all";
	kind = "topic";
}
async function refresh(method = "GET", body?: object, notice = "") {
	if (busy) return;
	const t = ++ticket;
	busy = method !== "GET";
	try {
		const r = await fetch(path, {
			method,
			cache: "no-store",
			headers: body ? { "Content-Type": "application/json" } : {},
			body: body ? JSON.stringify({ uid: data?.uid, ...body }) : undefined,
		});
		if (t !== ticket) return;
		if ([401, 403].includes(r.status)) {
			clear();
			return;
		}
		if (!r.ok) throw new Error();
		const next: SubscriptionPage = await r.json();
		if (t !== ticket) return;
		if (!next?.uid || !Array.isArray(next.matches)) throw new Error();
		const changed = data && next.uid !== data.uid;
		if (changed) clear();
		data = next;
		guest = false;
		error = "";
		busy = false;
		status = changed ? "" : notice;
		if (initial) {
			tab = next.unread ? "unread" : "all";
			initial = false;
		}
	} catch {
		if (t === ticket) {
			data = null;
			error = "暂时无法获取订阅，请刷新重试。";
			status = "";
		}
	} finally {
		if (t === ticket) busy = false;
	}
}
function toggle(c: SubscriptionChoice) {
	const change = c.active ? "已退订" : "已订阅";
	void refresh(
		c.active ? "DELETE" : "PUT",
		{ kind: c.kind, label: c.label },
		`${change}「${displaySource(c)}」`,
	);
}
function read(items: Notification[]) {
	void refresh("PATCH", { slugs: items.map((i) => i.slug) }, "已标为已读");
}
function href(item: Notification) {
	return `/posts/${item.slug.split("/").map(encodeURIComponent).join("/")}/`;
}
function opened(item: Notification) {
	if (!item.unread || !data?.uid) return;
	void fetch(path, {
		method: "PATCH",
		keepalive: true,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ uid: data.uid, slugs: [item.slug] }),
	}).catch(() => undefined);
}
onMount(() => {
	const done = accountLifecycle(() => void refresh(), clear);
	const timer = setInterval(() => {
		if (!document.hidden && data?.uid) void refresh();
	}, 60000);
	return () => {
		clearInterval(timer);
		done();
	};
});
</script>

<section aria-label="订阅管理">
 {#if error}
  <p role="alert">{error} <button class="text-link" onclick={()=>refresh()}>刷新</button></p>
 {:else if guest}
  <p class="intro">登录后可按作者、专题或标签订阅公开文章。</p>
  <a href="/login/?next=%2Fme%2Fsubscriptions%2F" class="text-link" data-no-swup>登录查看订阅 ↗</a>
 {:else if data}
  <div class="filter-bar">
   {#each categories as key}
    <button class="soft-btn" aria-pressed={kind===key} onclick={()=>{kind=key;query="";count=12}}>{kinds[key]}</button>
   {/each}
   {#if kind==="tag"||choices.length>12||query}
    <input type="search" aria-label="筛选订阅项" placeholder={"查找"+kinds[kind]} bind:value={query} oninput={()=>count=12}/>
   {/if}
  </div>
  <div class="choices">
   {#each choices.slice(0,count) as choice (sourceId(choice))}
    <button disabled={busy} onclick={()=>toggle(choice)} aria-pressed={choice.active} aria-label={(choice.active?"退订":"订阅")+kinds[choice.kind]+" "+displaySource(choice)}>
     <span aria-hidden="true">{choice.active?"✓":"＋"}</span>{displaySource(choice)}<small>{choice.count}</small>
    </button>
   {:else}
    <span class="meta">暂无匹配的{kinds[kind]}。</span>
   {/each}
   {#if choices.length>count}<button class="text-link" onclick={()=>count+=24}>展开更多</button>{/if}
  </div>
  <p class="meta">订阅后只提醒新发布的公开文章。同一篇文章只列一次，点击已订阅项即可退订。</p>
  <span role="status" class="meta status">{status}</span>
  <div class="section-line">
   <div class="filter-bar">
    <button class="soft-btn" aria-pressed={tab==="unread"} onclick={()=>{tab="unread";limit=12}}>未读 {data.unread}</button>
    <button class="soft-btn" aria-pressed={tab==="all"} onclick={()=>{tab="all";limit=12}}>全部文章 {data.matches.length}</button>
    <button class="soft-btn" aria-pressed={tab==="mine"} onclick={()=>tab="mine"}>我的订阅 {active.length}</button>
    {#if data.unread&&tab!=="mine"}<button disabled={busy} class="text-link mark" onclick={()=>read(unread.slice(0,200))}>{unread.length>200?"标记前 200 篇已读":"全部标为已读"}</button>{/if}
   </div>
   {#if tab==="mine"}
    {#each active as choice (sourceId(choice))}
     <div class="entry"><strong>{kinds[choice.kind]} · {displaySource(choice)}</strong><span class="meta">{choice.count} 篇</span>
      <button type="button" class="text-link" disabled={busy} onclick={()=>toggle(choice)}>退订</button>
     </div>
    {:else}
     <p class="empty">还没有订阅。选择上方的作者、专题或标签即可开始。</p>
    {/each}
   {:else}
    {#each visible.slice(0,limit) as item (item.slug)}
     <article>
      <div class="actions meta"><time datetime={item.day}>{item.day}</time><span>{item.author}</span>
       {#if item.unread}<button class="text-link" disabled={busy} onclick={()=>read([item])}>标为已读</button>{/if}
      </div>
      <h3><a href={href(item)} onclick={()=>opened(item)} class:unread={item.unread}>{item.title}</a></h3>
      <p class="meta">{item.sources.map(s=>kinds[s.kind]+" · "+displaySource(s)).join("　/　")}</p>
     </article>
    {:else}
     <p class="empty">{tab==="unread"?"没有未读更新。":active.length?"订阅范围内暂无公开文章。":"选择一个感兴趣的专题，即可在这里回看已有文章。"}</p>
    {/each}
    {#if visible.length>limit}<button class="text-link" onclick={()=>limit+=12}>更多文章</button>{/if}
   {/if}
  </div>
 {:else}
  <p class="meta">正在读取订阅…</p>
 {/if}
</section>
<style>
.choices{display:flex;align-items:center;flex-wrap:wrap;gap:.6rem;margin:1.4rem 0 1rem}
.choices button{display:inline-flex;align-items:baseline;gap:.45rem;border-radius:.65rem;font-size:.94rem;border:1px solid var(--line-divider);padding:.52rem .82rem}
.choices span{font-weight:600;color:var(--action)}
.choices small{color:var(--muted-ink);font-variant-numeric:tabular-nums}
.choices button:hover,.choices button[aria-pressed=true]{background:var(--faint);color:var(--action);border-color:color-mix(in srgb,var(--primary) 35%,transparent)}
.status{display:block;min-height:1.9rem;color:var(--action)}
.section-line{margin-top:.2rem}
article,.entry{padding:1.5rem 0;border-bottom:1px solid var(--line-divider)}
article:last-of-type,.entry:last-of-type{border-bottom:0}
article h3{margin:.38rem 0;font-size:1.15rem}
.unread:before{content:"";display:inline-block;width:.43rem;height:.43rem;margin:0 .5rem .14em 0;background:var(--primary);border-radius:50%}
.actions button,.entry button{margin-left:auto}
.mark,.entry button{font-size:.88rem}
.mark{margin-left:auto}
.entry{display:flex;align-items:baseline;gap:.85rem;flex-wrap:wrap}
.entry strong{font-weight:600}
@media(max-width:550px){.filter-bar .soft-btn{padding:.46rem .62rem}.choices{gap:.45rem}.mark{margin:0}.choices button{font-size:.91rem}.entry{gap:.6rem}}
</style>

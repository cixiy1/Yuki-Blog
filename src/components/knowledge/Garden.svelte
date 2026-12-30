<script lang="ts">
import { onMount } from "svelte";
import {
	type EdgeType,
	type Graph,
	type Maturity,
	matches,
	neighbors,
	relationship,
	stages,
} from "@/lib/garden";
import { positions } from "@/lib/garden-layout";

let { graph }: { graph: Graph } = $props();
let q = $state("");
let tag = $state("");
let stage = $state("");
let mode = $state<"list" | "map">("list");
let edgeType = $state<EdgeType>("all");
let focus = $state("");
let active = $state("");
let width = $state(740);
let tags = $derived(
	[...new Set(graph.nodes.flatMap((n) => n.tags))].sort((a, b) =>
		a.localeCompare(b, "zh-CN"),
	),
);
let filtered = $derived(
	graph.nodes.filter(
		(n) =>
			(!tag || n.tags.includes(tag)) &&
			(!stage || (n.stage ?? "unset") === stage) &&
			[n.title, n.summary, ...n.tags]
				.join(" ")
				.toLowerCase()
				.includes(q.trim().toLowerCase()),
	),
);
let visible = $derived(new Set(filtered.map((n) => n.slug)));
let all = $derived({
	nodes: filtered,
	edges: graph.edges.filter(
		(e) => visible.has(e.a) && visible.has(e.b) && matches(e, edgeType),
	),
});
let byId = $derived(new Map(graph.nodes.map((n) => [n.slug, n])));
let selected = $derived(
	visible.has(active) ? active : (filtered[0]?.slug ?? ""),
);
let center = $derived(visible.has(focus) ? focus : "");
let links = $derived(neighbors(all, selected));
let counts = $derived.by(() => {
	const map = new Map<string, number>();
	for (const edge of graph.edges)
		for (const id of [edge.a, edge.b]) map.set(id, (map.get(id) ?? 0) + 1);
	return map;
});
const limit = 85;
let shown = $derived.by(() => {
	const nodes = center
		? filtered
				.filter((n) => n.slug === center)
				.concat(
					neighbors(all, center)
						.slice(0, width < 500 ? 6 : 9)
						.map((r) => r.node),
				)
		: filtered.slice(0, limit);
	const ids = new Set(nodes.map((n) => n.slug));
	return {
		nodes,
		edges: all.edges.filter((e) => ids.has(e.a) && ids.has(e.b)),
	};
});
let height = $derived(width < 500 ? 355 : 410);
let coords = $derived(positions(shown, center, width, height));
let points = $derived(new Map(coords.map((p) => [p.id, p])));
let fallback = $derived(byId.get(selected));
let range = $derived.by(() => {
	const out = new Map<string, string>();
	const used: { x: number; y: number; w: number }[] = [];
	for (const p of [...coords].sort(
		(a, b) =>
			Number(b.id === selected) - Number(a.id === selected) ||
			b.count - a.count,
	)) {
		if (
			!center &&
			p.id !== selected &&
			(!p.count || used.length >= (width < 500 ? 5 : 10))
		)
			continue;
		const item = byId.get(p.id);
		if (!item) continue;
		const name = item.title.replace(
			/^(?:基于|持续思维机器的|持续思维机器|Go2 |一个)/,
			"",
		);
		const short =
			name.length > (width < 500 ? 5 : 8)
				? `${name.slice(0, width < 500 ? 5 : 8)}…`
				: name;
		const w = short.length * 6;
		const x = Math.max(w + 3, Math.min(width - w - 3, p.x));
		const y = p.y + 23;
		if (
			!used.some(
				(box) =>
					Math.abs(x - box.x) < w + box.w + 3 && Math.abs(y - box.y) < 19,
			) &&
			!coords.some(
				(j) =>
					j.id !== p.id && Math.abs(j.x - x) < w + 10 && Math.abs(j.y - y) < 16,
			)
		) {
			out.set(p.id, short);
			used.push({ x, y, w });
		}
	}
	return out;
});
const statuses = Object.entries(stages) as [
	Maturity,
	{ name: string; meaning: string },
][];
function reset() {
	tag = "";
	stage = "";
	q = "";
	edgeType = "all";
	focus = "";
	active = "";
}
function centerOn(id: string) {
	focus = id;
	active = id;
	mode = "map";
}
function share() {
	const path = new URL(location.href);
	path.search = "";
	path.hash = "";
	if (center) path.searchParams.set("focus", center);
	else path.searchParams.set("view", "map");
	if (q) path.searchParams.set("q", q);
	if (tag) path.searchParams.set("tag", tag);
	if (stage) path.searchParams.set("stage", stage);
	if (edgeType !== "all") path.searchParams.set("edges", edgeType);
	if (active && active !== center) path.searchParams.set("node", active);
	return path.toString();
}
onMount(() => {
	const args = new URLSearchParams(location.search);
	const id = args.get("focus") || "";
	if (byId.has(id)) centerOn(id);
	else if (args.get("view") === "map") mode = "map";
	q = args.get("q")?.slice(0, 200) ?? "";
	const tagName = args.get("tag") ?? "";
	if (tags.includes(tagName)) tag = tagName;
	const maturity = args.get("stage") ?? "";
	if (Object.hasOwn(stages, maturity) || maturity === "unset") stage = maturity;
	const edges = args.get("edges");
	if (edges === "link" || edges === "tag" || edges === "citation")
		edgeType = edges;
	const node = args.get("node") ?? "";
	if (byId.has(node)) active = node;
});
</script>

<div class="garden">
 <div class="switch" aria-label="浏览方式">
  <button type="button" aria-pressed={mode==="list"} onclick={()=>mode="list"}>文章 <span>{filtered.length}</span></button>
  <button type="button" aria-pressed={mode==="map"} onclick={()=>mode="map"}>
   <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <circle cx="5" cy="14" r="3"/><circle cx="14" cy="5" r="3"/><circle cx="19" cy="18" r="3"/><path d="M7 12l5-5m-4 8 8 2M15 8l3 7"/>
   </svg>关系图
  </button>
  {#if stage||tag||q||edgeType!=="all"}<button class="clear" type="button" onclick={reset}>重置筛选</button>{/if}
 </div>
 <div class="filter-bar">
  <input type="search" aria-label="查找文章" bind:value={q} placeholder="查找标题、摘要或标签"/>
  <select bind:value={stage} aria-label="成熟度">
   <option value="">全部成熟度</option>
   {#each statuses as [key,entry]}<option value={key}>{entry.name}</option>{/each}
   <option value="unset">未标注</option>
  </select>
  <select bind:value={tag} aria-label="标签"><option value="">全部标签</option>{#each tags as item}<option value={item}>{item}</option>{/each}</select>
 </div>
 {#if !filtered.length}
  <div class="empty"><p>没有符合条件的公开文章。</p><button class="action-link" type="button" onclick={reset}>查看全部</button></div>
 {:else if mode==="list"}
  <details class="meta definition"><summary>成熟度说明</summary>
   {#each statuses as [,entry]}<p>{entry.name} · {entry.meaning}</p>{/each}
   <p>带“编目”提示的状态由站点整理，作者可在文章属性中更新。</p>
  </details>
  {#each filtered as article (article.slug)}
   {@const n=counts.get(article.slug)??0}
   <article class="section-line">
    <div class="meta byline"><time datetime={article.date}>{article.date}</time>
     {#if article.stage}<span class="stage" title={stages[article.stage].meaning}>{stages[article.stage].name}{article.catalogued?" · 编目":""}</span>{/if}
    </div>
    <h3><a href={article.url}>{article.title}</a></h3>
    {#if article.summary}<p class="summary">{article.summary}</p>{/if}
    <div class="tags meta">{#each article.tags.slice(0,4) as item}<button type="button" onclick={()=>tag=item}>#{item}</button>{/each}
     {#if n}<a data-no-swup class="text-link" href={"?focus="+encodeURIComponent(article.slug)} onclick={e=>{if(e.metaKey||e.ctrlKey)return;e.preventDefault();reset();centerOn(article.slug);document.querySelector(".knowledge-view")?.scrollIntoView({block:"start"})}}>关联 {n} 篇 ↗</a>{/if}
    </div>
   </article>
  {/each}
 {:else}
  <div class="map-bar meta">
   <button class="action-link" type="button" disabled={!center} onclick={()=>focus=""}>全站</button>
   <span> / {center?"局部关系":"全部关系"} · {shown.nodes.length} 篇</span>
   <select bind:value={edgeType} aria-label="关系类型">
    <option value="all">所有关系</option><option value="link">正文引用</option>
    <option value="citation">共同文献</option><option value="tag">共同标签</option>
   </select>
  </div>
  <div class="network" bind:clientWidth={width} style:height={height+"px"}>
   <svg viewBox={`0 0 ${width} ${height}`} aria-label="公开文章关系图，选择节点查看文章及其链接" role="group">
    <title>文章关系图</title>
    {#each shown.edges as edge}
     {@const a=points.get(edge.a)}
     {@const b=points.get(edge.b)}
     {#if a&&b}
      <line x1={a.x} x2={b.x} y1={a.y} y2={b.y} class:strong={edge.links.length>0} class:paper={edge.citations>0&&!edge.links.length} class:dim={a.id!==selected&&b.id!==selected}/>
     {/if}
    {/each}
    {#each coords as point (point.id)}
     {@const label=range.get(point.id)}
     {@const doc=byId.get(point.id)}
     {@const radius=Math.min(12,5+Math.sqrt(point.count)*1.8)}
     {#if doc}
      <a data-no-swup href={doc.url} aria-label={doc.title} class:current={point.id===selected}
         transform={`translate(${point.x} ${point.y})`}
         onclick={(event)=>{if(event.metaKey||event.ctrlKey)return;event.preventDefault();active=point.id}}>
       <title>{doc.title}</title>
       <circle r="17" class="halo"/><circle r={radius}/>
       {#if label}<text x={Math.min(width-label.length*6-3,Math.max(label.length*6+3,point.x))-point.x} y="27" text-anchor="middle">{label}</text>{/if}
      </a>
     {/if}
    {/each}
   </svg>
  </div>
  <div class="legend meta"><span>正文引用</span><span>共同文献</span><span>共同标签</span>
    <a class="text-link" href={share()} data-no-swup>固定当前视图</a>
  </div>
  {#if center||filtered.length>limit}<p class="meta">{center?"图中按关联度显示相邻文章，下方列出全部关系。":"仅绘制最新的 85 篇，请用筛选缩小范围。"}</p>{/if}
  {#if fallback}
   <div class="selected section-line" aria-live="polite">
    <p class="kicker">已选文章 · {fallback.date}</p>
    <h3><a href={fallback.url}>{fallback.title}</a></h3>
    <div class="actions">
      <button class="soft-btn" type="button" disabled={center===selected} onclick={()=>centerOn(selected)}>查看局部关系</button>
      <a class="text-link" href={fallback.url}>阅读原文 ↗</a>
    </div>
    {#each links as {node,edge} (node.slug)}
     <div class="neighbor"><a href={node.url}>{node.title}</a>
      <button type="button" onclick={()=>centerOn(node.slug)}>{relationship(edge,selected)} ↗</button>
     </div>
    {:else}<p class="meta">在当前筛选范围内没有相关记录。</p>{/each}
   </div>
  {/if}
 {/if}
</div>
<style>
 .garden{font-size:.95rem}.filter-bar select{max-width:min(12rem,42%)}
 .switch,.switch button,.map-bar,.byline,.tags,.legend,.legend span,.neighbor{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem 1.1rem}
 .switch{border-bottom:1px solid var(--line-divider);margin-bottom:1.2rem;gap:1.6rem}
 .switch button{align-items:center;gap:.45rem;color:var(--muted-ink);border-bottom:2px solid transparent;padding:.3rem 0 .65rem;font-size:.96rem}
 .switch button[aria-pressed=true]{color:var(--action);border-bottom-color:var(--primary);font-weight:650}
 .switch span{font-size:.84em;font-variant-numeric:tabular-nums}
 .switch .clear{margin-left:auto;font-size:.85rem}
 .definition{margin:.95rem 0 1.1rem}.definition p{margin:.4rem 0}
 .stage{color:var(--action)}
 .byline{margin-bottom:.35rem}
 .summary{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:.55rem}
 .tags{gap:.3rem .95rem;margin-top:.55rem}
 .tags button{font-size:.85rem}
 .tags a,.legend a{margin-left:auto;white-space:nowrap}
 button:hover{color:var(--action)}
 .map-bar{gap:.45rem;margin:1.1rem 0 .65rem}
 .map-bar select{padding:.35rem .5rem;background:var(--card-bg);border:1px solid var(--line-divider);border-radius:.5rem;margin-left:auto}
 .network{position:relative;width:100%;background:radial-gradient(var(--line-divider) .85px, transparent 1px) 0 0/18px 18px,var(--faint);border-radius:.85rem;overflow:hidden}
 .network svg{position:absolute;width:100%;height:100%;inset:0}
 line{stroke:var(--muted-ink);stroke-width:1;opacity:.52}
 line.strong{stroke:var(--primary);stroke-width:2;opacity:1}
 line.paper{stroke:var(--action);stroke-width:1.7;stroke-dasharray:5 3}
 line.dim{opacity:.21}
 circle{fill:color-mix(in srgb,var(--primary) 12%,var(--card-bg));stroke:var(--action);stroke-width:1.6}
 circle.halo{fill:transparent;stroke:transparent}
 a.current circle:not(.halo){fill:var(--primary);stroke:var(--card-bg)}
 a.current .halo,svg a:hover .halo,svg a:focus-visible .halo{fill:color-mix(in srgb,var(--primary) 25%,transparent)}
 svg a:focus-visible{outline:none}
 svg text{font-size:12px;fill:var(--prose);stroke:var(--card-bg);stroke-width:3.5;paint-order:stroke;pointer-events:none}
 .current text{fill:var(--action);font-weight:650}
 .legend{gap:.6rem 1.3rem;margin:.8rem 0 1.5rem}
 .legend span{gap:.4rem}
 .legend span:before{content:"";width:1.4rem;border-top:2px solid var(--primary)}
 .legend span:nth-child(2):before{border-top:1px dashed var(--action)}
 .legend span:nth-child(3):before{border-top:1px solid var(--muted-ink)}
 .selected .actions{margin:.9rem 0 1.2rem;font-size:.9rem;gap:1.15rem}
 .neighbor{padding:.65rem 0;justify-content:space-between;border-top:1px dashed var(--line-divider)}
 .neighbor button{font-size:.84rem;color:var(--action);text-align:left}
 @media(max-width:580px){.legend{gap:.5rem .8rem;font-size:.79rem}.legend span:before{width:1rem}.switch{gap:1rem}.map-bar{font-size:.82rem}.map-bar select{padding:.35rem}.tags{gap:.4rem .8rem}.summary{font-size:.91rem}}
</style>

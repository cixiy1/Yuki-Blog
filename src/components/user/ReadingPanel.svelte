<script lang="ts">
import { onMount } from "svelte";
import { observePublicRead } from "@/lib/article-insights";
import {
	cleanReadingValue,
	defaults,
	emptyShelf,
	type Kind,
	type Preferences,
	type Progress,
	type ReaderRow,
	type ReaderValue,
	type ReadingPost,
	type Shelf,
} from "@/lib/reader-model";
import {
	applyPreferences,
	observeReading,
	resume,
} from "@/lib/reading-position";
import { ReadingSync } from "@/lib/reading-sync";

let { slug = "", measure = false }: { slug?: string; measure?: boolean } =
	$props();
const session = new ReadingSync();
const guestKey = "yb.reader.appearance";
let status = $state("loading");
let message = $state("");
let uid = $state(0);
let posts = $state<ReadingPost[]>([]);
let rows = $state<ReaderRow[]>([]);
let issues = $state<
	{
		id: string;
		kind: Kind;
		entry: string;
		local: ReaderValue;
		remote: ReaderValue;
	}[]
>([]);
let pending = $state(0);
let appearance = $state<Preferences>({ ...defaults });
let open = $state(false);
let settings = $state(false);
let addingList = $state(false);
let editing = $state("");
let filter = $state("progress");
let q = $state("");
let listName = $state("");
let dismissed = $state(false);
let initialized = 0;
let destination = $state("");
let lastAppearance = "";
let original = $state<Progress>();
let resumeTimer = 0;
let lists = $derived(
	rows
		.filter((row) => row.kind === "list")
		.map((row) => ({
			id: row.entry,
			name: (row.value as { name: string }).name,
		})),
);
let recent = $derived(
	new Map(
		rows
			.filter((row) => row.kind === "progress")
			.map((row) => [row.entry, row.value as Progress]),
	),
);
let shelves = $derived(
	new Map(
		rows
			.filter((row) => row.kind === "shelf")
			.map((row) => [row.entry, row.value as Shelf]),
	),
);
let shelf = $derived(shelves.get(slug) ?? emptyShelf);
let titles = $derived(new Map(posts.map((post) => [post.slug, post.title])));
const tabs = [
	["progress", "阅读历史"],
	["favorite", "收藏"],
	["later", "稍后读"],
	["finished", "已读"],
	["all", "全部文章"],
];
const labels: Record<Kind, string> = {
	shelf: "清单",
	preferences: "阅读偏好",
	progress: "阅读位置",
	list: "清单名称",
};
let results = $derived.by(() => {
	const available = new Set(posts.map((p) => p.slug));
	const values =
		filter === "all"
			? posts.map((p) => p.slug)
			: rows
					.filter((row) => {
						if (!available.has(row.entry)) return false;
						if (filter === "progress") return row.kind === "progress";
						if (row.kind !== "shelf") return false;
						const item = row.value as Shelf;
						return filter === "favorite" ||
							filter === "later" ||
							filter === "finished"
							? item[filter]
							: item.lists.includes(filter);
					})
					.map((row) => row.entry);
	return values.filter((id) =>
		titles.get(id)?.toLowerCase().includes(q.trim().toLowerCase()),
	);
});
function guest() {
	try {
		return cleanReadingValue(
			"preferences",
			JSON.parse(localStorage.getItem(guestKey) || "null"),
		) as Preferences | null;
	} catch {
		return null;
	}
}
function renderPrefs(value: Preferences | null) {
	const stamp = JSON.stringify(value);
	if (stamp === lastAppearance) return;
	lastAppearance = stamp;
	appearance = { ...(value ?? defaults) };
	if (slug) applyPreferences(value);
}
function syncView() {
	status = session.status;
	uid = session.uid;
	message = session.warning;
	posts = session.posts;
	rows = session.visibleRows();
	pending = session.pending.size;
	issues = [...session.conflicts].map(([id, { local, remote }]) => ({
		id,
		kind: local.kind,
		entry: local.entry,
		local: local.value,
		remote: remote?.value ?? null,
	}));
	if (!uid) {
		if (status !== "loading") renderPrefs(guest());
		original = undefined;
		initialized = 0;
		return;
	}
	renderPrefs(session.get("preferences", "default") ?? null);
	if (slug && uid !== initialized) {
		initialized = uid;
		original = session.get("progress", slug);
		if (!original && posts.some((p) => p.slug === slug)) {
			queueMicrotask(() => {
				if (initialized && session.uid === initialized)
					session.change("progress", slug, {
						ratio: 0,
						section: 0,
						anchor: "",
						heading: "",
					});
			});
		}
		if (
			original &&
			new URLSearchParams(location.search).get("resume") === "1" &&
			!location.hash
		) {
			resumeTimer = window.setTimeout(() => {
				if (original) {
					resume(original);
					dismissed = true;
				}
			}, 300);
		}
	}
}
function preferences(value: Preferences | null) {
	renderPrefs(value);
	if (uid) session.change("preferences", "default", value);
	else
		try {
			if (!value) localStorage.removeItem(guestKey);
			else localStorage.setItem(guestKey, JSON.stringify(value));
		} catch {
			message = "浏览器未允许保存偏好。";
		}
}
function toggle(id: string, key: "favorite" | "later" | "finished") {
	const value = shelves.get(id) ?? emptyShelf;
	const next = { ...value, [key]: !value[key] };
	if (key === "finished" && next.finished) next.later = false;
	if (key === "later" && next.later) next.finished = false;
	session.change("shelf", id, next);
}
function membership(id: string, list: string) {
	const current = shelves.get(id) ?? emptyShelf;
	const ids = current.lists.includes(list)
		? current.lists.filter((i) => i !== list)
		: [...current.lists, list];
	session.change("shelf", id, { ...current, lists: ids });
}
function newList() {
	if (!listName.trim()) return;
	const id = crypto.randomUUID();
	session.change("list", id, { name: listName.trim() });
	listName = "";
	addingList = false;
	if (slug) membership(slug, id);
	else filter = id;
}
function removeList(id: string) {
	if (!confirm("删除这份清单？收藏和阅读历史会保留。")) return;
	session.change("list", id, null);
	for (const [post, value] of shelves)
		if (value.lists.includes(id)) membership(post, id);
	filter = "progress";
}
function resolveLabel(value: ReaderValue) {
	if (!value) return "已移除";
	if ("ratio" in value)
		return `${value.heading || "全文"} · ${Math.round(value.ratio * 100)}%`;
	if ("name" in value) return value.name;
	if ("favorite" in value)
		return (
			[
				value.favorite ? "收藏" : "",
				value.finished ? "已读" : "",
				value.later ? "稍后读" : "",
				...lists.filter((l) => value.lists.includes(l.id)).map((l) => l.name),
			]
				.filter(Boolean)
				.join("、") || "未加入清单"
		);
	const paper = {
		cream: "纸白",
		green: "浅绿",
		night: "深蓝",
		theme: "主题配色",
	};
	const font = { serif: "宋体", sans: "无衬线", theme: "主题字体" };
	return `${value.size}px · ${value.line} 倍行距 · ${paper[value.paper]} · ${font[value.font]}${value.focus ? " · 专注" : ""}`;
}
const href = (id: string) =>
	`/posts/${id.split("/").map(encodeURIComponent).join("/")}/?resume=1`;
function clearFocus(e: KeyboardEvent) {
	if (
		e.key !== "Escape" ||
		e.defaultPrevented ||
		document.body.classList.contains("immersive-reading")
	)
		return;
	if (settings || open) {
		settings = false;
		open = false;
		return;
	}
	if (appearance.focus) preferences({ ...appearance, focus: false });
}
onMount(() => {
	destination = `/login/?next=${encodeURIComponent(location.pathname + location.search)}`;
	session.addEventListener("change", syncView);
	session.start();
	const stopInsights = measure && slug ? observePublicRead(slug) : undefined;
	const unbind = slug ? observeReading(session, slug) : undefined;
	if (slug) window.addEventListener("keydown", clearFocus);
	return () => {
		window.clearTimeout(resumeTimer);
		window.removeEventListener("keydown", clearFocus);
		session.removeEventListener("change", syncView);
		stopInsights?.();
		unbind?.();
		session.stop();
		if (slug) {
			applyPreferences(null);
			document.body.classList.remove("reader-focus");
		}
	};
});
</script>

{#snippet appearanceControls()}
  <div class="options">
   <label>字号 <input aria-label="字号" type="range" min="13" max="28" value={appearance.size} oninput={e=>preferences({...appearance,size:e.currentTarget.valueAsNumber})}/><output>{appearance.size}px</output></label>
   <label>行距 <input aria-label="行距" type="range" min="1.3" max="2.6" step="0.05" value={appearance.line} oninput={e=>preferences({...appearance,line:e.currentTarget.valueAsNumber})}/><output>{appearance.line}</output></label>
   <label>字体 <select value={appearance.font} onchange={e=>preferences({...appearance,font:e.currentTarget.value as Preferences["font"]})}><option value="theme">跟随主题</option><option value="sans">无衬线</option><option value="serif">宋体</option></select></label>
   <label>纸张 <select aria-label="纸张" value={appearance.paper} onchange={e=>preferences({...appearance,paper:e.currentTarget.value as Preferences["paper"]})}><option value="theme">跟随主题</option><option value="cream">纸白</option><option value="green">浅绿</option><option value="night">深蓝</option></select></label>
   <label><input type="checkbox" checked={appearance.focus} onchange={e=>preferences({...appearance,focus:e.currentTarget.checked})}/>隐藏侧栏</label>
   <button type="button" onclick={()=>preferences(null)}>恢复默认</button>
  </div>
{/snippet}
{#snippet createList()}
<form onsubmit={e=>{e.preventDefault();newList()}} class="tools">
 <input placeholder="新清单名称" aria-label="新清单名称" required maxlength="48" bind:value={listName}/><button type="submit" disabled={!listName.trim()}>{slug?"新建并加入":"新建清单"}</button>
</form>
{/snippet}

<div class="yb-reader" class:client={!slug} data-pagefind-ignore>
{#if slug}
 <div class="quick">
  {#if uid}
   <button type="button" aria-pressed={shelf.favorite} onclick={()=>toggle(slug,"favorite")}>
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill={shelf.favorite?"currentColor":"none"} d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5-7 5Z"/></svg>
    {shelf.favorite?"已收藏":"收藏"}
   </button>
   <button type="button" aria-expanded={open} onclick={()=>{open=!open;settings=false}}>
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h15M3 12h9M3 18h8M18 13v8M14 17h8"/></svg>加入清单
   </button>
  {:else if status==="guest"}
    <a href={destination} data-no-swup>登录同步进度</a>
  {/if}
  <button type="button" aria-expanded={settings} onclick={()=>{settings=!settings;open=false}}>
   <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 19 8 4l6 15M4 14h8M14 8h8M18 8v11"/></svg>阅读设置
  </button>
  <a class="home" href="/reader/" data-no-swup aria-label="阅读中心">阅读中心
   <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 18 6M6 6h12v12"/></svg>
  </a>
 </div>
 {#if uid&&open}
  <div class="group">
   <button type="button" aria-pressed={shelf.later} onclick={()=>toggle(slug,"later")}>{shelf.later?"移出稍后读":"稍后读"}</button>
   <button type="button" aria-pressed={shelf.finished} onclick={()=>toggle(slug,"finished")}>{shelf.finished?"标为未读":"标为已读"}</button>
   {#each lists as list (list.id)}<button type="button" aria-pressed={shelf.lists.includes(list.id)} onclick={()=>membership(slug,list.id)}>{shelf.lists.includes(list.id)?"✓ ":""}{list.name}</button>{/each}
   {@render createList()}
  </div>
 {/if}
 {#if original&&original.ratio>0&&original.ratio<.995&&!dismissed&&!shelf.finished}
   <div class="resume"><button type="button" onclick={()=>{if(original)resume(original);dismissed=true}}>续读 · {original.heading||"上次位置"} {Math.round(original.ratio*100)}%</button>
   <button type="button" aria-label="忽略续读" onclick={()=>dismissed=true}>×</button></div>
 {/if}
{:else}
 <div class="tools heading"><h1>阅读中心</h1><button type="button" aria-expanded={settings} onclick={()=>settings=!settings}>阅读设置</button>
  {#if uid}<button type="button" onclick={()=>session.refresh()}>立即同步</button>{/if}
 </div>
 {#if status==="guest"}<p>登录后可在不同设备上继续阅读。</p><a href={destination} data-no-swup>登录博客</a>{/if}
{/if}
{#if settings}{@render appearanceControls()}{/if}
{#if status==="offline"}
 <p role="status">当前离线。{uid?"更改将在重新联网时同步。":"请联网验证账号后查看清单。"} <button type="button" onclick={()=>session.refresh()}>重试</button></p>
{:else if !slug || pending>0}
 <p role="status" class="sync">{status==="loading"?"正在读取…":uid?(pending?`${pending} 项待同步`:issues.length?"等待处理冲突":"已同步"):""}</p>
{/if}
{#if message}<p role="alert">{message}</p>{/if}
{#each issues as issue (issue.id)}
 <article class="conflict">
  <strong>{titles.get(issue.entry)??""} · {labels[issue.kind]}在其他设备上有更改</strong>
  <div class="tools"><button type="button" onclick={()=>session.resolve(issue.id,true)}>用本机 · {resolveLabel(issue.local)}</button>
  <button type="button" onclick={()=>session.resolve(issue.id,false)}>用云端 · {resolveLabel(issue.remote)}</button></div>
 </article>
{/each}
{#if uid&&!slug}
 <div class="library">
 <aside>
  <div class="tabs">{#each tabs as tab}<button type="button" aria-pressed={filter===tab[0]} onclick={()=>filter=tab[0]}>{tab[1]}</button>{/each}</div>
  <div class="list-heading"><h2>我的清单</h2><button type="button" aria-label="新建清单" aria-expanded={addingList} onclick={()=>addingList=!addingList}>{addingList?"−":"+"}</button></div>
  <div class="tabs">{#each lists as list (list.id)}<button type="button" aria-pressed={filter===list.id} onclick={()=>filter=list.id}>{list.name}</button>{/each}</div>
  {#if addingList}{@render createList()}{/if}
 </aside>
 <section>
  <div class="tools heading">
   <h2>{[...tabs,...lists.map(l=>[l.id,l.name])].find(tab=>tab[0]===filter)?.[1]} · {results.length}</h2>
   {#if lists.some(l=>l.id===filter)}<button type="button" onclick={()=>removeList(filter)}>删除清单</button>{/if}
   <input type="search" bind:value={q} placeholder="在此筛选标题" aria-label="筛选标题"/>
  </div>
  {#each results as id (id)}
    {@const pos=recent.get(id)}
    {@const rowShelf=shelves.get(id)??emptyShelf}
    <article class="entry">
     <div class="entry-head"><a data-no-swup href={href(id)}>{titles.get(id)}</a>
      <button type="button" aria-expanded={editing===id} aria-label={"管理 · "+titles.get(id)} onclick={()=>editing=editing===id?"":id}>•••</button></div>
     {#if pos}
      <p>{pos.heading||"全文"} · {Math.round(pos.ratio*100)}%</p>
      <progress max="1" value={pos.ratio} aria-label="阅读进度"></progress>
     {/if}
     {#if editing===id}<div class="tools">
      <button type="button" aria-pressed={rowShelf.favorite} onclick={()=>toggle(id,"favorite")}>{rowShelf.favorite?"移除收藏":"收藏"}</button>
      <button type="button" aria-pressed={rowShelf.later} onclick={()=>toggle(id,"later")}>{rowShelf.later?"移出稍后读":"稍后读"}</button>
      <button type="button" aria-pressed={rowShelf.finished} onclick={()=>toggle(id,"finished")}>{rowShelf.finished?"标为未读":"标为已读"}</button>
      {#if pos}<button type="button" onclick={()=>session.change("progress",id,null)}>清除历史</button>{/if}
      {#if lists.length}<select aria-label="管理清单" onchange={e=>{if(e.currentTarget.value)membership(id,e.currentTarget.value);e.currentTarget.value=""}}>
       <option value="">管理清单</option>{#each lists as list (list.id)}<option value={list.id}>{rowShelf.lists.includes(list.id)?"移出":"加入"} · {list.name}</option>{/each}</select>{/if}
     </div>{/if}
    </article>
  {:else}<div class="empty"><h3>{q?"没有匹配的标题":"这里还没有文章"}</h3><button type="button" onclick={()=>{q="";filter="all"}}>浏览全部文章</button></div>
  {/each}
 </section>
 </div>
{/if}
</div>
<style>
 .yb-reader{--r-fg:var(--reader-ink,currentColor);--r-bg:var(--btn-regular-bg,#eff3f3);--r-line:var(--line-divider,#8b949e42);--r-active:color-mix(in srgb,var(--primary,#267b68) 20%,transparent);margin:.4rem 0 1rem;color:var(--r-fg);font-size:.86rem;min-width:0}
 :global(.dark) .yb-reader{--r-fg:var(--reader-ink,#e1ebed)}
 .tools,.group,.resume,.options,.options label,.tabs{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
 .tools.heading{justify-content:flex-end;gap:.6rem}.heading :is(h1,h2){margin-right:auto}
 .yb-reader button,.yb-reader input:not([type=checkbox],[type=range]),.yb-reader select,.home{min-height:34px;max-width:100%;padding:.4rem .75rem;border-radius:.6rem;background:var(--r-bg);color:inherit;font:inherit;line-height:1.5;cursor:pointer;overflow-wrap:anywhere}
 .yb-reader button,.yb-reader select,.home{border:none;transition:background .18s ease,color .18s ease}.yb-reader button:hover,.yb-reader button[aria-pressed=true],.yb-reader button[aria-expanded=true],.yb-reader a:hover{background:var(--r-active)}
 .yb-reader :is(button,input,select,a):focus-visible{outline:2px solid var(--primary);outline-offset:2px}
 .yb-reader button[aria-pressed=true]{font-weight:600}.yb-reader button:disabled{opacity:.55}
 .yb-reader input:not([type=checkbox],[type=range]){border:1px solid var(--r-line);cursor:text;min-width:0;width:10rem}
 .yb-reader input{accent-color:var(--primary)}
 .home{margin-left:auto;white-space:nowrap}
 .quick,.list-heading,.entry-head{display:flex;align-items:center;justify-content:space-between;gap:.4rem}
 .quick{justify-content:flex-start;flex-wrap:wrap;gap:clamp(.5rem,2vw,1.5rem);line-height:1.5}
 .quick button,.quick .home,.quick a,.entry-head button,.list-heading button{display:inline-flex;align-items:center;gap:.3em;min-height:36px;padding:0;background:none;color:inherit;opacity:.72}
 .quick svg{stroke:currentColor;stroke-width:1.7;fill:none;stroke-linecap:round;stroke-linejoin:round}
 @media(hover:none){.yb-reader .tabs button[aria-pressed=false]:hover{background:transparent}}
 .quick :is(button[aria-pressed=true],button[aria-expanded=true],button:hover,a:hover){opacity:1;color:var(--reader-accent,var(--btn-content));background:none}
 .entry-head{align-items:flex-start;gap:1rem}.entry-head a{overflow-wrap:anywhere}
 .entry-head button,.list-heading button{justify-content:center;min-width:36px;letter-spacing:.07em}
 .list-heading{margin:1.45rem .15rem .4rem .7rem}.library .list-heading h2{margin:0}.list-heading button{font-size:1.3rem}
 .entry-head button:hover,.list-heading button:hover{background:var(--r-bg)}
 .library .entry a:hover{background:none;color:var(--btn-content)}
 .group,.options,.conflict,.resume{margin-top:.6rem;padding:.75rem;border:1px solid var(--r-line);border-radius:.8rem}.resume{justify-content:space-between}.resume button:first-child{overflow:hidden;text-overflow:ellipsis;max-width:82%;white-space:nowrap}
 .options{gap:1rem}.options input[type=range]{width:7rem}.options output{min-width:3rem}
 .conflict{background:var(--r-bg);border-inline-start:3px solid var(--primary)}
 .sync{font-size:.8rem;opacity:.76;text-align:right;margin:.15rem 0 .8rem}
 .client h1{font-size:clamp(1.7rem,5vw,2.6rem);font-weight:700;letter-spacing:-.02em;margin-block:.15em;display:flex;align-items:center;gap:.55em}.client h1::before{content:"";width:4px;height:.84em;border-radius:4px;background:var(--primary)}
 .client h2{font-size:1.05rem;font-weight:650}
 .library{display:grid;grid-template-columns:215px 1fr;gap:2.3rem;align-items:start;margin-block:1rem 3rem}
 .library :is(aside,section){min-width:0}.library aside h2{margin:1.4rem .6rem .8rem}
 .tabs{flex-direction:column;align-items:stretch;gap:4px}
 .tabs button[aria-pressed=true]{background:var(--r-active);color:var(--ink)}.yb-reader input::placeholder{opacity:.75;color:inherit}.tabs button{text-align:left;font-size:.96rem;background:transparent;padding:.6rem .85rem}
 .library form{margin-top:.6rem}
 .entry,.empty{padding:1.35rem 0;border-bottom:1px solid var(--r-line)}
 .entry a{font-size:1.07rem;font-weight:650;line-height:1.6}.entry progress{height:4px;display:block;width:100%;accent-color:var(--primary);border:none;border-radius:3px;overflow:hidden;background:var(--r-line)}.entry progress::-webkit-progress-bar{background:var(--r-line)}.entry progress::-webkit-progress-value{background:var(--primary)}.entry progress::-moz-progress-bar{background:var(--primary)}
 .entry p{opacity:.78;font-size:.82rem;margin:.5rem 0}.entry .tools{margin-top:.75rem;font-size:.8rem}
 .empty{padding-block:4rem;text-align:center}.empty h3{margin-bottom:1.2rem}
 @media(max-width:750px){.library{grid-template-columns:1fr;gap:1rem}.tabs{flex-direction:row;gap:.15rem}.tabs button{font-size:.85rem;padding:.5rem .52rem}.library .tabs:first-child{border-bottom:1px solid var(--r-line);padding-bottom:.7rem}.library .heading{border-top:1px solid var(--r-line);padding-top:.95rem}.library{margin-bottom:0}.client h1{font-size:1.4rem}.client .heading{gap:.28rem}.client .heading button{padding:.42rem .58rem}.client h2{font-size:.98rem}.library aside h2{margin:.6rem 0}.yb-reader .tools,.yb-reader .group{font-size:.79rem}.quick{gap:.8rem;font-size:.8rem}.home{margin-left:auto}.list-heading{margin:.55rem 0 .15rem}.options{gap:.55rem}.library .heading input{width:8rem}}
 @media(max-width:450px){.quick svg{display:none}.quick{gap:.35rem;justify-content:space-between}.quick .home{margin-left:0}.quick a,.quick button{font-size:.78rem}.entry-head a{font-size:1rem}}
</style>

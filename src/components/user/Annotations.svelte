<script lang="ts">
import { onMount, tick } from "svelte";
import { accountLifecycle } from "@/lib/account-lifecycle";
import type {
	Annotation,
	NoteKind,
	NotePage,
	NoteStatus,
	SelectionData,
} from "@/lib/annotations";
import { highlightQuote, readSelection } from "@/lib/selected-passage";

let { slug = "" }: { slug?: string } = $props();
const path = "/api/annotations";
let state = $state.raw<NotePage | null>(null);
let touched = false;
let busy = $state(false);
let error = $state("");
let warning = $state("");
let success = $state("");
let signedOut = $state(false);
let login = $state("/login/");
let current = $state.raw<SelectionData | null>(null);
let method = $state<NoteKind>("note");
let x = $state(0);
let y = $state(0);
let message = $state("");
let suggestion = $state("");
let expanded = $state(false);
let confirmId = $state(0);
let confirmStatus = $state<NoteStatus | "delete">("delete");
let panel: HTMLElement;
let popup: HTMLDialogElement;
let picker: HTMLDivElement;
let seq = 0;
let timer = 0;
let frame = 0;
let inFlight: AbortController | undefined;
const statusText = (i: Annotation) =>
	i.kind === "note"
		? { pending: "待审核", accepted: "已公开", rejected: "未公开" }[i.status]
		: { pending: "待处理", accepted: "已采纳", rejected: "已驳回" }[i.status];
function link(i: Annotation) {
	const url = `/posts/${i.slug.split("/").map(encodeURIComponent).join("/")}/`;
	return i.anchor ? `${url}#${encodeURIComponent(i.anchor.passage)}` : url;
}
function point(e: MouseEvent, i: Annotation) {
	if (!slug || !i.anchor || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
		return;
	const el = document.getElementById(i.anchor.passage);
	if (!el?.matches("#post-container .markdown-content [data-passage]")) return;
	e.preventDefault();
	el.scrollIntoView({ block: "center" });
	highlightQuote(el, i.anchor.position, i.quote);
	clearTimeout(timer);
	timer = window.setTimeout(() => CSS.highlights?.delete("yb-quote"), 6500);
}
function closeEditor() {
	popup?.close();
	current = null;
	message = "";
	suggestion = "";
	success = "";
	warning = "";
}
function reset() {
	seq++;
	inFlight?.abort();
	closeEditor();
	state = null;
	error = "";
	busy = false;
	confirmId = 0;
	signedOut = true;
}
async function load(older = false) {
	if (busy) return;
	touched = true;
	const attempt = ++seq;
	inFlight?.abort();
	inFlight = new AbortController();
	const params = new URLSearchParams();
	if (slug) params.set("slug", slug);
	if (older && state?.items.length)
		params.set("before", String(state.items.at(-1)?.id));
	try {
		const res = await fetch(`${path}?${params}`, {
			cache: "no-store",
			signal: inFlight.signal,
		});
		if (attempt !== seq) return;
		if (res.status === 401) {
			reset();
			return;
		}
		if (!res.ok) throw new Error();
		const data: NotePage = await res.json();
		if (attempt !== seq) return;
		if (state && data.uid !== state.uid) {
			closeEditor();
			confirmId = 0;
			state = null;
			if (older) return load();
		}
		signedOut = !data.uid;
		if (older && state) data.items = [...state.items, ...data.items];
		state = data;
		error = "";
	} catch {
		if (attempt !== seq) return;
		state = null;
		error = "暂时无法获取批注，请稍后重试。";
	}
}
async function change(
	verb: "POST" | "DELETE" | "PATCH",
	payload: Record<string, unknown>,
) {
	if (!state?.uid || busy) return;
	const attempt = ++seq;
	const create = verb === "POST";
	busy = true;
	error = "";
	warning = "";
	try {
		const r = await fetch(path, {
			method: verb,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ uid: state.uid, ...payload }),
		});
		const data = await r.json();
		if (attempt !== seq) return;
		if (r.status === 401 || data.error === "account_changed") {
			reset();
			return;
		}
		if (!r.ok) {
			const reason =
				data.error === "selection_changed"
					? "原文已更新，请刷新后重新选取文字。"
					: r.status === 429
						? `操作较频繁，请在 ${data.retryAfter} 秒后重试。`
						: r.status === 409
							? "处理状态已变化，请刷新后重试。"
							: data.error === "invalid"
								? "请检查输入内容及字数。"
								: "操作未完成，请刷新后重试。";
			if (create) warning = reason;
			else error = reason;
			return;
		}
		if (create) {
			success =
				method === "erratum"
					? "勘误已提交，可在个人中心查看处理进度。"
					: data.status === "accepted"
						? "批注已公开。"
						: "批注已提交，等待审核。";
			message = "";
			suggestion = "";
			expanded = true;
		}
		confirmId = 0;
		busy = false;
		await load();
	} catch {
		if (attempt === seq) {
			const info = "请求未能确认，请检查网络并刷新记录。";
			if (create) warning = info;
			else error = info;
		}
	} finally {
		if (attempt === seq) busy = false;
	}
}
function pick() {
	if (popup?.open || picker?.contains(document.activeElement)) return;
	const result = readSelection();
	if (!result || state?.enabled === false) {
		current = null;
		return;
	}
	const { rect, data } = result;
	x = Math.min(innerWidth - 93, Math.max(93, rect.left + rect.width / 2));
	y =
		innerWidth < 640
			? innerHeight - 86
			: rect.top > 147
				? rect.top - 56
				: Math.min(innerHeight - 56, rect.bottom + 10);
	current = data;
	tick().then(() => {
		if (
			current &&
			picker &&
			!popup?.open &&
			picker.showPopover &&
			!picker.matches(":popover-open")
		)
			picker.showPopover();
	});
}
function framePick() {
	cancelAnimationFrame(frame);
	frame = requestAnimationFrame(pick);
}
function edit(kind: NoteKind) {
	if (!current) return;
	method = kind;
	warning = "";
	success = "";
	message = "";
	suggestion = "";
	picker?.hidePopover?.();
	popup.showModal();
	window.getSelection()?.removeAllRanges();
	void load();
}
function decide(note: Annotation, status: NoteStatus | "delete") {
	confirmId = note.id;
	confirmStatus = status;
}
function submit() {
	if (!current) return;
	void change("POST", {
		slug,
		selection: current,
		kind: method,
		body: message,
		suggestion: method === "erratum" ? suggestion : "",
	});
}
onMount(() => {
	login = `/login/?next=${encodeURIComponent(location.pathname + location.search)}`;
	const done = accountLifecycle(() => {
		if (!slug || touched) void load();
	}, reset);
	if (!slug) return done;
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries.some((e) => e.isIntersecting)) {
				observer.disconnect();
				if (!touched) void load();
			}
		},
		{ rootMargin: "320px" },
	);
	observer.observe(panel);
	const reposition = () => {
		if (current && !popup.open) framePick();
	};
	const dismiss = (e: KeyboardEvent) => {
		if (e.key === "Escape" && !popup.open) current = null;
	};
	document.addEventListener("selectionchange", framePick);
	document.addEventListener("keydown", dismiss);
	window.addEventListener("scroll", reposition, { passive: true });
	window.addEventListener("resize", reposition);
	return () => {
		observer.disconnect();
		document.removeEventListener("selectionchange", framePick);
		document.removeEventListener("keydown", dismiss);
		window.removeEventListener("scroll", reposition);
		window.removeEventListener("resize", reposition);
		cancelAnimationFrame(frame);
		clearTimeout(timer);
		CSS.highlights?.delete("yb-quote");
		done();
	};
});
</script>

<section class="notes" bind:this={panel} aria-label="批注与勘误" data-pagefind-ignore>
 {#if slug}
  {#if current}
   <div class="picker" bind:this={picker} popover="manual" style:left={x+"px"} style:top={y+"px"}>
    <button type="button" onmousedown={e=>e.preventDefault()} onclick={()=>edit("note")}>写批注</button>
    <button type="button" onmousedown={e=>e.preventDefault()} onclick={()=>edit("erratum")}>提勘误</button>
   </div>
  {/if}
  <dialog bind:this={popup} aria-labelledby="note-heading" oncancel={e=>{if(busy)e.preventDefault();else closeEditor()}}>
   <form onsubmit={e=>{e.preventDefault();submit()}}>
    <h3 id="note-heading">{method==="erratum"?"提交勘误":"写批注"}</h3>
    <blockquote>{current?.quote??""}</blockquote>
    {#if success}<p role="status">{success}</p>
    {:else if error}<p role="alert">{error}</p>
    {:else if !state}<p>正在读取账号…</p>
    {:else if !state.enabled}<p>评论已关闭。</p>
    {:else if !state.uid}<p><a data-no-swup href={login}>登录后再选取文字 ↗</a></p>
    {:else}
     <label>{method==="erratum"?"问题说明":"批注内容"}<textarea required rows={3} maxlength={state.maxLength} bind:value={message}></textarea></label>
     {#if method==="erratum"}<label>修改建议<textarea required rows={3} maxlength={state.maxLength} bind:value={suggestion}></textarea></label>{/if}
     <p class="hint">{method==="erratum"?"仅你、文章作者和管理员可见。采纳后由作者修订原文。":state.approval?"批注通过审核后公开。":"批注将随你的昵称公开。"}</p>
    {/if}
    {#if warning}<p role="alert">{warning}</p>{/if}
    <div class="row end">
     <button type="button" disabled={busy} onclick={closeEditor}>{success?"继续阅读":"关闭"}</button>
     {#if success}<a href="/me/annotations/" onclick={closeEditor}>查看记录 ↗</a>
     {:else if state?.uid&&state.enabled&&!error}<button class="solid" disabled={busy||!message.trim()||(method==="erratum"&&!suggestion.trim())}>{busy?"提交中…":method==="erratum"?"提交勘误":"提交批注"}</button>{/if}
    </div>
   </form>
  </dialog>
  {#if state?.enabled!==false}
   <details bind:open={expanded} ontoggle={()=>{if(expanded&&!touched)void load()}}>
    <summary>批注与勘误 <span>{state?.items.length?state.items.length+(state.more?"+":"")+" 条记录":"选中同一段落内的文字即可添加"}</span></summary>
    <p class="hint">每次可引用 1 至 300 个字符。<a href="/me/annotations/">查看我的记录 ↗</a></p>
    {@render list()}
   </details>
  {/if}
 {:else}
  <p class="hint">在文章里选中文字即可添加批注或提交勘误。这里显示你的提交和你有权处理的记录。</p>
  {#if signedOut}<p><a href={login} data-no-swup>登录查看记录 ↗</a></p>{:else if !state?.enabled&&state}<p>评论已关闭。</p>{:else}{@render list()}{/if}
 {/if}
</section>
{#snippet list()}
 {#if error}<p role="alert">{error} <button onclick={()=>load()}>刷新</button></p>
 {:else if !state}<p>正在读取…</p>
 {:else if !state.items.length}<p>{slug?"暂无可见批注或勘误。":"还没有记录。"}</p>
 {/if}
 {#each state?.items??[] as note (note.id)}
  <article>
   {#if !slug}<h3><a href={link(note)}>{note.title} ↗</a></h3>{/if}
   <div class="row hint"><strong>{note.kind==="note"?"批注":"勘误"} · {statusText(note)}</strong><span>{note.name}</span><time datetime={note.created.replace(" ","T")+"Z"}>{note.created.slice(0,10)}</time></div>
   {#if note.quote}<blockquote>{note.quote}</blockquote>{/if}
   {#if !note.anchor}<p class="hint">原文已变化，无法确认引用位置。</p>{/if}
   <p>{note.body}</p>
   {#if note.suggestion}<p><strong>建议</strong>　{note.suggestion}</p>{/if}
   <div class="row">
    {#if note.anchor}<a data-no-swup href={link(note)} onclick={e=>point(e,note)}>定位原文 ↗</a>{/if}
    {#if confirmId===note.id}
     <span>{confirmStatus==="delete"?"删除后无法恢复。":note.kind==="erratum"?"仅更新处理状态。":"将改变批注的公开状态。"}</span>
     <button disabled={busy} onclick={()=>change(confirmStatus==="delete"?"DELETE":"PATCH",{id:note.id,previous:note.status,status:confirmStatus})}>确认{confirmStatus==="delete"?"删除":confirmStatus==="accepted"?(note.kind==="note"?"公开":"采纳"):(note.kind==="note"?"隐藏":"驳回")}</button>
     <button disabled={busy} onclick={()=>confirmId=0}>取消</button>
    {:else}
     {#if note.review}
      {#if note.status!=="accepted"}<button onclick={()=>decide(note,"accepted")}>{note.kind==="note"?"公开":"采纳"}</button>{/if}
      {#if note.status!=="rejected"}<button onclick={()=>decide(note,"rejected")}>{note.kind==="note"?"隐藏":"驳回"}</button>{/if}
     {/if}
     {#if note.own}<button onclick={()=>decide(note,"delete")}>删除</button>{/if}
    {/if}
   </div>
  </article>
 {/each}
 {#if state?.more}<button disabled={busy} onclick={()=>load(true)}>更多记录</button>{/if}
{/snippet}
<style>
.notes{--link:var(--reader-accent,oklch(.45 .09 var(--hue)));--text:var(--reader-ink,#35455b);line-height:1.8;font-size:.94rem;color:var(--text);overflow-wrap:anywhere}
:global(.dark) .notes{--link:var(--reader-accent,var(--primary));--text:var(--reader-ink,#d3dce1)}
.notes :is(button,a){cursor:pointer;color:var(--link)}
.notes :is(a,button):hover{text-decoration:underline;text-underline-offset:.24rem}
.notes :is(button,textarea,a,summary):focus-visible{outline:2px solid var(--primary);outline-offset:3px}
button:disabled{cursor:default;opacity:.55}
details{border-top:1px solid var(--line-divider);padding:.95rem 0}
summary{cursor:pointer;font-size:.92rem;font-weight:600;list-style-position:inside;color:var(--content-meta)}
summary span,.hint{font-size:.84rem;font-weight:400;color:color-mix(in srgb,var(--text) 84%,transparent)}
summary span{margin-left:.55em}
.picker,dialog{background:var(--card-bg);border:1px solid var(--line-divider);border-radius:1rem;box-shadow:0 8px 35px #12283420;color:var(--text)}
.picker{position:fixed;z-index:9999;inset:auto;margin:0;transform:translateX(-50%);padding:.23rem;white-space:nowrap;font-size:.9rem;line-height:1.5}
.picker button{min-height:38px;padding:.3rem .8rem;border-radius:.75rem;font-weight:600}
.picker button:hover{background:var(--btn-regular-bg);text-decoration:none}
dialog{position:fixed;inset:0;margin:auto;width:min(30rem,calc(100vw - 2rem));max-height:88dvh;overscroll-behavior:contain;padding:clamp(1.2rem,3vw,1.7rem)}
dialog::backdrop{background:rgba(15,33,37,.32)}
dialog h3{font-size:1.25rem;font-weight:700}
dialog label{display:block;margin-top:.95rem}
dialog textarea{display:block;margin-top:.4rem;background:transparent;border-radius:.62rem;border:1px solid var(--line-divider);width:100%;height:5.7rem;padding:.6rem .8rem;line-height:1.6;resize:vertical;font-size:1rem}
dialog .solid{background:var(--link);color:var(--card-bg);padding:.45rem 1rem;border-radius:.65rem}
p{white-space:pre-wrap;margin:.6rem 0}
blockquote{margin:.85rem 0;border-left:3px solid var(--primary);padding:.15rem 0 .15rem .85rem;font-size:.91rem;overflow-wrap:anywhere;max-height:10rem;overflow:auto}
article{border-top:1px solid var(--line-divider);padding:1.3rem 0}
article h3{font-size:1.1rem;margin-bottom:.85rem}
.row{display:flex;align-items:center;flex-wrap:wrap;gap:.4rem 1.2rem;font-size:.88rem}
.row strong{font-weight:600}
.row.end{justify-content:flex-end;margin-top:1.25rem}
:global(::highlight(yb-quote)){background:color-mix(in srgb,var(--primary) 22%,transparent)}
@media(max-width:540px){summary span{display:block;margin:.15rem 0 0 1.2rem}.picker{top:auto!important;bottom:calc(var(--reading-bar, 0px) + .85rem)}}
@media print{.notes{display:none}}
</style>

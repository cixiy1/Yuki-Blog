<script lang="ts">
import { onMount } from "svelte";
import type { Translation } from "@/lib/article-export";
import {
	accessDate,
	bibtex,
	type Citation,
	languageLabel,
	webCitation,
} from "@/lib/citation";

let { info, translations }: { info: Citation; translations: Translation[] } =
	$props();
let accessed = $state("");
let format = $state("gb");
let status = $state("");
let box = $state<HTMLTextAreaElement>();
let text = $derived(
	format === "gb" ? webCitation(info, accessed) : bibtex(info, accessed),
);
let file = $derived(info.slug.replaceAll("/", "-"));
let path = $derived(info.slug.split("/").map(encodeURIComponent).join("/"));
async function copy() {
	try {
		await navigator.clipboard.writeText(text);
		status = "已复制引用";
	} catch {
		box?.select();
		status = "请复制已选中的内容";
	}
}
async function printPage() {
	const images = Array.from(
		document.querySelectorAll<HTMLImageElement>(
			"#post-container .markdown-content img",
		),
	);
	for (const img of images) img.loading = "eager";
	await Promise.race([
		Promise.allSettled(images.map((img) => img.decode())),
		new Promise((resolve) => setTimeout(resolve, 3000)),
	]);
	window.print();
}
onMount(() => {
	accessed = accessDate();
});
</script>

<section data-pagefind-ignore class="article-tools" aria-label="文章工具">
 {#if translations.length}
  <nav aria-label="文章语言">
   <span aria-current="page">{languageLabel(info.language)}</span>
   {#each translations as version}
    <a hreflang={version.lang} lang={version.lang} href={version.href} title={version.title}>{languageLabel(version.lang)} ↗</a>
   {/each}
  </nav>
 {/if}
 <details ontoggle={e=>{if(e.currentTarget.open){accessed=accessDate();status=""}}}>
  <summary>导出与引用 <span>PDF · Markdown · BibTeX · GB/T 7714</span></summary>
  <div class="line">
   <button onclick={printPage}>打印 / 存为 PDF</button>
   <a href={"/exports/"+path+".md"} data-no-swup download={file+".md"}>下载 Markdown</a>
   <a href={info.url} data-no-swup>{languageLabel(info.language)}原文 ↗</a>
  </div>
  {#if !translations.length}<p>暂无其他语言版本。</p>{/if}
  <div class="line">
   <label>引用格式 <select bind:value={format} onchange={()=>status=""}>
    <option value="gb">GB/T 7714—2025</option><option value="bib">BibTeX</option>
   </select></label>
   <button onclick={copy}>复制引用</button>
   {#if format==="bib"}<a data-no-swup href={"data:application/x-bibtex;charset=utf-8,"+encodeURIComponent(text+"\n")} download={file+".bib"}>下载 .bib</a>{/if}
   <span role="status">{status}</span>
  </div>
  <textarea readonly bind:this={box} aria-label="引用文本" rows={format==="gb"?4:10} value={text} spellcheck="false"></textarea>
 </details>
</section>
<style>
.article-tools{border-top:1px solid var(--line-divider);font-size:.92rem;color:var(--content-meta);line-height:1.8;padding:.95rem 0;--accent:var(--reader-accent,oklch(.45 .09 var(--hue)))}
:global(.dark) .article-tools{--accent:var(--reader-accent,var(--primary))}
nav,.line{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem 1.2rem;font-size:.9rem}
nav{margin-bottom:.7rem}
.line{margin:1rem 0}
summary{cursor:pointer;font-weight:600;list-style-position:inside}
summary span,p,[role=status]{font-size:.82rem;font-weight:400}
summary span{margin-left:.55em}
a,button{color:var(--accent);cursor:pointer}
a:hover,button:hover{text-decoration:underline;text-underline-offset:4px}
select,textarea{color:inherit;border-radius:.6rem;background:var(--card-bg);border:1px solid var(--line-divider)}
select{padding:.3rem .55rem}
textarea{display:block;font-size:.88rem;padding:.7rem 1rem;resize:vertical;width:100%;line-height:1.65;overflow-wrap:anywhere}
@media(max-width:520px){summary span{display:block;margin:.15rem 0 0 1.2rem}.line{gap:.6rem .9rem}}
</style>

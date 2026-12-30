<script lang="ts">
import { researchTopics } from "@/config/researchConfig";
import type { Entry, YearReport } from "@/lib/annual-report";

let { report }: { report: YearReport } = $props();
const href = (item: Entry) =>
	`/posts/${item.slug.split("/").map(encodeURIComponent).join("/")}/`;
let reading = $derived(report.reading);
let entries = $derived(report.writing ?? []);
let topics = $derived(
	researchTopics
		.map((t) => ({
			...t,
			list: report.research?.filter((it) => it.topic === t.slug) ?? [],
		}))
		.filter((t) => t.list.length),
);
let legacy = $derived(entries.filter((e) => e.scope === "site").length);
</script>

<div class="annual-summary">
 {#if report.writing}
  <section aria-label="公开创作">
   <h3>公开创作 <span>{entries.length} 篇</span></h3>
   {#if legacy}<p>其中 {legacy} 篇为本站存档。早期文章没有账号归属，按站点默认署名汇总。</p>{/if}
   {#if entries.length}
    <ol>
     {#each entries.slice(0,5) as item}
      {@render row(item)}
     {/each}
    </ol>
    {#if entries.length>5}
     <details>
      <summary>其余 {entries.length-5} 篇文章</summary>
      <ol>{#each entries.slice(5) as item}{@render row(item)}{/each}</ol>
     </details>
    {/if}
   {:else}<p>这一年没有可列出的公开文章。</p>{/if}
  </section>
 {/if}
 {#if report.research}
  <section aria-label="研究进展">
   <h3>研究进展 <span>{topics.length} 个专题</span></h3>
   {#each topics as topic (topic.slug)}
    <article>
     <h4><a href={"/research/"+topic.slug+"/"} rel="noreferrer">{topic.title} ↗</a></h4>
     {#each topic.list as item,index (item.slug)}
      <div class="work"><time datetime={item.date}>{item.date.slice(5)}</time>
       <div>
        <a href={href(item)} rel="noreferrer">{item.title}</a>
        {#if item.scope==="site"&&!report.writing}<small> · 本站存档</small>{/if}
        {#if item.summary&&index===0}<p>{item.summary}</p>{/if}
       </div>
      </div>
     {/each}
    </article>
   {:else}<p>这一年没有归入研究专题的公开文章。</p>{/each}
  </section>
 {/if}
 {#if reading}
  <section aria-label="阅读概况">
   <h3>阅读概况</h3>
   <dl>
    <div><dt>阅读天数</dt><dd>{reading.days} <small>天</small></dd></div>
    <div><dt>阅读文章</dt><dd>{reading.articles} <small>篇</small></dd></div>
    <div><dt>进度 ≥ 90%</dt><dd>{reading.nearEnd} <small>篇</small></dd></div>
   </dl>
   {#if reading.days}
    <figure>
     <figcaption>各月阅读天数</figcaption>
     <div class="months">
      {#each reading.months as days,i}
       <div aria-label={(i+1)+" 月阅读 "+days+" 天"} title={(i+1)+" 月阅读 "+days+" 天"}>
        <small>{days||""}</small>
        <span style:height={days/Math.max(...reading.months)*4+"rem"}></span>
        <small>{i+1}</small>
       </div>
      {/each}
     </div>
    </figure>
   {/if}
   <p>按北京时间统计已同步的公开文章阅读记录。同一天和同一篇文章分别去重，进度取年内最高值。滚动位置只能反映浏览进度。</p>
  </section>
 {/if}
</div>
{#snippet row(item:Entry)}
 <li><time datetime={item.date}>{item.date.slice(5)}</time><a href={href(item)} rel="noreferrer">{item.title}</a></li>
{/snippet}
<style>
.annual-summary{line-height:1.8;color:var(--prose);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
section{border-top:1px solid var(--line-divider);padding:1.75rem 0}
.annual-summary h3,.annual-summary h4{color:var(--ink);line-height:1.5;font-weight:700}
.annual-summary h3{font-size:1.28rem;margin:0 0 .86rem}
h3 span{color:var(--muted-ink);font-weight:400;margin-inline-start:.5em;font-size:.91rem}
p,small,figcaption,time,dt{color:var(--muted-ink);font-size:.87rem}
p{max-width:47em;line-height:1.9;margin:.35rem 0}
article+article{margin-top:1.2rem}
.annual-summary h4{font-size:1.04rem;margin:.5rem 0}
ol{list-style:none;padding:0;margin:0}
li,.work{display:grid;grid-template-columns:3.35rem 1fr;gap:.5rem;align-items:baseline;margin:.56rem 0;font-size:.96rem}
.work p{line-height:1.9;color:var(--prose);font-size:.93rem;margin:.5rem 0 .86rem}
.work a{color:var(--action)}
details{margin-top:.8rem}
a{color:inherit;text-decoration:none}
summary{cursor:pointer;color:var(--action);font-size:.9rem}
a:hover,summary:hover{text-decoration:underline;text-underline-offset:.24rem;color:var(--action)}
dl,.months{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:1rem 0;gap:.6rem}
dd{margin:0;font-size:1.6rem;font-weight:650;line-height:1.42;color:var(--ink)}
dd small{font-weight:400}
figure{margin:1.6rem 0}
.months{grid-template-columns:repeat(12,minmax(0,1fr));align-items:end;margin:.6rem 0}
.months div{display:flex;flex-direction:column;align-items:center;gap:.24rem}
.months span{display:block;width:min(92%,2.2rem);background:color-mix(in srgb,var(--primary) 62%,var(--card-bg));border-radius:.28rem .28rem 0 0;min-height:2px}
.months small{font-size:.81rem}
@media(max-width:520px){li,.work{grid-template-columns:2.8rem 1fr;gap:.5rem}.months{gap:.24rem}.work p{font-size:.96rem}dl{gap:.25rem}}
</style>

<script lang="ts">
import { onMount } from "svelte";
import type { YearReport } from "@/lib/annual-report";
import AnnualSummary from "./AnnualSummary.svelte";

let data = $state.raw<YearReport | null>(null);
let message = $state("正在读取年度报告…");
let ticket = 0;
function clear() {
	ticket++;
	data = null;
}
async function load() {
	const t = ++ticket;
	const token = location.hash.slice(1);
	if (!/^[a-f0-9]{64}$/.test(token)) {
		clear();
		message = "分享链接无效或已撤销。";
		return;
	}
	try {
		const r = await fetch("/api/year/shared", {
			method: "POST",
			credentials: "omit",
			cache: "no-store",
			referrerPolicy: "no-referrer",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ token }),
		});
		if (t !== ticket) return;
		if (!r.ok) {
			clear();
			message =
				r.status === 404
					? "分享链接无效或已撤销。"
					: "暂时无法获取最新报告，请稍后刷新。";
			return;
		}
		const report = await r.json();
		if (t === ticket) data = report;
	} catch {
		if (t === ticket) {
			clear();
			message = "暂时无法获取最新报告，请稍后刷新。";
		}
	}
}
onMount(() => {
	const visible = () => {
		clear();
		if (!document.hidden) void load();
	};
	const timer = setInterval(() => {
		if (!document.hidden && data) void load();
	}, 30000);
	window.addEventListener("hashchange", visible);
	window.addEventListener("pagehide", clear);
	window.addEventListener("pageshow", visible);
	window.addEventListener("online", visible);
	document.addEventListener("visibilitychange", visible);
	void load();
	return () => {
		clearInterval(timer);
		window.removeEventListener("hashchange", visible);
		window.removeEventListener("pagehide", clear);
		window.removeEventListener("pageshow", visible);
		window.removeEventListener("online", visible);
		document.removeEventListener("visibilitychange", visible);
		clear();
	};
});
</script>
{#if data}
 <h1>{data.year} 年度报告</h1>
 <p>仅显示分享者选定的栏目。</p>
 <AnnualSummary report={data}/>
{:else}<p role="status">{message}</p>{/if}
<style>
 h1{font-size:clamp(1.7rem,4.5vw,2.2rem);line-height:1.38;color:var(--ink);margin:0}
 p{color:var(--muted-ink);margin:.65rem 0 1.65rem;font-size:.94rem}
</style>

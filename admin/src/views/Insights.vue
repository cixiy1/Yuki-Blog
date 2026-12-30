<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { api } from "../lib/api";
import PageHeader from "../components/PageHeader.vue";
type Counts = { starts: number; finishes: number };
type Group = { label: string; n: number };
type Report = {
	from: string;
	to: string;
	trend: (Counts & { day: string })[];
	top: (Counts & { slug: string; title: string })[];
	regions: Group[];
	sources: Group[];
};
const data = ref<Report>();
const busy = ref(false);
const error = ref("");
const cursor = ref(0);
const today = (offset: number) =>
	new Date(Date.now() + 8 * 3600000 - offset * 86400000).toISOString().slice(0, 10);
const from = ref(today(29));
const to = ref(today(0));
const current = computed(() => data.value?.trend[cursor.value]);
const maximum = computed(() => Math.max(1, ...(data.value?.trend.map((i) => i.starts) ?? [])));
const totals = computed(() =>
	data.value?.trend.reduce(
		(r, o) => ({ starts: r.starts + o.starts, finishes: r.finishes + o.finishes }),
		{ starts: 0, finishes: 0 },
	),
);
const names = new Intl.DisplayNames("zh-CN", { type: "region" });
const sources: Record<string, string> = {
	internal: "站内",
	search: "搜索引擎",
	referral: "外部链接",
	direct: "直接或未提供",
};
function label(key: string) {
	if (key === "other") return "其他或未知";
	return sources[key] ?? (/^[A-Z]{2}$/.test(key) ? (names.of(key) ?? key) : "未分类");
}
const percentage = (v: Counts) =>
	v.starts ? `${((100 * v.finishes) / v.starts).toFixed(1)}%` : "—";
function path(key: keyof Counts) {
	const rows = data.value?.trend ?? [];
	return rows
		.map(
			(item, i) =>
				`${i ? "L" : "M"}${(i * 1000) / Math.max(1, rows.length - 1)},${174 - (166 * item[key]) / maximum.value}`,
		)
		.join(" ");
}
const focusX = computed(
	() => (cursor.value * 1000) / Math.max(1, (data.value?.trend.length ?? 1) - 1),
);
async function read(days?: number) {
	if (busy.value) return;
	if (days) {
		from.value = today(days - 1);
		to.value = today(0);
	}
	busy.value = true;
	error.value = "";
	try {
		const query = new URLSearchParams({ from: from.value, to: to.value });
		const result = await api.get<Report>(`/api/insights?${query}`);
		data.value = result;
		cursor.value = result.trend.length - 1;
	} catch (e) {
		data.value = undefined;
		error.value = e instanceof Error ? e.message : "无法读取分析数据";
	} finally {
		busy.value = false;
	}
}
onMounted(() => read());
</script>
<template>
	<PageHeader title="数据分析" desc="公开文章的访问与阅读情况，按北京时间统计。">
		<template #actions
			><button
				v-for="n in [7, 30, 90]"
				:key="n"
				:disabled="busy"
				class="btn-ghost"
				:aria-pressed="data?.from === today(n - 1) && data?.to === today(0)"
				@click="read(n)"
			>
				近 {{ n }} 天
			</button></template
		>
	</PageHeader>
	<form class="range" @submit.prevent="read()">
		<input type="date" aria-label="起始日期" required v-model="from" :max="to || today(0)" />
		<span>至</span
		><input type="date" aria-label="结束日期" required v-model="to" :max="today(0)" :min="from" />
		<button type="submit" class="btn-regular" :disabled="busy">
			{{ busy ? "正在读取…" : "查看" }}
		</button>
	</form>
	<p v-if="error" role="alert">{{ error }}</p>
	<div v-if="data && totals" class="report" :aria-busy="busy">
		<section class="chart">
			<div class="metrics">
				<div>
					文章访问<strong>{{ totals.starts.toLocaleString() }}</strong>
				</div>
				<div>
					读至末尾<strong>{{ totals.finishes.toLocaleString() }}</strong>
				</div>
				<div>
					完成率<strong>{{ percentage(totals) }}</strong>
				</div>
			</div>
			<h2>访问趋势</h2>
			<template v-if="totals.starts && current">
				<div class="legend">
					<time>{{ current.day }}</time
					><span>访问 {{ current.starts }}</span
					><span>读至末尾 {{ current.finishes }}</span>
				</div>
				<div class="plot">
					<svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
						<g stroke="var(--line-divider)">
							<path v-for="y in [8, 91, 174]" :key="y" :d="'M0 ' + y + 'H1000'" />
						</g>
						<path
							:d="path('starts') + ' L1000 174 L0 174 Z'"
							fill="var(--primary)"
							opacity=".08"
							v-if="data.trend.length > 1"
						/>
						<path :d="path('starts')" class="line" stroke="var(--primary)" />
						<path :d="path('finishes')" class="line" stroke="var(--fg-50)" stroke-dasharray="4 4" />
						<path :d="'M' + focusX + ' 0V178'" stroke="var(--fg-30)" />
					</svg>
					<i
						v-for="k in ['starts', 'finishes'] as const"
						:key="k"
						:class="k"
						:style="{
							left: focusX / 10 + '%',
							top: (174 - (166 * current[k]) / maximum) / 1.8 + '%',
						}"
					></i>
					<input
						type="range"
						aria-label="查看每日数据"
						:aria-valuetext="
							current.day + '，访问 ' + current.starts + '，读至末尾 ' + current.finishes
						"
						min="0"
						:max="data.trend.length - 1"
						v-model.number="cursor"
					/>
				</div>
				<div class="dates">
					<time>{{ data.from }}</time
					><time>{{ data.to }}</time>
				</div>
				<details>
					<summary>查看每日明细</summary>
					<div class="scroll">
						<div class="row" v-for="d in data.trend" :key="d.day">
							<time>{{ d.day }}</time
							><span>{{ d.starts }} 次访问</span><span>{{ d.finishes }} 次读至末尾</span>
						</div>
					</div>
				</details>
			</template>
			<p v-else class="empty">所选日期内没有公开文章的访问记录。新统计从启用之日开始。</p>
		</section>
		<section v-if="data.top.length">
			<h2>热门文章</h2>
			<div class="row muted"><span>文章</span><span>访问</span><span>完成率</span></div>
			<div v-for="(item, i) in data.top" :key="item.slug" class="row">
				<a
					target="_blank"
					rel="noopener"
					:href="'/posts/' + item.slug.split('/').map(encodeURIComponent).join('/') + '/'"
					><small>{{ String(i + 1).padStart(2, "0") }}</small
					>{{ item.title }}</a
				>
				<span>{{ item.starts.toLocaleString() }}</span
				><span>{{ percentage(item) }}</span>
			</div>
		</section>
		<div class="split" v-if="totals.starts">
			<section
				v-for="group in [
					{ title: '访问来源', list: data.sources },
					{ title: '访客地域', list: data.regions },
				]"
				:key="group.title"
			>
				<h2>{{ group.title }}</h2>
				<div class="bar" v-for="r in group.list" :key="r.label">
					<span>{{ label(r.label) }}</span
					><span>{{ r.n.toLocaleString() }} · {{ ((100 * r.n) / totals.starts).toFixed(1) }}%</span>
					<div><b :style="{ width: (100 * r.n) / totals.starts + '%' }"></b></div>
				</div>
			</section>
		</div>
		<aside>
			<h2>统计口径</h2>
			<p>
				每次打开公开文章计一次访问。重复打开会重复计数，和站点统计页的去重浏览量口径不同。访问期间前台累计停留至少
				10 秒，且正文末尾曾进入视口，计为一次完成。完成率只能估计阅读行为。
			</p>
			<p>
				来源只保留类别。地域按访问次数汇总，少于 3
				次的国家或地区合并到“其他或未知”。已撤回的文章移出排行，保留历史汇总。浏览器禁止跟踪或拦截请求时会漏计。
			</p>
		</aside>
	</div>
</template>
<style scoped>
.range,
.legend,
.dates,
.metrics,
.row,
.bar {
	display: flex;
	align-items: center;
	gap: 0.7rem;
	flex-wrap: wrap;
}
.range {
	margin-bottom: 1.25rem;
	font-size: 0.84rem;
}
input[type="date"] {
	border: 1px solid var(--line-divider);
	background: transparent;
	color: inherit;
	min-width: 0;
	border-radius: 0.6rem;
	padding: 0.5rem;
	font: inherit;
}
button[aria-pressed="true"] {
	color: var(--accent-text);
	background: var(--btn-regular-bg);
}
.report {
	font-variant-numeric: tabular-nums;
	font-size: 0.89rem;
	line-height: 1.65;
	color: var(--fg-75);
}
section {
	padding: 1.5rem 0;
	border-top: 1px solid var(--line-divider);
	min-width: 0;
}
h2 {
	color: var(--fg-90);
	font-size: 1.1rem;
	margin: 0 0 0.9rem;
}
.metrics {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	margin-bottom: 2rem;
	gap: 0.8rem;
}
.metrics > div + div {
	border-left: 1px solid var(--line-divider);
	padding-left: 10%;
}
strong {
	display: block;
	font-size: clamp(1.28rem, 3vw, 2.15rem);
	color: var(--fg-90);
	letter-spacing: -0.04em;
}
.legend,
.dates,
aside,
.muted,
summary,
.empty {
	font-size: 0.82rem;
	color: var(--fg-75);
}
.legend time {
	margin-right: auto;
}
.legend span::before {
	display: inline-block;
	content: "";
	margin-right: 0.4rem;
	width: 0.6rem;
	height: 0.6rem;
	background: var(--primary);
	border-radius: 50%;
}
.legend span:last-child::before,
.plot .finishes {
	background: var(--fg-50);
}
.plot {
	position: relative;
	margin: 0.5rem 0.3rem;
	height: 180px;
}
.plot svg {
	height: 100%;
	width: 100%;
	overflow: visible;
}
.line {
	fill: none;
	stroke-width: 2.2;
	stroke-linejoin: round;
	vector-effect: non-scaling-stroke;
}
.plot input {
	position: absolute;
	inset: 0;
	height: 100%;
	width: 100%;
	opacity: 0;
	cursor: crosshair;
	margin: 0;
}
.plot:focus-within {
	outline: 2px solid var(--accent-text);
	outline-offset: 4px;
}
.plot i {
	position: absolute;
	width: 10px;
	height: 10px;
	border: 2px solid var(--card-bg);
	background: var(--primary);
	border-radius: 100%;
	transform: translate(-50%, -50%);
}
.dates,
.bar {
	justify-content: space-between;
}
summary {
	margin-top: 1rem;
	cursor: pointer;
}
.scroll {
	max-height: 22rem;
	overflow: auto;
}
.row {
	padding: 0.75rem 0;
	border-bottom: 1px solid var(--line-divider);
	flex-wrap: nowrap;
}
.row a,
.row > :first-child {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}
.row a {
	display: flex;
	gap: 1rem;
	color: var(--fg-90);
}
.row a:hover {
	color: var(--accent-text);
}
small {
	white-space: nowrap;
	flex: none;
	color: var(--fg-50);
}
.row span:not(:first-child) {
	min-width: 4.2em;
	text-align: right;
}
.row:last-child {
	border-bottom: none;
}
.split {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 3rem;
}
.bar {
	gap: 0.35rem;
	margin: 1rem 0;
}
.bar > div {
	width: 100%;
	height: 0.28rem;
	border-radius: 1rem;
	background: var(--btn-regular-bg);
}
.bar b {
	height: 100%;
	display: block;
	border-radius: inherit;
	background: var(--primary);
}
aside {
	padding: 1rem 0;
	border-top: 1px solid var(--line-divider);
}
aside p {
	margin: 0.3rem 0;
}
@media (max-width: 640px) {
	.split {
		grid-template-columns: 1fr;
		gap: 0;
	}
	.range {
		gap: 0.35rem;
	}
	.range input {
		font-size: 0.76rem;
		max-width: 39%;
	}
	.metrics {
		gap: 0.4rem;
		font-size: 0.8rem;
	}
	.row {
		gap: 0.5rem;
	}
	.row a {
		gap: 0.5rem;
	}
	.legend {
		gap: 0.4rem;
		font-size: 0.78rem;
	}
}
</style>

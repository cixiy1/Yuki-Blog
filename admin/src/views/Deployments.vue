<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import PageHeader from "../components/PageHeader.vue";
import { api } from "../lib/api";

interface State {
	head: { sha: string; message: string; date: string } | null;
	build: { sha: string | null; builtAt: string | null };
	checks: { name: string; status: string; updatedAt: string | null }[];
	warning: string;
	oauthReady: boolean;
}
const data = ref<State>();
const busy = ref(false);
const error = ref("");
const last = ref("");
const status = computed(() => {
	if (!data.value?.build.sha || !data.value.head) return "暂时无法比较版本";
	return data.value.head.sha === data.value.build.sha
		? "当前站点已运行最新提交"
		: "当前站点与 main 版本不同";
});
const labels: Record<string, string> = {
	success: "通过",
	failure: "失败",
	error: "错误",
	pending: "等待中",
	queued: "排队中",
	in_progress: "构建中",
	cancelled: "已取消",
	neutral: "无结论",
	skipped: "已跳过",
	timed_out: "超时",
};
function time(value: string | null) {
	return value ? new Date(value).toLocaleString() : "时间未知";
}
async function refresh() {
	if (busy.value || document.hidden) return;
	busy.value = true;
	error.value = "";
	try {
		data.value = await api.get<State>("/api/admin/deployment");
		last.value = new Date().toLocaleTimeString();
	} catch (e) {
		error.value = e instanceof Error ? e.message : "读取失败";
	} finally {
		busy.value = false;
	}
}
let timer: number | undefined;
onMounted(() => {
	void refresh();
	timer = window.setInterval(() => {
		if (data.value?.head && data.value.head.sha !== data.value.build.sha) void refresh();
	}, 60000);
	window.addEventListener("focus", refresh);
});
onBeforeUnmount(() => {
	window.clearInterval(timer);
	window.removeEventListener("focus", refresh);
});
</script>

<template>
	<PageHeader
		title="发布状态"
		desc="对比 main 与当前站点的构建标记。版本不一致时，每分钟刷新一次。"
	>
		<template #actions
			><button :disabled="busy" class="btn-regular" @click="refresh">
				{{ busy ? "读取中…" : "刷新" }}
			</button></template
		>
	</PageHeader>
	<p v-if="error" role="alert">{{ error }}</p>
	<template v-if="data">
		<section class="card-base">
			<header>
				<h2>{{ status }}</h2>
				<small>上次检查 {{ last }}</small>
			</header>
			<div class="pair">
				<div>
					<small>仓库最新提交</small>
					<template v-if="data.head">
						<h3>
							<a
								:href="'https://github.com/cixiy1/Yuki-Blog/commit/' + data.head.sha"
								target="_blank"
								rel="noopener"
								>{{ data.head.sha.slice(0, 8) }} ↗</a
							>
						</h3>
						<p>{{ data.head.message }}</p>
						<small>{{ time(data.head.date) }}</small>
					</template>
					<p v-else>未读取到提交</p>
				</div>
				<div>
					<small>当前站点</small>
					<h3>{{ data.build.sha?.slice(0, 8) || "无版本标记" }}</h3>
					<p>{{ time(data.build.builtAt) }}</p>
					<small>{{ data.build.sha ? "构建时间" : "等待带有版本标记的构建" }}</small>
				</div>
			</div>
		</section>
		<section class="card-base">
			<h2>构建检查</h2>
			<p v-if="data.warning" role="status">{{ data.warning }}</p>
			<p v-if="!data.checks.length">没有可显示的检查记录。</p>
			<div class="check" v-for="(check, i) of data.checks" :key="i">
				<span>{{ check.name }}</span
				><small v-if="check.updatedAt">{{ time(check.updatedAt) }}</small
				><b>{{ labels[check.status] ?? check.status }}</b>
			</div>
		</section>
		<section class="card-base">
			<header>
				<h2>GitHub 登录</h2>
				<a href="#/settings/integrations">集成设置 →</a>
			</header>
			<p>
				{{
					data.oauthReady
						? "授权参数已配置。实际登录和回调仍需使用账号验证。"
						: "授权参数不完整。请检查 Client ID、Client Secret 和 AUTH_PEPPER。"
				}}
			</p>
		</section>
	</template>
</template>
<style scoped>
section {
	padding: 1.35rem;
	margin-bottom: 1rem;
	color: var(--fg-75);
	font-size: 0.9rem;
	overflow-wrap: anywhere;
}
h2,
h3 {
	color: var(--fg-90);
	margin: 0;
	font-size: 1.05rem;
}
h3 {
	margin-top: 0.5rem;
	font: 600 1.25rem monospace;
}
small {
	color: var(--fg-60);
}
a {
	color: var(--primary);
}
header,
.check {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	flex-wrap: wrap;
}
.pair {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
	gap: 1rem;
	margin-top: 1rem;
}
.pair > div {
	background: var(--btn-plain-bg-hover);
	border-radius: 1rem;
	padding: 1rem;
}
.check {
	padding: 0.8rem 0;
	border-bottom: 1px solid var(--line-divider);
}
.check span {
	margin-right: auto;
}
</style>

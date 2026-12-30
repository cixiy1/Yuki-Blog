<script setup lang="ts">
import { ref, onMounted, watch } from "vue";
import { diffLines, type Change } from "diff";
import { api } from "../lib/api";
import { formatTime } from "../lib/posts";

const props = defineProps<{
	post?: number;
	slug?: string;
	documentId?: number;
	base: string | number;
	readOnly?: boolean;
}>();
const emit = defineEmits<{ close: []; restored: [] }>();
const endpoint = props.documentId
	? `/api/me/library/${props.documentId}/versions`
	: "/api/me/versions";
const query = props.documentId
	? "?doc=1"
	: props.slug
		? "?slug=" + encodeURIComponent(props.slug)
		: "?post=" + props.post;
type Version = {
	rev: string;
	author: string;
	title: string;
	saved_at: string;
	restored_from?: number;
	editor_uid?: number;
};
const items = ref<Version[]>([]),
	from = ref(""),
	to = ref(""),
	message = ref("");
const lines = ref<Change[]>([]);
const busy = ref(false),
	more = ref(false),
	ready = ref(false);
const dialog = ref<HTMLDialogElement>();
let page = 0;
let turn = 0;
const label = (v: Version) =>
	`${v.rev.length > 12 ? v.rev.slice(0, 9) : "v" + v.rev} · ${formatTime(v.saved_at)} · ${v.author}${v.restored_from == null ? "" : " · 恢复自 v" + v.restored_from}`;
async function load() {
	busy.value = true;
	try {
		const res = await api.get<{ items: Version[]; more: boolean }>(
			endpoint + query + "&page=" + (page + 1),
		);
		page++;
		items.value.push(...res.items);
		more.value = res.more;
		if (page === 1 && res.items.length) {
			to.value = res.items[0].rev;
			from.value = (res.items[1] || res.items[0]).rev;
		}
	} catch (e) {
		message.value = e instanceof Error ? e.message : "读取记录失败";
	} finally {
		busy.value = false;
	}
}
watch([from, to], async () => {
	const token = ++turn;
	ready.value = false;
	lines.value = [];
	message.value = "";
	try {
		const [a, b] = await Promise.all(
			[from.value, to.value].map((rev) =>
				api.get<{ text: string }>(endpoint + query + "&version=" + encodeURIComponent(rev)),
			),
		);
		if (token !== turn) return;
		const difference = diffLines(a.text, b.text, { timeout: 400, maxEditLength: 4500 });
		lines.value = difference ?? [
			{ added: false, removed: true, value: a.text, count: 1 },
			{ added: true, removed: false, value: b.text, count: 1 },
		];
		ready.value = true;
	} catch (e) {
		if (token === turn) message.value = e instanceof Error ? e.message : "对比失败";
	}
});
async function restore() {
	if (
		!ready.value ||
		busy.value ||
		props.readOnly ||
		!confirm(
			"将所选基准版本恢复为新版本。" +
				(props.slug ? "这会提交到仓库并触发构建。" : "") +
				"继续吗？",
		)
	)
		return;
	busy.value = true;
	try {
		await api.post(endpoint + "/restore", {
			post: props.post,
			slug: props.slug,
			version: from.value,
			base: props.base,
		});
		emit("restored");
	} catch (e) {
		message.value = e instanceof Error ? e.message : "恢复失败";
	} finally {
		busy.value = false;
	}
}
onMounted(() => {
	dialog.value?.showModal();
	void load();
});
</script>
<template>
	<dialog ref="dialog" aria-labelledby="history-title" @cancel.prevent="!busy && emit('close')">
		<header>
			<h2 id="history-title">版本历史</h2>
			<button class="btn-ghost" :disabled="busy" @click="emit('close')">关闭</button>
		</header>
		<p>
			选择两次保存进行对照。<b class="added">＋ 新增</b>
			<b class="removed">− 删除</b>。恢复时保留当前地址、发布状态与访问权限。
		</p>
		<div class="pair">
			<label
				>基准版本<select v-model="from" :disabled="busy">
					<option v-for="row in items" :key="row.rev" :value="row.rev">{{ label(row) }}</option>
				</select></label
			>
			<label
				>对比版本<select v-model="to" :disabled="busy">
					<option v-for="row in items" :key="row.rev" :value="row.rev">{{ label(row) }}</option>
				</select></label
			>
		</div>
		<p role="alert" v-if="message">{{ message }}</p>
		<section aria-label="版本差异" v-if="ready">
			<pre
				v-for="(line, i) in lines"
				:key="i"
				:class="{ added: line.added, removed: line.removed }"
			><b>{{line.added?"+":line.removed?"−":" "}}</b><code>{{line.value}}</code></pre>
		</section>
		<p v-else-if="!message">{{ busy || items.length ? "正在读取版本…" : "暂无版本记录" }}</p>
		<footer>
			<button v-if="more" class="btn-ghost" :disabled="busy" @click="load">加载更早版本</button>
			<small v-if="readOnly">请先保存当前修改，或在可编辑状态下恢复。</small>
			<button
				class="btn-primary"
				v-else
				:disabled="busy || !ready || from === items[0]?.rev"
				@click="restore"
			>
				恢复基准版本
			</button>
		</footer>
	</dialog>
</template>
<style scoped>
dialog {
	width: min(940px, 96vw);
	margin: auto;
	max-height: 92dvh;
	border: 1px solid var(--line-color);
	background: var(--card-bg);
	color: var(--fg-90);
	padding: 1.25rem;
	border-radius: 18px;
}
dialog::backdrop {
	background: #12172a66;
}
header,
footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.75rem;
	flex-wrap: wrap;
}
footer {
	justify-content: flex-end;
	margin-top: 1rem;
}
p {
	margin: 0.8rem 0;
	font-size: 0.9rem;
	line-height: 1.8;
	color: var(--fg-75);
}
[role="alert"] {
	color: #c65050;
}
.pair {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 0.8rem;
}
label {
	min-width: 0;
	font-size: 0.84rem;
	color: var(--fg-75);
}
select {
	display: block;
	width: 100%;
	border-radius: 0.6rem;
	border: 1px solid var(--line-color);
	padding: 0.65rem;
	margin-top: 0.35rem;
	color: var(--fg-90);
	background: var(--card-bg);
}
section {
	height: 46dvh;
	overflow: auto;
	margin-top: 1rem;
	border: 1px solid var(--line-color);
	border-radius: 0.7rem;
}
pre {
	display: flex;
	margin: 0;
	padding: 0.1rem 0.75rem;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	font: 13px/1.75 monospace;
}
pre b {
	min-width: 1.6em;
}
.added {
	background: #28bd6c28;
}
.removed {
	background: #ed667330;
}
@media (max-width: 580px) {
	.pair {
		grid-template-columns: 1fr;
	}
	section {
		height: 40dvh;
	}
}
</style>

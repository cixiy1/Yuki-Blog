<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import PageHeader from "../components/PageHeader.vue";
import { api } from "../lib/api";
import { isAdmin, user } from "../lib/auth";
import {
	fence,
	listWidgets,
	sampleWidget,
	themedFrame,
	type Widget,
	type WidgetRow,
	widgetApi,
} from "../lib/widget";
import { guardChanges } from "../router";

const items = ref<WidgetRow[]>([]);
const selected = ref<WidgetRow>();
const edit = ref<Widget>();
const initial = ref("");
const busy = ref(false);
const note = ref("");
const error = ref("");
const labels: Record<string, string> = {
	draft: "草稿",
	pending: "待审核",
	publishing: "提交中",
	published: "已发布",
	rejected: "已退回",
	archived: "已归档",
};
const own = computed(() => !selected.value || selected.value.uid === user.value?.uid);
const dirty = computed(() => !!edit.value && initial.value !== JSON.stringify(edit.value));
guardChanges(dirty);
const preview = computed(() => {
	try {
		return edit.value ? themedFrame(edit.value) : "";
	} catch {
		return "";
	}
});
const sources = computed({
	get: () => edit.value?.imports.join("\n") ?? "",
	set: (value: string) => {
		if (edit.value)
			edit.value.imports = value
				.split("\n")
				.map((item) => item.trim())
				.filter(Boolean);
	},
});
const refId = computed(() =>
	selected.value ? `${selected.value.uid}/${selected.value.name}` : "",
);
function begin(row?: WidgetRow) {
	if (dirty.value && !confirm("放弃当前更改？")) return;
	error.value = note.value = "";
	selected.value = row;
	edit.value = JSON.parse(JSON.stringify(row?.source ?? sampleWidget()));
	initial.value = JSON.stringify(edit.value);
}
async function run(action: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	error.value = note.value = "";
	try {
		await action();
	} catch (e) {
		error.value = e instanceof Error ? e.message : "请求失败";
	} finally {
		busy.value = false;
	}
}
async function refresh(id?: number) {
	items.value = (await listWidgets()).items;
	if (!id) return;
	initial.value = JSON.stringify(edit.value);
	const row = items.value.find((item) => item.id === id);
	if (row) begin(row);
	else {
		edit.value = undefined;
		selected.value = undefined;
	}
}
function save(submit = false) {
	void run(async () => {
		const { id } = await api.post<{ id: number }>(widgetApi, {
			source: edit.value,
			id: selected.value?.id,
			revision: selected.value?.revision,
			submit,
		});
		await refresh(id);
		note.value = submit ? "已提交审核。" : "草稿已保存。";
	});
}
function review(approve: boolean) {
	const row = selected.value;
	if (!row) return;
	if (approve && !confirm("确认已检查源码？通过后会提交到 main 并触发构建。")) return;
	const reason = approve ? "" : prompt("退回说明");
	if (reason === null) return;
	void run(async () => {
		await api.post(`${widgetApi}/${row.id}/review`, {
			revision: row.revision,
			approve,
			note: reason,
		});
		await refresh(row.id);
		note.value = approve ? "已写入仓库，等待构建。" : "已退回。";
	});
}
function archive() {
	const row = selected.value;
	if (!row || !confirm("归档后保留已发布文件，现有文章仍可使用。确认归档？")) return;
	void run(async () => {
		await api.delete(`${widgetApi}/${row.id}`, { revision: row.revision });
		await refresh(row.id);
	});
}
onMounted(() => run(() => refresh()));
</script>
<template>
	<div>
		<PageHeader
			title="我的组件"
			desc="在隔离的预览框中组合 HTML、CSS、JavaScript 和 JSON 数据。提交审核后由管理员发布。"
		>
			<template #actions
				><button class="btn-primary" :disabled="busy" @click="begin()">新建组件</button></template
			>
		</PageHeader>
		<p v-if="error" role="alert">{{ error }}</p>
		<p v-if="note" role="status">{{ note }}</p>
		<div class="layout">
			<aside class="card-base">
				<h2>组件列表</h2>
				<p v-if="!items.length">
					{{ busy ? "读取中…" : "还没有组件。新建时会填入可修改的示例。" }}
				</p>
				<button
					v-for="item in items"
					:key="item.id"
					:disabled="busy"
					:class="item.id === selected?.id ? 'btn-regular' : 'btn-ghost'"
					@click="begin(item)"
				>
					<span>{{ item.name }}</span
					><small>{{ labels[item.state] }} · {{ item.uid }}</small>
				</button>
			</aside>
			<section v-if="edit" class="card-base main">
				<p v-if="selected?.note">审核意见　{{ selected.note }}</p>
				<fieldset :disabled="busy || !own">
					<div class="fields">
						<label
							>组件名<input
								class="field"
								v-model="edit.name"
								:disabled="!!selected"
								placeholder="StatCard"
						/></label>
						<label
							>高度（px）<input
								class="field"
								type="number"
								min="100"
								max="2000"
								v-model.number="edit.height"
						/></label>
					</div>
					<label
						>追加已发布的子组件（每行一个本人目录内的路径）
						<textarea
							class="field"
							rows="2"
							v-model.lazy="sources"
							placeholder="./OtherCard.astro"
						/>
					</label>
					<div class="fields">
						<label>HTML<textarea class="field" v-model="edit.html" rows="6" /></label>
						<label>样式<textarea class="field" v-model="edit.css" rows="6" /></label>
						<label
							>JavaScript（用 data 读取数据）<textarea class="field" v-model="edit.js" rows="6" />
						</label>
						<label>数据 · JSON<textarea class="field" v-model="edit.data" rows="6" /></label>
					</div>
				</fieldset>
				<h2>实时预览 · 当前组件</h2>
				<iframe
					v-if="preview"
					sandbox="allow-scripts"
					referrerpolicy="no-referrer"
					title="组件预览"
					:srcdoc="preview"
					:height="Math.max(100, Math.min(edit.height, 800))"
				></iframe>
				<p v-else role="alert">请检查 JSON 格式。</p>
				<div class="buttons" v-if="own">
					<button class="btn-regular" :disabled="busy || !preview" @click="save()">保存草稿</button>
					<button class="btn-primary" :disabled="busy || !preview" @click="save(true)">
						提交审核
					</button>
					<button
						class="btn-ghost"
						:disabled="busy || dirty"
						v-if="selected && selected.state !== 'archived'"
						@click="archive"
					>
						归档
					</button>
				</div>
				<div class="buttons" v-if="isAdmin && selected?.state === 'pending'">
					<button class="btn-primary" :disabled="busy || dirty || !preview" @click="review(true)">
						通过并发布
					</button>
					<button class="btn-ghost" :disabled="busy || dirty" @click="review(false)">退回</button>
				</div>
				<template v-if="selected?.sha"
					><h2>Markdown 引用</h2>
					<pre>{{ fence("yuki-widget", refId) }}</pre>
					<h2>MDX 导入</h2>
					<pre>
import Widget from "@/components/user/{{ refId }}.astro"{{ "\n\n" }}&lt;Widget /&gt;</pre>
				</template>
			</section>
			<section v-else class="card-base">
				<h2>组件使用方式</h2>
				<p>
					从左侧选择组件或新建。组件脚本无法访问管理端会话，网络请求和外部模块不可用。子组件按填写顺序显示在下方。
				</p>
				<p>发布后，可复制 Markdown 围栏到文章中，也可以在 MDX 中导入组件。</p>
			</section>
		</div>
	</div>
</template>
<style scoped>
.layout {
	display: grid;
	grid-template-columns: minmax(12rem, 20%) minmax(0, 1fr);
	align-items: start;
	gap: 1rem;
	color: var(--fg-75);
	font-size: 0.9rem;
}
.main,
aside,
fieldset,
label {
	display: grid;
	gap: 0.8rem;
	min-width: 0;
}
h2,
p {
	margin: 0.3rem 0;
	font-size: 0.92rem;
	line-height: 1.7;
}
[role="alert"] {
	color: #cf5260;
}
aside button {
	display: grid;
	gap: 0.3rem;
	justify-items: start;
	overflow-wrap: anywhere;
	text-align: left;
	min-width: 0;
}
.card-base {
	padding: 1.1rem;
}
fieldset {
	margin: 0;
	padding: 0;
	border: 0;
}
.fields {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 0.8rem;
}
label {
	gap: 0.35rem;
}
pre,
textarea {
	font: 0.83rem/1.55 monospace;
	resize: vertical;
	overflow: auto;
}
pre {
	background: var(--btn-plain-bg-hover);
	border-radius: 0.8rem;
	padding: 1rem;
	margin: 0;
}
iframe {
	border: 1px solid var(--line-divider);
	border-radius: 0.9rem;
	width: 100%;
}
.buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 0.6rem;
}
@media (max-width: 780px) {
	.layout,
	.fields {
		grid-template-columns: minmax(0, 1fr);
	}
}
</style>

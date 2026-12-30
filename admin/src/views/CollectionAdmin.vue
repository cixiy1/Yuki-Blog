<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import LoadingState from "../components/LoadingState.vue";
import MediaPickerDialog from "../components/MediaPickerDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import { api } from "../lib/api";
import { guardChanges, route } from "../router";

interface Fields {
	published: string;
	pinned?: boolean;
	location?: string;
	title?: string;
	draft?: boolean;
	order?: number | string;
	description?: string;
	image?: string;
	tags?: string[];
	status?: string;
	lang?: string;
	link?: Array<{ label: string; icon?: string; value: string }>;
}
interface Entry {
	sha: string | null;
	data: Fields;
	body: string;
	file: string;
}
const project = route.value.name === "projects";
const title = project ? "项目" : "说说";
const base = `/api/admin/collections/${project ? "projects" : "dynamic"}`;
const files = ref<string[]>([]);
const search = ref("");
const entry = ref<Entry>();
const baseline = ref("");
const tagText = ref("");
const picking = ref(false);
const busy = ref(false);
const error = ref("");
const note = ref("");
const truncated = ref(false);
const visible = computed(() =>
	files.value.filter((f) => f.toLowerCase().includes(search.value.trim().toLowerCase())),
);
const snapshot = computed(() => JSON.stringify([entry.value, tagText.value]));
const dirty = computed(() => !!entry.value && snapshot.value !== baseline.value);
guardChanges(dirty);

function edit(row: Entry) {
	row.data.published = row.data.published.replace(" ", "T");
	if (project) row.data.link ??= [];
	entry.value = row;
	tagText.value = (row.data.tags ?? []).join(", ");
	baseline.value = snapshot.value;
}
function create() {
	const now = new Date();
	const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 19);
	error.value = note.value = "";
	edit({
		file: project ? "" : stamp.replace("T", "-").replaceAll(":", "") + ".md",
		sha: null,
		body: "",
		data: {
			published: project ? stamp.slice(0, 10) : stamp,
			...(project ? { draft: true, status: "developing" } : { pinned: false }),
		},
	});
}
async function run(action: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	error.value = note.value = "";
	try {
		await action();
	} catch (err) {
		error.value = err instanceof Error ? err.message : "请求失败";
	} finally {
		busy.value = false;
	}
}
async function load() {
	const result = await api.get<{ files: string[]; truncated: boolean }>(base);
	files.value = result.files;
	truncated.value = result.truncated;
}
function open(file: string) {
	return run(async () =>
		edit({
			...(await api.get<Omit<Entry, "file">>(base + "?file=" + encodeURIComponent(file))),
			file,
		}),
	);
}
function back() {
	if (dirty.value && !confirm("放弃当前修改并返回列表？")) return;
	entry.value = undefined;
	error.value = note.value = "";
}
function save(remove = false) {
	const row = entry.value;
	if (!row || busy.value) return;
	const file = /\.mdx?$/.test(row.file) ? row.file : row.file + ".md";
	if (
		!confirm(
			remove ? `删除 ${file}？将提交到 main，图片会保留。` : `将 ${file} 提交到 main 并触发构建？`,
		)
	)
		return;
	void run(async () => {
		const data = { ...row.data };
		if (project) {
			data.tags = tagText.value
				.split(/[,，]/)
				.map((t) => t.trim())
				.filter(Boolean);
			if (data.order === "") delete data.order;
		}
		const result = await (remove
			? api.delete<{ commit: string }>(base, { file, sha: row.sha })
			: api.put<{ commit?: string; unchanged?: boolean }>(base, { ...row, file, data }));
		entry.value = undefined;
		note.value = result.commit
			? `已${remove ? "删除" : "保存"} · 提交 ${result.commit.slice(0, 8)}`
			: "文件没有变化";
		search.value = "";
		await load();
	});
}
onMounted(() => run(load));
</script>

<template>
	<PageHeader
		:title="entry ? (entry.sha ? '编辑' : '新建') + title : title + '管理'"
		desc="保存后提交到 main，构建完成后生效。"
	>
		<template #actions>
			<button v-if="entry" class="btn-regular" :disabled="busy" @click="back">返回列表</button>
			<template v-else>
				<button class="btn-regular" :disabled="busy" @click="run(load)">刷新</button>
				<button class="btn-primary" :disabled="busy" @click="create">新建{{ title }}</button>
			</template>
		</template>
	</PageHeader>
	<p v-if="error" role="alert">{{ error }}</p>
	<p v-if="note" role="status">{{ note }}　<a href="#/deployments">查看发布状态 →</a></p>
	<form v-if="entry" class="card-base sheet" @submit.prevent="save()">
		<fieldset :disabled="busy">
			<div class="pair">
				<label
					>文件名<input
						v-model.trim="entry.file"
						class="field"
						required
						:disabled="!!entry.sha"
						placeholder="英文、数字和短横线，例如 demo.md"
				/></label>
				<label
					>发布日期<input
						v-model="entry.data.published"
						class="field"
						:type="entry.data.published.includes('T') ? 'datetime-local' : 'date'"
						:step="1"
						required
				/></label>
			</div>
			<template v-if="project">
				<label
					>项目名称<input v-model="entry.data.title" class="field" required maxlength="150"
				/></label>
				<label>简介<input v-model="entry.data.description" class="field" maxlength="1500" /></label>
				<div class="line">
					<label
						>封面<input
							v-model="entry.data.image"
							class="field"
							placeholder="相对路径、站内地址或外链"
					/></label>
					<button type="button" class="btn-regular" @click="picking = true">选择图片</button>
				</div>
				<div class="pair">
					<label
						>项目状态<input v-model="entry.data.status" class="field" list="project-states"
					/></label>
					<datalist id="project-states">
						<option value="developing">开发中</option>
						<option value="published">已发布</option>
						<option value="archived">归档</option>
					</datalist>
					<label>排序<input v-model.number="entry.data.order" type="number" class="field" /></label>
					<label>标签<input v-model="tagText" class="field" placeholder="用逗号分隔" /></label>
					<label>语言<input v-model="entry.data.lang" class="field" placeholder="zh-CN" /></label>
				</div>
				<div v-for="(link, index) in entry.data.link" :key="index" class="line links">
					<label>名称<input v-model="link.label" class="field" required /></label>
					<label>图标<input v-model="link.icon" class="field" placeholder="可选" /></label>
					<label
						>地址<input v-model="link.value" class="field" placeholder="https://" required
					/></label>
					<button type="button" class="btn-ghost" @click="entry.data.link?.splice(index, 1)">
						移除
					</button>
				</div>
				<div class="line">
					<button
						type="button"
						class="btn-regular"
						@click="entry.data.link?.push({ label: '', value: '' })"
					>
						添加链接
					</button>
					<label class="check"
						><input type="checkbox" v-model="entry.data.draft" />保留为草稿（仓库中可见）</label
					>
				</div>
			</template>
			<div v-else class="line">
				<label>位置<input v-model="entry.data.location" class="field" maxlength="100" /></label>
				<label class="check"><input type="checkbox" v-model="entry.data.pinned" />置顶</label>
			</div>
			<label
				>正文 · Markdown<textarea v-model="entry.body" class="field" rows="13" required />
			</label>
			<div class="line">
				<button type="button" v-if="entry.sha" class="btn-ghost danger" @click="save(true)">
					删除{{ title }}
				</button>
				<button class="btn-primary push" type="submit" :disabled="!dirty">
					{{ busy ? "提交中…" : "保存并提交" }}
				</button>
			</div>
		</fieldset>
	</form>
	<LoadingState v-else-if="busy" variant="list" :rows="4" label="读取仓库" />
	<div v-else-if="!error" class="card-base sheet">
		<input
			v-model="search"
			type="search"
			class="field"
			placeholder="搜索文件名"
			aria-label="搜索文件名"
		/>
		<p v-if="truncated">仓库目录不完整，请在仓库中核对遗漏的文件。</p>
		<p v-if="!visible.length">{{ search ? "没有匹配的文件" : "暂无内容" }}</p>
		<button class="row" v-for="file in visible" :key="file" @click="open(file)">
			<span>{{ file.replace(/\.mdx?$/, "") }}</span
			><span>编辑 →</span>
		</button>
	</div>
	<MediaPickerDialog
		v-if="picking && entry"
		context="site"
		:initial="entry.data.image"
		@close="picking = false"
		@select="
			entry.data.image = $event;
			picking = false;
		"
	/>
</template>

<style scoped>
.sheet {
	padding: clamp(1rem, 3vw, 1.7rem);
	color: var(--fg-75);
	font-size: 0.9rem;
}
fieldset,
label,
.pair {
	display: grid;
	gap: 0.95rem;
	min-width: 0;
}
fieldset {
	border: 0;
	margin: 0;
	padding: 0;
}
.pair {
	grid-template-columns: repeat(2, minmax(0, 1fr));
}
label {
	flex: 1;
	gap: 0.35rem;
}
.line,
.check,
.row {
	display: flex;
	align-items: center;
	gap: 0.8rem;
}
.line {
	align-items: end;
	flex-wrap: wrap;
}
.check {
	min-height: 2.5rem;
	flex: initial;
}
.push {
	margin-left: auto;
}
.row {
	padding: 1rem 0.3rem;
	background: none;
	border: 0;
	border-bottom: 1px solid var(--line-divider);
	width: 100%;
	justify-content: space-between;
	text-align: left;
	overflow-wrap: anywhere;
}
.row span:last-child {
	flex: none;
}
.row:hover,
a {
	color: var(--primary);
}
textarea {
	resize: vertical;
	line-height: 1.65;
}
.danger,
[role="alert"] {
	color: var(--danger, #c14351);
}
@media (max-width: 650px) {
	.pair,
	.links {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
}
</style>

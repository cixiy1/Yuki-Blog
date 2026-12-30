<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from "vue";
import { marked, Renderer } from "marked";
import { api, ApiError } from "../lib/api";
import { formatTime } from "../lib/posts";
import PageHeader from "../components/PageHeader.vue";
import VersionHistory from "../components/VersionHistory.vue";

type Kind = "note" | "article";
type Item = {
	id: number;
	title: string;
	updated_at: string;
	kind: Kind;
	mine: number;
	rev: number;
	author: string;
	snippet: string;
};
type Document = Item & {
	body: string;
	files: { id: number; name: string; mime: string; bytes: number }[];
	readers: { name: string; uid: number; account: string }[];
};
const base = "/api/me/library";
const active = ref<Document | null>(null),
	items = ref<Item[]>([]),
	keyword = ref(""),
	kind = ref("");
const busy = ref(false),
	more = ref(false),
	page = ref(0),
	message = ref(""),
	editing = ref(false),
	account = ref(""),
	history = ref(false);
const original = ref(""),
	loading = ref(true);
const files = ref<HTMLInputElement>();
const endpoint = computed(() => base + "/" + active.value?.id);
const docState = computed(() =>
	active.value ? JSON.stringify([active.value.title, active.value.body, active.value.kind]) : "",
);
const dirty = computed(() => !!active.value && original.value !== docState.value);
const md = new Renderer();
const escape = (txt: string) =>
	txt.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
md.html = (token) => escape(token.text);
md.image = (token) => escape(token.text);
md.link = (token) => escape(token.text);
const preview = computed(
	() =>
		`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>html{color-scheme:light dark}body{font:16px/1.9 system-ui;margin:1rem;overflow-wrap:anywhere}pre,code{white-space:pre-wrap;background:#8881}blockquote{border-left:3px solid #56ae8f;margin-left:0;padding-left:1rem}table{border-collapse:collapse}td,th{border:1px solid #8885;padding:.3rem}</style></head><body>${marked.parse(active.value?.body || "暂无正文", { async: false, renderer: md })}</body></html>`,
);
let serial = 0,
	reading = 0,
	delay = 0,
	poll = 0;
async function search() {
	const turn = ++serial;
	try {
		const data = await api.post<{ items: Item[]; more: boolean }>(base + "/find", {
			q: keyword.value,
			kind: kind.value,
			page: page.value,
		});
		if (turn === serial) {
			items.value = data.items;
			more.value = data.more;
		}
	} catch (e) {
		if (turn === serial) {
			items.value = [];
			message.value = e instanceof Error ? e.message : "读取失败";
		}
	} finally {
		if (turn === serial) loading.value = false;
	}
}
watch([keyword, kind], () => {
	page.value = 0;
	window.clearTimeout(delay);
	delay = window.setTimeout(search, 240);
});
function canLeave() {
	return !dirty.value || confirm("放弃还未保存的修改？");
}
function select(doc: Document | null) {
	active.value = doc;
	original.value = docState.value;
	editing.value = !!doc?.mine;
	account.value = "";
	history.value = false;
}
async function open(id: number, force = false) {
	if (!force && !canLeave()) return;
	const turn = ++reading;
	try {
		message.value = "";
		const result = await api.get<Document>(base + "/" + id);
		if (turn === reading) select(result);
	} catch (e) {
		if (turn === reading) {
			select(null);
			await search();
			message.value = e instanceof Error ? e.message : "读取失败";
		}
	}
}
function create() {
	if (!canLeave()) return;
	reading++;
	message.value = "";
	select({
		id: 0,
		title: "",
		body: "",
		kind: "note",
		mine: 1,
		files: [],
		readers: [],
		updated_at: "",
		rev: 0,
		author: "",
		snippet: "",
	});
}
async function act(action: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	message.value = "";
	try {
		await action();
	} catch (e) {
		message.value = e instanceof Error ? e.message : "操作失败";
	} finally {
		busy.value = false;
	}
}
async function save() {
	const doc = active.value;
	if (!doc?.mine) return;
	const value = { kind: doc.kind, title: doc.title, body: doc.body, base: doc.rev };
	await act(async () => {
		const result = doc.id
			? await api.put<{ id: number }>(endpoint.value, value)
			: await api.post<{ id: number }>(base, value);
		page.value = 0;
		await open(result.id, true);
		await search();
		if (active.value) message.value = "已保存，仅本人和已授权成员可读。";
	});
}
async function update(suffix: string, method: "delete" | "post", data?: unknown) {
	const doc = active.value;
	if (!doc?.mine || !doc.id || dirty.value) return;
	await act(async () => {
		await api[method](endpoint.value + suffix, data);
		if (suffix === "") select(null);
		else await open(doc.id, true);
		await search();
	});
}
function remove() {
	if (confirm("永久删除此文档、全部版本和附件？"))
		void update("", "delete", { base: active.value?.rev });
}
async function upload() {
	const input = files.value;
	const file = input?.files?.[0];
	if (!file || !input) return;
	input.value = "";
	if (!file.size || file.size > 1048576) {
		message.value = "请选择 1 MiB 以内的非空文件。";
		return;
	}
	const reader = new FileReader();
	const target = active.value?.id;
	reader.onload = () => {
		if (target !== active.value?.id) return;
		void update("/files", "post", { name: file.name, data: String(reader.result).split(",")[1] });
	};
	reader.onerror = () => (message.value = "无法读取附件。");
	reader.readAsDataURL(file);
}
async function check() {
	if (document.hidden || busy.value) return;
	const doc = active.value;
	if (items.value.some((i) => !i.mine)) void search();
	if (!doc || doc.mine) return;
	try {
		const state = await api.get<{ rev: number }>(endpoint.value + "/access");
		if (active.value === doc && state.rev !== doc.rev) await open(doc.id, true);
	} catch (e) {
		if (active.value !== doc) return;
		select(null);
		items.value = items.value.filter((i) => i.mine);
		message.value = e instanceof ApiError ? "访问权限已失效。" : "无法验证权限，已隐藏共享内容。";
	}
}
function guard(e: BeforeUnloadEvent) {
	if (dirty.value) {
		e.preventDefault();
		e.returnValue = "";
	}
}
function hide() {
	if (document.hidden) {
		if (active.value && !active.value.mine) editing.value = false;
	} else void check();
}
onMounted(() => {
	void search();
	poll = window.setInterval(check, 12000);
	document.addEventListener("visibilitychange", hide);
	window.addEventListener("focus", check);
	window.addEventListener("beforeunload", guard);
});
onBeforeUnmount(() => {
	serial++;
	reading++;
	window.clearInterval(poll);
	window.clearTimeout(delay);
	document.removeEventListener("visibilitychange", hide);
	window.removeEventListener("focus", check);
	window.removeEventListener("beforeunload", guard);
});
</script>
<template>
	<div>
		<PageHeader title="私人知识库" desc="笔记和私密文章独立保存。共享成员可查看正文和下载附件。"
			><template #actions
				><button class="btn-primary" :disabled="busy" @click="create">新建文档</button></template
			></PageHeader
		>
		<p v-if="message" class="notice" role="status">{{ message }}</p>
		<div class="workspace" :class="{ opened: active }">
			<aside>
				<div class="row">
					<input
						type="search"
						placeholder="搜索标题或正文"
						aria-label="搜索知识库"
						v-model="keyword"
					/>
					<select aria-label="文档类型" v-model="kind">
						<option value="">全部</option>
						<option value="note">笔记</option>
						<option value="article">私密文章</option>
					</select>
				</div>
				<p v-if="!items.length" class="muted">{{ loading ? "正在读取…" : "没有匹配的文档" }}</p>
				<button
					type="button"
					class="item"
					:disabled="busy"
					v-for="item in items"
					:key="item.id"
					:aria-pressed="active?.id === item.id"
					@click="open(item.id)"
				>
					<strong>{{ item.title }}</strong
					><span>{{ item.snippet }}</span
					><small
						>{{
							item.mine ? (item.kind === "note" ? "笔记" : "私密文章") : "来自 " + item.author
						}}
						· {{ formatTime(item.updated_at).split(" ")[0] }}</small
					>
				</button>
				<div class="row" v-if="more || page">
					<button
						class="btn-ghost"
						:disabled="!page"
						@click="
							page--;
							search();
						"
					>
						上一页</button
					><button
						class="btn-ghost"
						:disabled="!more"
						@click="
							page++;
							search();
						"
					>
						下一页
					</button>
				</div>
			</aside>
			<main v-if="active">
				<div class="row">
					<button class="btn-ghost back" @click="canLeave() && select(null)">文档列表</button>
					<template v-if="active.mine">
						<select v-model="active.kind" :disabled="busy" aria-label="保存类型">
							<option value="note">笔记</option>
							<option value="article">私密文章</option>
						</select>
						<button class="btn-ghost" @click="editing = !editing">
							{{ editing ? "预览" : "编辑" }}
						</button>
						<button v-if="active.id" class="btn-ghost" @click="history = true">版本历史</button>
						<button
							class="btn-primary"
							:disabled="busy || !dirty || !active.title.trim()"
							@click="save"
						>
							{{ busy ? "处理中…" : "保存" }}
						</button>
					</template>
					<span class="muted" v-else>共享给我 · 只读</span>
				</div>
				<template v-if="editing && active.mine">
					<input
						class="title"
						:disabled="busy"
						placeholder="文档标题"
						v-model="active.title"
						maxlength="140"
						aria-label="文档标题"
					/>
					<textarea
						v-model="active.body"
						:disabled="busy"
						placeholder="在此输入 Markdown 正文…"
						maxlength="150000"
						aria-label="文档正文"
					/>
				</template>
				<template v-else>
					<h2>{{ active.title }}</h2>
					<iframe sandbox="" title="文档预览" :srcdoc="preview" referrerpolicy="no-referrer" />
				</template>
				<p class="muted" v-if="dirty">尚未保存。保存后可管理附件与只读授权。</p>
				<section v-if="active.id && (active.mine || active.files.length)">
					<div class="row">
						<h3>附件 · {{ active.files.length }}</h3>
						<input hidden ref="files" type="file" @change="upload" />
						<button
							class="btn-ghost"
							v-if="active.mine"
							:disabled="busy || dirty"
							@click="files?.click()"
						>
							上传附件
						</button>
						<small v-if="active.mine">每份最多 20 个，单个不超过 1 MiB</small>
					</div>
					<div class="row" v-for="file in active.files" :key="file.id">
						<img
							v-if="file.mime.startsWith('image/')"
							:src="endpoint + '/files/' + file.id"
							alt=""
							width="40"
							height="40"
						/>
						<a :href="endpoint + '/files/' + file.id + '?download=1'" :download="file.name">{{
							file.name
						}}</a>
						<small>{{ Math.ceil(file.bytes / 1024) }} KiB</small>
						<button
							class="btn-ghost"
							v-if="active.mine"
							:disabled="busy || dirty"
							@click="update('/files/' + file.id, 'delete')"
						>
							移除附件
						</button>
					</div>
				</section>
				<section v-if="active.mine && active.id">
					<h3>只读共享</h3>
					<form class="row" @submit.prevent="update('/share', 'post', { account })">
						<input
							placeholder="成员登录名"
							v-model="account"
							aria-label="成员登录名"
							autocomplete="off"
						/><button class="btn-regular" :disabled="!account.trim() || dirty || busy">共享</button>
					</form>
					<div class="row" v-for="member in active.readers" :key="member.uid">
						@{{ member.account
						}}<button
							class="btn-ghost"
							@click="update('/share/' + member.uid, 'delete')"
							:disabled="dirty || busy"
						>
							收回访问权限
						</button>
					</div>
					<small>收回后，链接不再可用。对方已下载的副本无法收回。</small>
				</section>
				<button
					v-if="active.id && active.mine"
					class="btn-ghost remove"
					:disabled="dirty || busy"
					@click="remove"
				>
					删除文档
				</button>
				<VersionHistory
					v-if="history && active.mine"
					:documentId="active.id"
					:base="active.rev"
					:readOnly="dirty || busy"
					@close="history = false"
					@restored="
						open(active.id, true);
						search();
					"
				/>
			</main>
			<div class="empty" v-else>
				<h2>从一篇笔记开始</h2>
				<p>选择左侧的文档，或新建一份只对自己可见的笔记。</p>
				<button class="btn-regular" @click="create">新建笔记</button>
			</div>
		</div>
	</div>
</template>
<style scoped>
.workspace {
	display: grid;
	grid-template-columns: minmax(230px, 29%) minmax(0, 1fr);
	border: 1px solid var(--line-divider);
	border-radius: 1rem;
	overflow: hidden;
	min-height: 60vh;
}
aside {
	border-right: 1px solid var(--line-divider);
	padding: 1rem;
	max-height: 80vh;
	overflow: auto;
}
.row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 0.5rem;
	margin: 0.4rem 0;
}
input:not([hidden]),
select,
textarea,
iframe {
	border: 1px solid var(--line-color);
	color: inherit;
	background: var(--card-bg);
	padding: 0.65rem 0.75rem;
	border-radius: 0.6rem;
	min-width: 0;
}
input {
	flex: 1;
	max-width: 100%;
}
select {
	font-size: 0.83rem;
}
.item {
	display: grid;
	gap: 0.5rem;
	text-align: left;
	min-width: 0;
	width: 100%;
	margin-top: 0.8rem;
	padding: 0.9rem;
	border-radius: 0.7rem;
}
.item:hover {
	background: var(--btn-regular-bg);
}
.item[aria-pressed="true"],
.notice {
	background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.notice {
	border-radius: 0.7rem;
	padding: 0.7rem 1rem;
	margin-bottom: 1rem;
}
.item span,
.item strong {
	white-space: nowrap;
	text-overflow: ellipsis;
	overflow: hidden;
}
small,
.muted,
.item span,
.empty p {
	color: var(--fg-75);
	font-size: 0.83rem;
	line-height: 1.65;
}
main {
	padding: 1.2rem;
	min-width: 0;
}
main .title,
h2 {
	font-size: 1.4rem;
	font-weight: 650;
	margin: 0.8rem 0 1rem;
	width: 100%;
	border: 0;
	padding-inline: 0;
}
textarea,
iframe {
	width: 100%;
	height: 36vh;
	min-height: 250px;
	line-height: 1.8;
	resize: vertical;
}
textarea {
	font-size: 0.96rem;
	padding: 1rem;
}
section {
	padding: 0.75rem 0;
	border-top: 1px solid var(--line-divider);
	margin: 0.6rem 0;
}
h3 {
	font-weight: 600;
}
a {
	color: var(--accent-text);
	overflow-wrap: anywhere;
}
img {
	border-radius: 0.4rem;
	object-fit: cover;
}
.empty {
	margin: auto;
	text-align: center;
	padding: 2rem;
}
.empty button {
	margin-top: 1rem;
}
.remove {
	color: #be4247;
}
.back {
	display: none;
}
@media (max-width: 780px) {
	.workspace {
		grid-template-columns: 1fr;
		min-height: 15rem;
	}
	aside {
		border: 0;
		max-height: none;
	}
	.opened aside,
	.empty {
		display: none;
	}
	.back {
		display: inline-flex;
	}
	main {
		padding: 0.8rem;
	}
}
</style>

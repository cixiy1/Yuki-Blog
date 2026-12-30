<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { api } from "../lib/api";

const props = defineProps<{ slug: string; host: HTMLElement | null }>();
type Editor = { uid: number; name: string; start: number | null; end: number | null };
const editors = ref<Editor[]>([]);
const tab = crypto.randomUUID();
let timer = 0;
let active = true;
let busy = false;
let last: string | undefined;
function root() {
	return props.host?.querySelector<HTMLElement>('.vditor-content [contenteditable="true"]');
}
function offsets() {
	const sel = document.getSelection(),
		el = root();
	if (!el || !sel?.rangeCount) return {};
	const cursor = sel.getRangeAt(0);
	if (!el.contains(cursor.commonAncestorContainer)) return {};
	const before = document.createRange();
	before.selectNodeContents(el);
	before.setEnd(cursor.startContainer, cursor.startOffset);
	const start = before.toString().length;
	return { start, end: start + cursor.toString().length };
}
function draw() {
	if (!globalThis.CSS?.highlights || !globalThis.Highlight) return;
	const ranges: Range[] = [];
	const el = root();
	if (el && editors.value.length) {
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		const positions = editors.value
			.filter((e) => e.start !== null)
			.map((e) => ({
				from: e.start!,
				to: Math.max(e.start! + 1, e.end ?? 0),
				range: document.createRange(),
				started: false,
				done: false,
			}));
		let offset = 0,
			node = walker.nextNode();
		while (node) {
			const length = node.textContent?.length ?? 0;
			for (const item of positions) {
				if (item.done) continue;
				if (!item.started && item.from <= offset + length) {
					item.range.setStart(node, item.from - offset);
					item.started = true;
				}
				if (item.started && item.to <= offset + length) {
					item.range.setEnd(node, item.to - offset);
					item.done = true;
					ranges.push(item.range);
				}
			}
			offset += length;
			node = walker.nextNode();
		}
	}
	CSS.highlights.set("shared-selection", new Highlight(...ranges));
}
function leave() {
	const slug = last;
	last = undefined;
	if (slug) void api.post("/api/collab/presence", { slug, tab, leave: true }).catch(() => {});
}
async function update() {
	if (busy || !active) return;
	if (document.hidden) {
		leave();
		return;
	}
	busy = true;
	if (last && last !== props.slug) leave();
	last = props.slug;
	try {
		const data = await api.post<{ editors: Editor[] }>("/api/collab/presence", {
			slug: last,
			tab,
			...offsets(),
		});
		if (active) editors.value = data.editors;
	} catch {
		editors.value = [];
	} finally {
		busy = false;
		if (active) draw();
		else leave();
	}
}
onMounted(() => {
	void update();
	timer = window.setInterval(update, 6000);
	document.addEventListener("visibilitychange", update);
});
onBeforeUnmount(() => {
	active = false;
	window.clearInterval(timer);
	document.removeEventListener("visibilitychange", update);
	leave();
	globalThis.CSS?.highlights?.delete("shared-selection");
});
</script>
<template>
	<div v-if="editors.length" class="presence" title="每 6 秒刷新一次，位置按可见字符估算">
		同时编辑
		<span v-for="(e, i) in editors" :key="i"
			>{{ e.name
			}}{{
				e.start == null
					? ""
					: e.start === e.end
						? " · 光标 " + (e.start + 1)
						: " · 选区 " + (e.start + 1) + "–" + e.end
			}}</span
		>
	</div>
</template>
<style>
::highlight(shared-selection) {
	background: #28bfa156;
	text-decoration: underline #209a86;
}
.presence {
	display: flex;
	flex-wrap: wrap;
	gap: 0.45rem;
	font-size: 0.86rem;
	margin: 0.4rem 0;
}
.presence span {
	background: #28bfa125;
	padding: 0 0.5rem;
	border-radius: 0.5rem;
}
</style>

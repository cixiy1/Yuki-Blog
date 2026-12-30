<script setup lang="ts">
import { computed, ref } from "vue";
import { mergeFields, mergeText, type Snapshot } from "../lib/merge";
const props = defineProps<{ base: Snapshot; local: Snapshot; remote: Snapshot }>();
const emit = defineEmits<{ apply: [Snapshot]; close: [] }>();
const initial = mergeText(props.base.body, props.local.body, props.remote.body);
const text = ref(initial ?? props.local.body);
const { fields, conflicts } = mergeFields(props.base, props.local, props.remote);
const slug = ref(props.base.slug === props.local.slug ? props.remote.slug : props.local.slug);
const chosen = ref<Record<string, "local" | "remote">>({});
const manual = ref(false);
const ready = computed(
	() => (initial !== null || manual.value) && conflicts.every((key) => chosen.value[key]),
);
function apply() {
	if (!ready.value) return;
	for (const key of conflicts) fields[key] = props[chosen.value[key]].fields[key] ?? null;
	emit("apply", { slug: slug.value, body: text.value, fields });
}
</script>
<template>
	<div class="shade">
		<section role="dialog" aria-modal="true" aria-labelledby="merge-head">
			<h2 id="merge-head">合并编辑冲突</h2>
			<p>
				{{
					initial === null
						? "双方修改了同一处，或差异过大。请核对两份正文，在下方编辑合并结果。"
						: "已合并互不重叠的正文改动。请检查后应用。"
				}}
			</p>
			<div class="versions">
				<label>我的正文<textarea readonly :value="local.body" /></label
				><label>最新正文<textarea readonly :value="remote.body" /></label>
			</div>
			<details>
				<summary>查看共同起点</summary>
				<textarea readonly :value="base.body" />
			</details>
			<label>合并后的正文<textarea v-model="text" /></label>
			<label v-if="initial === null"
				><input type="checkbox" v-model="manual" /> 我已核对重叠改动</label
			>
			<p v-if="local.slug !== remote.slug">
				地址
				<select v-model="slug">
					<option :value="local.slug">我的 {{ local.slug }}</option>
					<option :value="remote.slug">最新 {{ remote.slug }}</option>
				</select>
			</p>
			<fieldset v-for="key in conflicts" :key="key">
				<legend>{{ key }}</legend>
				<label
					><input type="radio" value="local" v-model="chosen[key]" /> 我的
					{{ JSON.stringify(local.fields[key] ?? null) }}</label
				>
				<label
					><input type="radio" value="remote" v-model="chosen[key]" /> 最新
					{{ JSON.stringify(remote.fields[key] ?? null) }}</label
				>
			</fieldset>
			<footer>
				<button class="btn-ghost" @click="emit('close')">保留本地，稍后处理</button
				><button class="btn-primary" :disabled="!ready" @click="apply">应用到编辑器</button>
			</footer>
		</section>
	</div>
</template>
<style scoped>
.shade {
	position: fixed;
	inset: 0;
	background: #0c132b75;
	display: grid;
	place-items: center;
	z-index: 2000;
}
section {
	width: min(900px, 96vw);
	max-height: 94dvh;
	overflow: auto;
	background: var(--surface, Canvas);
	color: var(--ink, CanvasText);
	padding: 1.2rem;
	border-radius: 18px;
}
.versions {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 1rem;
}
fieldset {
	overflow-wrap: anywhere;
}
label {
	display: block;
	min-width: 0;
	margin: 0.6rem 0;
}
textarea {
	display: block;
	width: 100%;
	min-height: 20vh;
	font: 14px/1.6 monospace;
	border: 1px solid #8885;
	color: inherit;
	background: transparent;
	border-radius: 8px;
	padding: 0.5rem;
}
footer {
	display: flex;
	gap: 1rem;
	justify-content: flex-end;
	flex-wrap: wrap;
	margin-top: 1rem;
}
@media (max-width: 640px) {
	.versions {
		grid-template-columns: 1fr;
		gap: 0;
	}
	textarea {
		min-height: 14vh;
	}
}
</style>

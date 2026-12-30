<script setup lang="ts">
import Vditor from "vditor";
import "vditor/dist/index.css";
import {
	computed,
	defineAsyncComponent,
	nextTick,
	onBeforeUnmount,
	onMounted,
	reactive,
	ref,
	watch,
} from "vue";
import AppIcon from "../components/AppIcon.vue";
import EditorPresence from "../components/EditorPresence.vue";
import VersionHistory from "../components/VersionHistory.vue";
import MergeDraft from "../components/MergeDraft.vue";
import type {Snapshot} from "../lib/merge";
import CollabDialog from "../components/CollabDialog.vue";
import LoadingState from "../components/LoadingState.vue";
import MediaPickerDialog from "../components/MediaPickerDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import PagePreview from "../components/PagePreview.vue";
import SegTabs from "../components/SegTabs.vue";
import SeriesPickerDialog from "../components/SeriesPickerDialog.vue";
import { ApiError } from "../lib/api";
import { isAdmin } from "../lib/auth";
import { getCollab } from "../lib/collab";
import { uploadImage } from "../lib/media";
import {
	findMermaidBlocks,
	type MermaidBlock,
	parseMermaid,
	replaceBlock,
} from "../lib/mindmap";
import { listOrgs, type OrgSummary } from "../lib/orgs";
import {
	bodyToPreview,
	bodyToStorage,
	deleteRepoPost,
	type FieldValue,
	formatTime,
	getPost,
	getPostNotes,
	getRepoPost,
	isEditable,
	listSeries,
	type PostDetail,
	publishPost,
	type RepoPostDetail,
	type ReviewNoteView,
	type SeriesItem,
	savePost,
	saveRepoPost,
	submitPost,
	withdrawPost,
} from "../lib/posts";
import { isDark } from "../lib/theme";
import { type AdminUser, listUsers } from "../lib/users";
import { go, route } from "../router";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const postId = computed(() => route.value.id ?? 0);

/** 仓库模式：直接改 src/content/posts 下的文件，走 slug 而不是 D1 id */
const repoSlug = computed(() => route.value.repoSlug ?? "");
const isRepo = computed(() => repoSlug.value.length > 0);
/** 原始 slug：表单里可能被改，接口定位要用原来的 */
const loadedSlug = ref("");
/**
 * 共享给我的稿子：能改正文，但提交审核、撤回、删除都归作者。
 * 服务端也拦着，这里只负责别摆出点了会报错的按钮。
 */
const isShared = ref(false);
/** 开始编辑时的 rev，保存时带回去做乐观锁，别人先存过就 409 */
const baseRev = ref(0);
/** 协作名单弹窗 */
const collabOpen = ref(false);
const collabCount = ref(0);
/** 别人先保存过：自动保存停下来，等作者自己刷新 */
const stale = ref(false);
/** 仓库文章所在目录的 raw 前缀，正文里的相对图片要靠它才能在编辑器里预览 */
const rawBase = ref("");
/** 仓库文章的路径，用来算相对图片路径要退几层 */
const repoPath = ref("");
/** 封面选择器：封面能选库里的图，也能直接传 */
const coverPicker = ref(false);
/** 正文插图：从媒体库挑一张，插在光标处 */
const bodyPicker = ref(false);
/**
 * .mdx 里有 import 与组件标签（<ClassSchedule />），IR 模式会把组件渲染成一个看不见的
 * 空元素，作者一眼看过去像被删了。这类文件一律用分屏源码模式打开。
 */
const isMdx = ref(false);

/* ---------- 字段定义：一份表驱动整块属性区 ---------- */

type Kind =
	| "text"
	| "textarea"
	| "date"
	| "number"
	| "bool"
	| "password"
	| "url"
	| "tags"
	| "image"
	| "series"
	| "provenance"
	| "visibility"
	| "maturity"
	| "org";

interface Def {
	key: string;
	label: string;
	kind: Kind;
	placeholder?: string;
	hint?: string;
	/** 不单独占一行：跟着别的字段一起渲染（系列序号并进系列那行） */
	merged?: boolean;
}

interface Group {
	title: string;
	note?: string;
	defs: Def[];
}

/**
 * 覆盖 src/content.config.ts 里 posts schema 的全部可配置项。
 * schema 改了这里要跟着改，剩下的键一律进「自定义属性」。
 */
const GROUPS: Group[] = [
	{
		title: "文章属性",
		defs: [
			{ key: "slug", label: "地址", kind: "text", placeholder: "my-post-slug" },
			{
				key: "description",
				label: "摘要",
				kind: "textarea",
				placeholder: "列表页显示的一两句话",
			},
			{
				key: "tags",
				label: "标签",
				kind: "tags",
				placeholder: "用逗号分隔，最多 10 个",
			},
			{
				key: "category",
				label: "分类",
				kind: "text",
				placeholder: "如：编码经验",
			},
			{
				key: "series",
				label: "系列",
				kind: "series",
				placeholder: "从列表里选，或新建一个",
			},
			{
				key: "seriesOrder",
				label: "系列序号",
				kind: "number",
				placeholder: "序号",
				// 和「系列」是同一件事，渲染进系列那一行，不单独占一行
				merged: true,
			},
			{
				key: "image",
				label: "封面图",
				kind: "image",
				placeholder: "站内路径或图片地址",
			},
		],
	},
	{
		title: "来源标注",
		note: "读者在标题下能看到；选了代笔才展开模型与代理",
		defs: [{ key: "provenance", label: "是否代笔", kind: "provenance" }],
	},
	{
		title: "发布",
		defs: [
			{
				key: "published",
				label: "发布日期",
				kind: "date",
				placeholder: "2026-11-01",
			},
			{
				key: "updated",
				label: "更新日期",
				kind: "date",
				placeholder: "留空表示没更新过",
			},
			{
				key: "draft",
				label: "存为草稿",
				kind: "bool",
				hint: "draft: true，站点上看不到",
			},
			{ key: "pinned", label: "置顶", kind: "bool" },
			{ key: "comment", label: "允许评论", kind: "bool" },
		],
	},
	{
		title: "知识关联",
		defs: [
			{ key: "maturity", label: "成熟度", kind: "maturity" },
			{ key: "references", label: "引用", kind: "textarea", placeholder: "文章地址标识或文献链接，每行一个" },
			{ key: "projects", label: "关联项目", kind: "textarea", placeholder: "项目地址标识，每行一个" },
			{ key: "translationKey", label: "译文组", kind: "text", hint: "不同语言版本使用同一标识，并分别填写语言。" },
		],
	},
	{
		title: "署名与出处",
		defs: [
			{
				key: "author",
				label: "作者",
				kind: "text",
				placeholder: "留空表示站主",
			},
			{
				key: "sourceLink",
				label: "转载来源",
				kind: "url",
				placeholder: "留空表示原创",
			},
			{ key: "lang", label: "语言", kind: "text", placeholder: "zh-CN" },
			{
				key: "licenseName",
				label: "许可协议",
				kind: "text",
				placeholder: "如：CC BY-NC-SA 4.0",
			},
			{
				key: "licenseUrl",
				label: "协议链接",
				kind: "url",
				placeholder: "https://…",
			},
		],
	},
	{
		title: "访问控制",
		note: "可见范围决定谁能打开这篇；密码是另一层，知道地址还要再输一次",
		defs: [
			{
				key: "org",
				label: "所属组织",
				kind: "org",
				hint: "出现在 /orgs/ 里；老文章没有归属也正常",
			},
			{ key: "visibility", label: "可见范围", kind: "visibility" },
			{ key: "password", label: "访问密码", kind: "password" },
			{
				key: "passwordHint",
				label: "密码提示",
				kind: "text",
				placeholder: "给读者的提示",
			},
		],
	},
];

const ALL_DEFS: Def[] = GROUPS.flatMap((group) => group.defs);

/** 属性栏里单独占一行的字段；merged 的并进所在行手写渲染 */
function rowDefs(group: Group): Def[] {
	return group.defs.filter((def) => !def.merged);
}
const KNOWN = new Set([
	...ALL_DEFS.map((def) => def.key),
	"title",
	"slug",
	// 单独用下拉渲染，不进自定义字段
	"org",
	// 跟 visibility 一起写，不单独占一行
	"visibleTo",
	// 站内自动算出来的上下篇，改了也会被覆盖
	"prevTitle",
	"prevSlug",
	"nextTitle",
	"nextSlug",
]);

/** 与 src/config/provenanceConfig.ts 的 kinds 对齐 */
const PROV_KINDS = [
	{ value: "", label: "不标注" },
	{ value: "handwritten", label: "全自写" },
	{ value: "ghostwritten", label: "代笔" },
	{ value: "co-written", label: "代笔 + 本人改写" },
];

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/* ---------- 表单状态 ---------- */

const form = reactive({ title: "", slug: "", body: "" });
function applyPreview(next:string){
	if(!editable.value || next===form.body)return;
	form.body=next;
	vditor?.setValue(next,false);
	scheduleSave();
}
const previewOpen = ref(false);
const previewUrl = computed(() => {
	const slug = (form.slug || loadedSlug.value || "").trim();
	if (!slug) return "";
	// 站点部署在根路径，管理端在 /admin/，所以取 origin 再拼文章地址
	return `${window.location.origin}/posts/${encodeURIComponent(slug)}/`;
});
/** 非布尔字段统一按字符串存，保存时按 kind 转回类型。
    number 输入框的 v-model 会给回数字，取值一律走 textOf */
const vals = reactive<Record<string, string | number>>({});
/** 布尔字段（draft / pinned / comment） */
const flags = reactive<Record<string, boolean>>({});
const prov = reactive({ kind: "", model: "", agent: "", note: "" });
/**
 * 可见范围。`visibleTo` 单独放着而不是塞进 vals：它在 frontmatter 里是数组，
 * 表单里却是「勾了哪些人」，中间没有可直接编辑的字符串形态。
 */
const guard = reactive<{
	visibility: "public" | "login" | "users";
	users: string[];
}>({
	visibility: "public",
	users: [],
});
/**
 * 所属组织：草稿存在 `posts.org_id`，仓库文章写成 frontmatter 的 `org`，
 * 两种形态在这里统一成一个 slug 值，保存时再各自落地。
 */
const orgOptions = ref<OrgSummary[]>([]);
const orgSlug = ref("");
const orgsLoading = ref(false);

/** 可选用户：只有管理员拿得到，普通作者打开时是空列表 */
const members = ref<AdminUser[]>([]);
const membersLoading = ref(false);
const membersError = ref("");

const VISIBILITY_TABS = [
	{ key: "public", label: "公开" },
	{ key: "login", label: "登录可见" },
	{ key: "users", label: "指定用户" },
];

const VISIBILITY_NOTE: Record<string, string> = {
	public: "谁都能打开，也会出现在列表、归档、RSS 和搜索结果里。",
	login: "要登录才能看。列表与搜索里不出现，直接开地址才看得到。",
	users: "只有下面勾到的人能看。名单外的人开地址是 404，不会知道这篇存在。",
};

interface CustomRow {
	orig: string;
	key: string;
	value: string;
	/** 载入时的值：没改动就不写回，免得把 `toc: false` 改写成 `toc: "false"` */
	initial: string;
	/** 原值形态：列表按逗号还原，嵌套对象只读 */
	type: "scalar" | "list" | "object" | "bool" | "number";
}
const custom = ref<CustomRow[]>([]);

/** 文件里原本有哪些键：决定保存时写不写、删不删，避免无意义地重写整份 frontmatter */
let loadedKeys = new Set<string>();

const status = ref("draft");
const loading = ref(true);
const ready = ref(false);
const saveState = ref<SaveState>("idle");
const errorText = ref("");
/** 审核员的划词批注与总评，只在被退回/待审时可能有 */
const reviewNotes = ref<ReviewNoteView[]>([]);
const reviewVerdict = ref("");
/** 审核员改过的那一版正文（存在 D1，不碰仓库） */
const reviewBody = ref<string | null>(null);
const reviewBodyOpen = ref(false);
const reviewBodyEl = ref<HTMLDivElement | null>(null);
const lastSaved = ref<string | null>(null);

/* ---------- 正文里的批注高亮 ---------- */

interface NoteHit {
	note: ReviewNoteView;
	index: number;
	range: Range;
}

/** 下标与 reviewNotes 对齐：卡片里点第几条，就定位到哪一条高亮 */
const noteHits: NoteHit[] = [];
const notePopover = ref<{
	index: number;
	note: ReviewNoteView;
	top: number;
	left: number;
} | null>(null);
/** 真在正文里找到的高亮条数：一条都没找到时提示语要换个说法 */
const noteMatchCount = ref(0);
/** 还没扫过正文时不显示「找不到」的提示，免得闪一下 */
const noteScanned = ref(false);
const HIGHLIGHT_NAME = "yb-review-note";
let highlightTimer: number | null = null;
let renderObserver: MutationObserver | null = null;
/** 卡片点一条会自己触发滚动，别让滚动监听把刚弹出来的批注关掉 */
let ignoreScrollUntil = 0;

/* ---------- 思维导图画布 ---------- */

// 画布库有一百多 KB，只有点开时才下载，不拖慢编辑页本身
const MindMapDialog = defineAsyncComponent(
	() => import("../components/MindMapDialog.vue"),
);

const mmOpen = ref(false);
/**
 * 打开那一刻正文里的 mermaid 块，按出现顺序。
 * 不只 mindmap：flowchart / sequence 这些画布画不了，但要能就地改源码，
 * 否则「正文里一段 flowchart」在编辑器里就是死内容。
 */
const mmBlocks = ref<MermaidBlock[]>([]);
const mmIndex = ref(0);
/** true 表示这一轮在画新的一幅，提交时追加到文末，任何已有块都不动 */
const mmNew = ref(false);
/** 读不出来时的提示：宁可不覆盖，也不要拿空白画布把人家原来的图冲掉 */
const mmNotice = ref("");

/** 当前块的类型：只有 mindmap 能进画布 */
const mmKind = computed<"mindmap" | "other">(() =>
	mmNew.value ? "mindmap" : (mmBlocks.value[mmIndex.value]?.kind ?? "mindmap"),
);

const mmInitial = computed(() => {
	if (mmNew.value || mmKind.value !== "mindmap") return null;
	const block = mmBlocks.value[mmIndex.value];
	return block ? parseMermaid(block.source) : null;
});

/** 目标块的原始源码：画布读不出来时弹窗退到源码模式，照样能改 */
const mmInitialSource = computed(() =>
	mmNew.value ? "" : (mmBlocks.value[mmIndex.value]?.source ?? ""),
);

/** 当前块的首行，够认出是哪一段（flowchart LR / sequenceDiagram / mindmap） */
const mmPreview = computed(() => {
	const line = mmInitialSource.value
		.split("\n")
		.find((item) => item.trim() && !item.trim().startsWith("%%"));
	return (line ?? "").trim().slice(0, 48);
});

const mmTargetLabel = computed(() => {
	if (mmNew.value) return "插入新导图";
	return mmBlocks.value.length > 1
		? `更新第 ${mmIndex.value + 1} 段`
		: "更新正文";
});

/**
 * 光标停在某段代码块里时返回那一段的序号，找不到就退回最后一段。
 * Vditor 的 IR 模式把每段代码渲染成两个 <pre>：源码一个、渲染结果一个，
 * 点到渲染结果那一个时要退回它的源码兄弟节点，否则拿到的是 SVG 的 id 文本；
 * 再拿源码文本和正文里的块前缀对一下，就知道改的是哪一段。
 */
function mermaidIndexNearCursor(blocks: MermaidBlock[]): number {
	const last = Math.max(0, blocks.length - 1);
	const anchor = window.getSelection()?.anchorNode ?? null;
	const node =
		anchor instanceof HTMLElement ? anchor : (anchor?.parentElement ?? null);
	const hit = node?.closest("pre") ?? null;
	if (!hit) return last;
	const pre =
		hit.classList.contains("vditor-ir__preview") &&
		hit.previousElementSibling instanceof HTMLElement
			? hit.previousElementSibling
			: hit;
	const text = (pre.textContent ?? "").replace(/\s+/g, "");
	if (!text) return last;
	for (let i = 0; i < blocks.length; i += 1) {
		const src = blocks[i].source.replace(/\s+/g, "");
		if (!src) continue;
		if (text.includes(src.slice(0, 40)) || src.includes(text.slice(0, 40))) {
			return i;
		}
	}
	return last;
}

function openMindMap(): void {
	if (!editable.value) return;
	const blocks = findMermaidBlocks(form.body);
	mmBlocks.value = blocks;
	mmIndex.value = mermaidIndexNearCursor(blocks);
	// 正文里一段 mermaid 都没有，本来就只能新增
	mmNew.value = blocks.length === 0;
	mmNotice.value = "";
	mmOpen.value = true;
}

/** 画布里的「新建一幅」：留住块列表，好让弹窗能切回去改原来的 */
function startNewMindMap(): void {
	mmNew.value = true;
	mmNotice.value = "";
}

function pickMindMap(index: number): void {
	if (index < 0 || index >= mmBlocks.value.length) return;
	mmNew.value = false;
	mmIndex.value = index;
}

function applyMindMap(source: string): void {
	const wasNew = mmNew.value;
	const fence = `\`\`\`mermaid\n${source}\n\`\`\`\n`;
	mmOpen.value = false;
	mmNew.value = false;

	const block = wasNew ? undefined : mmBlocks.value[mmIndex.value];
	if (block) {
		const next = replaceBlock(form.body, block, source);
		form.body = next;
		vditor?.setValue(next, false);
		vditor?.focus();
	} else if (wasNew && mmBlocks.value.length > 0) {
		/*
		 * 正文里已经有导图，这次是新增：追加到文末。
		 * 不走光标插入——光标很可能就停在某幅图的围栏里，就地插入会嵌出第二层 ```，
		 * 把原来那幅整个弄坏。
		 */
		const next = `${form.body.trimEnd()}\n\n${fence}`;
		form.body = next;
		vditor?.setValue(next, false);
		vditor?.focus();
	} else if (vditor) {
		vditor.focus();
		vditor.insertValue(`\n${fence}`, true);
		form.body = vditor.getValue();
	} else {
		form.body = `${form.body.trimEnd()}\n\n${fence}`;
	}
	onFieldInput();
}

/* ---------- 系列选择 ---------- */

/*
 * 系列的归属完全靠名字精确匹配（见 content-utils 的 getSeriesPosts），
 * 手打一个「软件2615班务」就能把同一个系列拆成两堆，站点上分成两个系列页。
 * 所以这里不给自由输入：要么从列表里点，要么显式新建。
 */
const seriesList = ref<SeriesItem[]>([]);
const seriesLoading = ref(false);
const seriesOpen = ref(false);

/** 本篇的 slug：算「序号空位」时要排除自己，否则改自己的序号会撞自己 */
const selfSlug = computed(() => loadedSlug.value || form.slug);

const currentSeriesItem = computed(() => {
	const name = textOf("series").trim();
	if (!name) return null;
	return seriesList.value.find((item) => item.name === name) ?? null;
});

/** 同系列里被别的篇占用的序号 */
const takenOrders = computed<number[]>(() => {
	const item = currentSeriesItem.value;
	if (!item) return [];
	const set = new Set<number>();
	for (const post of item.posts) {
		if (post.slug === selfSlug.value) continue;
		if (typeof post.order === "number") set.add(post.order);
	}
	return [...set].sort((a, b) => a - b);
});

const nextFreeOrder = computed(() => {
	const used = new Set(takenOrders.value);
	let next = 1;
	while (used.has(next)) next += 1;
	return next;
});

const seriesOrderHint = computed(() => {
	if (!textOf("series").trim()) return "";
	if (seriesLoading.value) return "读取同系列篇目…";
	if (takenOrders.value.length === 0) return "同系列还没有别的篇";
	return `已被占用 ${takenOrders.value.join("、")}`;
});

/** 当前序号已经是下一个空位时就不推「填 N」，少一个碍眼的按钮 */
const canSuggestOrder = computed(() => {
	if (!textOf("series").trim()) return false;
	return textOf("seriesOrder").trim() !== String(nextFreeOrder.value);
});

/**
 * 协作：谁能改这一篇。
 *
 * 邀请与移除只有作者与管理员能做；协作者点开也能看到名单（知道自己在和谁一起写），
 * 但按钮是灰的，服务端也拦着。
 */
const collabSlug = computed(() => loadedSlug.value);
const canManageCollab = computed(
	() => isAdmin.value || (!isRepo.value && !isShared.value),
);

async function loadCollabCount(): Promise<void> {
	if (!collabSlug.value) return;
	try {
		const state = await getCollab(collabSlug.value);
		collabCount.value = state.members.length;
	} catch {
		// 名单读不到不影响改稿，按钮上不显示人数就是
	}
}

function openCollab(): void {
	// 没有 slug 说明还没加载完，此时点开也查不到东西
	if (!collabSlug.value) return;
	collabOpen.value = true;
}

async function loadSeries(): Promise<void> {
	if (seriesList.value.length > 0) return;
	seriesLoading.value = true;
	try {
		seriesList.value = await listSeries();
	} catch {
		// 读不到就当没有：选择窗口里照样能新建
	} finally {
		seriesLoading.value = false;
	}
}

function openSeries(): void {
	if (!editable.value) return;
	seriesOpen.value = true;
	void loadSeries();
}

function applySeries(name: string, order: string): void {
	seriesOpen.value = false;
	vals.series = name;
	vals.seriesOrder = order;
	onFieldInput();
}

function useNextOrder(): void {
	vals.seriesOrder = String(nextFreeOrder.value);
	onFieldInput();
}

/** 仓库文章没有 D1 状态，能改就是能改；D1 文章要 draft/rejected 才能改 */
const editable = computed(() =>
	isRepo.value ? true : isEditable(status.value),
);

const statusLabel = computed(() => {
	if (status.value === "pending") return "待审";
	if (status.value === "published") return "已发布";
	if (status.value === "rejected") return "被退回";
	return "草稿";
});

/** 页头说明：固定文案，不随保存状态抖动 */
const pageDesc = computed(() => {
	if (status.value === "pending") {
		return "当前状态：待审，不可编辑。想改点右上角「撤回审核」，改完再提交。";
	}
	if (!editable.value) return `当前状态：${statusLabel.value}，不可编辑`;
	if (isRepo.value) return "改的是仓库里的文件，保存即提交并触发构建。";
	return "草稿存在 D1，停手 1.5 秒自动保存。";
});

const saveHint = computed(() => {
	if (isRepo.value) {
		if (saveState.value === "saving") return "正在提交到仓库…";
		if (saveState.value === "saved")
			return `已提交 ${lastSaved.value ?? ""}，等构建完成即生效`;
		if (saveState.value === "dirty")
			return "有改动未保存，点「保存」提交到仓库";
		if (saveState.value === "error") return errorText.value || "保存失败";
		return "改的是仓库里的文件，保存即提交并触发构建";
	}
	// 不可编辑时的状态说明交给页头，这里留空
	if (!editable.value) return "";
	if (saveState.value === "saving") return "保存中…";
	if (saveState.value === "saved") return `已保存 ${lastSaved.value ?? ""}`;
	if (saveState.value === "dirty") return "有改动未保存";
	if (saveState.value === "error") return errorText.value || "保存失败";
	return "自动保存已开启";
});

/**
 * 工具栏里的自定义按钮图标。Vditor 会给工具栏里的 svg 套上
 * `fill: currentColor; stroke-width: 0`，所以描边属性写在 g 的 style 上，
 * 不然图标会被压成一条看不见的线。图本身画在 24 格里只占 70%，
 * 放大 1.25 倍才和 Vditor 自带图标一样大。
 */
const MINDMAP_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M4 12h4.5"/>' +
	'<path d="M8.5 12c0-3.4 1.6-5.2 4.5-5.2h3"/>' +
	'<path d="M8.5 12c0 3.4 1.6 5.2 4.5 5.2h3"/>' +
	'<path d="M8.5 12h7"/>' +
	'<path d="M18 5.4h2.6"/>' +
	'<path d="M18 12h2.6"/>' +
	'<path d="M18 18.6h2.6"/>' +
	"</g></svg>";

/** 同一个画框图标，工具栏里用；描边写在 g 上，否则被 Vditor 的样式压平 */
const IMAGE_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M4 5h16v14H4z"/>' +
	'<path d="m4 16.4 4.4-4.4 3.2 3.2 2.9-2.9L20 16.6"/>' +
	"</g></svg>";

/** 荧光笔：高亮 */
const MARK_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M5 15.5 14.2 6.3a2 2 0 0 1 2.8 0l1.7 1.7a2 2 0 0 1 0 2.8L9.5 20H5z"/>' +
	'<path d="M12.4 8.1 16.9 12.6"/>' +
	"</g></svg>";

/** A 加下划色条：文字颜色 */
const COLOR_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M6 16 12 4l6 12"/>' +
	'<path d="M8.4 12h7.2"/>' +
	'<path d="M4.5 20h15"/>' +
	"</g></svg>";

/** x 加右上角小 2：上标 */
const SUP_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M5 15 11.5 8"/>' +
	'<path d="M5 8 11.5 15"/>' +
	'<path d="M14.5 9.5 17 7.4a1.6 1.6 0 0 1 2.6 1.3c0 1.6-3.1 2.6-3.1 4.3h3.2"/>' +
	"</g></svg>";

/** x 加右下角小 2：下标 */
const SUB_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M4 8 10.5 15"/>' +
	'<path d="M4 15 10.5 8"/>' +
	'<path d="M14 16 16.5 13.9a1.6 1.6 0 0 1 2.6 1.3c0 1.6-3.1 2.6-3.1 4.3"/>' +
	"</g></svg>";

/** 折叠箭头加两行字：折叠块 */
const FOLD_ICON: string =
	'<svg viewBox="0 0 24 24" width="15" height="15"><g style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" transform="translate(12 12) scale(1.25) translate(-12 -12)">' +
	'<path d="M4 6h9"/>' +
	'<path d="M4 12h6"/>' +
	'<path d="M4 18h9"/>' +
	'<path d="m16 15 3-3 3 3"/>' +
	"</g></svg>";

/* ---------- 行内富文本 ---------- */

/** 只在编辑器里最后一次有效选区的文本，点按钮时取不到实时选区就拿它顶上 */
let lastRange: Range | null = null;

/** 工具栏提示：写在一处，三秒后自己消失 */
const inlineHint = ref("");
let hintTimer = 0;

function showHint(text: string): void {
	inlineHint.value = text;
	window.clearTimeout(hintTimer);
	hintTimer = window.setTimeout(() => {
		inlineHint.value = "";
	}, 3200);
}

function rememberSelection(): void {
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
	const range = sel.getRangeAt(0);
	const host = editorEl.value;
	if (!host?.contains(range.commonAncestorContainer)) return;
	lastRange = range.cloneRange();
}

/** 当前选中的文字：优先实时选区，没了就用缓存的那一段 */
function pickedText(): string {
	const live = window.getSelection()?.toString() ?? "";
	if (live.trim()) return live.trim();
	return (lastRange?.toString() ?? "").trim();
}

/** 选区左边紧邻的十来个字，用来在正文里区分反复出现的同一句话 */
function anchorBefore(): string {
	const sel = window.getSelection();
	const range =
		sel && sel.rangeCount > 0 && !sel.isCollapsed
			? sel.getRangeAt(0)
			: lastRange;
	if (!range) return "";
	const node = range.startContainer;
	if (node.nodeType !== Node.TEXT_NODE) return "";
	const data = node.textContent ?? "";
	return data.slice(Math.max(0, range.startOffset - 12), range.startOffset);
}

/**
 * 在 markdown 源码里给选中的文字定位。
 * 出现一次就直接用；出现多次就靠选区左边的文字认，认不出来宁可让人多选几个字，
 * 也不去猜位置——猜错就是把别的句子改了。
 */
function locateInSource(
	md: string,
	text: string,
): { start: number; end: number } | null {
	const first = md.indexOf(text);
	if (first < 0) return null;
	if (md.indexOf(text, first + 1) < 0) {
		return { start: first, end: first + text.length };
	}
	const anchor = anchorBefore();
	if (anchor) {
		const withCtx = anchor + text;
		const at = md.indexOf(withCtx);
		if (at >= 0 && md.indexOf(withCtx, at + 1) < 0) {
			return {
				start: at + anchor.length,
				end: at + anchor.length + text.length,
			};
		}
	}
	return null;
}

/** 重渲染后把光标放到这段文字末尾，不然 setValue 会把光标丢到开头 */
function placeCaretAfter(text: string): void {
	const root = editorEl.value?.querySelector(
		".vditor-ir .vditor-reset, .vditor-wysiwyg .vditor-reset",
	);
	if (!root) return;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode();
	while (node) {
		const data = (node as Text).data;
		const at = data.indexOf(text);
		if (at >= 0) {
			const range = document.createRange();
			range.setStart(node, at + text.length);
			range.collapse(true);
			const sel = window.getSelection();
			sel?.removeAllRanges();
			sel?.addRange(range);
			vditor?.focus();
			return;
		}
		node = walker.nextNode();
	}
}

/**
 * 改正文一律走整篇源码替换 + setValue。
 * 不走编辑器内部的 range：那套在 Safari 下插行内语法会错位，
 * `==高亮==` 只落下一个等号就是那么来的。
 */
function writeBack(next: string, caretAfter: string): void {
	const ed = vditor;
	if (!ed) return;
	ed.setValue(next, false);
	form.body = next;
	onFieldInput();
	// setValue 会重建 DOM，等这一帧画完再放光标
	requestAnimationFrame(() => placeCaretAfter(caretAfter));
}

/**
 * 首尾的标点和空白要留在标记外面。
 * Lute 按 CommonMark 的定界规则判断 `^` `~` `==` 能不能开合：
 * 选中「，第二段留给，」直接包成 `^，第二段留给，^` 是认不出来的，剥掉标点才行。
 */
const EDGE_PUNCT =
	/[\s，。、；：！？…—～·,.;:!?()[\]（）【】《》「」『』“”‘’"']/;

function peelEdges(text: string): {
	lead: string;
	core: string;
	trail: string;
} {
	let start = 0;
	let end = text.length;
	while (start < end && EDGE_PUNCT.test(text[start])) start += 1;
	while (end > start && EDGE_PUNCT.test(text[end - 1])) end -= 1;
	return {
		lead: text.slice(0, start),
		core: text.slice(start, end),
		trail: text.slice(end),
	};
}

/** 把选中文字包上 md 标记；没选中就提示，不塞占位字 */
/**
 * 用 Vditor 自己的 insertMD 把标记包在选区上，直接替换编辑器里的 range。
 * 不走源码文本定位：同一句话在正文里出现两次就认不出来，只能弹「多选几个字」，
 * 而用户选中的本来就是视觉位置，没必要从文字内容去猜。
 */
function insertInline(
	open: string,
	core: string,
	close: string,
	lead: string,
	trail: string,
): boolean {
	const ed = vditor;
	if (!ed) return false;
	const before = ed.getValue();
	ed.insertMD(`${lead}${open}${core}${close}${trail}`);
	const after = ed.getValue();
	if (after === before || !after.includes(open + core)) return false;
	form.body = after;
	onFieldInput();
	return true;
}

function wrapSelection(open: string, close: string, label: string): void {
	const ed = vditor;
	if (!ed) return;
	const text = pickedText();
	if (!text) {
		showHint(`先用鼠标选中要${label}的文字，再点这个按钮`);
		return;
	}
	if (text.includes("\n")) {
		showHint(`${label}不支持跨段落，一次选中一段`);
		return;
	}
	const { lead, core, trail } = peelEdges(text);
	if (!core) {
		showHint(`选中的只有标点，${label}得包住文字`);
		return;
	}
	if (insertInline(open, core, close, lead, trail)) return;
	// 编辑器里插入偶尔会失手（Safari 下 range 错位），退回到源码定位
	const md = ed.getValue();
	const hit = locateInSource(md, text);
	if (!hit) {
		showHint("这段文字在正文里出现了好几次，多选几个字再点");
		return;
	}
	const next = `${md.slice(0, hit.start)}${lead}${open}${core}${close}${trail}${md.slice(hit.end)}`;
	writeBack(next, core);
}

/** 高亮走 Lute 的 `==文字==`，编辑器里就是带底色的一段 */
function applyMark(): void {
	wrapSelection("==", "==", "高亮");
}

/*
 * 文字颜色。
 *
 * `==文字==` 只有一层主题色底，颜色由站点 CSS 定，正文里没有带颜色的高亮语法。
 * 想说「这几个字换个颜色」只有行内 HTML 一条路：`<span style="color:…">`，
 * 站点有 rehype-raw，构建时原样保留。
 * 底色不做自定义：它在编辑器里只能用 CSS Custom Highlight 模拟，画出来是没有
 * 圆角和内边距的方块，跟文章页的 `==高亮==` 两个样子。一套 `==` 就够了。
 */
const TINT_PRESETS = [
	"#e11d48",
	"#f97316",
	"#f59e0b",
	"#fde68a",
	"#22c55e",
	"#14b8a6",
	"#3b82f6",
	"#a855f7",
	"#64748b",
	"#334155",
];

const tintPanel = ref<HTMLElement | null>(null);
const tintMenu = reactive({ open: false, left: 0, top: 0 });
/** 面板弹出时选区已经没了，先把文字存下来 */
let pendingTint: string | null = null;

function closeTintMenu(): void {
	tintMenu.open = false;
	pendingTint = null;
}

/**
 * 面板尺寸渲染后才知道，先按按钮位置摆一次，再收进视口。
 * 系统的 `input[type=color]` 面板位置由浏览器自己定，会跑到屏幕角落，
 * 所以色板自己画，只有「自定义」这一格用系统面板。
 */
function placeTintMenu(anchor: DOMRect | null): void {
	const el = tintPanel.value;
	if (!el) return;
	const box = el.getBoundingClientRect();
	const gap = 6;
	const pad = 8;
	let left = anchor ? anchor.left + anchor.width / 2 - box.width / 2 : pad;
	let top = anchor ? anchor.bottom + gap : pad;
	left = Math.min(Math.max(left, pad), window.innerWidth - box.width - pad);
	if (anchor && top + box.height > window.innerHeight - pad) {
		top = Math.max(anchor.top - box.height - gap, pad);
	}
	tintMenu.left = left;
	tintMenu.top = top;
}

function openTintMenu(anchor: Event | undefined): void {
	const text = pickedText();
	if (!text) {
		showHint("先选中要变色的文字，再点颜色");
		return;
	}
	pendingTint = text;
	const node =
		anchor?.currentTarget instanceof HTMLElement ? anchor.currentTarget : null;
	tintMenu.open = true;
	void nextTick(() => placeTintMenu(node?.getBoundingClientRect() ?? null));
}

function applyTintColor(color: string): void {
	const ed = vditor;
	const pending = pendingTint;
	if (!ed || !pending) return;
	const { lead, core, trail } = peelEdges(pending);
	if (!core) {
		showHint("选中的只有标点，得包住文字");
		return;
	}
	pendingTint = null;
	tintMenu.open = false;
	if (
		insertInline(`<span style="color:${color}">`, core, "</span>", lead, trail)
	) {
		showHint("已加上文字颜色");
		return;
	}
	const md = ed.getValue();
	const hit = locateInSource(md, pending);
	if (!hit) {
		showHint("这段文字在正文里出现了好几次，多选几个字再试");
		return;
	}
	const open = `<span style="color:${color}">`;
	const next = `${md.slice(0, hit.start)}${lead}${open}${core}</span>${trail}${md.slice(hit.end)}`;
	writeBack(next, core);
	showHint("已加上文字颜色");
}

/** 自定义色仍走系统取色器，input 就在面板里，弹出位置跟着它，不会跑偏 */
function applyTint(event: Event): void {
	applyTintColor((event.target as HTMLInputElement).value);
}

/** 折叠块用 Obsidian 的 callout 语法，站点已有 rehype-callouts 渲染成 details */
function insertFold(): void {
	// 前后留空行：不然插在段落中间会把上下文黏成一块
	const template = "\n\n> [!note]- 折叠标题\n> 这里写内容\n\n";
	const ed = vditor;
	if (!ed) {
		form.body = `${form.body.trimEnd()}\n\n${template}`;
		onFieldInput();
		return;
	}
	ed.insertMD(template);
	// Lute 序列化会把 `[!note]-` 写成 `[!note] -`，而折叠语法要求连写，
	// 隔开后插件只当成普通 callout、标题里多一个减号
	const raw = ed.getValue();
	const fixed = raw.replace(/(\[![\w-]+\])\s+([+-])(?=\s|$)/g, "$1$2");
	if (fixed !== raw) ed.setValue(fixed, false);
	form.body = fixed;
	onFieldInput();
}

const TOOLBAR: Array<string | IMenuItem> = [
	"headings",
	"bold",
	"italic",
	"strike",
	"|",
	"list",
	"ordered-list",
	"check",
	"quote",
	"|",
	"code",
	"inline-code",
	"link",
	"table",
	"upload",
	"line",
	"|",
	{
		name: "mark",
		tip: "文字高亮",
		icon: MARK_ICON,
		click: () => applyMark(),
	},
	{
		name: "color",
		tip: "文字颜色",
		icon: COLOR_ICON,
		click: (event: Event) => openTintMenu(event),
	},
	{
		name: "sup",
		tip: "上标",
		icon: SUP_ICON,
		click: () => wrapSelection("^", "^", "上标"),
	},
	{
		name: "sub",
		tip: "下标",
		icon: SUB_ICON,
		click: () => wrapSelection("~", "~", "下标"),
	},
	{
		name: "fold",
		tip: "折叠块",
		icon: FOLD_ICON,
		click: () => insertFold(),
	},
	"|",
	"undo",
	"redo",
	"|",
	"edit-mode",
	"both",
	"preview",
	"fullscreen",
	"|",
	{
		name: "media",
		tip: "从媒体库插图",
		icon: IMAGE_ICON,
		click: () => {
			bodyPicker.value = true;
		},
	},
	{
		name: "mindmap",
		tip: "导图 / 图表",
		icon: MINDMAP_ICON,
		click: () => openMindMap(),
	},
];

const editorEl = ref<HTMLDivElement | null>(null);
let vditor: Vditor | null = null;
let timer: number | null = null;

function textOf(key: string): string {
	const value = vals[key];
	if (typeof value === "string") return value;
	return value === undefined || value === null ? "" : String(value);
}

/**
 * 拉可选用户。
 *
 * 只在可见范围切成「指定用户」时才拉：多数文章是公开的，没必要为它多打一次请求。
 * 用户列表接口只给管理员开，普通作者会拿到 403——这时保留已有名单、只提示一句，
 * 保存时不会把原来的名单抹掉。
 */
async function ensureMembers(): Promise<void> {
	if (members.value.length > 0 || membersLoading.value) return;
	membersLoading.value = true;
	membersError.value = "";
	try {
		const result = await listUsers({ limit: 100 });
		members.value = result.users.filter((user) => user.status !== "deleted");
	} catch (err) {
		membersError.value = err instanceof Error ? err.message : "读不到用户列表";
	} finally {
		membersLoading.value = false;
	}
}

/**
 * 拉可选的组。
 *
 * 跟成员名单不同，这个接口对普通账号也开放（只回自己参加的组织），
 * 所以协作者、普通作者都能给自己那篇选归属。
 */
async function ensureOrgs(): Promise<void> {
	if (orgOptions.value.length > 0 || orgsLoading.value) return;
	orgsLoading.value = true;
	try {
		const data = await listOrgs();
		orgOptions.value = data.orgs;
	} catch {
		// 读不到就只显示「不归属」：组织不是必填项，不该因此挡住保存
	} finally {
		orgsLoading.value = false;
	}
}

/** 草稿上记的是 org_id，换成 slug 才能在下拉里选中 */
function applyOrgId(orgId: number | null | undefined): void {
	const hit = orgOptions.value.find((org) => org.id === orgId);
	orgSlug.value = hit?.slug ?? "";
}

function onOrgChange(event: Event): void {
	orgChanged=true;
	const target = event.target as HTMLSelectElement | null;
	orgSlug.value = target?.value ?? "";
	onFieldInput();
}

function onVisibilityChange(next: string): void {
	guard.visibility = next === "login" || next === "users" ? next : "public";
	if (guard.visibility === "users") void ensureMembers();
	onFieldInput();
}

/** 名单里已有的值不一定还在用户表里（改了登录名、账号注销），也要能看见并取消 */
const guardChoices = computed(() => {
	const rows = members.value.map((user) => ({
		value: user.account,
		label: user.display_name || user.account,
		sub: `@${user.account} · uid ${user.uid}`,
	}));
	// 组织也当成名单里的一项：值写 `org:<slug>`，服务端按成员身份判定
	for (const org of orgOptions.value) {
		rows.push({
			value: `org:${org.slug}`,
			label: `组织：${org.name}`,
			sub: `组内 ${org.members} 人都能看`,
		});
	}
	const known = new Set(rows.map((row) => row.value.toLowerCase()));
	for (const item of guard.users) {
		if (known.has(item.toLowerCase())) continue;
		rows.push({ value: item, label: item, sub: "不在用户列表里" });
	}
	return rows;
});

function isPicked(value: string): boolean {
	const target = value.toLowerCase();
	return guard.users.some((item) => item.toLowerCase() === target);
}

function toggleMember(value: string): void {
	if (!editable.value) return;
	const target = value.toLowerCase();
	guard.users = isPicked(value)
		? guard.users.filter((item) => item.toLowerCase() !== target)
		: [...guard.users, value];
	onFieldInput();
}

function splitTags(): string[] {
	return textOf("tags")
		.split(/[,，]/)
		.map((tag) => tag.trim())
		.filter((tag) => tag.length > 0);
}

/** 文章所在目录（相对 src/content/posts）：决定 `./images/...` 要退几层 */
const postDir = computed(() => {
	const path = repoPath.value.replace(/^src\/content\/posts\//, "");
	const slash = path.lastIndexOf("/");
	return slash >= 0 ? path.slice(0, slash) : "";
});

/** 封面可能是不带前导 ./ 的相对路径，管理端下解析不到，转到仓库 raw 上预览 */
const coverBroken = ref(false);
/** 刚上传的封面在站内地址上是 404，构建完才有——重试几次，别一失败就留白 */
const coverTry = ref(0);
const coverTimer = ref(0);
const coverPreview = computed(() => {
	const src = textOf("image").trim();
	if (!src || coverBroken.value) return "";
	const bust =
		coverTry.value > 0
			? `${src}${src.includes("?") ? "&" : "?"}yb_retry=${coverTry.value}`
			: src;
	if (/^(?:https?:|data:)/i.test(src)) return bust;
	if (src.startsWith("/")) return bust;
	return rawBase.value ? `${rawBase.value}${src.replace(/^\.\//, "")}` : "";
});

function onCoverError(): void {
	if (coverTry.value >= 20) {
		coverBroken.value = true;
		return;
	}
	if (coverTimer.value) window.clearTimeout(coverTimer.value);
	coverTimer.value = window.setTimeout(() => {
		coverTry.value += 1;
	}, 6000);
}

function applyProvenance(raw: FieldValue | undefined): void {
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		prov.kind = raw.kind ?? "";
		prov.model = raw.model ?? "";
		prov.agent = raw.agent ?? "";
		prov.note = raw.note ?? "";
		return;
	}
	prov.kind = typeof raw === "string" ? raw : "";
	prov.model = "";
	prov.agent = "";
	prov.note = "";
}

/** 把接口给的 frontmatter 铺进表单 */
function loadFields(fields: Record<string, FieldValue>): void {
	loadedKeys = new Set(Object.keys(fields));
	form.title = typeof fields.title === "string" ? fields.title : "";

	for (const def of ALL_DEFS) {
		// 地址走 form.slug + nextSlug 那条路，不进 frontmatter 字段表
		if (def.key === "slug") continue;
		// 可见范围与名单是「一个控件两个键」，下面单独铺
		if (def.kind === "visibility") continue;
		// 组织是下拉，值存到 orgSlug
		if (def.kind === "org") {
			orgSlug.value = typeof fields.org === "string" ? fields.org : "";
			continue;
		}
		const raw = fields[def.key];
		if(["references","projects"].includes(def.key)&&Array.isArray(raw)){
			vals[def.key]=raw.join("\n");
			continue;
		}
		if (def.kind === "bool") {
			flags[def.key] = raw === true || raw === "true";
			continue;
		}
		if (def.kind === "tags") {
			vals.tags = Array.isArray(raw)
				? raw.join(", ")
				: typeof raw === "string"
					? raw
					: "";
			continue;
		}
		if (def.kind === "provenance") {
			applyProvenance(raw);
			continue;
		}
		vals[def.key] = raw === undefined || raw === null ? "" : String(raw);
	}

	const visibility = fields.visibility;
	guard.visibility =
		visibility === "login" || visibility === "users" ? visibility : "public";
	guard.users = Array.isArray(fields.visibleTo)
		? fields.visibleTo.filter(
				(item): item is string => typeof item === "string",
			)
		: [];
	if (guard.visibility === "users") void ensureMembers();

	custom.value = Object.entries(fields)
		.filter(([key]) => !KNOWN.has(key))
		.map(([key, value]) => {
			if (Array.isArray(value)) {
				const text = value.join(", ");
				return {
					orig: key,
					key,
					value: text,
					initial: text,
					type: "list" as const,
				};
			}
			if (value !== null && typeof value === "object") {
				const text = Object.entries(value)
					.map(([childKey, childValue]) => `${childKey}: ${childValue}`)
					.join(" · ");
				return {
					orig: key,
					key,
					value: text,
					initial: text,
					type: "object" as const,
				};
			}
			const text = value === undefined || value === null ? "" : String(value);
			const type = /^(?:true|false)$/i.test(text)
				? ("bool" as const)
				: /^-?\d+(?:\.\d+)?$/.test(text)
					? ("number" as const)
					: ("scalar" as const);
			return { orig: key, key, value: text, initial: text, type };
		});
}

function fill(post: PostDetail): void {
	loadedSlug.value = post.slug;
	repoPath.value = "";
	status.value = post.status;
	lastSaved.value = formatTime(post.updated_at);
	baseRev.value = post.rev ?? 0;
	isShared.value = post.shared_mine === true;
	form.slug = post.slug;
	form.body = post.body;
	loadFields((post.meta ?? {}) as Record<string, FieldValue>);
	// D1 的标题、摘要、标签在列上，不在 meta 里
	form.title = post.title;
	vals.description = post.summary ?? "";
	vals.tags = (post.tags ?? []).join(", ");
	// 草稿只存 org_id，下拉要的是 slug：等组织列表回来再回填
	applyOrgId(post.org_id);
}

function fillRepo(post: RepoPostDetail): void {
	loadedSlug.value = post.slug;
	repoPath.value = post.repoPath;
	status.value = "published";
	lastSaved.value = "";
	// 仓库文章没有「作者」这一栏，非管理员进得来只可能是被共享
	isShared.value = !isAdmin.value;
	baseSha.value=post.sha;
	form.slug = post.slug;
	rawBase.value = post.rawBase;
	isMdx.value = post.repoPath.toLowerCase().endsWith(".mdx");
	form.body = bodyToPreview(post.body, post.rawBase);
	loadFields(post.fields);
	void ensureOrgs();
}

/** 值 -> frontmatter：空值送 null，服务端据此删掉这个键 */
function provValue(): FieldValue | null {
	if (!prov.kind) return null;
	const model = prov.model.trim();
	const agent = prov.agent.trim();
	const note = prov.note.trim();
	if (!model && !agent && !note) return prov.kind;
	return { kind: prov.kind, model, agent, note };
}

/**
 * 只提交真动过的字段：文件里没有、值又是空的就跳过。
 * 否则每存一次都会凭空补一堆 `pinned: false`，diff 没法看。
 */
function buildFields(): Record<string, FieldValue | null> {
	const out: Record<string, FieldValue | null> = {};
	const put = (key: string, value: FieldValue | null, empty: boolean): void => {
		if (loadedKeys.has(key) || !empty) out[key] = empty ? null : value;
	};

	out.title = form.title.trim();

	for (const def of ALL_DEFS) {
		if (def.key === "slug") continue;
		if (def.kind === "org") {
			put("org", orgSlug.value, !orgSlug.value);
			continue;
		}
		if (def.kind === "visibility") {
			// public 是默认值，不写进 frontmatter：否则每篇都会多一行没意义的配置
			put("visibility", guard.visibility, guard.visibility === "public");
			const names = guard.visibility === "users" ? guard.users : [];
			put("visibleTo", names, names.length === 0);
			continue;
		}
		if (def.kind === "bool") {
			const value = Boolean(flags[def.key]);
			put(def.key, value, !value);
			continue;
		}
		if (def.kind === "tags") {
			const tags = splitTags();
			put(def.key, tags, tags.length === 0);
			continue;
		}
		if (def.kind === "provenance") {
			const value = provValue();
			put(def.key, value, value === null);
			continue;
		}
		const text = textOf(def.key).trim();
		if(["references","projects"].includes(def.key)){
			const list=[...new Set(text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];
			put(def.key,list,list.length===0);
			continue;
		}
		if (def.kind === "number") {
			const num = Number(text);
			put(
				def.key,
				text.length > 0 && Number.isFinite(num) ? num : null,
				text.length === 0,
			);
			continue;
		}
		put(def.key, text, text.length === 0);
	}

	for (const row of custom.value) {
		const key = row.key.trim();
		// 改了键名要把老键删掉，否则 frontmatter 里会留下两条
		if (row.orig && row.orig !== key && loadedKeys.has(row.orig))
			out[row.orig] = null;
		if (!KEY_RE.test(key) || KNOWN.has(key)) continue;
		if (row.type === "object") continue;

		const text = row.value.trim();
		const changed = row.orig === "" || row.orig !== key || text !== row.initial;
		if (!changed) continue;

		if (row.type === "list") {
			const items = text
				.split(/[,，]/)
				.map((item) => item.trim())
				.filter((item) => item.length > 0);
			out[key] = items.length > 0 ? items : null;
			continue;
		}
		if (row.type === "bool") {
			out[key] = text.toLowerCase() === "true";
			continue;
		}
		if (row.type === "number") {
			const num = Number(text);
			out[key] = text.length > 0 && Number.isFinite(num) ? num : null;
			continue;
		}
		out[key] = text.length > 0 ? text : null;
	}

	for (const key of removedKeys.value) {
		if (!KNOWN.has(key)) out[key] = null;
	}

	return out;
}

/** 仓库文章：整份写回文件，一次保存 = 一次 commit + 一次构建 */
async function saveRepo(): Promise<boolean> {
	saveState.value = "saving";
	errorText.value = "";
	try {
		const result=await saveRepoPost({
			base_sha:baseSha.value,
			slug: loadedSlug.value,
			nextSlug: form.slug.trim(),
			fields: isShared.value?Object.fromEntries(Object.entries(buildFields()).filter(([key])=>["title","description","tags","category","series","seriesOrder","image","updated","provenance"].includes(key))):buildFields(),
			body: bodyToStorage(form.body, rawBase.value),
		});
		baseSha.value=result.sha;
		lastSaved.value = new Date().toLocaleString("zh-CN", { hour12: false });
		saveState.value = "saved";
		return true;
	} catch (error) {
    if(error instanceof ApiError&&error.code==="stale"){await resolveStale();return false;}
    errorText.value =
      error instanceof Error ? error.message : "提交失败，请重试";
		saveState.value = "error";
		return false;
	}
}

const historyOpen=ref(false);
function restored(){saveState.value="saved";location.reload()}
const baseSha=ref("");
let base:Snapshot={body:"",slug:"",fields:{}};
const conflict=ref<{base:Snapshot;local:Snapshot;remote:Snapshot;latest:PostDetail|RepoPostDetail}|null>(null);
let pending:Promise<boolean>|null=null;
let revisions=0;
let orgChanged=false;
function snapshot(post:PostDetail|RepoPostDetail):Snapshot{
 if("fields" in post) return {slug:post.slug,body:bodyToPreview(post.body,post.rawBase),fields:{...post.fields}};
 return {slug:post.slug,body:post.body,fields:{...post.meta,title:post.title,description:post.summary||null,tags:post.tags.length?post.tags:null,org:orgOptions.value.find(o=>o.id===post.org_id)?.slug??null}};
}
function current():Snapshot{
 return {slug:form.slug.trim(),body:form.body,fields:{...base.fields,...buildFields()}};
}
async function resolveStale(){
 stale.value=true;
 saveState.value="error";
 errorText.value="检测到更新，自动保存已暂停。本地修改已保留。";
 try{
 const latest=isRepo.value?await getRepoPost(loadedSlug.value):await getPost(postId.value);
 if(!latest)throw new Error("文章不存在或权限已变更");
 await ensureOrgs();
 conflict.value={base,local:current(),remote:snapshot(latest),latest};
 }catch(e){errorText.value=e instanceof Error?e.message:"获取最新内容失败";}
}
function applyMerge(merged:Snapshot){
 const item=conflict.value;
 if(!item)return;
 if("fields" in item.latest){
 baseSha.value=item.latest.sha;
 rawBase.value=item.latest.rawBase;
 }else{
 baseRev.value=item.latest.rev??0;
 status.value=item.latest.status;
 }
 base=item.remote;
 loadedSlug.value=item.remote.slug;
 loadFields(merged.fields as Record<string,FieldValue>);
 form.slug=merged.slug;
 form.body=merged.body;
 orgChanged=merged.fields.org!==base.fields.org;
 removedKeys.value=Object.keys(base.fields).filter(key=>merged.fields[key]==null);
 for(const row of custom.value) if(JSON.stringify(base.fields[row.key])!==JSON.stringify(merged.fields[row.key]))row.initial="\u0000";
 vditor?.setValue(form.body,true);
 if(timer!==null)window.clearTimeout(timer);
 stale.value=false;
 conflict.value=null;
 errorText.value="";
 saveState.value="dirty";
}
async function save():Promise<boolean>{
 if(timer!==null)window.clearTimeout(timer);
 if(stale.value){await resolveStale();return false;}
 if(pending){
   const last=await pending;
   if(!last||saveState.value!=="dirty")return last;
   return save();
 }
 const captured=current();
 const revision=revisions;
 pending=saveOnce();
 try{
  const ok=await pending;
  if(ok){
    base=captured;
    if(revisions!==revision)saveState.value="dirty";
    else removedKeys.value=[];
  }
  return ok;
 }finally{pending=null;}
}


async function saveOnce(): Promise<boolean> {
	if (!ready.value) return false;
	if (!isRepo.value && !editable.value) return false;
	if (isRepo.value) return saveRepo();
	saveState.value = "saving";
	errorText.value = "";
	try {
		// 标题、摘要、标签在 D1 里是独立的列，meta 里再放一份会打架
		const meta = current().fields as Record<string,FieldValue|null>;
    for(const key of Object.keys(meta))if(meta[key]==null)delete meta[key];
    if(isShared.value){
      for(const key of ["visibility","visibleTo","password"]){
        if(base.fields[key]!=null)meta[key]=base.fields[key] as FieldValue;
        else delete meta[key];
      }
    }
		delete meta.title;
		delete meta.description;
		delete meta.tags;
		// 草稿的组织关系在 posts.org_id 这一列上，meta 里再写一份会和它打架
		delete meta.org;
		const post = await savePost(postId.value, {
			title: form.title.trim(),
			slug: form.slug.trim(),
			summary: textOf("description").trim(),
			tags: splitTags(),
			body: form.body,
			meta,
			...(orgChanged&&!isShared.value?{org_id:orgOptions.value.find(org=>org.slug===orgSlug.value)?.id??null}:{}),
			base_rev: baseRev.value,
		});
		if (post) {
			status.value = post.status;
			loadedSlug.value=post.slug;
			orgChanged=(orgOptions.value.find(org=>org.slug===orgSlug.value)?.id??null)!==(post.org_id??null)&&orgChanged;
			lastSaved.value = formatTime(post.updated_at);
			baseRev.value = post.rev ?? baseRev.value + 1;
			// 作者可能刚把稿子共享出去，保存后顺手同步一下按钮状态
			isShared.value = post.shared_mine === true;
		}
		saveState.value = "saved";
		return true;
	} catch (error) {
		/*
		 * 409 stale：另一个人先存过了。这里不能继续自动保存——每隔 1.5 秒撞一次
		 * 只会把服务端的版本顶得更远，人还以为在正常保存。
		 */
		if (error instanceof ApiError && error.code === "stale") {
			await resolveStale();
			return false;
		}
		errorText.value =
			error instanceof Error ? error.message : "保存失败，请重试";
		saveState.value = "error";
		return false;
	}
}

function scheduleSave(): void {
	revisions++;
	if (!editable.value) return;
	// 别人先保存过：此时再自动保存只会把冲突反复撞一遍，等作者刷新
	if (stale.value) return;
	saveState.value = "dirty";
	// 仓库文章每次保存都是一次 git 提交 + 一次构建，不做自动保存
	if (isRepo.value) return;
	if (timer !== null) window.clearTimeout(timer);
	timer = window.setTimeout(() => {
		timer = null;
		void save();
	}, 1500);
}

/** 审核员改的那一版渲染出来给作者看，只读，不动自己的稿子 */
async function openReviewBody(): Promise<void> {
	reviewBodyOpen.value = true;
	await nextTick();
	const target = reviewBodyEl.value;
	if (!target || !reviewBody.value) return;
	await Vditor.preview(target, reviewBody.value, {
		cdn: "/admin/vditor",
		lang: "zh_CN",
		mode: isDark.value ? "dark" : "light",
		theme: { current: isDark.value ? "dark" : "light" },
		hljs: { style: isDark.value ? "monokai" : "github", lineNumber: true },
		math: { engine: "KaTeX" },
		anchor: 0,
	});
}

/**
 * 采用审核改稿：覆盖编辑器里的正文。
 * 作者自己再确认一遍保存，别让「看一眼」变成「悄悄替换」。
 */
function applyReviewBody(): void {
	const next = reviewBody.value;
	if (!next) return;
	const ok = window.confirm(
		"用审核员改的这一版替换当前正文？当前正文会被覆盖，替换后还要保存才生效。",
	);
	if (!ok) return;
	form.body = next;
	vditor?.setValue(next);
	reviewBody.value = null;
	reviewBodyOpen.value = false;
	scheduleSave();
}

function onFieldInput(): void {
	scheduleSave();
}

/** 管理员：保存后直接写成仓库文件，不经过审核队列 */
async function onPublish(): Promise<void> {
	const saved = await save();
	if (!saved) return;
	if (
		!window.confirm("发布后直接写入仓库并触发构建，约一分钟后站点上线。确定？")
	) {
		return;
	}
	try {
		await publishPost(postId.value);
		go("/posts");
	} catch (error) {
		errorText.value = error instanceof Error ? error.message : "发布失败";
		saveState.value = "error";
	}
}

async function onSubmit(): Promise<void> {
	if (!editable.value) return;
	const saved = await save();
	if (!saved) return;
	if (!window.confirm("提交审核后正文会锁定，想改可以随时撤回。确定提交？")) {
		return;
	}
	try {
		await submitPost(postId.value);
		go("/posts");
	} catch (error) {
		errorText.value = error instanceof ApiError ? error.message : "提交失败";
		saveState.value = "error";
	}
}

async function onWithdraw(): Promise<void> {
	if (
		!window.confirm(
			"撤回后回到草稿，可以继续修改。审核人会收到一封撤回提醒。确定撤回？",
		)
	) {
		return;
	}
	try {
		await withdrawPost(postId.value);
		location.reload();
	} catch (error) {
		errorText.value = error instanceof Error ? error.message : "撤回失败";
	}
}

function addCustom(): void {
	custom.value.push({
		orig: "",
		key: "",
		value: "",
		initial: "",
		type: "scalar",
	});
}

/** 删掉的行：原来文件里有的键要在下一次保存时送 null，才会从 frontmatter 里消失 */
const removedKeys = ref<string[]>([]);

function removeCustom(index: number): void {
	const row = custom.value[index];
	if (row.orig) removedKeys.value.push(row.orig);
	custom.value.splice(index, 1);
	onFieldInput();
}

/**
 * Vditor 的自定义上传：返回字符串表示错误，返回 null 表示成功。
 * 成功时自己把 Markdown 插进正文，Vditor 不会代劳。
 */
async function onUpload(files: File[]): Promise<string> {
	if (!vditor) return "编辑器还没就绪";
	errorText.value = "";
	const snippets: string[] = [];
	for (const file of files) {
		try {
			const media = await uploadImage(file);
			const alt = file.name.replace(/\.[^.]+$/, "");
			snippets.push(`![${alt}](${media.url})`);
		} catch (error) {
			const reason = error instanceof Error ? error.message : "上传失败";
			errorText.value = `${file.name}：${reason}`;
			saveState.value = "error";
			return `${file.name}：${reason}`;
		}
	}
	vditor.insertValue(`${snippets.join("\n")}\n`);
	scheduleSave();
	// Vditor 约定「出错才返回错误信息」，成功要回空串
	return "";
}

/** 从媒体库挑一张插进正文：插在光标处，编辑器没就绪就追加到末尾 */
function insertLibraryImage(ref: string): void {
	const markdown = `![](${ref})\n`;
	bodyPicker.value = false;
	if (vditor) {
		vditor.insertValue(markdown);
		return;
	}
	form.body = `${form.body.trimEnd()}\n\n${markdown}`;
	onFieldInput();
}

/**
 * Safari 从访达拖入或粘贴图片时，`dataTransfer` 里除了文件还会带一份
 * `text/html`，内容是 `<img src="file:///Users/…">`。Vditor 看到 text/html
 * 就直接按 HTML 插入，根本不走 upload.handler——正文里落下一行本地路径，
 * 图永远裂着，也没有任何报错（Chrome 只给 files，所以只在这个浏览器翻车）。
 * 在捕获阶段先拦下来自己上传。
 */
function editorFiles(event: DragEvent | ClipboardEvent): File[] {
	const el = editorEl.value;
	const target = event.target;
	if (!el || !(target instanceof Node) || !el.contains(target)) return [];
	const carrier =
		event instanceof DragEvent ? event.dataTransfer : event.clipboardData;
	return Array.from(carrier?.files ?? []);
}

function takeDroppedFiles(event: DragEvent | ClipboardEvent): void {
	const files = editorFiles(event);
	if (files.length === 0) return;
	// 拦在这里：Vditor 的监听挂在编辑器元素上，dom 冒泡过不去就不会再插 file://
	event.preventDefault();
	event.stopPropagation();
	void onUpload(files);
}

function onEditorDrop(event: DragEvent): void {
	takeDroppedFiles(event);
}

function onEditorPaste(event: ClipboardEvent): void {
	takeDroppedFiles(event);
}

function createEditor(): void {
	if (!editorEl.value) return;
	vditor = new Vditor(editorEl.value, {
		cdn: "/admin/vditor",
		value: form.body,
		mode: isMdx.value ? "sv" : "ir",
		lang: "zh_CN",
		height: 600,
		// 高度由卡片决定（见 .editor 的样式），自带的拖拽把手会和它打架
		resize: { enable: false },
		theme: isDark.value ? "dark" : "classic",
		cache: { enable: false },
		// MDX 的分屏预览只会把 import 语句当正文、组件是个空标签，看了反而误判，直接不给
		toolbar: isMdx.value
			? TOOLBAR.filter((item) => item !== "both" && item !== "preview")
			: TOOLBAR,
		placeholder: "正文…",
		preview: {
			// MDX 只写源码：markdown 预览里 import 会变成一行正文、组件是空标签，看着像坏了
			mode: isMdx.value ? "editor" : "both",
			theme: { current: isDark.value ? "dark" : "light" },
			hljs: { style: isDark.value ? "monokai" : "github", lineNumber: true },
			math: { engine: "KaTeX" },
			// Lute 默认关掉了这三样。开着编辑器才会把 ==高亮== 画成底色、
			// ^上标^ / ~下标~ 画成上下标；关着就只看到一堆源码符号
			markdown: { mark: true, sup: true, sub: true },
		},
		upload: {
			accept: "image/png,image/jpeg,image/webp,image/gif,image/avif",
			handler: (files: File[]) => onUpload(files),
		},
		input: (value: string) => {
			form.body = value;
			scheduleSave();
			scheduleHighlights();
		},
		after: () => {
			ready.value = true;
			if (!editable.value) vditor?.disabled();
			watchEditorRender();
		},
	});
}

/* ---------- 正文批注：高亮 + 点开看内容 ---------- */

type HighlightCtor = new (...ranges: Range[]) => unknown;
interface HighlightRegistryLike {
	set(name: string, highlight: unknown): void;
	delete(name: string): void;
}

function highlightRegistry(): HighlightRegistryLike | null {
	const registry = (CSS as unknown as { highlights?: HighlightRegistryLike })
		.highlights;
	return registry ?? null;
}

/**
 * 正文 DOM 根：即时渲染模式是 pre，所见即所得模式是 div；源码模式没有文本节点，跳过。
 * Vditor 把几种模式的容器都建在页面里（其余 display:none），querySelector 拿到的是
 * 文档里第一个、往往是隐藏的那个空容器，所以要按可见性挑。
 */
function editorTextRoot(): HTMLElement | null {
	const host = editorEl.value;
	if (!host) return null;
	const list = [
		...host.querySelectorAll<HTMLElement>(
			".vditor-ir .vditor-reset, .vditor-wysiwyg .vditor-reset",
		),
	];
	const shown = list.find((el) => el.offsetParent !== null);
	if (shown) return shown;
	return list.find((el) => (el.textContent ?? "").trim().length > 0) ?? null;
}

/**
 * 把批注引用的那段话映射回正文里的 Range。
 * 引用可能跨多个文本节点（加粗、链接会把文字切断），所以按字符建索引再回查；
 * 同时把空白折叠掉——正文里的换行在 DOM 里没有对应字符。
 */
function locateQuote(root: HTMLElement, quote: string): Range | null {
	const wanted = quote.replace(/\s+/g, " ").trim();
	if (!wanted) return null;

	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const chars: { node: Text; offset: number }[] = [];
	let flat = "";
	while (walker.nextNode()) {
		const node = walker.currentNode as Text;
		const data = node.data;
		for (let i = 0; i < data.length; i += 1) {
			const ch = data[i];
			if (/\s/.test(ch)) {
				if (flat.endsWith(" ")) continue;
				flat += " ";
			} else {
				flat += ch;
			}
			chars.push({ node, offset: i });
		}
	}

	const at = flat.indexOf(wanted);
	if (at < 0) return null;
	const start = chars[at];
	const end = chars[at + wanted.length - 1];
	if (!start || !end) return null;

	const range = document.createRange();
	range.setStart(start.node, start.offset);
	range.setEnd(end.node, end.offset + 1);
	return range;
}

/**
 * 用 CSS Custom Highlight API 上色，不往正文里插标签：
 * 编辑器每次保存都读 DOM，插 <mark> 会被序列化进 Markdown 里。
 */
function applyNoteHighlights(): void {
	const registry = highlightRegistry();
	const Ctor = (window as Window & { Highlight?: HighlightCtor }).Highlight;
	noteHits.length = 0;
	noteMatchCount.value = 0;
	registry?.delete(HIGHLIGHT_NAME);
	if (!registry || !Ctor || reviewNotes.value.length === 0) return;

	const root = editorTextRoot();
	if (!root) return;

	const ranges: Range[] = [];
	reviewNotes.value.forEach((note, index) => {
		const range = locateQuote(root, note.quote);
		if (!range) return;
		ranges.push(range);
		noteHits.push({ note, index, range });
	});
	noteScanned.value = true;
	if (ranges.length > 0) {
		registry.set(HIGHLIGHT_NAME, new Ctor(...ranges));
		noteMatchCount.value = ranges.length;
	}
}

/* ---------- 行内颜色 / 底色的编辑器内显示 ---------- */

/**
 * 行内 `<span style="color:…">` 在 Vditor 里只是两个灰色标签，中间的文字不变色。
 * 这里用 CSS Custom Highlight 补上，不往正文插节点——编辑器保存时读的是 DOM，
 * 插标签会被序列化进 Markdown。
 * 只处理文字颜色：底色走 `==高亮==`，Lute 自己渲染成真 `<mark>`，样式跟文章页同一套。
 */
const COLOR_HIGHLIGHT_PREFIX = "yb-inline-color-";
const colorHighlightKeys = new Set<string>();
let colorStyleEl: HTMLStyleElement | null = null;

const INLINE_COLOR_OPEN = /^<span style="color:\s*(#[0-9a-f]{3,8})/i;
const INLINE_COLOR_CLOSE = /^<\/span>/i;

function applyInlineColors(): void {
	const registry = highlightRegistry();
	const Ctor = (window as Window & { Highlight?: HighlightCtor }).Highlight;
	for (const key of colorHighlightKeys) registry?.delete(key);
	colorHighlightKeys.clear();
	if (!registry || !Ctor) return;

	const root = editorTextRoot();
	if (!root) return;

	/** 同一个颜色的那批文字只注册一次 */
	const groups = new Map<string, Range[]>();
	const nodes = root.querySelectorAll<HTMLElement>(
		'span[data-type="html-inline"]',
	);
	for (const node of nodes) {
		const raw = (node.textContent ?? "").replace(/\u200b/g, "").trim();
		const found = INLINE_COLOR_OPEN.exec(raw);
		if (!found) continue;
		const color = found[1];
		const ranges: Range[] = [];
		let next: Node | null = node.nextSibling;
		while (next) {
			const text = (next.textContent ?? "").replace(/\u200b/g, "").trim();
			if (INLINE_COLOR_CLOSE.test(text)) break;
			if (next.nodeType === Node.TEXT_NODE && (next.textContent ?? "").trim()) {
				const range = document.createRange();
				range.selectNodeContents(next);
				ranges.push(range);
			}
			next = next.nextSibling;
		}
		if (ranges.length === 0) continue;
		const bucket = groups.get(color) ?? [];
		bucket.push(...ranges);
		groups.set(color, bucket);
	}

	const rules: string[] = [];
	let index = 0;
	for (const [color, ranges] of groups) {
		const key = `${COLOR_HIGHLIGHT_PREFIX}${index}`;
		index += 1;
		rules.push(`::highlight(${key}) { color: ${color}; }`);
		registry.set(key, new Ctor(...ranges));
		colorHighlightKeys.add(key);
	}

	if (!colorStyleEl) {
		colorStyleEl = document.createElement("style");
		document.head.appendChild(colorStyleEl);
	}
	colorStyleEl.textContent = rules.join("\n");
}

/** 正文一改，编辑器就会重排 DOM，原来的 Range 会失效，安静地补一次 */
function scheduleHighlights(): void {
	if (highlightTimer !== null) window.clearTimeout(highlightTimer);
	highlightTimer = window.setTimeout(() => {
		highlightTimer = null;
		applyNoteHighlights();
		applyInlineColors();
	}, 400);
}

/**
 * after 回调跑的时候正文还没铺完（IR 模式要再渲染一拍），所以盯着正文容器：
 * 第一次渲染、改字、重排都会触发，省得靠固定延时猜。
 */
function watchEditorRender(): void {
	renderObserver?.disconnect();
	renderObserver = null;
	const host =
		editorEl.value?.querySelector<HTMLElement>(".vditor-content") ??
		editorTextRoot();
	if (host) {
		renderObserver = new MutationObserver(() => scheduleHighlights());
		renderObserver.observe(host, {
			childList: true,
			subtree: true,
			characterData: true,
		});
	}
	applyWhenRendered();
}

/** 首屏那次如果还空着，就短间隔补几拍：观察器万一盯错了容器也能兜住 */
function applyWhenRendered(attempt = 0): void {
	const root = editorTextRoot();
	if (root && (root.textContent ?? "").trim().length > 0) {
		applyNoteHighlights();
		return;
	}
	if (attempt < 40) {
		window.setTimeout(() => applyWhenRendered(attempt + 1), 150);
	}
}

function caretPoint(
	x: number,
	y: number,
): { node: Node; offset: number } | null {
	const doc = document as Document & {
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
		caretPositionFromPoint?: (
			x: number,
			y: number,
		) => { offsetNode: Node; offset: number } | null;
	};
	const range = doc.caretRangeFromPoint?.(x, y);
	if (range) return { node: range.startContainer, offset: range.startOffset };
	const pos = doc.caretPositionFromPoint?.(x, y);
	return pos ? { node: pos.offsetNode, offset: pos.offset } : null;
}

function openNote(hit: NoteHit, rect: DOMRect): void {
	const width = 300;
	const left = Math.min(
		Math.max(12, rect.left),
		window.innerWidth - width - 16,
	);
	const top = Math.min(rect.bottom + 8, window.innerHeight - 170);
	notePopover.value = { index: hit.index, note: hit.note, top, left };
}

/** 点在正文上：命中高亮就弹批注，点空白处收起 */
function onEditorClick(event: MouseEvent): void {
	if (noteHits.length === 0) return;
	const caret = caretPoint(event.clientX, event.clientY);
	if (!caret) return;
	const hit = noteHits.find(({ range }) => {
		try {
			return range.isPointInRange(caret.node, caret.offset);
		} catch {
			return false;
		}
	});
	if (!hit) {
		notePopover.value = null;
		return;
	}
	openNote(hit, hit.range.getBoundingClientRect());
}

/** 卡片里点第几条，就滚到正文里对应的高亮上，顺手把批注弹出来 */
function focusNote(index: number): void {
	applyNoteHighlights();
	const hit = noteHits.find((row) => row.index === index);
	if (!hit) return;
	ignoreScrollUntil = Date.now() + 700;
	hit.range.startContainer.parentElement?.scrollIntoView({ block: "center" });
	window.setTimeout(() => {
		const next = noteHits.find((row) => row.index === index);
		if (next) openNote(next, next.range.getBoundingClientRect());
	}, 60);
}

function closeNotePopover(): void {
	notePopover.value = null;
}

function onPopoverScroll(): void {
	if (Date.now() < ignoreScrollUntil) return;
	notePopover.value = null;
	if (tintMenu.open) closeTintMenu();
}

function onPopoverKey(event: KeyboardEvent): void {
	if (event.key === "Escape") {
		notePopover.value = null;
		if (tintMenu.open) closeTintMenu();
	}
}

function onDocumentClick(event: MouseEvent): void {
	if (!notePopover.value) return;
	const target = event.target as HTMLElement | null;
	if (target?.closest(".note-pop") || target?.closest(".editor")) return;
	notePopover.value = null;
}

/**
 * 色板挂到 body 上，靠这里收：mousedown 在工具栏自己的 click 之前，
 * 所以换按钮时旧面板先关、新的再开，不会闪一下又消失。
 */
function onTintOutside(event: MouseEvent): void {
	if (!tintMenu.open) return;
	const target = event.target as HTMLElement | null;
	if (target?.closest(".tint-pop")) return;
	closeTintMenu();
}

function onKeydown(event: KeyboardEvent): void {
	if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
		event.preventDefault();
		void save();
	}
}

function beforeUnload(event: BeforeUnloadEvent): void {
	if (["dirty","saving","error"].includes(saveState.value)) {
		event.preventDefault();
		event.returnValue = "";
	}
}

async function onDeleteRepo(): Promise<void> {
	if (
		!window.confirm(
			`删除《${form.title}》？会从仓库里删掉文件并触发构建，站点上这条链接就没了。`,
		)
	) {
		return;
	}
	try {
		await deleteRepoPost(loadedSlug.value);
		go("/posts");
	} catch (error) {
		errorText.value = error instanceof Error ? error.message : "删除失败";
	}
}

onMounted(async () => {
	let local: PostDetail | null = null;
	let remote: RepoPostDetail | null = null;
	try {
		if (isRepo.value) {
			remote = await getRepoPost(repoSlug.value);
			if (!remote) errorText.value = "文章不存在";
		} else {
			local = await getPost(postId.value);
			if (!local) errorText.value = "文章不存在";
			else {
				reviewVerdict.value = local.review_note ?? "";
				reviewBody.value = local.review_body ?? null;
				try {
					reviewNotes.value = await getPostNotes(postId.value);
				} catch {
					// 批注取不到不该挡住编辑
				}
			}
		}
	} catch (error) {
		errorText.value = error instanceof Error ? error.message : "读取失败";
	} finally {
		loading.value = false;
	}

	// 编辑器容器在 v-else 分支里，必须等 loading 翻掉、DOM 挂上之后才能初始化
	await nextTick();
	if(local || remote){await ensureOrgs();base=snapshot((local??remote)!);}
	if (local) fill(local);
	if (remote) fillRepo(remote);
	if (local || remote) createEditor();
	// 系列列表只用来算序号提示，晚一步没关系，失败也不挡编辑
	if (local || remote) void loadSeries();
	// 协作人数同理：读不到就不显示，不影响改稿
	if (local || remote) void loadCollabCount();

	window.addEventListener("keydown", onKeydown);
	window.addEventListener("beforeunload", beforeUnload);
	window.addEventListener("scroll", onPopoverScroll, true);
	window.addEventListener("keydown", onPopoverKey);
	document.addEventListener("click", onDocumentClick);
	document.addEventListener("mousedown", onTintOutside);
	// 选区随时可能被工具栏、取色器抢走，先记下来
	document.addEventListener("selectionchange", rememberSelection);
	// 捕获阶段先于 Vditor 自己的 drop/paste 处理，见 takeDroppedFiles
	document.addEventListener("drop", onEditorDrop, true);
	document.addEventListener("paste", onEditorPaste, true);
});

onBeforeUnmount(() => {
	window.removeEventListener("keydown", onKeydown);
	window.removeEventListener("beforeunload", beforeUnload);
	window.removeEventListener("scroll", onPopoverScroll, true);
	window.removeEventListener("keydown", onPopoverKey);
	document.removeEventListener("click", onDocumentClick);
	document.removeEventListener("mousedown", onTintOutside);
	document.removeEventListener("selectionchange", rememberSelection);
	document.removeEventListener("drop", onEditorDrop, true);
	document.removeEventListener("paste", onEditorPaste, true);
	if (timer !== null) window.clearTimeout(timer);
	if (highlightTimer !== null) window.clearTimeout(highlightTimer);
	window.clearTimeout(hintTimer);
	if (coverTimer.value) window.clearTimeout(coverTimer.value);
	renderObserver?.disconnect();
	highlightRegistry()?.delete(HIGHLIGHT_NAME);
	for (const key of colorHighlightKeys) highlightRegistry()?.delete(key);
	colorHighlightKeys.clear();
	colorStyleEl?.remove();
	colorStyleEl = null;
	vditor?.destroy();
	vditor = null;
});

watch(isDark, (dark) => {
	if (!vditor) return;
	vditor.setTheme(
		dark ? "dark" : "classic",
		dark ? "dark" : "light",
		dark ? "monokai" : "github",
	);
	/*
	 * mermaid 的图是渲染好的静态 SVG，setTheme 不会重画，深色下会留一张白底图。
	 * 正文里没有 ```mermaid 就不折腾，有的话按新主题重建一次编辑器——
	 * 内容在 form.body 里，重建不丢东西，光标会回到开头（切主题本来也不该是编辑中的动作）。
	 */
	if (!form.body.includes("```mermaid")) return;
	vditor.destroy();
	vditor = null;
	if (editorEl.value) editorEl.value.innerHTML = "";
	createEditor();
});
</script>

<template>
	<div>
		<div v-if="inlineHint" class="inline-hint" role="status">
			{{ inlineHint }}
		</div>
		<PageHeader title="编辑文章" :desc="pageDesc">
			<template #actions>
				<button type="button" class="btn-ghost" @click="go('/posts')">
					返回列表
				</button>
				<button
					type="button"
					class="btn-ghost"
					title="预览草稿或查看线上页面"
					@click="previewOpen = true"
				>
					<AppIcon name="eye" :size="15" />
					预览页面
				</button>
				<button v-if="loadedSlug&&!isShared" type="button" class="btn-ghost" @click="historyOpen=true">版本历史</button>
				<button
					v-if="loadedSlug"
					type="button"
					class="btn-ghost"
					title="邀请别人一起改这一篇"
					@click="openCollab"
				>
					<AppIcon name="users" :size="15" />
					协作
					<span v-if="collabCount > 0" class="collab-count">{{ collabCount }}</span>
				</button>
				<button
					v-if="status === 'pending'"
					type="button"
					class="btn-regular"
					@click="onWithdraw"
				>
					撤回审核
				</button>
				<button
					v-else
					type="button"
					class="btn-regular"
					:disabled="!editable || saveState === 'saving'"
					@click="save()"
				>
					<AppIcon name="save" :size="15" />
					保存
				</button>
				<button
					v-if="editable && !isRepo && !isShared"
					type="button"
					class="btn-primary"
					@click="isAdmin ? onPublish() : onSubmit()"
				>
					{{ isAdmin ? "发布" : "提交审核" }}
				</button>
				<button
					v-if="isRepo && isAdmin"
					type="button"
					class="btn-ghost danger"
					@click="onDeleteRepo"
				>
					删除
				</button>
			</template>
		</PageHeader>

		<p v-if="isShared" class="shared-note">
			这篇是别人共享给你的：正文与属性都能改，提交审核、撤回与删除由作者来做。
		</p>

		<VersionHistory v-if="historyOpen" :post="postId" :slug="isRepo?loadedSlug:undefined" :base="isRepo?baseSha:baseRev" :read-only="!editable||stale||['dirty','saving','error'].includes(saveState)" @restored="restored" @close="historyOpen=false"/>
    <EditorPresence v-if="editable && loadedSlug && (isShared || collabCount>0)" :host="editorEl" :slug="loadedSlug" />
    <MergeDraft v-if="conflict" :base="conflict.base" :local="conflict.local" :remote="conflict.remote" @apply="applyMerge" @close="conflict=null" />
    <p v-if="errorText" class="error">{{ errorText }} <button type="button" v-if="stale" class="btn-ghost" @click="resolveStale">重新对照</button></p>
		<LoadingState v-if="loading" variant="doc" :rows="5" />

		<template v-else>
			<div class="edit-layout">
				<div class="col-main">
					<section
						v-if="!isRepo && (reviewVerdict || reviewNotes.length || reviewBody)"
						class="card-base panel review-card"
					>
						<div class="review-head">
							<p class="panel-title">审核意见</p>
							<span v-if="reviewNotes.length" class="review-count">
								{{ reviewNotes.length }} 条批注
							</span>
						</div>
						<p v-if="reviewVerdict" class="review-verdict">{{ reviewVerdict }}</p>
						<ul v-if="reviewNotes.length" class="review-notes">
							<li
								v-for="(item, index) in reviewNotes"
								:key="item.id"
								:class="{ active: notePopover?.index === index }"
								role="button"
								tabindex="0"
								@click="focusNote(index)"
								@keydown.enter.prevent="focusNote(index)"
							>
								<p class="rn-quote">
									<span class="rn-idx">{{ index + 1 }}</span>
									{{ item.quote }}
								</p>
								<p class="rn-text">{{ item.note }}</p>
								<p class="rn-by">{{ item.reviewer }}</p>
							</li>
						</ul>
						<div v-if="reviewBody" class="rb-tip">
							<p class="rb-title">审核员直接改了一版正文，可以用作参考</p>
							<div class="rb-actions">
								<button type="button" class="btn-regular" @click="openReviewBody">
									看看改了什么
								</button>
								<button type="button" class="btn-primary" @click="applyReviewBody">
									用这版覆盖
								</button>
							</div>
						</div>
						<p class="rn-hint">
							<template v-if="!noteScanned || noteMatchCount > 0">
								正文里带底色的句子就是被划的重点，点一下能看批注；按条改完再提交审核。
							</template>
							<template v-else>
								这几段原文在正文里已经找不到了（可能改过），照批注的意思改就行。
							</template>
						</p>
					</section>

					<section class="card-base panel editor-panel">
						<div class="doc-head">
							<div class="doc-label">
								<span>标题</span>
								<code class="fm-key">title</code>
								<span
									v-if="saveHint"
									class="save-state"
									:data-state="saveState"
								>{{ saveHint }}</span>
							</div>
							<input
								id="post-title"
								v-model="form.title"
								class="doc-title"
								maxlength="120"
								:disabled="!editable"
								placeholder="文章标题"
								@input="onFieldInput"
							/>
							<div class="doc-sub">
								<code class="slug-tag">/posts/{{ form.slug || "…" }}/</code>
								<span class="pill" :data-status="isRepo ? 'published' : status">
									{{ isRepo ? "仓库文件" : statusLabel }}
								</span>
								<span
									v-if="isMdx"
									class="mdx-tag"
									title="MDX 里的组件在编辑器里渲染不出来，用「预览页面」看效果"
								>MDX · 源码模式</span>
								<span class="doc-sub-key">正文 <code class="fm-key">body</code></span>
							</div>
						</div>
						<div ref="editorEl" class="editor" @click="onEditorClick" />
						<!-- 文字颜色的取色板，位置贴着工具栏按钮 -->
						<Teleport to="body">
							<div
								v-if="tintMenu.open"
								ref="tintPanel"
								class="tint-pop"
								:style="{ left: `${tintMenu.left}px`, top: `${tintMenu.top}px` }"
								@mousedown.stop
							>
								<p class="tint-pop__title">
									文字颜色
								</p>
								<div class="tint-pop__grid">
									<button
										v-for="preset in TINT_PRESETS"
										:key="preset"
										type="button"
										class="tint-swatch"
										:style="{ background: preset }"
										:title="preset"
										@click="applyTintColor(preset)"
									/>
								</div>
								<label class="tint-pop__custom">
									<input
										type="color"
										class="tint-pop__picker"
										value="#e11d48"
										aria-label="自定义颜色"
										@input="applyTint"
									/>
									<span>自定义</span>
								</label>
							</div>
						</Teleport>
					</section>
				</div>

				<aside class="col-rail">
					<section v-for="group in GROUPS" :key="group.title" class="card-base panel">
						<p class="panel-title">{{ group.title }}</p>
						<p v-if="group.note" class="panel-hint">{{ group.note }}</p>

						<div v-for="def in rowDefs(group)" :key="def.key" class="field-row">
							<label v-if="def.kind !== 'bool'" class="field-label" :for="`f-${def.key}`">
								{{ def.label }}
								<code class="fm-key">{{ def.key }}</code>
								<code v-if="def.kind === 'series'" class="fm-key">seriesOrder</code>
							</label>

							<select v-if="def.kind === 'maturity'" id="f-maturity" v-model="vals.maturity" class="field" :disabled="!editable || isShared" @change="onFieldInput">
								<option value="">沿用编目</option>
								<option value="seed">萌芽</option>
								<option value="growing">生长</option>
								<option value="mature">成熟</option>
								<option value="archived">归档</option>
							</select>
							<template v-else-if="def.kind === 'provenance'">
								<div class="prov">
									<div class="prov-kinds">
										<button
											v-for="kind in PROV_KINDS"
											:key="kind.value"
											type="button"
											class="prov-kind"
											:class="{ on: prov.kind === kind.value }"
											:disabled="!editable"
											@click="
												prov.kind = kind.value;
												onFieldInput();
											"
										>
											{{ kind.label }}
										</button>
									</div>
									<div v-if="prov.kind && prov.kind !== 'handwritten'" class="prov-detail">
										<input
											v-model="prov.model"
											class="field"
											placeholder="模型，如 DeepSeek-V4.1-Flash"
											:disabled="!editable"
											@input="onFieldInput"
										/>
										<input
											v-model="prov.agent"
											class="field"
											placeholder="Agent / 工具，如 WorkBuddy"
											:disabled="!editable"
											@input="onFieldInput"
										/>
										<input
											v-model="prov.note"
											class="field"
											placeholder="备注，如：大纲由模型给出，正文自己重写"
											:disabled="!editable"
											@input="onFieldInput"
										/>
									</div>
								</div>
							</template>

							<template v-else-if="def.kind === 'org'">
								<select
									class="field"
									:value="orgSlug"
									:disabled="!editable || orgsLoading"
									@change="onOrgChange"
								>
									<option value="">不归属任何组织</option>
									<option
										v-for="org in orgOptions"
										:key="org.id"
										:value="org.slug"
									>
										{{ org.name }}
									</option>
								</select>
								<p v-if="orgsLoading" class="field-hint">读取组织…</p>
								<p v-else-if="orgOptions.length === 0" class="field-hint">
									你还没有参加任何组织，去「组织」页建一个或等对方邀请。
								</p>
							</template>

							<template v-else-if="def.kind === 'visibility'">
								<SegTabs
									:model-value="guard.visibility"
									:options="VISIBILITY_TABS"
									@update:model-value="onVisibilityChange"
								/>
								<p class="field-hint">
									{{ VISIBILITY_NOTE[guard.visibility] }}
								</p>
								<div v-if="guard.visibility === 'users'" class="guard-list">
									<p v-if="membersLoading" class="guard-tip">
										读取用户列表…
									</p>
									<p v-else-if="membersError" class="guard-tip is-warn">
										{{ membersError }}。已有名单不会丢，只是这次加不了新的人。
									</p>
									<label
										v-for="item in guardChoices"
										:key="item.value"
										class="guard-row"
										:class="{ on: isPicked(item.value) }"
									>
										<input
											type="checkbox"
											:checked="isPicked(item.value)"
											:disabled="!editable"
											@change="toggleMember(item.value)"
										/>
										<span class="guard-name">{{ item.label }}</span>
										<span class="guard-sub">{{ item.sub }}</span>
									</label>
									<p
										v-if="!membersLoading && !membersError && guardChoices.length === 0"
										class="guard-tip"
									>
										站内还没有别的账号，可以先建一个再来勾。
									</p>
								</div>
							</template>

							<template v-else-if="def.kind === 'bool'">
								<label class="check-row" :for="`f-${def.key}`">
									<input
										:id="`f-${def.key}`"
										v-model="flags[def.key]"
										type="checkbox"
										:disabled="!editable"
										@change="onFieldInput"
									/>
									<span>{{ def.label }}</span>
									<code class="fm-key">{{ def.key }}</code>
								</label>
							</template>

							<template v-else-if="def.kind === 'tags'">
								<input
									:id="`f-${def.key}`"
									v-model="vals.tags"
									class="field"
									:disabled="!editable"
									:placeholder="def.placeholder"
									@input="onFieldInput"
								/>
							</template>

							<template v-else-if="def.kind === 'series'">
								<div class="series-row">
									<button
										type="button"
										class="picker-btn"
										:disabled="!editable"
										@click="openSeries"
									>
										<span
											class="picker-val"
											:class="{ 'is-empty': !textOf('series').trim() }"
										>
											{{ textOf("series").trim() || def.placeholder }}
										</span>
										<AppIcon name="chevron" :size="14" />
									</button>
									<input
										id="f-seriesOrder"
										v-model="vals.seriesOrder"
										class="field order-input"
										type="number"
										min="1"
										:disabled="!editable || !textOf('series').trim()"
										placeholder="序号"
										aria-label="系列序号"
										@input="onFieldInput"
									/>
								</div>
								<p v-if="seriesOrderHint" class="field-hint order-hint">
									{{ seriesOrderHint }}
									<button
										v-if="editable && canSuggestOrder"
										type="button"
										class="hint-btn"
										@click="useNextOrder"
									>
										填 {{ nextFreeOrder }}
									</button>
								</p>
							</template>

							<template v-else-if="def.kind === 'image'">
								<div class="cover-row">
									<img
										v-if="coverPreview"
										class="cover-thumb"
										:src="coverPreview"
										alt=""
										@error="onCoverError"
									/>
									<input
										:id="`f-${def.key}`"
										v-model="vals.image"
										class="field"
										:disabled="!editable"
										:placeholder="def.placeholder"
										@input="
											coverBroken = false;
											coverTry = 0;
											onFieldInput();
										"
									/>
									<button
										type="button"
										class="cover-pick"
										:disabled="!editable"
										title="从媒体库里挑一张，或直接上传"
										@click="coverPicker = true"
									>
										<AppIcon name="image" :size="14" />
									</button>
								</div>
							</template>

							<template v-else-if="def.key === 'slug'">
								<div class="slug-wrap">
									<span class="slug-prefix">/posts/</span>
									<input
										id="f-slug"
										v-model="form.slug"
										class="field slug-input"
										maxlength="60"
										:disabled="!editable"
										:placeholder="def.placeholder"
										@input="onFieldInput"
									/>
									<span class="slug-prefix">/</span>
								</div>
								<p class="field-hint">
									2–60 位小写字母、数字与连字符，发布后不要再改。
								</p>
							</template>

							<textarea
								v-else-if="def.kind === 'textarea'"
								:id="`f-${def.key}`"
								v-model="vals[def.key]"
								class="field summary"
								rows="3"
								maxlength="300"
								:disabled="!editable"
								:placeholder="def.placeholder"
								@input="onFieldInput"
							/>

							<input
								v-else
								:id="`f-${def.key}`"
								v-model="vals[def.key]"
								class="field"
								:type="
									def.kind === 'number'
										? 'number'
										: def.kind === 'password'
											? 'password'
											: 'text'
								"
								:disabled="!editable"
								:placeholder="def.placeholder"
								@input="onFieldInput"
							/>
							<p v-if="def.hint" class="field-hint">{{ def.hint }}</p>
						</div>
					</section>

					<section class="card-base panel">
						<p class="panel-title">
							自定义属性
							<span class="panel-count">{{ custom.length }}</span>
						</p>
						<p class="panel-hint">
							schema 之外要写的键放这里，按原样写进 frontmatter；同名的会用模板里的值。
						</p>

						<div v-for="(row, index) in custom" :key="index" class="custom-row">
							<input
								v-model="row.key"
								class="field custom-key"
								placeholder="key"
								:disabled="!editable || row.type === 'object'"
								@input="onFieldInput"
							/>
							<input
								v-model="row.value"
								class="field custom-value"
								:placeholder="row.type === 'list' ? '用逗号分隔' : 'value'"
								:disabled="!editable || row.type === 'object'"
								@input="onFieldInput"
							/>
							<button
								type="button"
								class="row-del"
								title="删除这条属性"
								:disabled="!editable"
								@click="removeCustom(index)"
							>
								✕
							</button>
						</div>

						<button type="button" class="add-row" :disabled="!editable" @click="addCustom">
							＋ 添加属性
						</button>
					</section>
				</aside>
			</div>
		</template>

		<MediaPickerDialog
			v-if="coverPicker"
			context="post"
			:post-dir="postDir"
			:initial="textOf('image')"
			@close="coverPicker = false"
			@select="
				(value) => {
					vals.image = value;
					coverBroken = false;
					coverTry = 0;
					onFieldInput();
				}
			"
		/>

		<MediaPickerDialog
			v-if="bodyPicker"
			context="post"
			:post-dir="postDir"
			@close="bodyPicker = false"
			@select="insertLibraryImage"
		/>

		<CollabDialog
			v-if="collabOpen"
			:slug="collabSlug"
			:can-manage="canManageCollab"
			@close="collabOpen = false"
			@changed="collabCount = $event"
		/>

		<SeriesPickerDialog
			v-if="seriesOpen"
			:current="textOf('series')"
			:order="textOf('seriesOrder')"
			:series="seriesList"
			:self-slug="selfSlug"
			:loading="seriesLoading"
			@close="seriesOpen = false"
			@apply="applySeries"
		/>

		<MindMapDialog
			v-if="mmOpen"
			:key="mmNew ? 'new' : mmIndex"
			:initial="mmInitial"
			:initial-source="mmInitialSource"
			:block-count="mmBlocks.length"
			:block-index="mmIndex"
			:kind="mmKind"
			:preview="mmPreview"
			:new-mode="mmNew"
			:dark="isDark"
			:notice="mmNotice"
			:target-label="mmTargetLabel"
			@close="mmOpen = false"
			@create="startNewMindMap"
			@pick="pickMindMap"
			@submit="applyMindMap"
		/>

		<PagePreview
			v-if="previewOpen"
			:editable="editable"
			:body="form.body"
			@apply="applyPreview"
			:url="previewUrl"
			:title="form.title"
			@close="previewOpen = false"
		/>

		<div
			v-if="reviewBodyOpen"
			class="rb-modal"
			@click.self="reviewBodyOpen = false"
		>
			<div class="rb-box card-base">
				<header class="rb-head">
					<p class="panel-title">审核员改过的版本</p>
					<button
						type="button"
						class="btn-ghost"
						@click="reviewBodyOpen = false"
					>
						关闭
					</button>
				</header>
				<div ref="reviewBodyEl" class="rb-content"></div>
				<footer class="rb-foot">
					<p class="rb-note">
						覆盖只会替换编辑器里的正文，保存之后才算数。
					</p>
					<div class="rb-actions">
						<button
							type="button"
							class="btn-regular"
							@click="reviewBodyOpen = false"
						>
							先只看看
						</button>
						<button type="button" class="btn-primary" @click="applyReviewBody">
							用这版覆盖正文
						</button>
					</div>
				</footer>
			</div>
		</div>

		<div
			v-if="notePopover"
			class="note-pop card-base"
			:style="{ top: `${notePopover.top}px`, left: `${notePopover.left}px` }"
		>
			<p class="note-pop-head">
				<span class="rn-idx">{{ notePopover.index + 1 }}</span>
				<span class="note-pop-by">{{ notePopover.note.reviewer }} 的批注</span>
				<button
					type="button"
					class="note-pop-close"
					aria-label="关闭批注"
					@click="closeNotePopover"
				>
					✕
				</button>
			</p>
			<p class="note-pop-text">{{ notePopover.note.note }}</p>
			<p class="note-pop-quote">「{{ notePopover.note.quote }}」</p>
		</div>
	</div>
</template>

<style scoped>
.panel {
	padding: 0.9rem 1rem;
	margin-bottom: 0.75rem;
}

.panel-title {
	display: flex;
	align-items: center;
	gap: 0.35rem;
	margin: 0;
	font-size: 0.8rem;
	font-weight: 600;
	color: var(--fg-75);
}

/* 审核意见：总评一段，下面按条列批注，作者照着改 */
.review-card {
	border-color: color-mix(
		in oklab,
		var(--admonitions-color-caution) 40%,
		var(--line-divider)
	);
	background: color-mix(
		in oklab,
		var(--admonitions-color-caution) 5%,
		var(--card-bg)
	);
}

/* 审核员改的那一版：跟批注分开，别让作者以为批注已经自动改进了正文 */
.rb-tip {
	margin-top: 0.75rem;
	padding: 0.7rem 0.8rem;
	border: 1px solid var(--line-divider);
	border-radius: 0.7rem;
	background: var(--card-bg);
}

.rb-title {
	margin: 0 0 0.55rem;
	font-size: 0.78rem;
	color: var(--fg-90);
}

.rb-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 0.4rem;
}

.rb-modal {
	position: fixed;
	inset: 0;
	z-index: 60;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 2rem 1rem;
	background: rgba(0, 0, 0, 0.45);
}

.rb-box {
	display: flex;
	flex-direction: column;
	width: min(46rem, 100%);
	max-height: 82vh;
	padding: 1rem 1.1rem;
	border-radius: 0.9rem;
}

.rb-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	padding-bottom: 0.6rem;
	border-bottom: 1px solid var(--line-divider);
}

/* Vditor.preview 把 .vditor-reset 加在容器本身上，所以字号字体要写在容器上 */
.rb-content {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	padding: 0.85rem 0.1rem;
	font-family: inherit;
	font-size: 0.9rem;
	line-height: 1.75;
}

.rb-foot {
	padding-top: 0.7rem;
	border-top: 1px solid var(--line-divider);
}

.rb-note {
	margin: 0 0 0.55rem;
	font-size: 0.73rem;
	color: var(--fg-50);
}

.review-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
}

.review-count {
	padding: 0 0.4rem;
	border-radius: 999px;
	background: color-mix(
		in oklab,
		var(--admonitions-color-caution) 18%,
		transparent
	);
	color: var(--admonitions-color-caution);
	font-size: 0.68rem;
}

.review-verdict {
	margin: 0.45rem 0 0;
	font-size: 0.83rem;
	line-height: 1.7;
	color: var(--fg-90);
}

.review-notes {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
	margin: 0.55rem 0 0;
	padding: 0;
	list-style: none;
}

.review-notes li {
	padding: 0.5rem 0.6rem;
	border-radius: 0.55rem;
	background: var(--card-bg);
	border: 1px solid var(--line-divider);
	cursor: pointer;
	transition:
		border-color 0.15s ease,
		box-shadow 0.15s ease;
}

.review-notes li:hover,
.review-notes li:focus-visible {
	border-color: color-mix(
		in oklab,
		var(--admonitions-color-caution) 45%,
		var(--line-divider)
	);
	outline: none;
}

.review-notes li.active {
	border-color: var(--admonitions-color-caution);
	box-shadow: 0 0 0 2px
		color-mix(in oklab, var(--admonitions-color-caution) 18%, transparent);
}

/* 点正文里的高亮弹出来的批注气泡 */
.note-pop {
	position: fixed;
	z-index: 70;
	width: 19rem;
	padding: 0.6rem 0.7rem 0.65rem;
	border-radius: 0.7rem;
	border-color: color-mix(
		in oklab,
		var(--admonitions-color-caution) 45%,
		var(--line-divider)
	);
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
}

.note-pop-head {
	display: flex;
	align-items: center;
	gap: 0.35rem;
	margin: 0 0 0.35rem;
	font-size: 0.72rem;
	color: var(--fg-50);
}

.note-pop-by {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.note-pop-close {
	padding: 0 0.1rem;
	border: none;
	background: none;
	color: var(--fg-50);
	font-size: 0.75rem;
	cursor: pointer;
}

.note-pop-close:hover {
	color: var(--fg-90);
}

.note-pop-text {
	margin: 0;
	font-size: 0.82rem;
	line-height: 1.7;
	color: var(--fg-90);
}

.note-pop-quote {
	margin: 0.35rem 0 0;
	font-size: 0.72rem;
	line-height: 1.6;
	color: var(--fg-50);
	display: -webkit-box;
	-webkit-line-clamp: 3;
	-webkit-box-orient: vertical;
	overflow: hidden;
}

.rn-quote {
	margin: 0;
	font-size: 0.75rem;
	line-height: 1.65;
	color: var(--fg-50);
	display: -webkit-box;
	-webkit-line-clamp: 3;
	-webkit-box-orient: vertical;
	overflow: hidden;
}

.rn-idx {
	display: inline-block;
	margin-right: 0.3rem;
	padding: 0 0.28rem;
	border-radius: 0.3rem;
	background: color-mix(
		in oklab,
		var(--admonitions-color-caution) 22%,
		transparent
	);
	color: var(--admonitions-color-caution);
	font-size: 0.66rem;
	font-weight: 600;
}

.rn-text {
	margin: 0.3rem 0 0;
	font-size: 0.8rem;
	line-height: 1.7;
	color: var(--fg-90);
}

.rn-by {
	margin: 0.25rem 0 0;
	font-size: 0.66rem;
	color: var(--fg-50);
}

.rn-hint {
	margin: 0.5rem 0 0;
	font-size: 0.7rem;
	color: var(--fg-50);
}

.panel-count {
	color: var(--fg-30);
	font-weight: 500;
}

.panel-hint {
	margin: 0.2rem 0 0;
	font-size: 0.68rem;
	line-height: 1.5;
	color: var(--fg-50);
}

.check-row {
	display: flex;
	align-items: center;
	gap: 0.4rem;
	font-size: 0.78rem;
	color: var(--fg-75);
	cursor: pointer;
}

.check-row input {
	accent-color: var(--primary);
}

.btn-ghost.danger {
	color: var(--admonitions-color-caution);
}

.btn-ghost.danger:hover {
	background: color-mix(in oklab, var(--admonitions-color-caution) 12%, transparent);
}

.field-row {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
	margin-bottom: 0.7rem;
}

.field-row:last-child {
	margin-bottom: 0;
}

.field-label {
	display: flex;
	align-items: center;
	gap: 0.3rem;
	font-size: 0.72rem;
	font-weight: 600;
	color: var(--fg-50);
}

/* frontmatter 里的原始键名，方便对着源码 / 文档改 */
.fm-key {
	padding: 0.02rem 0.3rem;
	border-radius: 0.28rem;
	background: var(--license-block-bg);
	color: var(--fg-50);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 0.62rem;
	font-weight: 500;
}

:root.dark .fm-key {
	background: rgba(255, 255, 255, 0.07);
}

.field-hint {
	margin: 0;
	font-size: 0.66rem;
	color: var(--fg-50);
}

/* 可见范围底下的人名单：一列勾选，名字在前、账号在后，
   行高比输入框矮一档——它是从属信息，不该抢上面三选一的注意力 */
.guard-list {
	display: flex;
	flex-direction: column;
	gap: 1px;
	margin-top: 0.1rem;
	border: 1px solid var(--line-divider);
	border-radius: 0.55rem;
	overflow: hidden;
	max-height: 13rem;
	overflow-y: auto;
}

.guard-row {
	display: flex;
	align-items: center;
	gap: 0.45rem;
	padding: 0.32rem 0.55rem;
	font-size: 0.75rem;
	color: var(--fg-75);
	cursor: pointer;
	background: var(--card-bg);
	transition: background-color 0.15s ease;
}

.guard-row:hover {
	background: var(--btn-plain-bg-hover);
}

.guard-row.on {
	background: color-mix(in oklab, var(--primary) 8%, var(--card-bg));
	color: var(--fg-90);
}

.guard-row input {
	flex: none;
	accent-color: var(--primary);
}

.guard-name {
	flex: 1 1 auto;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.guard-sub {
	flex: none;
	font-size: 0.66rem;
	color: var(--fg-50);
	font-variant-numeric: tabular-nums;
}

.guard-tip {
	margin: 0;
	padding: 0.4rem 0.55rem;
	font-size: 0.68rem;
	color: var(--fg-50);
	background: var(--card-bg);
}

.guard-tip.is-warn {
	color: color-mix(in oklab, #d97706 78%, var(--fg-90));
}

/* 属性栏里的输入框比全局小一档：14px 的正文在这里显得笨重 */
.field {
	padding: 0.4rem 0.6rem;
	border-radius: 0.55rem;
	font-size: 0.78rem;
}

.slug-wrap {
	display: flex;
	align-items: center;
	gap: 0.3rem;
}

.slug-prefix {
	flex: none;
	font-size: 0.72rem;
	color: var(--fg-50);
}

.slug-input {
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 0.76rem;
}

.summary {
	line-height: 1.55;
	resize: vertical;
}

/* ---- 系列选择器：长得像输入框，点开是弹窗 ---- */
.series-row {
	display: flex;
	align-items: center;
	gap: 0.35rem;
}

.picker-btn {
	display: flex;
	flex: 1;
	min-width: 0;
	align-items: center;
	justify-content: space-between;
	gap: 0.4rem;
	padding: 0.4rem 0.6rem;
	border: 1px solid var(--line-divider);
	border-radius: 0.55rem;
	background: rgba(0, 0, 0, 0.025);
	color: var(--fg-90);
	font-size: 0.78rem;
	text-align: left;
	transition:
		border-color 0.15s ease,
		background-color 0.15s ease;
}

:root.dark .picker-btn {
	background: rgba(255, 255, 255, 0.06);
}

/* 序号跟着系列走，窄到只放得下两三位数 */
.order-input {
	flex: none;
	width: 3.6rem;
	padding: 0.4rem 0.3rem;
	text-align: center;
	font-variant-numeric: tabular-nums;
	-moz-appearance: textfield;
	appearance: textfield;
}

.order-input::-webkit-outer-spin-button,
.order-input::-webkit-inner-spin-button {
	margin: 0;
	-webkit-appearance: none;
}

.picker-btn:hover:not(:disabled) {
	border-color: var(--primary);
	background: var(--btn-plain-bg-hover);
}

.picker-btn:disabled {
	cursor: not-allowed;
	opacity: 0.6;
}

.picker-val {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.picker-val.is-empty {
	color: var(--fg-30);
}

/* 序号提示后面挂一个「填 N」，省得自己数空位 */
.order-hint {
	display: flex;
	align-items: center;
	gap: 0.35rem;
}

.hint-btn {
	padding: 0.04rem 0.4rem;
	border: 1px dashed var(--line-color);
	border-radius: 999px;
	background: transparent;
	color: var(--fg-75);
	font-size: 0.66rem;
}

.hint-btn:hover {
	border-color: var(--primary);
	color: var(--accent-text);
}

.cover-row {
	display: flex;
	align-items: center;
	gap: 0.45rem;
}

.cover-thumb {
	width: 2.2rem;
	height: 2.2rem;
	flex: none;
	border-radius: 0.45rem;
	border: 1px solid var(--line-divider);
	object-fit: cover;
	background: var(--btn-regular-bg);
}

/* 封面输入框右边的「选图」：跟输入框等高，别喧宾夺主 */
.cover-pick {
	display: grid;
	flex: none;
	place-items: center;
	width: 2rem;
	height: 2rem;
	border: 1px solid var(--line-divider);
	border-radius: 0.5rem;
	background: transparent;
	color: var(--fg-50);
	cursor: pointer;
	transition:
		background-color 0.15s ease,
		color 0.15s ease;
}

.cover-pick:hover:not(:disabled) {
	background: var(--btn-plain-bg-hover);
	color: var(--fg-90);
}

.cover-pick:disabled {
	opacity: 0.45;
	cursor: not-allowed;
}

/* ---- 代笔声明：三档用胶囊选择，比下拉更好扫 ---- */
.prov {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
}

.prov-kinds {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem;
}

.prov-kind {
	padding: 0.25rem 0.5rem;
	border: 1px solid var(--line-divider);
	border-radius: 999px;
	background: transparent;
	color: var(--fg-75);
	font-size: 0.72rem;
	transition:
		background-color 0.15s ease,
		border-color 0.15s ease,
		color 0.15s ease;
}

.prov-kind:hover {
	background: var(--btn-plain-bg-hover);
}

.prov-kind.on {
	border-color: transparent;
	background: var(--tab-on-bg);
	color: var(--accent-text);
	font-weight: 600;
}

.prov-kind:disabled {
	cursor: not-allowed;
	opacity: 0.6;
}

.prov-detail {
	display: flex;
	flex-direction: column;
	gap: 0.3rem;
}

/* ---- 自定义属性 ---- */
.custom-row {
	display: grid;
	grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr) 1.4rem;
	gap: 0.3rem;
	align-items: center;
	margin-bottom: 0.3rem;
}

.custom-key {
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 0.72rem;
}

.custom-value {
	font-size: 0.74rem;
}

.row-del {
	display: grid;
	place-items: center;
	width: 1.4rem;
	height: 1.4rem;
	border: none;
	border-radius: 0.4rem;
	background: transparent;
	color: var(--fg-50);
	font-size: 0.7rem;
}

.row-del:hover {
	background: color-mix(in oklab, var(--admonitions-color-caution) 12%, transparent);
	color: var(--admonitions-color-caution);
}

.add-row {
	width: 100%;
	margin-top: 0.15rem;
	padding: 0.35rem;
	border: 1px dashed var(--line-color);
	border-radius: 0.5rem;
	background: transparent;
	color: var(--fg-50);
	font-size: 0.72rem;
}

.add-row:hover {
	border-color: var(--primary);
	color: var(--accent-text);
}

/* 正文占主列，属性收进右侧栏：编辑器才能吃掉整屏高度 */
.edit-layout {
	display: grid;
	grid-template-columns: minmax(0, 1fr) 18.5rem;
	gap: 1rem;
	align-items: start;
}

.col-main {
	min-width: 0;
	/* 属性栏比正文高得多，正文若不粘住，往下滚左边就空出一大片白。
	   粘住之后正文始终占满一屏，属性栏自己往下滚 */
	position: sticky;
	top: 0.5rem;
	height: calc(100vh - 1rem);
}

.col-rail {
	display: flex;
	flex-direction: column;
}

.col-rail .panel {
	margin-bottom: 0.7rem;
}

.col-rail .panel:last-child {
	margin-bottom: 0;
}

.col-rail .panel-title {
	margin: 0 0 0.55rem;
}

.panel.editor-panel {
	display: flex;
	flex-direction: column;
	/* 高度跟着 .col-main 走：视口多高，编辑器就多高 */
	height: 100%;
	min-height: 30rem;
	padding: 0;
	margin-bottom: 0;
	overflow: hidden;
}

.doc-head {
	display: flex;
	flex-direction: column;
	flex: none;
	gap: 0.35rem;
	padding: 0.8rem 1rem 0.55rem;
	border-bottom: 1px solid var(--line-divider);
}

.doc-label {
	display: flex;
	align-items: center;
	gap: 0.35rem;
	font-size: 0.68rem;
	font-weight: 600;
	color: var(--fg-50);
}

.doc-title {
	width: 100%;
	padding: 0;
	border: none;
	background: transparent;
	color: var(--fg-90);
	font-size: 1.2rem;
	font-weight: 700;
	line-height: 1.35;
	outline: none;
}

.doc-title::placeholder {
	color: var(--fg-30);
}

.doc-sub {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 0.35rem;
	font-size: 0.68rem;
	color: var(--fg-50);
}

.slug-tag {
	font-size: 0.68rem;
	color: var(--fg-50);
}

.doc-sub-key {
	margin-left: auto;
	color: var(--fg-50);
}

.mdx-tag {
	padding: 0.02rem 0.4rem;
	border-radius: 999px;
	background: color-mix(in oklab, var(--admonitions-color-note) 16%, transparent);
	color: var(--admonitions-color-note);
	font-size: 0.64rem;
	font-weight: 600;
}

.save-state {
	margin-left: auto;
	font-size: 0.68rem;
	font-weight: 500;
	color: var(--fg-50);
}

.save-state[data-state="dirty"] {
	color: var(--admonitions-color-warning);
}

.save-state[data-state="error"] {
	color: var(--admonitions-color-caution);
}

.pill {
	padding: 0.02rem 0.4rem;
	border-radius: 999px;
	background: var(--btn-regular-bg);
	color: var(--fg-90);
	font-size: 0.64rem;
	font-weight: 600;
}

.pill[data-status="published"] {
	background: color-mix(in oklab, var(--admonitions-color-tip) 18%, transparent);
	color: var(--admonitions-color-tip);
}

.pill[data-status="pending"] {
	background: color-mix(in oklab, var(--admonitions-color-warning) 18%, transparent);
	color: var(--admonitions-color-warning);
}

.pill[data-status="rejected"] {
	background: color-mix(in oklab, var(--admonitions-color-caution) 16%, transparent);
	color: var(--admonitions-color-caution);
}

.editor {
	flex: 1;
	min-height: 0;
}

/* 取色用的原生 input：不能 display:none，否则 click() 打不开面板 */
/* 取色器透明地贴在按钮下方：系统面板按它的位置弹出来，
   藏到屏幕外时 Safari 会把面板也画到看不见的地方 */
/* 选色浮层：Teleport 到 body，不受编辑器容器的 overflow / transform 影响 */
.tint-pop {
	position: fixed;
	z-index: 70;
	width: 216px;
	padding: 10px;
	border: 1px solid var(--line-divider);
	border-radius: 12px;
	background: var(--card-bg);
	box-shadow: 0 16px 40px rgb(0 0 0 / 18%);
}

.tint-pop__title {
	margin: 0 0 8px;
	font-size: 0.72rem;
	font-weight: 500;
	color: var(--fg-50);
}

.tint-pop__grid {
	display: grid;
	grid-template-columns: repeat(5, 1fr);
	gap: 6px;
}

.tint-swatch {
	height: 26px;
	border: 1px solid var(--line-divider);
	border-radius: 6px;
	cursor: pointer;
	transition:
		transform 0.12s ease,
		box-shadow 0.12s ease;
}

.tint-swatch:hover {
	transform: translateY(-1px);
	box-shadow: 0 2px 8px rgb(0 0 0 / 18%);
}

.tint-pop__custom {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-top: 10px;
	padding-top: 10px;
	border-top: 1px solid var(--line-divider);
	font-size: 0.78rem;
	color: var(--fg-75);
	cursor: pointer;
}

.tint-pop__picker {
	width: 26px;
	height: 26px;
	padding: 0;
	border: 1px solid var(--line-divider);
	border-radius: 6px;
	background: none;
	cursor: pointer;
}

.tint-pop__picker::-webkit-color-swatch-wrapper {
	padding: 0;
}

.tint-pop__picker::-webkit-color-swatch {
	border: 0;
	border-radius: 5px;
}

.tint-pop__picker::-moz-color-swatch {
	border: 0;
	border-radius: 5px;
}

/* Vditor 会把容器元素本身变成 .vditor（类名挂在同一个节点上），
   所以这里不能写后代选择器，否则规则永远不生效 */
.editor.vditor:not(.vditor--fullscreen) {
	height: 100% !important;
	border: none;
	border-radius: 0;
	background: transparent;
}

/* Vditor 自带深色是 #24292e，比卡片亮一档，铺满整屏后就是一块发灰的补丁 */
.editor.vditor--dark {
	--panel-background-color: var(--card-bg);
	--textarea-background-color: var(--card-bg);
}

.editor :deep(.vditor-toolbar) {
	background: transparent;
	border-bottom-color: var(--line-divider);
	/* Vditor 会用行内 padding-left 把工具栏居中，与整站的左对齐语言不一致 */
	padding-left: 0.6rem !important;
}

.editor :deep(.vditor-reset) {
	font-size: 0.9rem;
	line-height: 1.7;
}

.error {
	margin: 0 0 0.6rem;
	padding: 0.4rem 0.65rem;
	border-radius: 0.55rem;
	background: color-mix(in oklab, var(--admonitions-color-caution) 14%, transparent);
	color: var(--admonitions-color-caution);
	font-size: 0.78rem;
}

/* 页头「协作」按钮上的人数：徽标不能把按钮撑高 */
.collab-count {
	display: inline-grid;
	min-width: 1.05rem;
	height: 1.05rem;
	margin-left: 0.1rem;
	padding: 0 0.28rem;
	place-items: center;
	border-radius: 999px;
	background: color-mix(in oklab, var(--primary) 18%, transparent);
	color: var(--primary);
	font-size: 0.62rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

/* 共享来的稿子：一行说明就够了，别做成告警条 */
.shared-note {
	margin: 0 0 0.8rem;
	padding: 0.45rem 0.75rem;
	border-left: 2px solid color-mix(in oklab, var(--primary) 55%, transparent);
	border-radius: 0 var(--radius-md) var(--radius-md) 0;
	background: color-mix(in oklab, var(--primary) 6%, transparent);
	font-size: 0.75rem;
	line-height: 1.7;
	color: var(--fg-75);
}

.state {
	padding: 2rem 1rem;
	text-align: center;
	font-size: 0.82rem;
	color: var(--fg-50);
}

/* 窄屏：属性栏落到正文下面，编辑器不再强行一屏高 */
@media (max-width: 1180px) {
	.edit-layout {
		grid-template-columns: minmax(0, 1fr);
	}

	.col-main {
		position: static;
		height: auto;
	}

	.panel.editor-panel {
		height: min(75vh, 44rem);
		min-height: 26rem;
	}
}
</style>

<style>
/*
 * 正文里被批注的原文：走 CSS Custom Highlight API 上色，不往 DOM 里插标签。
 * 编辑器保存时读的是 DOM，插 <mark> 会被序列化进 Markdown，所以只能这么染。
 * ::highlight() 不能带选择器，只能放在非 scoped 的样式块里。
 */
::highlight(yb-review-note) {
	background-color: color-mix(
		in oklab,
		var(--admonitions-color-caution) 30%,
		transparent
	);
	text-decoration: underline dashed
		color-mix(in oklab, var(--admonitions-color-caution) 70%, transparent);
	text-underline-offset: 0.18em;
}

/* 工具栏按钮的提示：悬在顶部，不挤正文 */
.inline-hint {
	position: fixed;
	top: 1.1rem;
	left: 50%;
	transform: translateX(-50%);
	z-index: 60;
	max-width: min(90vw, 30rem);
	padding: 0.5rem 0.9rem;
	border: 1px solid var(--line-divider);
	border-radius: 999px;
	background: var(--card-bg);
	color: var(--fg);
	font-size: 0.82rem;
	line-height: 1.5;
	text-align: center;
	box-shadow: 0 8px 24px oklch(0 0 0 / 0.18);
}
</style>

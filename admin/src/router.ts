import { onBeforeUnmount, ref, type Ref } from "vue";

/**
 * 手写 hash 路由，不引 vue-router：
 * 主站是静态站，/admin/ 下只有 index.html，用 hash 不需要任何服务端重写规则。
 */
export type RouteName =
	| "overview"
	| "posts"
	| "library"
	| "all-posts"
	| "post-edit"
	| "dynamic"
	| "projects"
	| "deployments"
	| "insights"
	| "pages"
	| "page-edit"
	| "series"
	| "components"
	| "media"
	| "orgs"
	| "review"
	| "comments"
	| "users"
	| "audit"
	| "settings";

export interface Route {
	name: RouteName;
	/** post-edit 用：D1 文章 id；review 用：待审稿 id */
	id?: number;
	/** post-edit 用：仓库文章的 slug（子目录用 %2F 编码，切分时不会被拆开） */
	repoSlug?: string;
	/** page-edit 用：src/content/spec 下的文件名，如 about.md */
	pageFile?: string;
	/** settings 用：页内分组，如 /settings/comments 直接落到「评论」 */
	tab?: string;
	/** orgs 用：邀请落地页 /orgs/invite/<token> */
	inviteToken?: string;
}

const ROUTES: RouteName[] = [
	"overview",
	"posts",
	"library",
	"all-posts",
	"post-edit",
	"dynamic",
	"projects",
	"deployments",
	"insights",
	"pages",
	"series",
	"components",
	"media",
	"orgs",
	"review",
	"comments",
	"users",
	"audit",
	"settings",
];

function parse(hash: string): Route {
	const raw = hash.replace(/^#\/?/, "").replace(/\/$/, "");
	if (!raw) return { name: "overview" };
	const parts = raw.split("/");
	const head = parts[0];
	const name = head as RouteName;
	if (!ROUTES.includes(name)) return { name: "overview" };

	// 编辑页的地址是 /posts/<id>，与列表 /posts 共用同一段前缀
	if (name === "posts" && parts.length > 1) {
		// /posts/repo/<slug>：仓库文章的编辑地址，slug 里可能有子目录
		if (parts[1] === "repo" && parts.length > 2) {
			return {
				name: "post-edit",
				repoSlug: decodeURIComponent(parts.slice(2).join("/")),
			};
		}
		const id = Number(parts[1]);
		if (Number.isInteger(id) && id > 0) return { name: "post-edit", id };
		return { name: "posts" };
	}
	if (name === "review" && parts.length > 1) {
		const id = Number(parts[1]);
		if (Number.isInteger(id) && id > 0) return { name: "review", id };
		return { name: "review" };
	}
	if (name === "post-edit") {
		const id = Number(parts[1]);
		return Number.isInteger(id) && id > 0 ? { name, id } : { name: "posts" };
	}
	// /orgs/invite/<token>：邮件里的落地页，与组织列表共用 orgs 这一段前缀
	if (name === "orgs" && parts[1] === "invite" && parts[2]) {
		return { name: "orgs", inviteToken: decodeURIComponent(parts[2]) };
	}
	// /settings/comments：从别处点「评论设置」直接落到那一组
	if (name === "settings" && parts.length > 1 && parts[1]) {
		return { name, tab: parts[1] };
	}
	// /pages/about.md：单页编辑，与列表共用 pages 这一段前缀
	if (name === "pages" && parts.length > 1 && parts[1]) {
		return { name: "page-edit", pageFile: decodeURIComponent(parts[1]) };
	}
	return { name };
}

export const route = ref<Route>(parse(location.hash));

let dirty: Ref<boolean> | undefined;
export function guardChanges(source: Ref<boolean>): void {
	dirty = source;
	function check(event: BeforeUnloadEvent): void {
		if (!source.value) return;
		event.preventDefault();
		event.returnValue = true;
	}
	window.addEventListener("beforeunload", check);
	onBeforeUnmount(() => {
		if (dirty === source) dirty = undefined;
		window.removeEventListener("beforeunload", check);
	});
}

window.addEventListener("hashchange", (event) => {
	const next = parse(location.hash);
	if (dirty?.value && (route.value.name !== "settings" || next.name !== "settings")
		&& !confirm("还有未保存的修改，确定离开？")) {
		history.replaceState(null, "", event.oldURL);
		return;
	}
	route.value = next;
});

/** 页内跳转。空 hash 时不会触发 hashchange，所以手动同步一次 */
export function go(path: string): void {
	const next = `#${path}`;
	if (location.hash === next) return;
	if (location.hash === "" && path === "/overview") return;
	location.hash = next;
}

/**
 * 侧栏该高亮哪个列表：仓库文章的编辑页两个列表都能进，
 * 地址里看不出从哪儿来的，只能记最后一次点选。
 */
export const editOrigin = ref<"posts" | "all-posts">("posts");

export function goPostEdit(id: number): void {
	editOrigin.value = "posts";
	go(`/posts/${id}`);
}

/** 审核队列点开某篇：/review/<id>，与队列共用 review 这一段前缀 */
export function goReview(id: number): void {
	go(`/review/${id}`);
}

/** 仓库文章走 slug，子目录的斜杠要编码，否则会把路由切成多段 */
export function goRepoEdit(
	slug: string,
	from: "posts" | "all-posts" = "posts",
): void {
	editOrigin.value = from;
	go(`/posts/repo/${encodeURIComponent(slug)}`);
}

/** 站点单页：/pages/about.md */
export function goPageEdit(file: string): void {
	go(`/pages/${encodeURIComponent(file)}`);
}

export function replaceHash(path: string): void {
	history.replaceState(null, "", `#${path}`);
	route.value = parse(`#${path}`);
}

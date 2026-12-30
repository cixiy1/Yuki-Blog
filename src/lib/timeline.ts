export type TimelineKind =
	| "release"
	| "log"
	| "post"
	| "project"
	| "competition"
	| "award"
	| "life"
	| "technology";
export const timelineLabels: Record<TimelineKind, string> = {
	project: "项目",
	post: "文章",
	release: "版本",
	log: "开发日志",
	competition: "比赛资料",
	award: "奖项",
	life: "生活",
	technology: "技术",
};
export interface MomentItem {
	time?: number;
	date: string;
	title: string;
	kind: TimelineKind;
	href?: string;
	tags?: string[];
	note?: string;
}
export type RepoEvent = {
	time?: number;
	date: string;
	title: string;
	kind: "log" | "release";
	href: string;
};
export function repository(url: string): string {
	const repo = url
		.match(/^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/?(?:[?#].*)?$/i)?.[1]
		?.replace(/\.git$/i, "");
	return repo && !repo.includes("..") && !repo.endsWith("/.") ? repo : "";
}
export function sortTimeline<T extends MomentItem>(input: T[]): T[] {
	return [...input].sort(
		(a, b) =>
			b.date.localeCompare(a.date) ||
			(b.time ?? 0) - (a.time ?? 0) ||
			a.kind.localeCompare(b.kind) ||
			a.title.localeCompare(b.title, "zh-CN"),
	);
}
export type ArticleEvent = MomentItem & {
	slug: string;
	projects: string[];
	repoLinks: string[];
};
export function projectEvents(
	key: string,
	repo: string,
	posts: ArticleEvent[],
	records: RepoEvent[],
	aliases: Record<string, string[]>,
): MomentItem[] {
	const connected = posts.filter(
		(p) =>
			p.projects.includes(key) ||
			(Object.hasOwn(aliases, key) && aliases[key].includes(p.slug)) ||
			(repo && p.repoLinks.some((r) => r.toLowerCase() === repo.toLowerCase())),
	);
	const events = [...connected, ...records];
	const unique = new Map(
		events.map((event) => [event.href ?? event.title, event]),
	);
	return sortTimeline([...unique.values()]);
}

export const manualKinds = [
	"life",
	"award",
	"competition",
	"technology",
	"project",
] as const;
export type ManualKind = (typeof manualKinds)[number];
export type ManualEntry = Omit<MomentItem, "kind"> & {
	id: number;
	version: number;
	kind: ManualKind;
	visible: boolean;
	own: boolean;
};
export function validDay(value: unknown): value is string {
	if (typeof value !== "string" || !/^(?:19|20)\d\d-\d\d-\d\d$/.test(value))
		return false;
	const d = new Date(value);
	return Number.isFinite(d.getTime()) && d.toISOString().startsWith(value);
}
export function safeHref(value: string): boolean {
	if (!value) return true;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password;
	} catch {
		return false;
	}
}

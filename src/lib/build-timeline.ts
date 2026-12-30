import type { GardenInput } from "./build-garden";
import { decodePath, localSlug, parseSource, postPath } from "./post-source";
import { publicContent } from "./public-content";
import {
	type ArticleEvent,
	type MomentItem,
	projectEvents,
	type RepoEvent,
	repository,
	sortTimeline,
} from "./timeline";

type ProjectInput = {
	id: string;
	body?: string;
	data: {
		draft?: boolean;
		published: Date;
		title: string;
		link?: { value: string }[];
		tags?: string[];
	};
};
type ArticleInput = GardenInput & { data: { projects?: string[] } };
const related: Record<string, string[]> = {
	yuki: ["yuki-kernel-architecture", "yuki-workbench-readonly"],
	"yuki-blog": ["hello-yuki-blog"],
	"fatfish-study-platform": ["dafeiyu-deploy"],
};
const notices = new Set(["software-2615-huawei-teams", "speech-contest-2026"]);
const tools =
	/^(?:WebGL|JavaScript|TypeScript|SQL(?:ite)?|Go|Dart|Rust|Kotlin|HTML|CSS|Python|C\+\+|Java|Astro|Svelte|Flutter|FastAPI|Vue|Nuxt(?: \d+)?|React|PyTorch|Jetson|VLA|CTM|YOLO[\w-]*|LLM|ONNX|树莓派|Cloudflare|Docker|Git|Linux|CUDA|OpenCV|LaTeX|Markdown|Mermaid|ROS\s?2|PlantUML|Excel)$/i;
function link(href: string, site: string): URL | null {
	try {
		return new URL(href, site);
	} catch {
		return null;
	}
}
const dateOf = (d: Date) => d.toISOString().slice(0, 10);
export function buildTimeline(
	posts: ArticleInput[],
	projects: ProjectInput[],
	history: Record<string, RepoEvent[]>,
	site: string,
): {
	events: MomentItem[];
	groups: Array<{ key: string; title: string; events: MomentItem[] }>;
} {
	const articles: ArticleEvent[] = posts
		.filter((p) => publicContent(p.data))
		.map(({ id, data, body }) => {
			const keys = new Set(data.projects);
			const repoLinks: string[] = [];
			for (const ref of parseSource(body ?? "").refs) {
				if (ref.kind === "image") continue;
				const url = link(ref.href, site);
				if (!url) continue;
				const project = decodePath(url.pathname).match(
					/^\/projects\/([^/]+)\/?$/,
				)?.[1];
				if (url.origin === new URL(site).origin && project) keys.add(project);
				const repo = repository(
					url.href.match(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+/i)?.[0] ?? "",
				);
				if (repo) repoLinks.push(repo);
			}
			for (const tag of data.tags)
				if (/^(?:CTM|Go2)$/i.test(tag)) keys.add(tag.toLowerCase());
			return {
				date: dateOf(data.published),
				slug: id,
				href: postPath(id),
				title: data.title,
				kind: "post",
				tags: data.tags,
				repoLinks,
				projects: [...keys],
			};
		});
	const events: MomentItem[] = articles.map(
		({ date, href, title, kind, tags }) => ({ date, href, title, kind, tags }),
	);
	// A notice or list of teams is evidence of an event only. Awards are never inferred.
	for (const article of articles.filter((a) => notices.has(a.slug))) {
		events.push({
			title: article.title,
			href: article.href,
			date: article.date,
			kind: "competition",
			note: "公开活动资料",
		});
	}
	const groups = projects
		.filter((p) => publicContent(p.data))
		.map(({ id, data, body }) => {
			const key = id.replace(/\.mdx?$/i, "");
			const links = (data.link ?? []).map((l) => l.value);
			const repo = links.map(repository).find(Boolean) ?? "";
			const aliases = Object.hasOwn(related, key) ? [...related[key]] : [];
			for (const value of [
				...links,
				...parseSource(body ?? "").refs.map((r) => r.href),
			]) {
				const slug = localSlug(link(value, site), site);
				if (slug) aliases.push(slug);
			}
			const self: MomentItem = {
				title: data.title,
				kind: "project",
				href: `/projects/${encodeURIComponent(key)}/`,
				tags: data.tags,
				date: dateOf(data.published),
			};
			events.push(self);
			const records = repo && Object.hasOwn(history, repo) ? history[repo] : [];
			const items = projectEvents(key, repo, articles, records, {
				[key]: aliases,
			}).map(({ date, href, title, kind, time }) => ({
				date,
				href,
				title,
				kind,
				time,
			}));
			return {
				key,
				title: data.title,
				events: sortTimeline<MomentItem>([self, ...items]),
			};
		});
	// Never serialize source-only fields (including associations to unpublished material).
	const known = new Set<string>();
	for (const event of sortTimeline(events).reverse()) {
		const first = (event.tags ?? []).filter((tag) => {
			const name = tag.trim().toLowerCase();
			if (!tools.test(name) || known.has(name)) return false;
			known.add(name);
			return true;
		});
		if (first.length)
			events.push({
				date: event.date,
				title: first.join(" · "),
				kind: "technology",
				note: event.title,
				href: event.href,
			});
	}
	return { events: sortTimeline(events), groups };
}

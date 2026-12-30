import { globSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { publicContent } from "../src/lib/public-content";
import { type RepoEvent, repository, sortTimeline } from "../src/lib/timeline";
import { parseFeed } from "./project-feed";

const file = "src/constants/project-history.json";
const previous: Record<string, RepoEvent[]> = JSON.parse(
	readFileSync(file, "utf8"),
);
if (
	process.argv.includes("--build") &&
	process.env.PROJECT_HISTORY_OFFLINE === "1"
)
	process.exit(0);
const snapshots: Record<string, RepoEvent[]> = {};
const repos = new Set<string>();
for (const path of globSync("src/content/projects/**/*.md*")) {
	if (!/\.mdx?$/.test(path) || path.includes("/_")) continue;
	const header = readFileSync(path, "utf8").match(
		/^---\r?\n([\s\S]*?)\r?\n---/,
	);
	const data = header && parse(header[1]);
	if (!data || !publicContent(data) || !Array.isArray(data.link)) continue;
	const repo = data.link
		.map((l: { value?: string }) => repository(String(l?.value ?? "")))
		.find(Boolean);
	if (repo) repos.add(repo);
}
async function load(repo: string, kind: "release" | "log") {
	const archived = previous[repo]?.filter((item) => item.kind === kind) ?? [];
	const path = kind === "log" ? "commits/HEAD" : "releases";
	try {
		const res = await fetch(`https://github.com/${repo}/${path}.atom`, {
			redirect: "error",
			headers: { accept: "application/atom+xml", "user-agent": "YukiBlog/1.0" },
			signal: AbortSignal.timeout(9500),
		});
		if (res.status === 404 || res.status === 410) return [];
		if (!res.ok) throw new Error(String(res.status));
		const items = parseFeed(await res.text(), repo, kind);
		const history = new Map(items.map((item) => [item.href, item]));
		return sortTimeline([...history.values()]).slice(
			0,
			kind === "release" ? 60 : 24,
		);
	} catch {
		console.warn(
			`[projects] ${repo}/${path} unavailable, keeping ${archived.length} cached entries`,
		);
		return archived;
	}
}
const queue = [...repos].sort();
const ordered = [...queue];
await Promise.all(
	Array.from({ length: 3 }, async () => {
		for (let repo = queue.shift(); repo; repo = queue.shift()) {
			const releases = await load(repo, "release");
			const logs = await load(repo, "log");
			snapshots[repo] = sortTimeline([...releases, ...logs]);
			console.log(
				`[projects] ${repo} · ${releases.length} releases · ${logs.length} changes`,
			);
		}
	}),
);
writeFileSync(
	file,
	`${JSON.stringify(Object.fromEntries(ordered.map((name) => [name, snapshots[name]])), null, "\t")}\n`,
);

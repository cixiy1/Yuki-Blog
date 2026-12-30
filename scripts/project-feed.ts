import { parseFragment } from "parse5";
import { type RepoEvent, repository } from "../src/lib/timeline";

function clean(value: string): string {
	return parseFragment(value)
		.childNodes.flatMap((node) => ("value" in node ? [node.value] : []))
		.join(" ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 130);
}
// Use only fields from a public repository's own release / commit entries.
// Never forward GitHub credentials to a repository derived from user content.
export function parseFeed(
	feed: string,
	repo: string,
	kind: "release" | "log",
): RepoEvent[] {
	const base = `https://github.com/${repo}`;
	if (!repository(base) || !feed.includes("<feed"))
		throw new Error("invalid_feed");
	const out: RepoEvent[] = [];
	for (const match of feed.matchAll(
		/<entry(?:\s[^>]*)?>([\s\S]+?)<\/entry>/g,
	)) {
		const entry = match[1];
		const raw =
			entry.match(/<published>([^<]+)<\/published>/)?.[1] ??
			entry.match(/<updated>([^<]+)<\/updated>/)?.[1] ??
			"";
		const stamp = Date.parse(raw);
		const href = entry.match(/<link\b[^>]*\bhref="([^"]+)"/)?.[1] ?? "";
		const path = kind === "log" ? "/commit/" : "/releases/tag/";
		if (
			!Number.isFinite(stamp) ||
			!href.toLowerCase().startsWith((base + path).toLowerCase())
		)
			continue;
		const id = href.slice(base.length + path.length);
		if (
			!(kind === "log" ? /^[\da-f]{40}$/i : /^[a-z\d_%/+.-]{1,100}$/i).test(
				id,
			) ||
			id.includes("..")
		)
			continue;
		const subject = clean(
			entry.match(/<title(?:\s[^>]*)?>([\s\S]+?)<\/title>/)?.[1] ?? "",
		);
		if (
			kind === "log" &&
			(!subject ||
				/^(merge |revert |chore\(deps\)|docs\(post\))|(?:token=|password=|私密|草稿|验证文件|verification file|[a-z\d._%+-]+@[a-z\d.-]+\.\w+)/i.test(
					subject,
				))
		)
			continue;
		if (
			kind === "log" &&
			repo.toLowerCase() === "cixiy1/yuki-blog" &&
			/^(?:docs(?:\([^)]*\))?:|feat\((?:schedule|post|blog|projects)\):|.*\b(?:publish|article|draft|private)\b)/i.test(
				subject,
			)
		)
			continue;
		const date = new Date(stamp + 8 * 3600000).toISOString().slice(0, 10);
		out.push({
			date,
			time: stamp,
			title: kind === "release" ? id : subject,
			href,
			kind,
		});
	}
	return out;
}

import { topicFor } from "../../src/config/researchConfig";
import {
	allSections,
	type ReportSection,
	type ResearchEntry,
	type YearReport,
} from "../../src/lib/annual-report";
import { sha256Hex } from "./crypto";
import { currentPublicPosts } from "./published";

type ReadDay = { day: string; slug: string; near_end: number };
export type Share = {
	uid: number;
	year: number;
	version: string;
	sections: string;
	articles: string;
	created: string;
};
type Article = { record: ResearchEntry; key: string };
type YearData = {
	articles: Article[];
	reads: ReadDay[];
	year: number;
	available: number[];
};
function calendar(): number {
	return new Date(Date.now() + 28800000).getUTCFullYear();
}
export function validYear(year: unknown): year is number {
	return (
		typeof year === "number" &&
		Number.isInteger(year) &&
		year >= 1900 &&
		year <= calendar()
	);
}
export function currentYear(): number {
	return calendar();
}

/** Repository-era posts without a D1 author are identified as site archives,
 * never attributed to an individual by a matching nickname. */
export async function yearData(
	db: D1Database,
	assets: AssetsFetcher,
	uid: number,
	admin: boolean,
	year: number,
	share?: Share,
): Promise<YearData> {
	const [posts, authors, history, previous] = await Promise.all([
		currentPublicPosts(assets),
		db
			.prepare("SELECT uid,slug,repo_path FROM posts WHERE status='published'")
			.all<{ uid: number; slug: string; repo_path: string }>(),
		share
			? db
					.prepare(`SELECT a.day,a.slug,a.near_end FROM annual_readings a JOIN reading_days r USING(uid,day,slug)
    WHERE a.uid=?1 AND a.year=?2 ORDER BY a.day,a.slug`)
					.bind(uid, year)
					.all<ReadDay>()
			: db
					.prepare(
						"SELECT day,slug,furthest>=0.9 AS near_end FROM reading_days WHERE uid=? ORDER BY day,slug",
					)
					.bind(uid)
					.all<ReadDay>(),
		share
			? Promise.resolve([])
			: db
					.prepare("SELECT year FROM annual_shares WHERE uid=?")
					.bind(uid)
					.all<{ year: number }>()
					.then((r) => (r.results ?? []).map((p) => p.year)),
	]);
	const owners = new Map((authors.results ?? []).map((p) => [p.slug, p]));
	const visible = new Set(posts.map((p) => p.slug));
	const years = new Set([calendar(), year, ...previous]);
	const approved = share ? new Set<string>(JSON.parse(share.articles)) : null;
	const articles: Article[] = [];
	for (const p of posts) {
		const owner = owners.get(p.slug);
		if (p.sourceLink || !Number.isFinite(p.published)) continue;
		if (
			owner
				? owner.uid !== uid || owner.repo_path !== p.repoPath
				: !admin || !!p.author?.trim()
		)
			continue;
		const date = new Date(p.published).toISOString().slice(0, 10);
		const issued = Number(date.slice(0, 4));
		if (validYear(issued)) years.add(issued);
		if (issued !== year) continue;
		const topic = topicFor(p.tags);
		const record: ResearchEntry = {
			slug: p.slug,
			title: p.title,
			date,
			scope: owner ? "author" : "site",
			topic,
			summary: topic ? p.description || "" : "",
		};
		const key = await sha256Hex(JSON.stringify(record));
		if (!approved || approved.has(key)) articles.push({ record, key });
	}
	const reads = (history.results ?? []).filter((d) => {
		if (!visible.has(d.slug)) return false;
		const y = Number(d.day.slice(0, 4));
		if (validYear(y)) years.add(y);
		return y === year;
	});
	return { articles, reads, year, available: [...years].sort((a, b) => b - a) };
}
export function reportFor(
	data: YearData,
	parts: ReportSection[] = allSections,
): YearReport {
	const report: YearReport = { year: data.year };
	if (parts.includes("writing")) {
		report.writing = data.articles.map(
			({ record: { slug, title, date, scope } }) => ({
				slug,
				title,
				date,
				scope,
			}),
		);
	}
	if (parts.includes("research")) {
		report.research = data.articles
			.filter((a) => a.record.topic)
			.map((a) => a.record);
	}
	if (parts.includes("reading")) {
		const days = new Set(data.reads.map((r) => r.day));
		const months = Array(12).fill(0);
		for (const day of days) months[Number(day.slice(5, 7)) - 1]++;
		report.reading = {
			days: days.size,
			months,
			articles: new Set(data.reads.map((r) => r.slug)).size,
			nearEnd: new Set(data.reads.filter((r) => r.near_end).map((r) => r.slug))
				.size,
		};
	}
	return report;
}
export async function fingerprint(data: YearData): Promise<string> {
	return sha256Hex(
		JSON.stringify([data.year, data.articles.map((a) => a.key), data.reads]),
	);
}
export function validSections(raw: unknown): raw is ReportSection[] {
	return (
		Array.isArray(raw) &&
		raw.length >= 1 &&
		raw.length === new Set(raw).size &&
		raw.every((k) => allSections.includes(k))
	);
}

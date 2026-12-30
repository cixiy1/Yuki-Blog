import type { Corpus, DocumentRecord } from "../../src/lib/discovery";
import type { RepoPost } from "./post-index";

async function asset(assets: AssetsFetcher, name: string) {
	const response = await assets.fetch(
		new URL(`https://assets.local/api/${name}.json`),
	);
	if (!response.ok) throw new Error("missing_index");
	return response.json();
}

/** A withdrawal must take effect with the new deployment, even if another
 * endpoint in this isolate has cached earlier metadata. Fail closed. */
export async function currentPublicPosts(
	assets: AssetsFetcher,
): Promise<RepoPost[]> {
	const [list, limits] = await Promise.all([
		asset(assets, "post-index"),
		asset(assets, "protected-posts"),
	]);
	const protectedPosts = (limits as { posts?: Record<string, unknown> })?.posts;
	if (
		!Array.isArray(list) ||
		!protectedPosts ||
		typeof protectedPosts !== "object" ||
		Array.isArray(protectedPosts)
	)
		throw new Error("bad_index");
	return list.filter(
		(p) =>
			p &&
			typeof p.slug === "string" &&
			p.slug &&
			typeof p.title === "string" &&
			!Object.hasOwn(protectedPosts, p.slug) &&
			!p.draft &&
			!p.locked &&
			!p.password &&
			(p.visibility ?? "public") === "public",
	);
}
export type Edition = Corpus & { sources: Map<string, RepoPost> };
export async function currentEdition(assets: AssetsFetcher): Promise<Edition> {
	const [index, payload] = await Promise.all([
		currentPublicPosts(assets),
		asset(assets, "passages"),
	]);
	const sources = new Map(index.map((p) => [p.slug, p]));
	const records = (payload as Corpus)?.documents;
	if (!Array.isArray(records)) throw new Error("invalid_passages");
	const documents = records.filter(
		(p: DocumentRecord) =>
			sources.has(p.slug) &&
			sources.get(p.slug)?.title === p.title &&
			Array.isArray(p.blocks),
	);
	return { documents, sources };
}
export async function currentCorpus(assets: AssetsFetcher): Promise<Corpus> {
	const { documents } = await currentEdition(assets);
	return { documents };
}

/** A matching display name alone must never grant ownership. */
export async function publishedBy(
	db: D1Database,
	edition: Edition,
	uid: number,
): Promise<Set<string>> {
	const rows = await db
		.prepare(
			"SELECT slug,repo_path FROM posts WHERE uid=?1 AND status='published' AND repo_path<>''",
		)
		.bind(uid)
		.all<{ slug: string; repo_path: string }>();
	return new Set(
		(rows.results ?? [])
			.filter((r) => edition.sources.get(r.slug)?.repoPath === r.repo_path)
			.map((r) => r.slug),
	);
}

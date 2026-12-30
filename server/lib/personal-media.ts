import type { MediaEntry } from "./media-store";

export interface PersonalMedia extends Omit<MediaEntry, "origin"> {
	origin: "external" | "blob";
	uses?: number;
	id: number;
}
interface LinkRow {
	id: number;
	url: string;
	uses: number;
	last_used_at: string;
}

export function externalImage(value: unknown): string | null {
	if (
		typeof value !== "string" ||
		value.length > 1500 ||
		!/^https:\/\//i.test(value) ||
		/[\s\\]/.test(value)
	)
		return null;
	try {
		const url = new URL(value);
		return !url.username && !url.password && url.protocol === "https:"
			? url.href
			: null;
	} catch {
		return null;
	}
}

function externalEntry({
	id,
	url,
	uses,
	last_used_at,
}: LinkRow): PersonalMedia {
	const parsed = new URL(url);
	const name = parsed.pathname.split("/").pop() || parsed.hostname;
	const ext = name.match(/\.(png|jpe?g|gif|webp|avif|svg|ico)$/i)?.[1] ?? "url";
	return {
		id,
		url,
		ref: url,
		uses,
		name,
		bytes: 0,
		origin: "external",
		path: `link/${id}/${parsed.hostname}`,
		ext,
		at: Date.parse(`${last_used_at}Z`),
	};
}

export async function trackImage(
	db: D1Database,
	uid: number,
	url: string,
): Promise<PersonalMedia | null> {
	const row = await db
		.prepare(`INSERT INTO media_links (uid,url)
		SELECT ?1,?2 WHERE EXISTS(SELECT 1 FROM media_links WHERE uid=?1 AND url=?2)
		OR (SELECT COUNT(*) FROM media_links WHERE uid=?1)<1000
		ON CONFLICT(uid,url) DO UPDATE SET uses=uses+1,last_used_at=datetime('now')
		RETURNING id,url,uses,last_used_at`)
		.bind(uid, url)
		.first<LinkRow>();
	return row ? externalEntry(row) : null;
}

export async function personalMedia(
	db: D1Database,
	uid: number,
): Promise<PersonalMedia[]> {
	const [blobs, links] = await Promise.all([
		db
			.prepare("SELECT id,mime,bytes,created_at FROM media_blobs WHERE uid=?1")
			.bind(uid)
			.all<{ id: number; mime: string; bytes: number; created_at: string }>(),
		db
			.prepare("SELECT id,url,uses,last_used_at FROM media_links WHERE uid=?1")
			.bind(uid)
			.all<LinkRow>(),
	]);
	const files: PersonalMedia[] = (links.results ?? []).map(externalEntry);
	for (const { id, mime, bytes, created_at } of blobs.results ?? []) {
		const url = `/api/media/${id}`;
		const ext = mime.split("/")[1] || "img";
		files.push({
			id,
			origin: "blob",
			name: `media-${id}.${ext}`,
			url,
			path: url,
			ref: url,
			ext,
			bytes,
			at: Date.parse(`${created_at}Z`),
		});
	}
	return files.sort((a, b) => b.at - a.at);
}

import { Hono } from "hono";
import type { AnnualPreview } from "../../src/lib/annual-report";
import {
	currentYear,
	fingerprint,
	reportFor,
	type Share,
	validSections,
	validYear,
	yearData,
} from "../lib/annual";
import { randomToken, sha256Hex } from "../lib/crypto";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const annual: Hono<AppEnv> = new Hono<AppEnv>();
annual.use("*", sameOriginGuard);
annual.get("/", requireAuth, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const year = Number(c.req.query("year") ?? currentYear());
	if (!validYear(year)) return c.json({ error: "invalid" }, 400);
	const [data, active] = await Promise.all([
		yearData(c.env.DB, c.env.ASSETS, user.uid, user.role === "admin", year),
		c.env.DB.prepare(
			"SELECT version,sections,created FROM annual_shares WHERE uid=? AND year=?",
		)
			.bind(user.uid, year)
			.first<Pick<Share, "version" | "sections" | "created">>(),
	]);
	const preview: AnnualPreview = {
		uid: user.uid,
		available: data.available,
		report: reportFor(data),
		fingerprint: await fingerprint(data),
		active: active
			? {
					version: active.version,
					created: active.created,
					sections: JSON.parse(active.sections),
				}
			: null,
	};
	return c.json(preview);
});

annual.put("/", requireAuth, requireJsonBody, async (c) => {
	const user = c.get("user");
	const {
		uid,
		year,
		sections,
		previous,
		fingerprint: expected,
	} = (await c.req.json().catch(() => null)) ?? {};
	if (!user || uid !== user.uid)
		return c.json({ error: "account_changed" }, 403);
	if (
		!validYear(year) ||
		!validSections(sections) ||
		typeof previous !== "string" ||
		typeof expected !== "string"
	)
		return c.json({ error: "invalid" }, 400);
	const db = c.env.DB;
	const data = await yearData(
		db,
		c.env.ASSETS,
		uid,
		user.role === "admin",
		year,
	);
	if (expected !== (await fingerprint(data)))
		return c.json({ error: "changed" }, 409);
	const keys = data.articles
		.filter(
			(a) =>
				sections.includes("writing") ||
				(sections.includes("research") && a.record.topic),
		)
		.map((a) => a.key);
	const reads = sections.includes("reading")
		? data.reads.map((r) => [r.day, r.slug, r.near_end])
		: [];
	const version = randomToken(12);
	const token = randomToken();
	const statements = [
		db
			.prepare(`INSERT INTO annual_shares(uid,year,version,token_hash,sections,articles)
    SELECT ?1,?2,?3,?4,?5,?6 WHERE ?7='' OR EXISTS(SELECT 1 FROM annual_shares WHERE uid=?1 AND year=?2 AND version=?7)
    ON CONFLICT(uid,year) DO UPDATE SET version=?3,token_hash=?4,sections=?5,articles=?6,created=datetime('now')
    WHERE version=?7`)
			.bind(
				uid,
				year,
				version,
				await sha256Hex(token),
				JSON.stringify(sections),
				JSON.stringify(keys),
				previous,
			),
		db
			.prepare(`DELETE FROM annual_readings WHERE uid=?1 AND year=?2 AND EXISTS
    (SELECT 1 FROM annual_shares WHERE uid=?1 AND year=?2 AND version=?3)`)
			.bind(uid, year, version),
	];
	if (reads.length)
		statements.push(
			db
				.prepare(`INSERT INTO annual_readings(uid,year,day,slug,near_end)
   SELECT ?1,?2,day,slug,json_extract(j.value,'$[2]') FROM reading_days r JOIN json_each(?4) j
   ON r.day=json_extract(j.value,'$[0]') AND r.slug=json_extract(j.value,'$[1]')
   WHERE r.uid=?1 AND EXISTS(SELECT 1 FROM annual_shares WHERE uid=?1 AND year=?2 AND version=?3)`)
				.bind(uid, year, version, JSON.stringify(reads)),
		);
	const [first] = await db.batch(statements);
	if (!first.meta?.changes) return c.json({ error: "conflict" }, 409);
	return c.json({ token, version, sections }, 201);
});
annual.delete("/", requireAuth, requireJsonBody, async (c) => {
	const { uid, year, version } = (await c.req.json().catch(() => null)) ?? {};
	if (!uid || uid !== c.get("user")?.uid)
		return c.json({ error: "account_changed" }, 403);
	if (!validYear(year) || typeof version !== "string")
		return c.json({ error: "invalid" }, 400);
	const row = await c.env.DB.prepare(
		"DELETE FROM annual_shares WHERE uid=? AND year=? AND version=? RETURNING year",
	)
		.bind(uid, year, version)
		.first();
	return row ? c.json({ ok: true }) : c.json({ error: "conflict" }, 409);
});

// A URL fragment keeps the link key out of page requests, referrers and access logs.
annual.post("/shared", requireJsonBody, async (c) => {
	const { token } = (await c.req.json().catch(() => null)) ?? {};
	if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
		return c.json({ error: "unavailable" }, 404);
	const db = c.env.DB;
	const share = await db
		.prepare(`SELECT a.uid,a.year,a.version,a.sections,a.articles,a.created,u.role
   FROM annual_shares a JOIN users u ON u.uid=a.uid WHERE token_hash=? AND u.status='active'`)
		.bind(await sha256Hex(token))
		.first<Share & { role: string }>();
	if (!share) return c.json({ error: "unavailable" }, 404);
	const parts = JSON.parse(share.sections);
	if (!validSections(parts)) return c.json({ error: "unavailable" }, 404);
	const data = await yearData(
		db,
		c.env.ASSETS,
		share.uid,
		share.role === "admin",
		share.year,
		share,
	);
	// Revocation or replacement may have raced the content lookups.
	const stillActive = await db
		.prepare("SELECT 1 FROM annual_shares WHERE uid=? AND year=? AND version=?")
		.bind(share.uid, share.year, share.version)
		.first();
	if (!stillActive) return c.json({ error: "unavailable" }, 404);
	return c.json(reportFor(data, parts));
});

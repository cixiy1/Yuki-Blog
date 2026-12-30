import assert from "node:assert/strict";
import { test } from "node:test";
import { referrerGroup } from "../src/lib/article-insights.ts";
import { fixture } from "./worker-fixture.mjs";

const posts = [
	{ slug: "one", title: "Title" },
	{ slug: "locked", locked: true, title: "Password" },
	{ slug: "member", visibility: "private", title: "Not public" },
];

test("reading insights count a valid public start and finish once, without retaining source URLs or identity", async (t) => {
	const { db, request } = fixture(t, { "/api/post-index.json": posts });
	const token = crypto.randomUUID();
	const event = {
		slug: "one",
		token,
		type: "start",
		source: "https://private.example.test/sensitive?q=xyz",
		country: "US",
		uid: 3,
	};
	const write = (e, headers = {}) =>
		request("/api/insights/event", 3, "POST", { ...event, ...e }, headers);
	for (const slug of ["locked", "member", "missing"])
		assert.equal((await write({ slug })).status, 204);
	assert.equal((await write({ token: "invalid" })).status, 400);
	await write({}, { DNT: "1" });
	await write({}, { "Sec-GPC": "1" });
	assert.equal(db.prepare("select count(*) n from insight_open").get().n, 0);
	await write({});
	await write({});
	await write({ type: "finish" });
	assert.equal(
		db.prepare("select finished from insight_open").get().finished,
		0,
	);
	db.prepare("UPDATE insight_open SET opened=opened-15000").run();
	await write({ type: "finish" });
	await write({ type: "finish" });
	const res = await request("/api/insights", 1);
	assert.equal(res.headers.get("cache-control"), "no-store");
	const report = await res.json();
	assert.deepEqual(report.top, [
		{ title: "Title", slug: "one", starts: 1, finishes: 1 },
	]);
	assert.equal(report.trend.length, 30);
	assert.deepEqual(report.sources, [
		{ dimension: "source", label: "direct", n: 1 },
	]);
	assert.deepEqual(report.regions, [
		{ dimension: "country", label: "other", n: 1 },
	]);
	assert.doesNotMatch(
		JSON.stringify(report),
		/Password|Not public|sensitive|token|uid/,
	);
	assert.deepEqual(
		Object.keys(db.prepare("select * from insight_open").get()),
		["token", "slug", "day", "opened", "finished"],
	);
	assert.equal(
		referrerGroup(event.source, "https://blog.example.test"),
		"referral",
	);
	assert.equal(
		referrerGroup(
			"https://www.google.co.jp/search?q=xyz",
			"https://blog.example.test",
		),
		"search",
	);
	assert.equal(
		referrerGroup(
			"https://blog.example.test/slug",
			"https://blog.example.test",
		),
		"internal",
	);
});
test("analytics dates, small-country suppression, retractions and staff authorization", async (t) => {
	const { db, request } = fixture(t, { "/api/post-index.json": posts });
	for (const uid of [0, 2, 3])
		assert.equal((await request("/api/insights", uid)).status, uid ? 403 : 401);
	for (const range of [
		"from=2020-02-30",
		"from=2020-01-01&to=2022-01-01",
		"from=2025-01-02&to=2025-01-01",
		"from=bad",
	])
		assert.equal((await request(`/api/insights?${range}`, 1)).status, 400);
	db.exec(`INSERT INTO insight_counts VALUES ('2025-02-01','country','CA',2),('2025-02-01','country','JP',3),('2025-02-05','country','CN',20);
 INSERT INTO insight_posts VALUES ('2025-02-01','removed',4,2),('2025-02-01','one',1,0)`);
	const report = await (
		await request("/api/insights?from=2025-02-01&to=2025-02-03", 1)
	).json();
	assert.deepEqual(
		report.regions.map((r) => r.label),
		["JP", "other"],
	);
	assert.deepEqual(
		report.trend.map((r) => r.starts),
		[5, 0, 0],
	);
	assert.doesNotMatch(JSON.stringify(report), /removed|CA|CN/);
});

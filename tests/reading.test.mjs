import assert from "node:assert/strict";
import test from "node:test";
import { defaults, resumeOffset } from "../src/lib/reader-model.ts";
import { fixture } from "./worker-fixture.mjs";

const path = "/api/me/reading";
const assets = {
	"/api/post-index.json": [
		{ slug: "demo", title: "public" },
		{ slug: "locked", locked: true },
	],
	"/api/protected-post-meta.json": [
		{ slug: "limited", title: "private", visibility: "users" },
	],
	"/api/protected-posts.json": {
		posts: {
			limited: { visibility: "users", accounts: [], uids: [], orgs: ["group"] },
		},
	},
};
const progress = { ratio: 0.7, anchor: "sec", heading: "方法", section: 0.4 };
function client(t) {
	const { request, db } = fixture(t, assets);
	const put = (
		kind,
		entry,
		value,
		base = 0,
		uid = 3,
		session = uid,
		mutation = crypto.randomUUID(),
	) =>
		request(path, session, "PUT", { kind, entry, value, base, uid, mutation });
	const read = async (user = 3) => await (await request(path, user)).json();
	return { request, db, put, read };
}
test("reading records partition accounts, retain tombstones and isolate history from shelves", async (t) => {
	const { request, db, put, read } = client(t);
	assert.equal((await request(path)).status, 401);
	assert.equal((await put("progress", "demo", progress, 0, 3, 4)).status, 403);
	assert.equal(
		(await put("progress", "demo", { ...progress, ratio: 3 })).status,
		400,
	);
	assert.equal((await put("progress", "locked", progress)).status, 404);
	assert.equal((await put("progress", "demo", progress)).status, 200);
	assert.equal((await put("progress", "demo", progress)).status, 200);
	assert.equal(
		(await put("progress", "demo", { ...progress, ratio: 0.2 })).status,
		409,
	);
	const entry = "study-list";
	await put("list", entry, { name: "待读论文" });
	const shelf = {
		favorite: true,
		later: true,
		finished: false,
		lists: [entry],
	};
	await put("shelf", "demo", shelf);
	await put("preferences", "default", {
		...defaults,
		size: 19,
		paper: "cream",
	});
	assert.equal((await read()).records.length, 4);
	assert.deepEqual((await read(4)).records, []);
	const version = (await (await put("shelf", "demo", null, 1)).json()).row
		.version;
	assert.equal(version, 2);
	const stale = await put("shelf", "demo", shelf, 1);
	assert.equal(stale.status, 409);
	assert.equal((await stale.json()).current.value, null);
	assert.equal(
		(await read()).records.find((r) => r.kind === "progress").value.heading,
		"方法",
	);
	assert.equal(db.prepare("SELECT count(*) n FROM reading_days").get().n, 1);
	await put("progress", "demo", null, 1);
	assert.equal(db.prepare("SELECT count(*) n FROM reading_days").get().n, 0);
});
test("membership removal immediately hides restricted reading metadata", async (t) => {
	const { db, put, read } = client(t);
	db.exec(
		"INSERT INTO orgs(id,slug,name,owner_uid,status) VALUES(1,'group','Group',3,'active');INSERT INTO org_members(org_id,uid) VALUES(1,3)",
	);
	assert.equal((await put("progress", "limited", progress)).status, 200);
	assert.equal((await read()).records.length, 1);
	db.exec("DELETE FROM org_members");
	assert.deepEqual((await read()).records, []);
	assert.deepEqual(
		(await read()).posts.map((p) => p.slug),
		["demo"],
	);
	assert.equal((await put("progress", "limited", progress, 1)).status, 404);
});
test("resume matches regenerated section identifiers before falling back to article ratio", () => {
	const sections = [
		{ id: "method-2", heading: "方法", top: 400 },
		{ id: "results", heading: "结果", top: 900 },
	];
	assert.equal(resumeOffset(progress, sections, 100, 2000, 700), 508);
	assert.equal(
		resumeOffset({ ...progress, anchor: "results" }, sections, 100, 2000, 700),
		1248,
	);
	assert.equal(resumeOffset(progress, [], 100, 2000, 700), 940);
});

test("同一 Worker 进程在读者被移除后立即停止提供受限页面、目录和进度", async (t) => {
	const input = structuredClone(assets);
	input["/posts/limited/"] = "reserved";
	const allow = input["/api/protected-posts.json"].posts.limited;
	allow.uids = [3];
	const { request } = fixture(t, input);
	const write = () =>
		request(path, 3, "PUT", {
			uid: 3,
			kind: "progress",
			entry: "limited",
			value: progress,
			mutation: crypto.randomUUID(),
			base: 0,
		});
	assert.equal((await request("/posts/limited/", 3)).status, 200);
	assert.equal((await write()).status, 200);
	const granted = await (await request(path, 3)).json();
	assert.ok(granted.posts.some((p) => p.slug === "limited"));
	allow.uids = [];
	assert.equal((await request("/posts/limited/", 3)).status, 404);
	assert.doesNotMatch(await (await request(path, 3)).text(), /limited|private/);
	assert.equal((await write()).status, 404);
	delete input["/api/protected-posts.json"];
	assert.equal((await request("/posts/limited/", 3)).status, 503);
	assert.deepEqual((await (await request(path, 3)).json()).posts, []);
});

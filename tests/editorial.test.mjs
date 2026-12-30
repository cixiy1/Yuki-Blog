import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
	collectionFile,
	readCollection,
	serializeCollection,
} from "../server/lib/collections.ts";
import { writeSecret } from "../server/lib/site-config.ts";
import { fixture } from "./worker-fixture.mjs";

test("project and dynamic Markdown keep metadata and bodies on editing", () => {
	for (const kind of ["dynamic", "projects"]) {
		for (const file of readdirSync(`src/content/${kind}`).filter((f) =>
			f.endsWith(".md"),
		)) {
			const source = readFileSync(collectionFile(kind, file), "utf8");
			const { data, body } = readCollection(source);
			const saved = serializeCollection(kind, source, data, body);
			assert.deepEqual(readCollection(saved).data, data, file);
			assert.equal(readCollection(saved).body.trimEnd(), body.trimEnd());
			assert.match(saved, /published: \d{4}-\d{2}-\d{2}/);
		}
	}
	assert.equal(collectionFile("projects", "../foo.md"), null);
	assert.equal(collectionFile("dynamic", "demo.mdx"), null);
	assert.throws(() =>
		serializeCollection(
			"projects",
			null,
			{ title: "a", published: "2026-02-29" },
			"body",
		),
	);
	assert.throws(() =>
		serializeCollection(
			"projects",
			null,
			{
				title: "a",
				published: "2026-03-29",
				link: [{ label: "a", value: "javascript:alert()" }],
			},
			"body",
		),
	);
	assert.match(
		serializeCollection(
			"dynamic",
			null,
			{ published: "2026-10-28T20:10" },
			"body",
		),
		/published: 2026-10-28 20:10:00/,
	);
});

test("mounts orgs, series, collaboration, protects posts and keeps reviewer scope", async (t) => {
	const { request } = fixture(t, {
		"/api/protected-posts.json": {
			posts: { private: { visibility: "users", accounts: [], uids: [3] } },
		},
		"/posts/private/": "restricted",
		"/posts/public/": "ok",
	});
	for (const path of [
		"/api/orgs",
		"/api/collab",
		"/api/admin/series",
		"/api/admin/collections/projects",
		"/api/admin/deployment",
		"/api/admin/comments",
	]) {
		assert.equal((await request(path)).status, 401, path);
	}
	assert.equal(
		(await request("/api/admin/collections/projects", 3)).status,
		403,
	);
	assert.equal(
		(await request("/api/admin/collections/projects", 1)).status,
		412,
	);
	assert.equal(
		(await request("/api/admin/collections/dynamic?file=..%2Ffoo.md", 1))
			.status,
		400,
	);
	assert.equal((await request("/api/admin/secrets", 2)).status, 403);
	assert.equal(
		(await request("/api/admin/site-config/publish", 2, "POST", {})).status,
		403,
	);
	assert.equal((await request("/api/admin/comments", 2)).status, 200);
	assert.deepEqual(
		await (await request("/api/admin/pending-counts", 2)).json(),
		{ review: 0, comments: 0 },
	);
	assert.equal((await request("/posts/public/")).status, 200);
	assert.equal((await request("/posts/private/")).status, 404);
	assert.equal((await request("/api/protected-posts.json")).status, 404);
	const granted = await request("/posts/private/", 3);
	assert.equal(await granted.text(), "restricted");
	assert.match(granted.headers.get("cache-control"), /no-store/);
	const missing = fixture(t, { "/posts/test/": "private" });
	assert.equal((await missing.request("/posts/test/")).status, 503);
});

test("admin creation, stale edits and deletion use the original SHA and audit each commit", async (t) => {
	const { request, env, db } = fixture(t, {
		"/build.json": { sha: "1".repeat(40), builtAt: "2026-12-30" },
	});
	await writeSecret(
		env.DB,
		env.PASSWORD_ENC_KEY,
		"github_token",
		"test-token",
		1,
	);
	const sha = "a".repeat(40);
	let file = null;
	const commit = { sha: "b".repeat(40) };
	t.mock.method(globalThis, "fetch", async (url, init) => {
		if (url.includes("/commits/main"))
			return Response.json({
				sha: commit.sha,
				commit: { message: "build", committer: { date: "2026-12-30" } },
			});
		if (url.endsWith("/check-runs"))
			return Response.json({
				check_runs: [{ name: "build", conclusion: "success" }],
			});
		if (url.endsWith("/status")) return new Response("", { status: 403 });
		assert.match(url, /\/contents\/src\/content\/dynamic\/demo.md/);
		if (!init.method || init.method === "GET")
			return file ? Response.json(file) : new Response("", { status: 404 });
		const body = JSON.parse(init.body);
		assert.equal(body.sha, file?.sha);
		file =
			init.method === "DELETE"
				? null
				: { sha, content: body.content, encoding: "base64" };
		return Response.json({ commit, content: file });
	});
	const url = "/api/admin/collections/dynamic";
	const entry = {
		file: "demo.md",
		sha: null,
		data: { published: "2026-02-28" },
		body: "文字",
	};
	assert.equal(
		(await request(url, 1, "PUT", entry, { origin: "https://other.test" }))
			.status,
		403,
	);
	assert.equal((await request(url, 1, "PUT", entry)).status, 200);
	assert.equal((await request(url, 1, "PUT", entry)).status, 409);
	const fresh = await (await request(`${url}?file=demo.md`, 1)).json();
	assert.equal(fresh.body.trim(), entry.body);
	assert.equal(
		(await request(url, 1, "DELETE", { file: "demo.md", sha: fresh.sha }))
			.status,
		200,
	);
	assert.equal(
		db
			.prepare(
				"SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'collection.%'",
			)
			.get().n,
		2,
	);
	const state = await (await request("/api/admin/deployment", 1)).json();
	assert.notEqual(state.build.sha, state.head.sha);
	assert.equal(state.checks[0].status, "success");
	assert.ok(state.warning);
	assert.doesNotMatch(JSON.stringify(state), /test-token/);
});

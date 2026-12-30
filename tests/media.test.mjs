import assert from "node:assert/strict";
import { test } from "node:test";
import { resetMediaCache } from "../server/lib/media-store.ts";
import { writeSecret } from "../server/lib/site-config.ts";
import { fixture } from "./worker-fixture.mjs";

const png =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmV8AAAAASUVORK5CYII=";
const resource = "/api/media";
const library = `${resource}/library`;
const ext = `${resource}/external`;
const assets = {
	"/api/media-index.json": { files: [], refs: {}, generated: 0 },
};

test("avatar uploads and external links are deduplicated, searchable only by their owner, and audited", async (t) => {
	resetMediaCache();
	const { request, db } = fixture(t, assets);
	t.mock.method(globalThis, "fetch", () => {
		throw new Error("remote image fetch");
	});
	const data = { mime: "image/png", data: png };
	const saved = await (await request(resource, 3, "POST", data)).json();
	assert.equal(saved.reused, false);
	assert.equal(
		(await (await request(resource, 3, "POST", data)).json()).reused,
		true,
	);
	assert.equal(
		(await request(resource, 3, "POST", { ...data, mime: "image/jpeg" }))
			.status,
		415,
	);
	const avatar = await request(saved.media.url);
	assert.deepEqual(
		Buffer.from(await avatar.arrayBuffer()),
		Buffer.from(png, "base64"),
	);
	assert.equal(
		(
			await request("/api/me/profile", 3, "PATCH", {
				display_name: "测试",
				avatar_url: saved.media.url,
			})
		).status,
		200,
	);
	for (const url of [
		"http://example.test/1.jpg",
		"javascript:void(0)",
		"https://a:b@my.test/1.png",
		"//x/a",
	])
		assert.equal((await request(ext, 3, "POST", { url })).status, 400);
	for (const expected of [1, 2]) {
		const res = await request(ext, 3, "POST", {
			url: "https://test.example/avatar.png",
		});
		assert.equal((await res.json()).entry.uses, expected);
	}
	const own = await request(library, 3);
	assert.match(own.headers.get("cache-control"), /no-store/);
	const { files } = await own.json();
	assert.equal(files.length, 2);
	assert.equal(
		files.find((item) => item.origin === "blob").url,
		saved.media.url,
	);
	assert.equal(files.find((item) => item.origin === "external").uses, 2);
	assert.deepEqual((await (await request(library, 4)).json()).files, []);
	assert.equal((await request(`${ext}/1`, 4, "DELETE")).status, 404);
	assert.equal((await request(`${ext}/1`, 3, "DELETE")).status, 200);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) AS n FROM audit_log WHERE action LIKE 'media.%'",
			)
			.get().n,
		4,
	);
});

test("a batch upload creates a single commit, is reusable before building and saves in a draft", async (t) => {
	resetMediaCache();
	const { request, env } = fixture(t, assets);
	await writeSecret(env.DB, env.PASSWORD_ENC_KEY, "github_token", "fixture", 1);
	const commits = [];
	let entries = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		const path = new URL(url).pathname.split("/git/").pop();
		if (path === "trees/main") return Response.json({ tree: entries });
		if (path === "ref/heads/main")
			return Response.json({ object: { sha: "head" } });
		if (path === "commits/head")
			return Response.json({ tree: { sha: "tree" } });
		if (path === "blobs") return Response.json({ sha: "blob" });
		if (path === "trees") {
			entries = JSON.parse(init.body).tree;
			return Response.json({ sha: "tree2" });
		}
		if (path === "commits") return Response.json({ sha: "commit" });
		if (path === "refs/heads/main") {
			commits.push(JSON.parse(init.body));
			return Response.json({ ok: true });
		}
		throw new Error(url);
	});
	const files = ["a", "b"].map((name) => ({
		name: `${name}.png`,
		mime: "image/png",
		data: png,
	}));
	const first = await (
		await request(`${resource}/upload`, 1, "POST", { files })
	).json();
	assert.equal(first.created.length, 2);
	assert.deepEqual(commits, [{ sha: "commit", force: false }]);
	const second = await (
		await request(`${resource}/upload`, 1, "POST", { files })
	).json();
	assert.equal(second.reused.length, 2);
	assert.equal(commits.length, 1);
	const { ref } = first.created[0];
	resetMediaCache();
	const items = await (await request(library, 1)).json();
	assert.ok(items.files.some((item) => item.ref === ref));
	const { post } = await (
		await request("/api/me/posts", 1, "POST", {
			title: "test",
			slug: "media-ref",
		})
	).json();
	const body = `![测试](${ref})`;
	const path = `/api/me/posts/${post.id}`;
	const saved = await request(path, 1, "PUT", { body, base_rev: post.rev });
	assert.equal(saved.status, 200);
	assert.equal((await (await request(path, 1)).json()).post.body, body);
});

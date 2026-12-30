import assert from "node:assert/strict";
import test from "node:test";
import { writeSecret } from "../server/lib/site-config.ts";
import { fixture } from "./worker-fixture.mjs";

const api = "/api/me/versions";
test("version history keeps each editor, ignores unauthorized reads, and restores a new revision without changing access", async (t) => {
	const { request, db } = fixture(t);
	const { post } = await (
		await request("/api/me/posts", 3, "POST", {
			title: "Title",
			slug: "revisions",
		})
	).json();
	const path = `/api/me/posts/${post.id}`;
	const list = `${api}?post=${post.id}`;
	const save = (uid, base_rev, body, other = {}) =>
		request(path, uid, "PUT", { base_rev, body, ...other });
	assert.equal(
		(
			await save(3, 0, "A", {
				meta: { visibility: "public", password: "privatepass" },
			})
		).status,
		200,
	);
	db.prepare(
		"INSERT INTO post_collaborators(slug,post_id,uid,invited_by,status) VALUES(?,?,4,3,'active')",
	).run(post.slug, post.id);
	assert.equal((await save(4, 1, "B")).status, 200);
	await save(3, 2, "C", {
		slug: "new-revisions",
		meta: { visibility: "users", visibleTo: ["test4"] },
	});
	assert.equal((await request(list, 4)).status, 404);
	const log = async () => (await (await request(list, 3)).json()).items;
	assert.deepEqual(
		(await log()).map((x) => x.editor_uid),
		[3, 4, 3, 3],
	);
	assert.ok((await log()).every((x) => x.saved_at));
	const old = await (await request(`${list}&version=1`, 3)).json();
	assert.ok(old.text.endsWith("A") && !old.text.includes("privatepass"));
	const restore = (base, uid = 3) =>
		request(`${api}/restore`, uid, "POST", {
			base,
			post: post.id,
			version: "1",
		});
	assert.equal((await restore(2)).status, 409);
	assert.equal((await restore(3, 4)).status, 404);
	assert.equal((await restore(3)).status, 200);
	const updated = (await (await request(path, 3)).json()).post;
	assert.equal(updated.body, "A");
	assert.equal(updated.slug, "new-revisions");
	assert.deepEqual(updated.meta, { visibility: "users", visibleTo: ["test4"] });
	assert.equal(updated.rev, 4);
	assert.equal((await log())[0].restored_from, 1);
	assert.equal((await log()).length, 5);
	assert.ok(
		(await (await request(`${list}&version=3`, 3)).json()).text.endsWith("C"),
	);
});
test("repository restoration checks the current blob, preserves access and makes a new commit", async (t) => {
	const { env, request } = fixture(t);
	await writeSecret(env.DB, env.PASSWORD_ENC_KEY, "github_token", "fixture", 1);
	const sha = "a".repeat(40);
	const commits = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		if (url.includes("/commits?"))
			return Response.json([
				{
					sha,
					commit: {
						message: "note (uid 3)",
						author: { date: "2026-11-24T12:00:00Z", name: "test" },
					},
				},
			]);
		if (init.method === "PUT") {
			commits.push(JSON.parse(init.body));
			return Response.json({
				content: { sha: "next" },
				commit: { sha: "new" },
			});
		}
		const old = url.endsWith(`ref=${sha}`);
		const content = Buffer.from(
			"---\ntitle: " +
				(old ? "Old\nvisibility: public" : "Current\nvisibility: login") +
				"\n---\nbody",
		).toString("base64");
		return Response.json({ sha: old ? "old" : "live", content });
	});
	const log = await (await request(`${api}?slug=repo`, 1)).json();
	assert.equal(log.items[0].author, "站内用户 3");
	const restore = (uid, base) =>
		request(`${api}/restore`, uid, "POST", {
			slug: "repo",
			base,
			version: sha,
		});
	assert.equal((await restore(3, "live")).status, 404);
	assert.equal((await restore(1, "stale")).status, 409);
	assert.equal((await restore(1, "live")).status, 200);
	assert.equal(commits.length, 1);
	const content = Buffer.from(commits[0].content, "base64").toString();
	assert.match(content, /title: Old/);
	assert.match(content, /visibility: login/);
});

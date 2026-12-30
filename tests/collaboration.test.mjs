import assert from "node:assert/strict";
import test from "node:test";
import { writeSecret } from "../server/lib/site-config.ts";
import { fixture } from "./worker-fixture.mjs";

async function draft(t) {
	const ctx = fixture(t);
	const slug = "team";
	const call = (name, user = 3, body = {}) =>
		ctx.request(`/api/collab/${name}`, user, "POST", { slug, ...body });
	const { post } = await (
		await ctx.request("/api/me/posts", 3, "POST", { title: "共创", slug })
	).json();
	const invites = async (uid = 4) =>
		(await (await ctx.request("/api/collab/invites", uid)).json()).invites;
	return { ...ctx, post, call, invites, path: `/api/me/posts/${post.id}` };
}
test("invitation requires consent, same-revision writers cannot clobber a draft or edit its repository path", async (t) => {
	const { request, call, path, post, invites } = await draft(t);
	const invite = () => call("invite", 3, { account: "test4" });
	assert.equal((await invite()).status, 200);
	assert.equal((await invite()).status, 409);
	assert.equal((await request(path, 4)).status, 404);
	const [row] = await invites();
	assert.ok(row.title && !row.body);
	assert.equal(
		(await call("respond", 5, { ...row, accept: true })).status,
		409,
	);
	assert.equal(
		(await call("respond", 4, { ...row, accept: false })).status,
		200,
	);
	await invite();
	assert.equal(
		(await call("respond", 4, { ...row, accept: true })).status,
		409,
	);
	assert.equal(
		(await call("respond", 4, { ...(await invites())[0], accept: true }))
			.status,
		200,
	);
	assert.equal((await request(path, 4)).status, 200);
	assert.equal((await request("/api/me/repo-posts?slug=team", 4)).status, 403);
	const base_rev = post.rev;
	assert.equal(
		(await request(path, 4, "PUT", { base_rev, slug: "renamed" })).status,
		403,
	);
	const races = await Promise.all(
		[3, 4].map((uid) =>
			request(path, uid, "PUT", { base_rev, body: `write-${uid}` }),
		),
	);
	assert.deepEqual(races.map((r) => r.status).sort(), [200, 409]);
	const winner = (await (await request(path, 3)).json()).post;
	assert.equal(winner.rev, base_rev + 1);
	assert.equal(winner.body, `write-${races[0].ok ? 3 : 4}`);
	assert.equal((await request(path, 4, "PUT", { body: "stale" })).status, 409);
	assert.equal(
		(await request(path, 3, "PUT", { base_rev: winner.rev, slug: "new-team" }))
			.status,
		200,
	);
	assert.equal((await request(path, 4)).status, 200);
	await call("revoke", 3, { slug: "new-team", uid: 4 });
	assert.equal((await request(path, 4)).status, 404);
});
test("group sync respects consent, independent invitations, seat limits and presence expiry", async (t) => {
	const { db, request, call, invites, path } = await draft(t);
	db.exec(
		"INSERT INTO orgs(id,slug,name,owner_uid,status) VALUES (1,'test','Test',3,'active');INSERT INTO org_members(org_id,uid) VALUES (1,3),(1,4)",
	);
	await call("invite", 3, { account: "test4" });
	assert.equal(
		(await call("invite-org", 3, { orgId: 1, sync: true })).status,
		200,
	);
	db.exec("INSERT INTO org_members(org_id,uid) VALUES(1,5)");
	const row = (await invites(5))[0];
	assert.equal(row.org, "Test");
	assert.equal((await request(path, 5)).status, 404);
	await call("respond", 5, { ...row, accept: true });
	assert.equal((await request(path, 5)).status, 200);
	const ping = (uid) =>
		call("presence", uid, { tab: "unique-tab", start: 40, end: 54 });
	await ping(5);
	assert.equal((await (await ping(3)).json()).editors[0].start, 40);
	db.exec("UPDATE post_presence SET seen=0 WHERE uid=5");
	assert.deepEqual((await (await ping(3)).json()).editors, []);
	db.exec("DELETE FROM org_members WHERE uid IN (4,5)");
	assert.equal((await ping(5)).status, 403);
	assert.equal((await invites()).length, 1);
	for (let uid = 6; uid < 18; uid++)
		db.exec(
			`INSERT INTO users(uid,role,status,account,email,display_name) VALUES(${uid},'user','active','member${uid}','e${uid}@example.test','Name ${uid}');INSERT INTO org_members(org_id,uid) VALUES (1,${uid})`,
		);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) n FROM post_collaborators WHERE status='pending'",
			)
			.get().n,
		8,
	);
	assert.equal((await call("unsync", 3, { orgId: 1 })).status, 200);
	db.exec(
		"UPDATE posts SET status='published',repo_path='src/content/posts/team.md'",
	);
	assert.equal((await invites()).length, 0);
});

test("repo article uses the original blob SHA through the commit, including a concurrent GitHub edit", async (t) => {
	const { env, request } = fixture(t, {
		"/api/protected-posts.json": { posts: {} },
		"/api/post-index.json": [
			{ slug: "demo", title: "demo", repoPath: "src/content/posts/示例.md" },
		],
	});
	await writeSecret(env.DB, env.PASSWORD_ENC_KEY, "github_token", "fixture", 1);
	const writes = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.match(String(url), /%E7%A4%BA%E4%BE%8B\.md/);
		if (init?.method === "PUT") {
			writes.push(JSON.parse(init.body));
			return writes.length === 1
				? new Response("", { status: 409 })
				: Response.json({
						commit: { sha: "commit" },
						content: { sha: "updated" },
					});
		}
		return Response.json({
			sha: "original",
			content: Buffer.from("---\ntitle: demo\n---\nText").toString("base64"),
		});
	});
	const save = (base_sha) =>
		request("/api/me/repo-posts", 1, "PUT", {
			slug: "demo",
			base_sha,
			fields: { title: "Edit" },
			body: "changed",
		});
	assert.equal((await save("old")).status, 409);
	assert.equal(writes.length, 0);
	assert.equal((await save("original")).status, 409);
	assert.equal((await (await save("original")).json()).sha, "updated");
	assert.deepEqual(
		writes.map((p) => p.sha),
		["original", "original"],
	);
});

test("merge non-overlapping changes and require explicit decisions for overlaps and simultaneous field edits", async () => {
	const { mergeText, mergeFields } = await import("../admin/src/lib/merge.ts");
	assert.equal(
		mergeText("甲\n乙\n丙\n", "一\n乙\n丙\n", "甲\n乙\n三\n"),
		"一\n乙\n三\n",
	);
	assert.equal(mergeText("a\nb", "A\nb", "X\nb"), null);
	assert.equal(mergeText("a\nb", "a\n0\nb", "a\n1\nb"), null);
	assert.equal(mergeText("a\nb", "a\n0\nb", "a\n0\nb"), "a\n0\nb");
	const result = mergeFields(
		{ fields: { title: "a", tags: ["x"] } },
		{ fields: { title: "b", tags: ["x"] } },
		{ fields: { title: "c", tags: ["y"] } },
	);
	assert.deepEqual(result.conflicts, ["title"]);
	assert.deepEqual(result.fields.tags, ["y"]);
});

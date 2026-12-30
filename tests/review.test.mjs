import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./worker-fixture.mjs";

test("organization review is opt-in, delegated, limited to members, revocable and separate from global moderation", async (t) => {
	const { request, db } = fixture(t);
	db.exec(`INSERT INTO orgs(id,slug,name,owner_uid,status) VALUES (1,'lab','实验室',3,'active');
 INSERT INTO org_members(org_id,uid,role) VALUES(1,3,'owner'),(1,4,'member');
 INSERT INTO posts(id,uid,org_id,title,slug,status,repo_path,body) VALUES
 (1,4,1,'A','a','pending','inbox/u/4/a','check'),
 (2,4,1,'B','b','draft','inbox/u/4/b','private'),
 (3,3,1,'C','c','pending','inbox/u/3/c','self'),
 (4,5,1,'D','d','pending','inbox/u/5/d','not member'),
 (5,4,NULL,'E','e','pending','inbox/u/4/e','outside');`);
	const review = "/api/admin/review/";
	const change = (uid, action) =>
		request("/api/orgs/1/review-access", uid, "POST", { action });
	assert.equal((await request(`${review}queue`, 3)).status, 403);
	assert.equal((await change(4, "request")).status, 403);
	assert.equal((await change(3, "request")).status, 200);
	assert.equal((await change(3, "approve")).status, 403);
	assert.equal((await change(1, "approve")).status, 200);
	assert.equal(
		(await (await request("/api/auth/me", 3)).json()).user.org_review,
		true,
	);
	assert.deepEqual(
		(await (await request(`${review}queue`, 3)).json()).posts.map((p) => p.id),
		[1],
	);
	assert.deepEqual(
		await (await request("/api/admin/pending-counts", 3)).json(),
		{ review: 1, comments: 0 },
	);
	assert.equal((await request("/api/admin/comments", 3)).status, 403);
	assert.equal((await request(`${review}2`, 2)).status, 403);
	assert.equal(
		(await (await request(`${review}1`, 3)).json()).post.author_email,
		"",
	);
	for (const id of [2, 3, 4, 5]) {
		assert.equal((await request(review + id, 3)).status, 403);
		assert.equal(
			(await request(`${review + id}/approve`, 3, "POST", {})).status,
			403,
		);
	}
	db.exec(
		"INSERT INTO post_collaborators(post_id,slug,uid,invited_by,status) VALUES (1,'a',3,4,'active')",
	);
	assert.equal((await request(`${review}1`, 3)).status, 403);
	db.exec("UPDATE post_collaborators SET status='revoked'");
	assert.equal((await change(1, "revoke")).status, 200);
	assert.equal((await request(`${review}1`, 3)).status, 403);
});

test("GitHub login validates callback state and creates a session from a verified email using a simulated provider", async (t) => {
	const { request, env, db } = fixture(t);
	const path = "/api/auth/github/";
	const start = () => request(`${path}start?next=%2Fadmin%2F`);
	assert.match(
		(await start()).headers.get("location"),
		/github_not_configured/,
	);
	env.GITHUB_CLIENT_ID = "client";
	env.GITHUB_CLIENT_SECRET = "fixture";
	const url = await start();
	const state = new URL(url.headers.get("location")).searchParams.get("state");
	assert.ok(state);
	const cookie = url.headers.get("set-cookie").split(";")[0];
	const cb = `${path}callback?code=code&state=${encodeURIComponent(state)}`;
	assert.match((await request(cb)).headers.get("location"), /state_invalid/);
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.endsWith("/access_token"))
			return Response.json({ access_token: "test" });
		if (url.endsWith("/user"))
			return Response.json({ id: 123456, login: "mock-user" });
		if (url.endsWith("/user/emails"))
			return Response.json([
				{ verified: true, primary: true, email: "user3@example.test" },
			]);
		throw Error(url);
	});
	const done = await request(cb, 0, "GET", undefined, { cookie });
	assert.equal(done.status, 302);
	assert.equal(new URL(done.headers.get("location")).pathname, "/admin/");
	assert.equal(
		db
			.prepare(
				"SELECT count(*) n FROM oauth_accounts WHERE provider_uid='123456'",
			)
			.get().n,
		1,
	);
	const session = done.headers
		.getSetCookie()
		.map((v) => v.split(";")[0])
		.join("; ");
	const me = await request("/api/auth/me", 0, "GET", undefined, {
		cookie: session,
	});
	assert.equal((await me.json()).user.uid, 3);
});

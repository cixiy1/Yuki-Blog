import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./worker-fixture.mjs";

const api = "/api/me/subscriptions";
const existing = {
	title: "实验",
	byline: "雪穗",
	slug: "prior",
	tags: ["CTM", "控制"],
	published: Date.UTC(2026, 10, 1),
};
const rule = { uid: 3, kind: "author", label: "雪穗" };
const topic = { uid: 3, kind: "topic", label: "ctm" };
const tag = { uid: 3, kind: "tag", label: "CTM" };
test("订阅按文章去重，支持补发、退订、已读回执和下架", async (t) => {
	const posts = [existing];
	const limits = { posts: {} };
	const { request } = fixture(t, {
		"/api/post-index.json": posts,
		"/api/protected-posts.json": limits,
	});
	const view = async (uid = 3) => (await request(api, uid)).json();
	const update = async (body, verb = "PUT") => {
		const r = await request(api, 3, verb, body);
		assert.equal(r.status, 200);
		return r.json();
	};
	assert.equal((await request(api)).status, 401);
	assert.equal((await request(api, 4, "PUT", topic)).status, 403);
	assert.equal(
		(await request(api, 3, "PUT", { ...tag, label: "仅私密文章拥有的标签" }))
			.status,
		404,
	);
	for (const r of [topic, tag, rule]) await update(r);
	assert.equal((await view()).unread, 0);
	assert.equal((await view()).matches.length, 1);
	const later = { ...existing, slug: "next", published: Date.UTC(2026, 8, 8) };
	posts.push(
		later,
		{ ...later, slug: "secret", visibility: "users" },
		{ ...later, slug: "locked", locked: true },
	);
	const data = await update(topic);
	assert.equal(data.matches.length, 2);
	const n = data.matches.find((p) => p.unread);
	assert.equal(n.slug, "next");
	assert.equal(n.sources.length, 3);
	assert.equal(data.unread, 1);
	assert.equal((await view(4)).matches.length, 0);
	assert.deepEqual(await (await request(`${api}?count=1`, 3)).json(), {
		uid: 3,
		unread: 1,
	});
	assert.equal((await update(tag, "DELETE")).unread, 1);
	assert.equal(
		(await request(api, 3, "PATCH", { uid: 3, slugs: ["secret"] })).status,
		409,
	);
	assert.equal((await update({ uid: 3, slugs: ["next"] }, "PATCH")).unread, 0);
	await update(rule, "DELETE");
	const all = await update(topic, "DELETE");
	assert.deepEqual(all.matches, []);
	await update(rule);
	assert.equal((await view()).unread, 0);
	limits.posts.next = { visibility: "orgs" };
	assert.deepEqual(
		(await view()).matches.map((p) => p.slug),
		["prior"],
	);
});

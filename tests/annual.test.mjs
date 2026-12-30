import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./worker-fixture.mjs";

const year = 2024;
const base = "/api/year";
const endpoint = `${base}?year=${year}`;
function setup(t) {
	const post = {
		title: "实验报告",
		slug: "author",
		author: "Test 3",
		repoPath: "src/content/posts/author.md",
		published: Date.UTC(year, 1, 1),
		tags: ["CTM"],
		description: "公开摘要",
	};
	const posts = [
		post,
		{ ...post, slug: "site", title: "本站存档", author: "" },
		{ ...post, slug: "extra", title: "他人文章" },
		{ ...post, slug: "restricted", title: "私密文章", visibility: "users" },
		{ ...post, slug: "secret", title: "加密文章", locked: true },
	];
	const limits = { posts: {} };
	const { request, db } = fixture(t, {
		"/api/post-index.json": posts,
		"/api/protected-posts.json": limits,
	});
	db.prepare(
		"INSERT INTO posts(uid,status,slug,title,repo_path) VALUES(3,'published',?,?,?)",
	).run(post.slug, post.title, post.repoPath);
	const read = (day, slug, value = 1) =>
		db
			.prepare(
				"INSERT INTO reading_days(uid,day,slug,furthest) VALUES(3,?,?,?)",
			)
			.run(day, slug, value);
	read("2024-12-01", "extra");
	read("2024-12-01", "author", 0.4);
	read("2024-12-02", "extra");
	read("2024-11-20", "restricted");
	read("2024-01-01", "secret");
	read("2025-12-02", "extra");
	const preview = async (uid = 3) => (await request(endpoint, uid)).json();
	const share = (sections, view) =>
		request(base, 3, "PUT", {
			uid: 3,
			year,
			fingerprint: view.fingerprint,
			previous: view.active?.version ?? "",
			sections,
		});
	const view = (token) => request(`${base}/shared`, 0, "POST", { token });
	return { request, db, preview, share, view, read, limits, posts };
}
test("年度预览按账号和年份隔离，不能凭昵称认领旧文章", async (t) => {
	const { preview, db, request, share } = setup(t);
	assert.equal((await request(endpoint)).status, 401);
	assert.equal((await request(`${base}?year=2038`, 3)).status, 400);
	const card = await preview();
	assert.equal(card.active, null);
	assert.equal(db.prepare("SELECT count(*) n FROM annual_shares").get().n, 0);
	assert.deepEqual(
		card.report.writing.map((e) => e.slug),
		["author"],
	);
	assert.equal(card.report.reading.days, 2);
	assert.equal(card.report.reading.articles, 2);
	assert.equal(card.report.reading.nearEnd, 1);
	assert.equal(card.report.reading.months[11], 2);
	assert.deepEqual(
		(await preview(1)).report.writing.map((e) => e.scope),
		["site"],
	);
	assert.equal((await preview(4)).report.reading.days, 0);
	assert.equal((await preview(4)).report.writing.length, 0);
	assert.equal((await share([], card)).status, 400);
	assert.equal((await share(["secret"], card)).status, 400);
	assert.equal((await share(["reading", "reading"], card)).status, 400);
	assert.equal((await request(base, 4, "PUT", { uid: 3, year })).status, 403);
	assert.doesNotMatch(
		JSON.stringify(card),
		/他人文章|私密文章|加密文章|restricted|secret|extra/,
	);
});
test("链接只含获准的栏目和预览时的记录。换链、下架、删除历史与撤销实时生效", async (t) => {
	const { request, preview, db, read, share, view, limits, posts } = setup(t);
	const first = await preview();
	const created = await share(["reading"], first);
	assert.equal(created.status, 201);
	const a = await created.json();
	const page = await view(a.token);
	assert.equal(page.headers.get("cache-control"), "no-store");
	assert.deepEqual(await page.json(), { year, reading: first.report.reading });
	assert.equal((await share(["research"], first)).status, 409);
	assert.equal(db.prepare("SELECT count(*) n FROM annual_readings").get().n, 3);
	const active = await preview();
	assert.equal(active.active.version, a.version);
	assert.ok(!JSON.stringify(active).includes(a.token));
	read("2024-12-03", "site");
	assert.equal((await (await view(a.token)).json()).reading.articles, 2);
	assert.equal((await share(["research"], active)).status, 409);
	db.exec("DELETE FROM reading_days WHERE uid=3 AND slug='extra'");
	assert.equal((await (await view(a.token)).json()).reading.articles, 1);
	assert.equal(db.prepare("SELECT count(*) n FROM annual_readings").get().n, 1);
	const replacement = await share(["research"], await preview());
	assert.equal(replacement.status, 201);
	const b = await replacement.json();
	assert.equal((await view(a.token)).status, 404);
	assert.equal(db.prepare("SELECT count(*) n FROM annual_readings").get().n, 0);
	assert.deepEqual(await (await view(b.token)).json(), {
		year,
		research: first.report.research,
	});
	posts.push({
		...posts[0],
		slug: "next",
		repoPath: "src/content/posts/next.md",
	});
	db.prepare(
		"INSERT INTO posts(uid,status,slug,title,repo_path) VALUES(3,'published','next','新文章','src/content/posts/next.md')",
	).run();
	assert.equal((await (await view(b.token)).json()).research.length, 1);
	limits.posts.author = { visibility: "users" };
	assert.deepEqual(await (await view(b.token)).json(), { year, research: [] });
	const remove = (uid, version) =>
		request(base, uid, "DELETE", { uid, year, version });
	assert.equal((await remove(4, b.version)).status, 409);
	assert.equal((await remove(3, a.version)).status, 409);
	assert.equal((await remove(3, b.version)).status, 200);
	assert.equal((await view(b.token)).status, 404);
	assert.equal((await preview()).active, null);
});
test("切换账号状态后已分享报告停止返回数据", async (t) => {
	const { preview, db, share, view } = setup(t);
	const card = await preview();
	const key = await (await share(["writing"], card)).json();
	db.exec("UPDATE users SET status='disabled' WHERE uid=3");
	assert.equal((await view(key.token)).status, 404);
});

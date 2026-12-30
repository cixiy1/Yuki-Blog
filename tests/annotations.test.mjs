import assert from "node:assert/strict";
import test from "node:test";
import {
	COMMENT_DEFAULTS,
	writeCommentSettings,
} from "../server/lib/comments.ts";
import { anchorFor, locate } from "../src/lib/annotations.ts";
import { fixture } from "./worker-fixture.mjs";

const slug = "demo";
const text = "实验中只改变训练批次顺序，并保持初始化条件相同。";
const quote = "训练批次顺序";
const selection = {
	passage: "yb-p-3",
	position: text.indexOf(quote),
	quote,
	text,
};
const block = { id: selection.passage, text };
const note = {
	uid: 3,
	slug,
	kind: "note",
	selection,
	body: "这项控制很重要。",
};
const err = {
	...note,
	kind: "erratum",
	body: "建议交代重复次数。",
	suggestion: "补充具体次数。",
};
const base = "/api/annotations";
const path = `${base}?slug=${slug}`;

function setup(t) {
	const doc = {
		slug,
		title: "示例",
		repoPath: "src/content/posts/demo.md",
		allowNotes: true,
		blocks: [block],
	};
	const limits = { posts: {} };
	const worker = fixture(t, {
		"/api/post-index.json": [doc],
		"/api/protected-posts.json": limits,
		"/api/passages.json": { documents: [doc] },
	});
	worker.db
		.prepare(
			"INSERT INTO posts(uid,repo_path,slug,title,status) VALUES(4,?,?,?,'published')",
		)
		.run(doc.repoPath, slug, doc.title);
	return { ...worker, doc, limits };
}
test("引用不依赖不稳定的段号，歧义时不猜测", () => {
	const a = anchorFor([block], selection);
	assert.ok(a);
	assert.equal(anchorFor([block], { ...selection, position: 0 }), null);
	assert.deepEqual(
		locate(
			[
				{ id: "x", text: `在本次${text}` },
				{ ...block, text: "其他内容" },
			],
			a,
		),
		{ passage: "x", position: selection.position + 3 },
	);
	assert.equal(
		locate(
			[
				{ id: "x", text },
				{ id: "y", text },
			],
			a,
		),
		null,
	);
	assert.equal(locate([{ ...block, text: "整段已删除" }], a), null);
});
test("勘误只对提交人、原作者和管理员可见，采纳不会直接改动正文", async (t) => {
	const { request, db, limits, doc } = setup(t);
	assert.equal((await request(base, 0, "POST", err)).status, 401);
	assert.equal((await request(base, 4, "POST", err)).status, 403);
	assert.equal(
		(await request(base, 3, "POST", { ...err, suggestion: "" })).status,
		400,
	);
	assert.equal(
		(
			await request(base, 3, "POST", {
				...note,
				selection: { ...selection, text: "伪造" },
			})
		).status,
		409,
	);
	const saved = await request(base, 3, "POST", err);
	assert.equal(saved.status, 201);
	const { id, status } = await saved.json();
	assert.equal(status, "pending");
	const list = async (uid, url = path) =>
		(await (await request(url, uid)).json()).items;
	for (const uid of [0, 2, 5]) assert.deepEqual(await list(uid), []);
	assert.equal((await list(4, base))[0].suggestion, err.suggestion);
	assert.equal((await list(3, base))[0].own, true);
	const decide = (uid) =>
		request(base, uid, "PATCH", {
			uid,
			id,
			previous: "pending",
			status: "accepted",
		});
	assert.equal((await decide(3)).status, 404);
	assert.equal((await decide(4)).status, 200);
	assert.equal((await decide(1)).status, 409);
	assert.equal((await list(3))[0].status, "accepted");
	assert.equal(doc.blocks[0].text, text);
	assert.deepEqual(await list(0), []);
	db.exec("UPDATE posts SET repo_path='src/content/posts/another.md'");
	assert.deepEqual(await list(4, base), []);
	doc.blocks = [{ ...block, text: "新版本" }];
	assert.equal((await list(3))[0].anchor, null);
	limits.posts.demo = { visibility: "users" };
	assert.equal((await request(path, 1)).status, 404);
	assert.deepEqual(await list(3, base), []);
	assert.equal((await request(base, 4, "DELETE", { uid: 4, id })).status, 404);
	assert.equal((await request(base, 3, "DELETE", { uid: 3, id })).status, 200);
});
test("段落批注服从先审后发与关闭评论设置，原句消失后不再公开旧摘录", async (t) => {
	const { env, doc, request } = setup(t);
	await writeCommentSettings(
		env.DB,
		{ ...COMMENT_DEFAULTS, requireApproval: true },
		1,
	);
	const { id, status } = await (await request(base, 3, "POST", note)).json();
	assert.equal(status, "pending");
	const list = async () => (await (await request(path)).json()).items;
	assert.deepEqual(await list(), []);
	assert.equal(
		(
			await request(base, 4, "PATCH", {
				uid: 4,
				id,
				previous: "pending",
				status: "accepted",
			})
		).status,
		200,
	);
	assert.equal((await list())[0].quote, quote);
	doc.blocks = [];
	assert.equal((await list())[0].quote, "");
	await writeCommentSettings(
		env.DB,
		{ ...COMMENT_DEFAULTS, enabled: false },
		1,
	);
	assert.deepEqual(await list(), []);
	assert.equal((await request(base, 3, "POST", note)).status, 403);
	doc.allowNotes = false;
	assert.equal((await request(path)).status, 404);
});

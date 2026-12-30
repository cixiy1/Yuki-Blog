import assert from "node:assert/strict";
import test from "node:test";
import { passageUrl } from "../src/lib/discovery.ts";
import { StudyIndex } from "../src/lib/retrieval.ts";
import { fixture } from "./worker-fixture.mjs";

const record = (slug, title = slug) => ({
	slug,
	title,
	published: "2026-10-05",
	summary: "",
	author: "",
	category: "",
	topic: "ctm",
	tags: ["CTM"],
	blocks: [
		{
			id: "yb-p-3",
			text: "持续认知仍属于待验证的研究设想。",
			section: "摘要",
			evidence: {
				quote: "持续认知仍属于待验证的研究设想。",
				kind: "proposal",
				subject: "持续认知",
			},
		},
	],
});

test("未公开、撤回、改名或加密的内容不能沿用问答缓存", async (t) => {
	const path = "/api/passages.json";
	const current = record("current");
	const restricted = [
		"draft",
		"locked",
		"password",
		"hidden",
		"invalid",
		"renamed",
		"withdrawn",
	].map((k) => record(k, `私密-${k}`));
	const index = [
		current,
		...restricted.slice(0, -1).map((r, i) => ({
			...r,
			...[
				{ draft: true },
				{ locked: true },
				{ password: "pw" },
				{ visibility: "users" },
				{ visibility: "future" },
				{ title: "修改后" },
			][i],
		})),
	];
	const limits = { posts: {} };
	const assets = {
		"/api/post-index.json": index,
		"/api/protected-posts.json": limits,
		[path]: { documents: [current, ...restricted] },
	};
	const { request } = fixture(t, assets);
	const initial = await request(path, 1);
	assert.equal(initial.status, 200);
	assert.equal(initial.headers.get("Cache-Control"), "no-store");
	assert.deepEqual(await initial.json(), { documents: [current] });
	const match = { "If-None-Match": initial.headers.get("etag") };
	const reload = () => request(path, 0, "GET", undefined, match);
	assert.equal((await reload()).status, 304);
	limits.posts.current = { visibility: "users", uids: [1] };
	const revoked = await reload();
	assert.equal(revoked.status, 200);
	assert.deepEqual(await revoked.json(), { documents: [] });
	delete assets["/api/protected-posts.json"];
	assert.equal((await reload()).status, 503);
});

test("概念检索、日期和标签筛选只返回允许范围内的原文段落", () => {
	const dog = {
		...record("dog", "Go2 视觉导航"),
		topic: "embodied-ai",
		tags: ["Go2"],
		blocks: [
			{
				id: "yb-p-4",
				text: "四足机器人在导航时需要评估视觉识别的时延。",
				section: "导航",
			},
		],
	};
	const ctm = record("主文/甲", "CTM 实验");
	const index = new StudyIndex([dog, ctm]);
	const hit = index.search("机器狗看图很慢", {
		from: "2026-10-05",
		to: "2026-10-05",
		tag: "Go2",
		topic: "embodied-ai",
	});
	assert.equal(hit.length, 1);
	assert.equal(
		passageUrl(hit[0].document, hit[0].passage),
		"/posts/dog/#yb-p-4",
	);
	assert.deepEqual(index.search("机器狗", { from: "2026-10-06" }), []);
	assert.deepEqual(index.search("机器狗", { tag: "CTM" }), []);
	assert.equal(
		index.answer("Yuki 对 CTM 持续认知有什么看法？做过哪些相关实验？").lines[0]
			.kind,
		"proposal",
	);
	const gap = index.answer("CTM 在火星上的销量是多少？");
	assert.equal(gap.lines.length, 0);
	assert.match(gap.gap, /没有足够/);
	const invented = {
		...ctm.blocks[0],
		evidence: { ...ctm.blocks[0].evidence, quote: "并未出现的引用" },
	};
	const changed = new StudyIndex([{ ...ctm, blocks: [invented] }]);
	assert.ok(
		changed
			.answer("持续认知")
			.lines.every(
				(l) => l.kind === "excerpt" && !l.quote.includes("并未出现"),
			),
	);
	assert.deepEqual(
		new StudyIndex([{ ...dog, extraPath: "/labs/demo/" }]).answer("视觉识别")
			.lines,
		[],
	);
});

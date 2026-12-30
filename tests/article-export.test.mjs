import assert from "node:assert/strict";
import test from "node:test";
import {
	articleMarkdown,
	citationFor,
	translationsFor,
} from "../src/lib/article-export.ts";
import { accessDate, bibtex, webCitation } from "../src/lib/citation.ts";

const base = { author: "雪穗", site: "https://yiyu14.top", lang: "zh_CN" };
const post = (id, extra = {}) => ({
	id,
	data: {
		published: new Date("2026-12-28"),
		title: "论文 #1 {R&D} 50%",
		translationKey: "topic",
		...extra,
	},
	body: "读者可见\n\n![caption](/assets/img.png)\n\n<!-- do not export -->\n\n```md\n[sample](/docs)\n```",
});
test("citation includes explicit or profile author, publication, canonical URL and reader-local access day", () => {
	const p = post("ctm-training-order");
	const data = citationFor(p, base, "代笔 · Codex");
	const now = accessDate(new Date(2026, 11, 30, 0, 5));
	assert.equal(
		webCitation(data, now),
		"雪穗. 论文 #1 {R&D} 50%[EB/OL]. (2026-12-28)[2026-12-30]. https://yiyu14.top/posts/ctm-training-order/.",
	);
	const bib = bibtex(data, now);
	assert.ok(bib.includes("论文 \\#1 \\{R\\&D\\} 50\\%"));
	assert.ok(bib.includes("urldate = {2026-12-30}"));
	assert.equal(
		citationFor(post("foo", { author: "  测试用户 " }), base).author,
		"测试用户",
	);
	const file = articleMarkdown(p, data);
	assert.match(file, /provenance: 代笔 · Codex/);
	assert.doesNotMatch(file, /do not export|translationKey|visibleTo/);
	assert.ok(file.includes("![caption](https://yiyu14.top/assets/img.png)"));
	assert.ok(file.includes("[sample](/docs)"));
});
test("translations are explicit and reciprocal, with no restricted metadata or exported text", () => {
	const zh = post("zh");
	const en = post("en", { lang: "en-US" });
	const hidden = [
		{ draft: true },
		{ password: "yes" },
		{ visibility: "users" },
		{ visibility: "login" },
	].map((meta, i) => post(`unavailable${i}`, { lang: "en", ...meta }));
	const all = [
		zh,
		en,
		post("other", { translationKey: "different", lang: "en" }),
		...hidden,
	];
	assert.deepEqual(
		translationsFor(zh, all, base.lang).map((t) => t.href),
		["/posts/en/"],
	);
	assert.deepEqual(
		translationsFor(en, all, base.lang).map((t) => t.lang),
		["zh-CN"],
	);
	for (const p of hidden) {
		assert.throws(
			() => articleMarkdown(p, citationFor(p, base)),
			/unavailable_article/,
		);
		assert.deepEqual(translationsFor(p, all, base.lang), []);
	}
	assert.deepEqual(translationsFor(zh, [zh, ...hidden], base.lang), []);
});

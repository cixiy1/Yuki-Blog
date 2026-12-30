import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { canProbe, classify } from "../scripts/check-external.ts";
import { inspectSite } from "../scripts/site-health.ts";
import { parseSource } from "../src/lib/post-source.ts";

test("site health checks visible references, source coordinates, real anchors, orphan articles and unavailable addresses", async (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "blog-health-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	function put(path, data) {
		const file = join(cwd, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, data);
	}
	const list = ["a", "b", "hidden", "locked"].map((slug) => ({
		title: slug,
		slug,
		repoPath: `src/content/posts/${slug}.md`,
		locked: slug === "locked",
		visibility: slug === "hidden" ? "login" : "public",
	}));
	put("dist/api/post-index.json", JSON.stringify(list));
	put(
		"src/content/posts/a.md",
		`---
title: a
sourceLink: 访谈记录
---
[引用](/posts/b/#yes) [[b|正文]]
![缺图](/missing.png)
[旧地址](/disabled/)
[外链](https://blog.example.com/old)
[超时](https://blog.example.com/slow)
[脚注][absent]
[另一个外链](https://blog.example.com/old)

[absent]: /posts/b/#no
`,
	);
	put(
		"src/content/posts/b.md",
		"---\ntitle: b\n---\n`[code](/bad)`\n\n```js\n[[a]]\n```",
	);
	put(
		"dist/disabled/index.html",
		'<meta http-equiv="refresh" content="2;url=/404/"><a href="/404/">404</a>',
	);
	put("dist/posts/b/index.html", '<h2 id="yes">Heading</h2>');
	put(
		"dist/posts/a/index.html",
		'<a href="/posts/b/">b</a><img src="/img.webp">',
	);
	put("dist/img.webp", "test");
	for (const name of ["hidden", "locked"]) {
		put(
			`dist/posts/${name}/index.html`,
			'<a href="/missing-private/">sentinel</a>',
		);
		put(
			`src/content/posts/${name}.md`,
			"[never](https://private.invalid/secret)",
		);
	}
	const probes = [];
	const { findings } = await inspectSite({
		cwd,
		root: join(cwd, "dist"),
		site: "https://blog.test",
		external: true,
		probe: async (url) => {
			probes.push(url.pathname);
			return classify(url.pathname === "/old" ? 410 : 504);
		},
	});
	assert.deepEqual(probes.sort(), ["/old", "/slow"]);
	assert.deepEqual(
		findings.filter((i) => i.status === "broken").map((i) => i.line),
		[6, 7, 8, 10, 11],
	);
	assert.equal(
		findings.find((i) => i.kind === "image")?.target,
		"/missing.png",
	);
	assert.deepEqual(
		findings.filter((f) => f.kind === "orphan").map((f) => f.target),
		["/posts/a/"],
	);
	assert.equal(findings.filter((f) => f.status === "timeout").length, 1);
	assert.doesNotMatch(
		JSON.stringify(findings),
		/private|sentinel|hidden|locked/,
	);
});
test("link checker avoids credentials, media and local networks; separates ambiguous HTTP errors", () => {
	for (const addr of [
		"http://127.0.0.1/path",
		"http://[::1]/",
		"https://localhost/",
		"https://sub.local/a",
		"https://u:p@public.com/",
		"https://public.com/?token=123",
		"https://music.test.com/",
		"https://public.com/a.mp3",
	])
		assert.equal(canProbe(new URL(addr)), false);
	assert.equal(canProbe(new URL("https://github.com/org/project")), true);
	assert.deepEqual(
		[200, 404, 410, 403, 405, 429, 502, 504].map((s) => classify(s).status),
		[
			"ok",
			"broken",
			"broken",
			"restricted",
			"restricted",
			"temporary",
			"temporary",
			"timeout",
		],
	);
	assert.equal(
		parseSource(
			"![图](./test.png) [网页](#abc) [[文章#章节|别名]]\n\n<!-- <img src='/absent'> -->",
		).refs.length,
		3,
	);
});

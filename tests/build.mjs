// Run after pnpm build. These checks read dist only, without a server or credentials.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { globSync } from "glob";
import { fromHtml } from "hast-util-from-html";
import { visit } from "unist-util-visit";

const read = (path) => readFileSync(`dist/${path}`, "utf8");
const page = (path) =>
	read(`${decodeURIComponent(path).replace(/^\//, "")}index.html`);
const paths = (xml, pattern) =>
	Array.from(xml.matchAll(pattern), ([, href]) =>
		decodeURIComponent(new URL(href).pathname),
	);

function links(html, className) {
	const list = [];
	visit(fromHtml(html), "element", ({ tagName, properties }) => {
		if (tagName === "a" && properties.className?.includes(className)) {
			list.push(decodeURIComponent(properties.href));
		}
	});
	return list;
}

test("实验目录、详情页、源码、录屏和下一项链接一致", () => {
	const ids = ["ctm", "north-campus", "go2", "paths"];
	const routes = ids.map((id) => `/labs/${id}/`);
	assert.deepEqual(links(page("/labs/"), "section-line"), routes);
	for (const [pattern, pathsForId] of [
		["labs/*/index.html", (id) => `labs/${id}/index.html`],
		["labs/source/*.txt", (id) => `labs/source/${id}.txt`],
		["assets/labs/*.mp4", (id) => `assets/labs/${id}.mp4`],
	]) {
		assert.deepEqual(
			globSync(pattern, { cwd: "dist" }).sort(),
			ids.map(pathsForId).sort(),
		);
	}
	for (const [index, id] of ids.entries()) {
		const html = page(routes[index]);
		assert.ok(html.includes(`href="/labs/source/${id}.txt"`));
		assert.ok(html.includes(`src="/assets/labs/${id}.mp4"`));
		assert.ok(html.includes(`href="${routes[(index + 1) % routes.length]}"`));
	}
});

test("管理端入口、编辑器静态资源和 Pagefind 索引可用", () => {
	const admin = page("/admin/");
	const entry = admin.match(
		/<script[^>]*src="(\/admin\/assets\/[^"]+\.js)"/,
	)?.[1];
	assert.ok(entry);
	assert.ok(statSync(`dist${entry}`).size > 0);
	assert.ok(statSync("dist/admin/vditor/dist/index.min.js").size > 0);
	assert.ok(statSync("dist/pagefind/pagefind.js").size > 0);
	const { languages } = JSON.parse(read("pagefind/pagefind-entry.json"));
	assert.ok(Object.values(languages).some(({ page_count }) => page_count > 0));
});

test("站点地图中的页面存在且未标记 noindex", () => {
	const locations = paths(read("sitemap-0.xml"), /<loc>([^<]+)<\/loc>/g);
	assert.ok(locations.includes("/"));
	assert.ok(locations.includes("/research/"));
	for (const path of locations) {
		assert.doesNotMatch(page(path), /<meta\b[^>]*\bnoindex\b/i, path);
	}
});

test("首页、RSS、Atom 和 llms.txt 共用按发布时间倒序的文章列表", () => {
	const posts = JSON.parse(read("api/post-index.json"));
	assert.ok(posts.length > 0);
	for (let i = 1; i < posts.length; i++) {
		assert.ok(posts[i - 1].published >= posts[i].published, posts[i].slug);
	}
	const timeline = posts.map(({ slug }) => `/posts/${slug}/`);
	const home = links(page("/"), "post-card-title");
	assert.ok(home.length > 0);
	assert.deepEqual(home, timeline.slice(0, home.length));
	const rss = read("rss.xml");
	const built = rss.match(/<lastBuildDate>([^<]+)<\/lastBuildDate>/)?.[1];
	assert.equal(new Date(built).toUTCString(), built);
	assert.deepEqual(
		paths(rss, /<item>\s*<title>[^<]*<\/title>\s*<link>([^<]+)<\/link>/g),
		timeline,
	);
	assert.deepEqual(
		paths(read("atom.xml"), /<entry>\s*<id>([^<]+)<\/id>/g),
		timeline,
	);
	const recent = read("llms.txt").split("## Recent Posts")[1];
	const list = paths(recent, /^- \[.*?\]\((https?:\/\/[^)]+)\)/gm);
	assert.ok(list.length > 0);
	assert.deepEqual(list, timeline.slice(0, list.length));
});

test("研究方向的文章合集与总览一致，每篇只归入一个方向", () => {
	const overview = page("/research/");
	const topics = [
		...new Set(
			Array.from(
				overview.matchAll(/href="(\/research\/[\w-]+\/)"/g),
				([, url]) => url,
			),
		),
	];
	assert.ok(topics.length > 0);
	const entries = links(overview, "entry");
	assert.ok(entries.length > 0);
	const grouped = topics.flatMap((topic) => links(page(topic), "entry"));
	assert.deepEqual(grouped.sort(), entries.sort());
	assert.equal(new Set(grouped).size, grouped.length);
	for (const url of grouped) {
		assert.doesNotMatch(page(url), /<meta\b[^>]*\bnoindex\b/i, url);
	}
});

test("侧栏和图表中的元素 ID 在同一篇文档中不重复", () => {
	for (const file of globSync("dist/**/*.html", { ignore: "dist/admin/**" })) {
		const html = readFileSync(file, "utf8");
		const seen = new Set();
		visit(fromHtml(html), "element", ({ properties }) => {
			const id = properties.id;
			if (!id) return;
			assert.ok(!seen.has(id), `${file} repeats id="${id}"`);
			seen.add(id);
		});
	}
});

test("统计图表脚本只随统计页加载，首页保留访问上报脚本", () => {
	const home = page("/");
	assert.match(home, /src="\/assets\/js\/site-stats\.js"/);
	assert.doesNotMatch(home, /src="\/assets\/js\/stats-page\.js"/);
	assert.match(page("/stats/"), /src="\/assets\/js\/stats-page\.js"/);
});

test("公开段落索引排除受限文章，引用和锚点均可在对应原文中核对", async () => {
	const { documents } = JSON.parse(read("api/passages.json"));
	const allowed = JSON.parse(read("api/post-index.json")).filter(
		(p) => !p.locked,
	);
	const limits = JSON.parse(read("api/protected-posts.json")).posts;
	assert.deepEqual(
		documents.map((d) => d.slug).sort(),
		allowed.map((p) => p.slug).sort(),
	);
	for (const d of documents) {
		assert.equal(Object.hasOwn(limits, d.slug), false);
		const html = page(`/posts/${d.slug}/`);
		for (const b of d.blocks) {
			assert.ok(html.includes(`id="${b.id}"`), `${d.slug}#${b.id}`);
			if (b.evidence) assert.ok(b.text.includes(b.evidence.quote));
		}
	}
	const { tsImport } = await import("tsx/esm/api");
	const { StudyIndex } = await tsImport(
		"../src/lib/retrieval.ts",
		import.meta.url,
	);
	const idx = new StudyIndex(documents);
	const { lines } = idx.answer(
		"Yuki 对 CTM 持续认知有什么看法？做过哪些相关实验？",
	);
	const tags = new Set(lines.map((l) => l.kind));
	if (documents.some((d) => d.slug === "ctm-after-the-conversation")) {
		assert.ok(tags.has("proposal"));
		assert.ok(tags.has("limit"));
	}
	if (documents.some((d) => d.slug === "ctm-training-order"))
		assert.ok(tags.has("observation"));
	for (const l of lines) {
		assert.ok(
			l.document.blocks.some(
				(b) => b.id === l.passage.id && b.text.includes(l.quote),
			),
		);
		assert.equal(l.document.topic, "ctm");
	}
});

test("解压后的 Pagefind 片段只收录公开页面，与段落索引共用文章范围", () => {
	const { documents } = JSON.parse(read("api/passages.json"));
	const allowed = new Set(documents.map((d) => d.slug));
	const fragments = globSync("dist/pagefind/fragment/*.pf_fragment");
	const urls = [];
	for (const file of fragments) {
		const text = gunzipSync(readFileSync(file))
			.toString("utf8")
			.replace(/^pagefind_dcd/, "");
		const { url } = JSON.parse(text);
		const path = decodeURIComponent(
			new URL(url, "https://example.test").pathname,
		);
		if (!path.startsWith("/posts/")) continue;
		const slug = path.slice(7).replace(/\/$/, "");
		assert.ok(allowed.has(slug), `Pagefind indexed a non-public post: ${path}`);
		urls.push(slug);
	}
	assert.ok(urls.length);
	for (const d of documents)
		if (d.blocks.length) assert.ok(urls.includes(d.slug), d.slug);
});
test("受限和加密文章没有导出入口、独立 Markdown 或嵌套索引标记", () => {
	const guarded = Object.keys(
		JSON.parse(read("api/protected-posts.json")).posts,
	);
	const locked = JSON.parse(read("api/post-index.json"))
		.filter((p) => p.locked)
		.map((p) => p.slug);
	const exports = new Set(globSync("dist/exports/**/*.md"));
	for (const slug of [...guarded, ...locked]) {
		assert.ok(!exports.has(`dist/exports/${slug}.md`));
		const html = page(`/posts/${slug}/`);
		assert.doesNotMatch(html, /<[^>]*\bdata-pagefind-body\b/);
		assert.doesNotMatch(html, /class="article-tools\b/);
	}
});

test("媒体库保留删除拦截，引用列表只标示公开文章的名称", () => {
	const { documents } = JSON.parse(read("api/passages.json"));
	const publicIds = new Set(documents.map((p) => p.slug));
	const { refs } = JSON.parse(read("api/media-index.json"));
	for (const slug of Object.values(refs).flat())
		assert.ok(slug === "[受限文章]" || publicIds.has(slug));
});

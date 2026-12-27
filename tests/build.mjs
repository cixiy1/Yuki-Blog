// Run after pnpm build. These checks read dist only, without a server or credentials.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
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

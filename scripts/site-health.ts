import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { type DefaultTreeAdapterMap, parse } from "parse5";
import { parse as yaml } from "yaml";
import {
	decodePath,
	localSlug,
	type PostRef,
	parseSource,
	postPath,
	resolver,
	type SourcePost,
} from "../src/lib/post-source";
import { publicContent } from "../src/lib/public-content";
import { type CheckResult, checkExternal } from "./check-external";

export type Finding = {
	file: string;
	line: number;
	column: number;
	kind: PostRef["kind"] | "orphan";
	target: string;
	status: CheckResult["status"] | "orphan";
	detail: string;
};
export type HealthReport = {
	checked: number;
	articles: number;
	external: number;
	attempted: boolean;
	verified: number;
	skipped: number;
	findings: Finding[];
};
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
function inspectSource(path: string) {
	const raw = readFileSync(path, "utf8");
	const head = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(
		raw,
	);
	const data = yaml(head?.[1] || "{}") ?? {};
	if (!publicContent(data)) return null;
	// Keep the original source coordinates, even where frontmatter spans many lines.
	const field = (key: string) =>
		(head?.[0] ?? "").split("\n").findIndex((s) => s.startsWith(`${key}:`)) +
			1 || 1;
	const offset = head?.[0].split("\n").length ?? 1;
	const { refs } = parseSource(raw.slice(head?.[0].length ?? 0));
	for (const ref of refs) ref.line += offset - 1;
	if (typeof data.image === "string" && data.image)
		refs.push({
			href: data.image,
			kind: "image",
			line: field("image"),
			column: 1,
		});
	const links = [
		/^(?:https?:\/\/|\/|\.\.?\/)/i.test(data.sourceLink ?? "")
			? data.sourceLink
			: "",
		...(Array.isArray(data.link)
			? data.link.map((item: { value: string }) => item.value)
			: []),
	];
	for (const href of links)
		if (typeof href === "string" && href) {
			const line = raw.split("\n").findIndex((l) => l.includes(href)) + 1;
			refs.push({ kind: "link", href, line: line || 1, column: 1 });
		}
	return { refs, line: field("title") };
}
function htmlRefs(file: string) {
	const ids = new Set<string>();
	const refs: PostRef[] = [];
	function walk(node: DefaultTreeAdapterMap["node"]) {
		if ("tagName" in node) {
			const id = node.attrs.find(
				(a) => a.name === "id" || (a.name === "name" && node.tagName === "a"),
			);
			if (id) ids.add(id.value);
			const kind =
				node.tagName === "img" ? "image" : node.tagName === "a" ? "link" : null;
			if (kind) {
				const attr = kind === "link" ? "href" : "src";
				const href = node.attrs.find((a) => a.name === attr)?.value;
				const loc = node.sourceCodeLocation?.attrs?.[attr];
				if (href && loc && href.startsWith("/") && !href.startsWith("//"))
					refs.push({ kind, href, line: loc.startLine, column: loc.startCol });
			}
			if (["template", "script", "noscript", "style"].includes(node.tagName))
				return;
		}
		if ("childNodes" in node) for (const child of node.childNodes) walk(child);
	}
	walk(parse(readFileSync(file, "utf8"), { sourceCodeLocationInfo: true }));
	return { refs, ids };
}
function safePath(base: string, path: string) {
	const candidate = resolve(base, `.${path}`);
	if (!candidate.startsWith(resolve(base) + sep) && candidate !== resolve(base))
		return "";
	return isFile(candidate) ? candidate : join(candidate, "index.html");
}
function displayTarget(raw: string): string {
	try {
		const url = new URL(raw);
		return url.origin + url.pathname + url.hash;
	} catch {
		return raw.split("?")[0].slice(0, 512);
	}
}
type Options = {
	root: string;
	site: string;
	cwd?: string;
	external?: boolean;
	probe?: (url: URL) => Promise<CheckResult>;
};
export async function inspectSite({
	root,
	site,
	cwd = process.cwd(),
	external = false,
	probe = checkExternal,
}: Options): Promise<HealthReport> {
	const index = JSON.parse(
		readFileSync(join(root, "api/post-index.json"), "utf8"),
	) as (SourcePost & { locked?: boolean; visibility?: string })[];
	const posts = index.filter((p) => !p.locked && publicContent(p));
	const allowed = new Set(posts.map((p) => p.slug));
	const resolveRef = resolver(posts, site);
	const host = new URL(site).hostname;
	const inbound = new Set<string>();
	const sourceLines = new Map<string, number>();
	const findings: Finding[] = [];
	const externalSites = new Map<string, Finding[]>();
	const seen = new Set<string>();
	const urls = new Map<string, ReturnType<typeof htmlRefs>>();
	const disabled = new Set<string>();
	for (const item of readdirSync(root, { recursive: true, encoding: "utf8" })) {
		if (!item.endsWith("index.html")) continue;
		const file = join(root, item);
		if (
			statSync(file).size < 2500 &&
			/http-equiv="refresh"[^>]+url=\/404\//.test(readFileSync(file, "utf8"))
		)
			disabled.add(resolve(file));
	}
	const getHtml = (file: string) => {
		let document = urls.get(file);
		if (!document) {
			document = htmlRefs(file);
			urls.set(file, document);
		}
		return document;
	};
	let checked = 0;
	const inspect = (
		file: string,
		slug: string,
		ref: PostRef,
		rendered = false,
		base = "",
	) => {
		const { kind, line, column } = ref;
		const target = displayTarget(ref.href);
		if (
			!target ||
			/^(?:mailto:|tel:|data:|blob:|javascript:|#?$)/i.test(ref.href)
		)
			return;
		const issue = (detail: string, status: Finding["status"] = "broken") =>
			findings.push({ file, kind, line, column, target, detail, status });
		checked++;
		let url: URL | null;
		try {
			url =
				base && kind !== "wiki"
					? new URL(ref.href, new URL(base, site))
					: resolveRef(slug, ref);
		} catch {
			url = null;
		}
		if (!url) return void issue("无法解析链接");
		if (!["http:", "https:"].includes(url.protocol)) return;
		if (url.hostname !== host) {
			url.hash = "";
			const list = externalSites.get(url.href) ?? [];
			list.push({
				file,
				kind,
				line,
				column,
				target,
				status: "skipped",
				detail: "未执行外链检查",
			});
			externalSites.set(url.href, list);
			return;
		}
		const dest = decodePath(url.pathname);
		const to = localSlug(url, site);
		if (to && to !== slug && !rendered && allowed.has(to)) inbound.add(to);
		const key = `${slug}|${kind}|${url.pathname}${url.hash}`;
		if (rendered && seen.has(key)) return;
		seen.add(key);
		if (
			/^\/api\/media\/\d+\/?$/.test(dest) ||
			/^\/api\/(auth|me|orgs|stats|comments|admin|uploads|site-config)\b/.test(
				dest,
			)
		)
			return;
		const disk = safePath(root, dest);
		if (!disk || !isFile(disk) || disabled.has(disk)) {
			if (!rendered && kind === "image" && !/^(?:\/|[a-z]+:)/i.test(ref.href)) {
				const filePath = resolve(
					cwd,
					dirname(file),
					decodePath(ref.href.split(/[?#]/)[0]),
				);
				if (filePath.startsWith(resolve(cwd, "src") + sep) && isFile(filePath))
					return;
			}
			return void issue(kind === "image" ? "缺少图片" : "站内目标不存在");
		}
		if (
			(!rendered || !!to) &&
			url.hash &&
			disk.endsWith(".html") &&
			!getHtml(disk).ids.has(decodePath(url.hash.slice(1)))
		)
			issue("目标页缺少锚点");
	};
	for (const post of posts) {
		const src = resolve(cwd, post.repoPath);
		if (!src.startsWith(resolve(cwd, "src/content/posts") + sep)) continue;
		if (!isFile(src)) {
			findings.push({
				kind: "link",
				target: postPath(post.slug),
				file: post.repoPath,
				line: 1,
				column: 1,
				status: "broken",
				detail: "构建索引与源文件不一致",
			});
			continue;
		}
		const source = inspectSource(src);
		if (!source) continue;
		sourceLines.set(post.slug, source.line);
		for (const ref of source.refs) inspect(post.repoPath, post.slug, ref);
	}
	for (const collection of ["projects", "spec", "dynamic"]) {
		const path = join(cwd, "src/content", collection);
		if (!existsSync(path)) continue;
		for (const file of readdirSync(path, {
			recursive: true,
			encoding: "utf8",
		})) {
			if (!/\.mdx?$/.test(file) || file.includes("_templates/")) continue;
			const full = join(path, file);
			const src = inspectSource(full);
			if (!src) continue;
			const base =
				collection === "spec"
					? `/${file.replace(/\.mdx?$/, "")}/`
					: `/${collection}/`;
			for (const ref of src.refs)
				inspect(relative(cwd, full), "", ref, false, base);
		}
	}
	for (const post of posts) {
		if (sourceLines.has(post.slug) && !inbound.has(post.slug))
			findings.push({
				file: post.repoPath,
				line: sourceLines.get(post.slug) ?? 1,
				column: 1,
				target: postPath(post.slug),
				kind: "orphan",
				status: "orphan",
				detail: "没有来自其他公开正文的链接",
			});
	}
	// Also check generated menus, cards and transformed images. A template link
	// is attributed to its generated file when there is no Markdown source line.
	const emitted = new Set<string>();
	for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
		if (
			disabled.has(resolve(root, file)) ||
			!file.endsWith("index.html") ||
			/^(?:admin|embeds|pio|_astro)\//.test(file)
		)
			continue;
		const slug = file.match(/^posts\/(.*)\/index\.html$/)?.[1] ?? "";
		if (slug && !allowed.has(decodePath(slug))) continue;
		for (const ref of getHtml(join(root, file)).refs) {
			if (emitted.has(ref.href)) continue;
			emitted.add(ref.href);
			inspect(relative(cwd, join(root, file)), decodePath(slug), ref, true);
		}
	}
	let verified = 0;
	let skipped = 0;
	const pending = [...externalSites.entries()];
	await Promise.all(
		Array.from({ length: 5 }, async () => {
			for (let next = pending.shift(); next; next = pending.shift()) {
				const [href, items] = next;
				const result = external ? await probe(new URL(href)) : undefined;
				if (result?.status === "ok") verified++;
				if (!result || result.status === "skipped") skipped++;
				if (result?.status !== "ok")
					for (const item of items) findings.push({ ...item, ...result });
			}
		}),
	);
	findings.sort(
		(a, b) =>
			a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
	);
	return {
		checked,
		articles: sourceLines.size,
		external: externalSites.size,
		verified,
		skipped,
		attempted: external,
		findings,
	};
}

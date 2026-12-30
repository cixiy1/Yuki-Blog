import { isMap, parseDocument } from "yaml";

export function collectionFile(kind: string, name: string): string | null {
	if (
		!["projects", "dynamic"].includes(kind) ||
		name.length > 170 ||
		!/^(?:[a-zA-Z0-9][\w-]*\/)*[a-zA-Z0-9][\w-]*\.mdx?$/.test(name) ||
		(kind === "dynamic" && !name.endsWith(".md"))
	)
		return null;
	return `src/content/${kind}/${name}`;
}

function split(content: string) {
	const parts = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content);
	if (!parts) throw new Error("没有找到 Markdown 文件头");
	const doc = parseDocument(parts[1], { strict: true });
	if (doc.errors.length || !isMap(doc.contents))
		throw new Error("文件头格式不正确");
	const data: Record<string, unknown> = doc.toJS({ maxAliasCount: 0 });
	return {
		doc,
		data,
		body: content.slice(parts[0].length).replace(/^\r?\n/, ""),
	};
}

export function readCollection(content: string): {
	data: Record<string, unknown>;
	body: string;
} {
	const { data, body } = split(content);
	return { data, body };
}

function text(value: unknown, max = 200, required = false): string {
	if (
		typeof value !== "string" ||
		value.length > max ||
		(required && !value.trim()) ||
		/\p{Cc}/u.test(value)
	)
		throw new Error(`请检查必填字段和长度（最多 ${max} 字）`);
	return value.trim();
}

function flag(value: unknown) {
	if (typeof value !== "boolean") throw new Error("开关值无效");
	return value;
}

function link(value: unknown, image = false) {
	const url = text(value, 1500, !image);
	if (/[\s\\]/.test(url)) throw new Error("链接不能含空格或反斜线");
	if (
		/^\/(?!\/)/.test(url) ||
		(image && (!url || /^(?:\.\/|\.\.\/)/.test(url)))
	)
		return url;
	if (!/^https?:\/\//i.test(url) || !URL.canParse(url))
		throw new Error("请填写站内路径或 HTTP(S) 链接");
	return url;
}

// 只替换表单管理的字段，保留仓库里的备注、署名、未知字段与 MDX 正文。
export function serializeCollection(
	kind: string,
	original: string | null,
	raw: unknown,
	body: unknown,
): string {
	if (
		!raw ||
		typeof raw !== "object" ||
		Array.isArray(raw) ||
		typeof body !== "string" ||
		!body.trim() ||
		new TextEncoder().encode(body).length > 500000
	)
		throw new Error("请填写正文，最大 500 KB");
	const values = raw as Record<string, unknown>;
	const published = text(values.published, 19).replace("T", " ");
	const day = published.slice(0, 10);
	if (
		!/^\d{4}-\d{2}-\d{2}(?: (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(
			published,
		) ||
		!Number.isFinite(Date.parse(day)) ||
		new Date(day).toISOString().slice(0, 10) !== day
	)
		throw new Error("日期或时间无效");
	const { doc, data } = split(original ?? "---\n{}\n---\n");
	if (!original && isMap(doc.contents)) doc.contents.flow = false;
	const set = (key: string, value: unknown, empty?: unknown) => {
		if (value === undefined) {
			doc.delete(key);
			return;
		}
		if (JSON.stringify(data[key] ?? empty) !== JSON.stringify(value))
			doc.set(key, value);
	};
	set("published", published.length === 16 ? `${published}:00` : published);
	if (kind === "dynamic") {
		set("pinned", flag(values.pinned ?? false), false);
		set("location", text(values.location ?? "", 100), "");
	} else if (kind === "projects") {
		set("title", text(values.title, 150, true));
		set("draft", flag(values.draft ?? false), false);
		if (
			values.order != null &&
			(typeof values.order !== "number" || !Number.isFinite(values.order))
		)
			throw new Error("排序应为数字");
		set("order", values.order ?? undefined);
		set("description", text(values.description ?? "", 1500), "");
		set("image", link(values.image ?? "", true), "");
		set("status", text(values.status ?? "", 80), "");
		set("lang", text(values.lang ?? "", 30), "");
		const tags = values.tags ?? [];
		const links = values.link ?? [];
		if (
			!Array.isArray(tags) ||
			tags.length > 40 ||
			!Array.isArray(links) ||
			links.length > 30
		)
			throw new Error("最多 40 个标签、30 个链接");
		set(
			"tags",
			tags.map((tag) => text(tag, 60, true)),
			[],
		);
		set(
			"link",
			links.map((row) => ({
				label: text(row?.label, 80, true),
				icon: text(row?.icon ?? "", 120),
				value: link(row?.value),
			})),
			[],
		);
	} else throw new Error("未知内容类型");
	// Astro 需要未加引号的 YAML timestamp。
	return `---\n${doc.toString({ lineWidth: 0 })}---\n\n${body.replace(/\r\n/g, "\n").trimEnd()}\n`;
}

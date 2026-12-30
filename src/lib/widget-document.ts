/** 组件模型在 Worker、主站构建和管理端预览之间共享。 */
export interface Widget {
	name: string;
	html: string;
	css: string;
	js: string;
	data: string;
	height: number;
	imports: string[];
}

export function widgetPath(uid: number, name: string): string {
	if (
		!Number.isSafeInteger(uid) ||
		uid <= 0 ||
		!/^(?:[A-Za-z][\w-]*\/){0,3}[A-Z][A-Za-z0-9_]{0,49}$/.test(name) ||
		name.length > 130
	)
		throw new Error("组件名请使用大写字母开头的英文名称，可带子目录");
	return `src/components/user/${uid}/${name}.astro`;
}

/** 只接受相对路径或本人目录的绝对别名。解析路径后仍必须落在自己的命名空间。 */
export function widgetImport(uid: number, from: string, spec: string): string {
	const root = `@/components/user/${uid}/`;
	const alias = spec.startsWith(root);
	if (!alias && !/^\.\.?\//.test(spec)) throw new Error("只能引用自己的组件");
	if (!spec.endsWith(".astro")) throw new Error("只能引用 .astro 组件");
	const path = alias ? [] : from.split("/").slice(0, -1);
	for (const part of (alias ? spec.slice(root.length) : spec)
		.slice(0, -6)
		.split("/")) {
		if (part === ".") continue;
		if (part === "..") {
			if (!path.length) throw new Error("引用超出当前账号目录");
			path.pop();
		} else path.push(part);
	}
	const name = path.join("/");
	widgetPath(uid, name);
	if (name === from) throw new Error("组件不能引用自身");
	return name;
}

export function checkWidget(uid: number, source: unknown): Widget {
	const w = source as Widget;
	if (
		!w ||
		typeof w.name !== "string" ||
		![w.html, w.css, w.js, w.data].every((s) => typeof s === "string") ||
		!Array.isArray(w.imports) ||
		w.imports.length > 8 ||
		!w.imports.every((s) => typeof s === "string" && s.length <= 180)
	)
		throw new Error("请填写完整的组件内容，最多引用 8 个组件");
	widgetPath(uid, w.name);
	if (!Number.isInteger(w.height) || w.height < 100 || w.height > 2000)
		throw new Error("组件高度范围为 100–2000 像素");
	if (
		!w.html.trim() ||
		new TextEncoder().encode(JSON.stringify(w)).length > 100000
	)
		throw new Error("请填写 HTML，组件总大小不超过 100 KB");
	try {
		JSON.parse(w.data);
	} catch {
		throw new Error("数据必须是有效的 JSON");
	}
	const imports = [
		...new Set(w.imports.map((i) => widgetImport(uid, w.name, i))),
	];
	return {
		name: w.name,
		html: w.html,
		css: w.css,
		js: w.js,
		data: w.data,
		height: w.height,
		imports: imports.map((name) => `@/components/user/${uid}/${name}.astro`),
	};
}

// 只在不具有 same-origin 能力的 iframe 内运行，阻止连接、表单、第三方资源和嵌套对象。
export function widgetDocument(
	w: Widget,
	theme?: { color: string; bg: string; ink: string },
): string {
	const data = JSON.stringify(JSON.parse(w.data)).replaceAll("<", "\\u003c");
	const css = w.css.replace(/<\/style/gi, "<\\/style");
	const js = w.js.replace(/<\/script/gi, "<\\/script");
	return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>:root{color-scheme:light dark;--primary:${theme?.color ?? "#518574"};--card-bg:${theme?.bg ?? "Canvas"};--text:${theme?.ink ?? "CanvasText"}}
body{background:var(--card-bg);color:var(--text);font:16px/1.7 system-ui,sans-serif;margin:1rem;overflow-wrap:anywhere}
button,input{font:inherit}img,svg,canvas{max-width:100%}pre{overflow:auto}a{color:var(--primary)}${css}</style>
</head><body>${w.html}<script>window.data=${data};\n${js}\n</script></body></html>`;
}

function encode(text: string): string {
	let binary = "";
	for (const n of new TextEncoder().encode(text))
		binary += String.fromCharCode(n);
	return btoa(binary);
}

export function decodeWidget(encoded: string): Widget {
	return JSON.parse(
		new TextDecoder().decode(
			Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0)),
		),
	);
}

export function widgetSource(uid: number, raw: Widget): string {
	const widget = checkWidget(uid, raw);
	const model = encode(JSON.stringify(widget));
	// 组件内容永不拼入可执行的 Astro 前置脚本。只有已规范化的组件路径可生成 import。
	const imports = widget.imports
		.map((path, i) => ({ path, i }))
		.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }))
		.map(({ path, i }) => `import Part${i} from "${path}";\n`)
		.join("");
	const children = widget.imports.map((_, i) => `<Part${i} />`).join("\n");
	return `---
// yuki-widget:${model}
${imports}import { decodeWidget, widgetDocument } from "@/lib/widget-document";

const model = decodeWidget(
	"${model}",
);
---
<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title={model.name} srcdoc={widgetDocument(model)} width="100%" height={model.height} style="border:0"></iframe>
${children}
`;
}

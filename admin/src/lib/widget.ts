import { checkWidget, widgetDocument, type Widget } from "../../../src/lib/widget-document";
import { api } from "./api";

export type { Widget };
export interface WidgetRow {
	id: number;
	uid: number;
	name: string;
	state: string;
	revision: number;
	note: string;
	sha: string | null;
	source: Widget;
	published_source: Widget | null;
}
export const widgetApi = "/api/me/components";
export function listWidgets() {
	return api.get<{ items: WidgetRow[] }>(widgetApi);
}
export function sampleWidget(): Widget {
	return {
		name: "StatCard",
		height: 190,
		imports: [],
		html: '<article><strong id="stat"></strong><div id="label"></div></article>',
		css: "article { padding: 1rem; border: 1px solid var(--primary); border-radius: 16px; }\nstrong { font-size: 2.25rem; color: var(--primary); }",
		js: 'document.querySelector("#stat").textContent = data.value;\ndocument.querySelector("#label").textContent = data.label;',
		data: '{\n  "label": "样本量",\n  "value": 128\n}',
	};
}
export function themedFrame(w: Widget) {
	const styles = getComputedStyle(document.documentElement);
	const color = (key: string) => styles.getPropertyValue(key).trim();
	return widgetDocument(w, {
		color: color("--primary"),
		bg: color("--card-bg"),
		ink: color("--fg-90"),
	});
}
export function fence(kind: string, content: string) {
	const code = String.fromCharCode(96).repeat(3);
	return `${code}${kind}\n${content}\n${code}`;
}
export function pageExample() {
	return fence("yuki-page", JSON.stringify(sampleWidget(), null, 2));
}
export async function previewContent(body: string, widgets: WidgetRow[]) {
	const { marked } = await import("marked");
	const frames: Widget[] = [];
	const text = body.replace(
		/^\x60{3}yuki-(page|widget)\s*\n([\s\S]*?)^\x60{3}\s*$/gm,
		(_, kind: string, content: string) => {
			const raw =
				kind === "page"
					? { ...JSON.parse(content), name: "Page", imports: [] }
					: widgets.find((item) => item.uid + "/" + item.name === content.trim())?.published_source;
			if (!raw) return "\n> 此组件需在发布构建后查看。\n";
			const model = checkWidget(kind === "page" ? 1 : Number(content.split("/")[0]), raw);
			frames.push(model);
			return `\n<div data-embed="${frames.length - 1}"></div>\n`;
		},
	);
	const html = await marked.parse(text);
	// 仅拼接给隔离的 srcdoc，不向管理端 DOM 插入文章内容。
	const result = html.replace(/<div data-embed="(\d+)"><\/div>/g, (_, id) => {
		const model = frames[Number(id)];
		if (!model) return "";
		const srcdoc = themedFrame(model)
			.replaceAll("&", "&amp;")
			.replaceAll('"', "&quot;")
			.replaceAll("<", "&lt;");
		return `<iframe sandbox="allow-scripts" width="100%" height="${model.height}" style="border:0" srcdoc="${srcdoc}"></iframe>`;
	});
	return themedFrame({ ...sampleWidget(), css: "", data: "{}", js: "", html: result }).replace(
		"default-src 'none';",
		"default-src 'none'; frame-src 'self';",
	);
}

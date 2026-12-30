import { readFileSync } from "node:fs";
import { visit } from "unist-util-visit";
import {
	checkWidget,
	widgetDocument,
	widgetImport,
	widgetPath,
} from "../lib/widget-document.ts";

/** Markdown 用 yuki-widget 围栏嵌入已审核组件。MDX 也可直接 import 生成的 .astro。 */
export function widgetNodes(reference) {
	const match = /^(\d+)\/(.+)$/.exec(reference.trim());
	if (!match) throw new Error("无效组件引用");
	const uid = Number(match[1]);
	let count = 0;
	function load(name, parents) {
		if (parents.includes(name) || ++count > 25 || parents.length >= 8)
			throw new Error("组件嵌套错误");
		const file = widgetPath(uid, name);
		const src = readFileSync(file, "utf8");
		const encoded = /^\/\/ yuki-widget:([A-Za-z0-9+/=]+)$/m.exec(src)?.[1];
		if (!encoded) throw new Error("找不到组件说明");
		const model = checkWidget(
			uid,
			JSON.parse(Buffer.from(encoded, "base64").toString("utf8")),
		);
		return [
			frame(model),
			...model.imports.flatMap((spec) =>
				load(widgetImport(uid, name, spec), [...parents, name]),
			),
		];
	}
	return load(match[2], []);
}
function frame(model) {
	return {
		type: "element",
		tagName: "iframe",
		properties: {
			sandbox: ["allow-scripts"],
			srcDoc: widgetDocument(model),
			referrerPolicy: "no-referrer",
			title: model.name,
			loading: "lazy",
			width: "100%",
			height: model.height,
			style: "border:0",
		},
		children: [],
	};
}
export function remarkWidgets() {
	return (tree) => {
		visit(tree, "code", (node) => {
			if (node.lang !== "yuki-widget" && node.lang !== "yuki-page") return;
			try {
				const children =
					node.lang === "yuki-widget"
						? widgetNodes(node.value)
						: [
								frame(
									checkWidget(1, {
										...JSON.parse(node.value),
										name: "Page",
										imports: [],
									}),
								),
							];
				node.type = "widget";
				node.data = {
					hName: "div",
					hProperties: { className: ["yuki-widget"] },
					hChildren: children,
				};
			} catch {
				// 保留源代码，单篇引用失效时不影响站点其它页面。
				console.warn(
					"[widget] 无法渲染组件，保留源码",
					node.position?.start?.line,
				);
			}
		});
	};
}

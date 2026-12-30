import type { APIContext, GetStaticPaths } from "astro";
import resize from "@/embeds/resize.js?raw";

// Only repository-authored fragments are included. Inline the group's static
// assets so a sandboxed frame never needs to fetch from an opaque origin.
export const getStaticPaths: GetStaticPaths = () => {
	const files = import.meta.glob<string>("/src/embeds/*/*.{html,css,js}", {
		eager: true,
		query: "?raw",
		import: "default",
	});
	return Object.keys(files)
		.filter((path) => path.endsWith(".html"))
		.map((path) => {
			const [, , , group, file] = path.split("/");
			const prefix = `/src/embeds/${group}/embed`;
			return {
				params: { group, name: file.slice(0, -5) },
				props: {
					body: files[path],
					style: files[`${prefix}.css`] ?? "",
					script: files[`${prefix}.js`] ?? "",
				},
			};
		});
};

export function GET({ props }: APIContext): Response {
	const { body, style, script } = props;
	return new Response(
		`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>文章内嵌内容</title>
<style>body{margin:0;display:flow-root}${style}</style>
</head>
<body>
${body}
<script>${resize}</script>
<script>${script}</script>
</body>
</html>`,
		{ headers: { "Content-Type": "text/html; charset=utf-8" } },
	);
}

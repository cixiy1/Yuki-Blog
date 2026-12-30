import type { APIContext } from "astro";
import { labs } from "@/config/labsConfig";

// This is a build-time allowlist. Never read an arbitrary path from a request.
export function getStaticPaths(): Array<{
	params: { slug: string };
	props: { source: string };
}> {
	const files = import.meta.glob<string>(
		[
			"/src/components/labs/*.svelte",
			"/src/lib/labs/*.ts",
			"/src/embeds/resize.js",
			"/src/embeds/*/embed.js",
			"/src/embeds/ctm-*/*.html",
			"/src/embeds/ctm-*/embed.css",
			"/scripts/campus-preview.mjs",
		],
		{ query: "?raw", import: "default", eager: true },
	);
	return labs.map((lab) => {
		const paths =
			lab.id === "ctm"
				? [
						lab.source[0],
						"src/embeds/resize.js",
						...Object.keys(files)
							.filter((p) => p.startsWith("/src/embeds/ctm-"))
							.sort()
							.map((p) => p.slice(1)),
					]
				: lab.source;
		for (const path of paths)
			if (!files[`/${path}`]?.trim())
				throw new Error(`missing demo source ${path}`);
		const source = paths
			.map((path) => `// ${path}\n\n${files[`/${path}`] ?? ""}`)
			.join("\n\n");
		return { params: { slug: lab.id }, props: { source } };
	});
}
export function GET({ props }: APIContext): Response {
	return new Response(String(props.source), {
		headers: { "Content-Type": "text/plain; charset=utf-8" },
	});
}

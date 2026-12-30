import type { SearchResult } from "@/global";
import { url } from "./url-utils";

type Pagefind = NonNullable<Window["pagefind"]>;

type Instance = Pagefind & { destroy: () => Promise<void> };
type Bundle = { createInstance(options: { excerptLength: number }): Instance };
let loading: Promise<Bundle> | undefined;
let loaded: { revision: string; index: Instance } | undefined;
let retries = 0;

function loadPagefind(): Promise<Bundle> {
	if (!loading) {
		const script = url("/pagefind/pagefind.js");
		const path = retries ? `${script}?retry=${retries}` : script;
		loading = import(/* @vite-ignore */ path).catch((error) => {
			retries++;
			loading = undefined;
			throw error;
		});
	}
	return loading;
}

// Swup keeps the navbar alive across visits. The small entry manifest changes
// with the indexed content, including when a previously public post is removed.
async function currentIndex(): Promise<Instance> {
	const [bundle, response] = await Promise.all([
		loadPagefind(),
		fetch(url("/pagefind/pagefind-entry.json"), { cache: "no-store" }),
	]);
	if (!response.ok) throw new Error("search_index_unavailable");
	const manifest = await response.json();
	if (!manifest?.languages || !Object.keys(manifest.languages).length)
		throw new Error("invalid_search_index");
	const revision = JSON.stringify(manifest.languages);
	if (loaded?.revision === revision) return loaded.index;
	const previous = loaded;
	const index = bundle.createInstance({ excerptLength: 20 });
	loaded = { revision, index };
	window.pagefind = index;
	if (previous) void previous.index.destroy().catch(() => {});
	return index;
}

export function prepareSearch(): void {
	// 在输入前预热。若网络失败，实际查询会重试并给读者提示。
	if (import.meta.env.PROD) void loadPagefind().catch(() => {});
}

export async function findPosts(
	term: string,
	limit?: number,
): Promise<{ results: SearchResult[]; total: number }> {
	if (import.meta.env.DEV) {
		// Pagefind 在构建结束时生成，开发模式保留布局预览。
		return {
			total: 1,
			results: [
				{
					url: url("/"),
					meta: { title: "Pagefind · Development preview" },
					excerpt:
						"Test the full search index with pnpm build and pnpm preview.",
				},
			],
		};
	}
	const engine = await currentIndex();
	const { results } = await engine.search(term);
	// 导航栏只显示前五条，剩余摘要等进入完整搜索页再取。
	return {
		results: await Promise.all(
			results.slice(0, limit).map((item) => item.data()),
		),
		total: results.length,
	};
}

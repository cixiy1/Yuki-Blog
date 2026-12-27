import type { SearchResult } from "@/global";
import { url } from "./url-utils";

type Pagefind = NonNullable<Window["pagefind"]>;

let loading: Promise<Pagefind> | undefined;
let retries = 0;

// 导航栏和搜索页复用同一次加载。失败后换一个模块 URL，防止浏览器复用失败的导入。
async function loadPagefind(): Promise<Pagefind> {
	if (window.pagefind) return window.pagefind;
	if (!loading) {
		const script = url("/pagefind/pagefind.js");
		const path = retries ? `${script}?retry=${retries}` : script;
		loading = import(/* @vite-ignore */ path)
			.then(async (module) => {
				await module.options({ excerptLength: 20 });
				window.pagefind = module;
				return module;
			})
			.catch((error) => {
				retries++;
				loading = undefined;
				throw error;
			});
	}
	return loading;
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
	const engine = await loadPagefind();
	const { results } = await engine.search(term);
	// 导航栏只显示前五条，剩余摘要等进入完整搜索页再取。
	return {
		results: await Promise.all(
			results.slice(0, limit).map((item) => item.data()),
		),
		total: results.length,
	};
}

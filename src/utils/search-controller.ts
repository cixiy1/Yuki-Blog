import type { SearchResult } from "@/global";

type Matches = { results: SearchResult[]; total: number };
export type SearchState = Matches & {
	status: "idle" | "loading" | "ready" | "error";
};

export const emptySearch: SearchState = {
	status: "idle",
	results: [],
	total: 0,
};

/** 每个搜索框有独立的请求序号。输入、清空或关闭面板都立即作废旧请求。 */
export function createSearchController(
	find: (term: string) => Promise<Matches>,
	update: (state: SearchState) => void,
): {
	submit: (value: string, delay?: number) => void;
	cancel: () => void;
} {
	let timer: ReturnType<typeof setTimeout>;
	let generation = 0;

	function cancel() {
		clearTimeout(timer);
		generation++;
	}

	function submit(value: string, delay = 300) {
		cancel();
		const term = value.trim();
		if (!term) {
			update(emptySearch);
			return;
		}
		const id = generation;
		update({ ...emptySearch, status: "loading" });
		timer = setTimeout(async () => {
			try {
				const matches = await find(term);
				if (id === generation) update({ ...matches, status: "ready" });
			} catch (error) {
				if (id !== generation) return;
				console.error("Pagefind search failed", error);
				update({ ...emptySearch, status: "error" });
			}
		}, delay);
	}

	return { submit, cancel };
}

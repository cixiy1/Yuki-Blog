/** 一次请求覆盖一组卡片。保留图标及数字宽度，成功后再显示实际数量。 */
export function updateCommentCounts(): void {
	const links = document.querySelectorAll<HTMLAnchorElement>(
		"a[data-comment-count]:not([data-count-loading])",
	);
	const groups = new Map<string, HTMLAnchorElement[]>();
	for (const link of links) {
		const slug = link.dataset.commentCount;
		if (!slug) continue;
		link.dataset.countLoading = "true";
		groups.set(slug, [...(groups.get(slug) ?? []), link]);
	}
	const keys = [...groups.keys()];
	for (let i = 0; i < keys.length; i += 30) {
		const batch = keys.slice(i, i + 30);
		const args = new URLSearchParams({ targets: batch.join(",") });
		void fetch(`/api/comments/count?${args}`)
			.then(async (response) => {
				if (!response.ok) throw new Error("评论数读取失败");
				const body = (await response.json()) as {
					counts: Record<string, number>;
					enabled?: boolean;
				};
				for (const key of batch) {
					const count = Number.isSafeInteger(body.counts[key])
						? body.counts[key]
						: 0;
					for (const link of groups.get(key) ?? []) {
						const value = link.querySelector("span");
						if (!value || body.enabled === false) continue;
						value.textContent = count > 999 ? "999+" : String(count);
						link.setAttribute("aria-label", `${count} 条评论`);
						link.style.visibility = "visible";
					}
				}
			})
			.catch(() => {
				for (const key of batch)
					for (const link of groups.get(key) ?? [])
						delete link.dataset.countLoading;
			});
	}
}

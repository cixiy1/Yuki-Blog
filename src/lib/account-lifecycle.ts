/** Clear data from account-bound islands on logout, across tabs and before bfcache. */
export function accountLifecycle(
	refresh: () => void,
	clear: () => void,
): () => void {
	const storage = (e: StorageEvent) => {
		if (e.key === "yb.reader.reset" || e.key === null) clear();
	};
	const shown = (e: PageTransitionEvent) => {
		if (e.persisted) refresh();
	};
	const resume = () => {
		if (!document.hidden) refresh();
	};
	window.addEventListener("yb:signout", clear);
	window.addEventListener("storage", storage);
	window.addEventListener("pagehide", clear);
	window.addEventListener("pageshow", shown);
	window.addEventListener("online", refresh);
	document.addEventListener("visibilitychange", resume);
	refresh();
	return () => {
		window.removeEventListener("yb:signout", clear);
		window.removeEventListener("storage", storage);
		window.removeEventListener("pagehide", clear);
		window.removeEventListener("pageshow", shown);
		window.removeEventListener("online", refresh);
		document.removeEventListener("visibilitychange", resume);
		clear();
	};
}

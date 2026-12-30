export function referrerGroup(raw: string, origin: string): string {
	if (!raw) return "direct";
	try {
		const u = new URL(raw);
		if (u.origin === origin) return "internal";
		return /(^|\.)(google|bing|baidu|sogou|duckduckgo|yahoo|yandex|so)\.(?:[a-z]{2,6})(?:\.[a-z]{2})?$/i.test(
			u.hostname,
		)
			? "search"
			: "referral";
	} catch {
		return "direct";
	}
}

// Only the coarse label leaves the browser. The event id dies with this view.
let previous = false;
export function observePublicRead(slug: string): () => void {
	const element = document.querySelector<HTMLElement>(
		"#post-container .markdown-content",
	);
	if (
		!element ||
		navigator.doNotTrack === "1" ||
		(navigator as Navigator & { globalPrivacyControl?: boolean })
			.globalPrivacyControl ||
		!window.crypto?.randomUUID
	)
		return () => {};
	const token = crypto.randomUUID();
	const source = previous
		? "internal"
		: referrerGroup(document.referrer, location.origin);
	previous = true;
	let stopped = false;
	let credited = false;
	let sent = false;
	let entered = 0;
	let elapsed = 0;
	let timer = 0;
	const send = (type: "start" | "finish") =>
		fetch("/api/insights/event", {
			method: "POST",
			credentials: "omit",
			referrerPolicy: "no-referrer",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ type, slug, source, token }),
			keepalive: true,
		})
			.then((r) => r.ok)
			.catch(() => false);
	let ready: Promise<boolean>;
	const maybeFinish = () => {
		if (stopped || sent || document.hidden || !entered) return;
		const duration = performance.now() - entered + elapsed;
		if (duration < 10500) {
			window.clearTimeout(timer);
			timer = window.setTimeout(maybeFinish, 10510 - duration);
		} else if (credited) {
			sent = true;
			void ready.then((ok) => ok && send("finish"));
		}
	};
	const visibility = () => {
		if (document.hidden) {
			if (entered) elapsed += performance.now() - entered;
			entered = 0;
			window.clearTimeout(timer);
		} else if (!entered) {
			if (!elapsed) ready = send("start");
			entered = performance.now();
			maybeFinish();
		}
	};
	const observer = new IntersectionObserver((entries) => {
		for (const entry of entries)
			if (entry.isIntersecting && !document.hidden) {
				credited = true;
				maybeFinish();
			}
	});
	// A sentinel measures the end of the prose without counting comments or the footer.
	const mark = document.createElement("div");
	mark.setAttribute("aria-hidden", "true");
	mark.style.height = "1px";
	element.after(mark);
	observer.observe(mark);
	document.addEventListener("visibilitychange", visibility);
	visibility();
	return () => {
		stopped = true;
		window.clearTimeout(timer);
		document.removeEventListener("visibilitychange", visibility);
		observer.disconnect();
		mark.remove();
	};
}

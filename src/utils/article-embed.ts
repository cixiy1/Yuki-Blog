// The sandboxed documents have opaque origins. Only accept dimensions from
// the specific, locally hosted frames opted into this protocol by an author.
const selector = ".custom-md iframe[data-article-embed]";

window.addEventListener("message", ({ data, source }) => {
	if (data?.type !== "article-embed:height" || !Number.isFinite(data.height))
		return;
	for (const frame of document.querySelectorAll<HTMLIFrameElement>(selector)) {
		if (!source || source !== frame.contentWindow) continue;
		if (new URL(frame.src, location.href).origin !== location.origin) return;
		const px = Math.min(4096, Math.max(80, Math.ceil(data.height)));
		if (frame.height !== String(px)) frame.height = String(px);
		return;
	}
});

// The initial frame may have measured itself before the layout script ran.
for (const frame of document.querySelectorAll<HTMLIFrameElement>(selector)) {
	frame.contentWindow?.postMessage({ type: "article-embed:measure" }, "*");
}

// Runs after the fragment in the generated document. Only geometry crosses the frame boundary.
if (window.parent !== window) {
	const measure = () => {
		window.parent.postMessage(
			{
				type: "article-embed:height",
				height: document.body.getBoundingClientRect().height,
			},
			"*",
		);
	};
	new ResizeObserver(measure).observe(document.body);
	window.addEventListener("message", (event) => {
		if (
			event.source === window.parent &&
			event.data?.type === "article-embed:measure"
		)
			measure();
	});
}

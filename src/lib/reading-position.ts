import { type Preferences, type Progress, resumeOffset } from "./reader-model";
import type { ReadingSync } from "./reading-sync";

function geometry() {
	const element = document.querySelector<HTMLElement>(
		"#post-container .markdown-content",
	);
	if (!element) return null;
	const rect = element.getBoundingClientRect();
	const top = window.scrollY + rect.top;
	const end = window.scrollY + rect.bottom;
	const sections = Array.from(
		element.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"),
	).map((node) => ({
		id: node.id.slice(0, 300),
		heading: (node.textContent ?? "").replace(/#\s*$/, "").trim().slice(0, 180),
		top: window.scrollY + node.getBoundingClientRect().top,
	}));
	return { sections, top, end };
}
export function resume(progress: Progress): void {
	const layout = geometry();
	if (!layout) return;
	const { sections, top, end } = layout;
	window.scrollTo({
		top: resumeOffset(progress, sections, top, end, innerHeight),
		behavior: "instant",
	});
}
export function observeReading(sync: ReadingSync, slug: string): () => void {
	let timer = 0;
	let touched = false;
	let moved = false;
	let stopped = false;
	let last = 0;
	const intent = () => {
		touched = true;
	};
	const keyboard = (e: KeyboardEvent) => {
		if (
			[
				" ",
				"ArrowDown",
				"ArrowUp",
				"PageDown",
				"PageUp",
				"End",
				"Home",
			].includes(e.key)
		)
			intent();
	};
	const save = () => {
		timer = 0;
		if (!moved || !sync.uid || stopped) return;
		moved = false;
		const layout = geometry();
		if (!layout) return;
		const { top, end, sections } = layout;
		const y = window.scrollY;
		if (y + innerHeight < top) return;
		const section = sections.findLast((s) => s.top <= y + 96);
		const until = section
			? (sections[sections.indexOf(section) + 1]?.top ?? end)
			: end;
		const clamp = (v: number) =>
			Math.round(Math.max(0, Math.min(v, 1)) * 10000) / 10000;
		const progress = {
			ratio:
				end - top < innerHeight
					? 1
					: clamp((y - top) / Math.max(1, end - top - innerHeight)),
			section: section
				? clamp((y + 92 - section.top) / Math.max(1, until - section.top))
				: 0,
			anchor: section?.id ?? "",
			heading: section?.heading ?? "",
		};
		const previous = sync.get("progress", slug);
		if (JSON.stringify(progress) !== JSON.stringify(previous))
			sync.change("progress", slug, progress);
		last = Date.now();
	};
	const scroll = () => {
		if (!touched || !sync.uid || document.hidden) return;
		moved = true;
		if (!timer)
			timer = window.setTimeout(save, Math.max(800, last + 4500 - Date.now()));
	};
	const leave = () => {
		clearTimeout(timer);
		save();
	};
	const visibility = () => {
		if (document.hidden) leave();
		touched = false;
	};
	const events = ["wheel", "touchmove", "pointerdown"] as const;
	for (const event of events)
		window.addEventListener(event, intent, { passive: true });
	window.addEventListener("keydown", keyboard);
	window.addEventListener("scroll", scroll, { passive: true });
	window.addEventListener("pagehide", leave);
	document.addEventListener("visibilitychange", visibility);
	document.addEventListener("swup:visit:start", leave);
	return () => {
		leave();
		stopped = true;
		for (const event of events) window.removeEventListener(event, intent);
		window.removeEventListener("keydown", keyboard);
		window.removeEventListener("scroll", scroll);
		window.removeEventListener("pagehide", leave);
		document.removeEventListener("visibilitychange", visibility);
		document.removeEventListener("swup:visit:start", leave);
	};
}
export function applyPreferences(value: Preferences | null): void {
	const node = document.getElementById("post-container");
	if (!node) return;
	document.body.classList.toggle("reader-focus", !!value?.focus);
	if (!value) {
		delete node.dataset.paper;
		for (const key of ["--reader-size", "--reader-line", "--reader-font"])
			node.style.removeProperty(key);
		return;
	}
	node.dataset.paper = value.paper;
	node.style.setProperty("--reader-size", `${value.size}px`);
	node.style.setProperty("--reader-line", String(value.line));
	node.style.setProperty(
		"--reader-font",
		value.font === "serif"
			? '"Songti SC","Noto Serif CJK SC",serif'
			: value.font === "sans"
				? 'system-ui,"PingFang SC",sans-serif'
				: "inherit",
	);
}

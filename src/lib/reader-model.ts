export type Progress = {
	ratio: number;
	anchor: string;
	heading: string;
	section: number;
};
export type Shelf = {
	favorite: boolean;
	later: boolean;
	finished: boolean;
	lists: string[];
};
export type Preferences = {
	size: number;
	line: number;
	font: "theme" | "sans" | "serif";
	paper: "theme" | "cream" | "green" | "night";
	focus: boolean;
};
export const defaults: Preferences = {
	size: 16,
	line: 1.85,
	font: "theme",
	paper: "theme",
	focus: false,
};
export const emptyShelf: Shelf = {
	favorite: false,
	later: false,
	finished: false,
	lists: [],
};
export type Values = {
	progress: Progress;
	shelf: Shelf;
	list: { name: string };
	preferences: Preferences;
};
export type Kind = keyof Values;
export type ReaderValue = Values[Kind] | null;
export type ReaderRow = {
	kind: Kind;
	entry: string;
	value: ReaderValue;
	version: number;
	updated: number;
};
export type ReadingPost = {
	slug: string;
	title: string;
	published: number;
	restricted: boolean;
};
export type ReaderMutation = {
	kind: Kind;
	entry: string;
	value: ReaderValue;
	base: number;
	mutation: string;
	uid: number;
};
export type ReaderSnapshot = {
	uid: number;
	records: ReaderRow[];
	posts: ReadingPost[];
};
export function isKind(raw: unknown): raw is Kind {
	return (
		raw === "progress" ||
		raw === "shelf" ||
		raw === "list" ||
		raw === "preferences"
	);
}
export function validId(raw: unknown): raw is string {
	return typeof raw === "string" && /^[\w-]{8,72}$/.test(raw);
}
function numberIn(value: unknown, min: number, max: number): value is number {
	return (
		typeof value === "number" &&
		Number.isFinite(value) &&
		value >= min &&
		value <= max
	);
}
function text(value: unknown, max: number): value is string {
	return typeof value === "string" && value.length <= max;
}
export function cleanReadingValue(
	kind: Kind,
	raw: unknown,
): ReaderValue | undefined {
	if (raw === null) return null;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const v = raw as Record<string, unknown>;
	if (kind === "preferences") {
		const { size, line, font, paper, focus } = v;
		if (
			!numberIn(size, 13, 28) ||
			!numberIn(line, 1.3, 2.6) ||
			typeof focus !== "boolean"
		)
			return undefined;
		if (font !== "theme" && font !== "sans" && font !== "serif")
			return undefined;
		if (
			paper !== "theme" &&
			paper !== "cream" &&
			paper !== "green" &&
			paper !== "night"
		)
			return undefined;
		return { size, line, font, paper, focus };
	}
	if (kind === "list")
		return text(v.name, 48) && v.name.trim()
			? { name: v.name.trim() }
			: undefined;
	if (kind === "shelf") {
		const { favorite, later, finished, lists } = v;
		if (
			typeof favorite !== "boolean" ||
			typeof later !== "boolean" ||
			typeof finished !== "boolean" ||
			!Array.isArray(lists) ||
			lists.length > 50 ||
			!lists.every(validId)
		)
			return undefined;
		return { favorite, later, finished, lists: [...new Set(lists)] };
	}
	const { ratio, anchor, heading, section } = v;
	return numberIn(ratio, 0, 1) &&
		numberIn(section, 0, 1) &&
		text(anchor, 300) &&
		text(heading, 180)
		? { ratio, anchor, heading, section }
		: undefined;
}
// Prefer a stable ID, then the section title (e.g. an ID was regenerated), then relative progress.
export function resumeOffset(
	progress: Progress,
	sections: { id: string; heading: string; top: number }[],
	top: number,
	end: number,
	viewport: number,
): number {
	const section =
		sections.find((item) => progress.anchor && item.id === progress.anchor) ??
		sections.find(
			(item) => progress.heading && item.heading === progress.heading,
		);
	const final = Math.max(top, end - viewport);
	if (!section) return top + (final - top) * progress.ratio;
	const next = sections[sections.indexOf(section) + 1]?.top ?? end;
	return Math.max(
		top,
		Math.min(
			final,
			section.top + Math.max(0, next - section.top) * progress.section - 92,
		),
	);
}

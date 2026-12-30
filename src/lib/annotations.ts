import type { Passage } from "./discovery";

export type SelectionData = {
	passage: string;
	text: string;
	quote: string;
	position: number;
};
export type Anchor = Omit<SelectionData, "text"> & {
	prefix: string;
	suffix: string;
};
export type Location = { passage: string; position: number };
export type NoteKind = "note" | "erratum";
export type NoteStatus = "pending" | "accepted" | "rejected";
export type Annotation = {
	id: number;
	slug: string;
	title: string;
	name: string;
	own: boolean;
	review: boolean;
	status: NoteStatus;
	kind: NoteKind;
	quote: string;
	anchor: Location | null;
	body: string;
	suggestion: string;
	created: string;
};
export type NotePage = {
	uid: number;
	enabled: boolean;
	approval: boolean;
	maxLength: number;
	items: Annotation[];
	more: boolean;
};

export function anchorFor(
	blocks: Passage[],
	selected: SelectionData,
): Anchor | null {
	if (
		!selected ||
		typeof selected.quote !== "string" ||
		!selected.quote.trim() ||
		selected.quote.trim() !== selected.quote ||
		selected.quote.length > 300 ||
		!Number.isSafeInteger(selected.position) ||
		selected.position < 0
	)
		return null;
	const { passage, text, quote, position } = selected;
	const block = blocks.find((b) => b.id === passage);
	if (!block || block.text !== text || !text.startsWith(quote, position))
		return null;
	const end = position + quote.length;
	return {
		passage,
		quote,
		position,
		prefix: text.slice(Math.max(0, position - 40), position),
		suffix: text.slice(end, end + 40),
	};
}
function common(a: string, b: string, back = false) {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++)
		if (a.at(back ? -1 - i : i) !== b.at(back ? -1 - i : i)) return i;
	return n;
}
/** A generated paragraph number can refer to an entirely different passage
 * after editing. Use its words to validate the location, abstaining on ties. */
export function locate(blocks: Passage[], anchor: Anchor): Location | null {
	const { passage, position, quote, prefix, suffix } = anchor;
	if (!quote) return null;
	let best: Location | null = null;
	let bestScore = -1;
	let tied = false;
	for (const block of blocks) {
		let i = block.text.indexOf(quote);
		while (i !== -1) {
			const end = i + quote.length;
			const left = common(
				prefix,
				block.text.slice(Math.max(0, i - prefix.length), i),
				true,
			);
			const right = common(suffix, block.text.slice(end, end + suffix.length));
			const score = left + right;
			if (
				block.id === passage &&
				i === position &&
				score === prefix.length + suffix.length &&
				(prefix.length === 40 || i === prefix.length) &&
				(suffix.length === 40 || block.text.length === end + suffix.length)
			)
				return { passage, position };
			if (score > bestScore) {
				best = { passage: block.id, position: i };
				bestScore = score;
				tied = false;
			} else if (score === bestScore) tied = true;
			i = block.text.indexOf(quote, i + 1);
		}
	}
	if (
		tied ||
		(quote.length < 6 &&
			bestScore < Math.min(4, prefix.length + suffix.length)) ||
		(quote.length < 6 && !prefix && !suffix)
	)
		return null;
	return best;
}

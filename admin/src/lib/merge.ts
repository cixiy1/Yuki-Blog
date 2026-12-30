import { diffLines } from "diff";

type Change = { at: number; until: number; text: string };

function edits(base: string, edited: string): Change[] | null {
	const diff = diffLines(base, edited, { timeout: 500, maxEditLength: 4000 });
	if (!diff) return null;
	const changes: Change[] = [];
	let offset = 0;
	let last: Change | undefined;
	for (const piece of diff) {
		if (!piece.added && !piece.removed) {
			offset += piece.value.length;
			last = undefined;
			continue;
		}
		if (!last) {
			last = { at: offset, until: offset, text: "" };
			changes.push(last);
		}
		if (piece.added) last.text += piece.value;
		else last.until = offset += piece.value.length;
	}
	return changes;
}

// Only apply non-overlapping edits. Identical edits at the same position count once.
export function mergeText(base: string, local: string, remote: string): string | null {
	if (local === remote || base === remote) return local;
	if (base === local) return remote;
	const a = edits(base, local);
	const b = edits(base, remote);
	if (!a || !b) return null;
	const all = [...a, ...b].sort((x, y) => x.at - y.at);
	let out = "";
	let cursor = 0;
	let previous: Change | undefined;
	for (const change of all) {
		if (previous && change.at === previous.at) {
			if (change.until === previous.until && change.text === previous.text) continue;
			return null;
		}
		if (change.at < cursor) return null;
		out += base.slice(cursor, change.at) + change.text;
		cursor = change.until;
		previous = change;
	}
	return out + base.slice(cursor);
}

export type Snapshot = { body: string; slug: string; fields: Record<string, unknown> };
export function mergeFields(
	base: Snapshot,
	local: Snapshot,
	remote: Snapshot,
): { fields: Record<string, unknown>; conflicts: string[] } {
	const fields: Record<string, unknown> = Object.create(null);
	const conflicts: string[] = [];
	for (const key of new Set([
		...Object.keys(base.fields),
		...Object.keys(local.fields),
		...Object.keys(remote.fields),
	])) {
		const [old, l, r] = [base, local, remote].map((s) => JSON.stringify(s.fields[key] ?? null));
		if (old !== l && old !== r && l !== r) conflicts.push(key);
		fields[key] = (old === l ? remote : local).fields[key] ?? null;
	}
	return { fields, conflicts };
}

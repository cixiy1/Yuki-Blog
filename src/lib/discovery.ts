export type Evidence = {
	kind: "proposal" | "method" | "observation" | "limit" | "excerpt";
	subject: string;
	quote: string;
};
export type Passage = {
	id: string;
	section: string;
	text: string;
	evidence?: Evidence;
};
export type DocumentRecord = {
	extraPath?: string;
	allowNotes?: boolean;
	slug: string;
	title: string;
	author: string;
	summary: string;
	published: string;
	tags: string[];
	category: string;
	topic: string;
	blocks: Passage[];
};
export type Corpus = { documents: DocumentRecord[] };
export type Filter = {
	tag?: string;
	topic?: string;
	from?: string;
	to?: string;
};
export type Result = {
	document: DocumentRecord;
	passage: Passage;
	score: number;
	literal: boolean;
};
export function passageUrl(doc: DocumentRecord, block: Passage): string {
	if (doc.extraPath) return doc.extraPath;
	return `/posts/${doc.slug.split("/").map(encodeURIComponent).join("/")}/#${encodeURIComponent(block.id)}`;
}

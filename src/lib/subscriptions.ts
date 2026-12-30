import { researchTopics, topicFor } from "../config/researchConfig";
export const kinds = { author: "作者", topic: "专题", tag: "标签" };
export type Source = { kind: keyof typeof kinds; label: string };
export type SubscriptionChoice = Source & { count: number; active: boolean };
export type Notification = {
	slug: string;
	title: string;
	author: string;
	day: string;
	sources: Source[];
	update: boolean;
	unread: boolean;
};
export type SubscriptionPage = {
	uid: number;
	choices: SubscriptionChoice[];
	matches: Notification[];
	unread: number;
};
export const displaySource = (s: Source): string =>
	s.kind === "topic"
		? (researchTopics.find((t) => t.slug === s.label)?.label ?? s.label)
		: s.label;
export const sourceId = (s: Source): string => `${s.kind}:${s.label}`;
export function sourcesFor(post: {
	tags: string[];
	byline?: string;
	author: string;
}): Source[] {
	const author = (post.byline || post.author || "").trim();
	const topic = topicFor(post.tags);
	const sources: Source[] = [];
	if (author) sources.push({ kind: "author", label: author });
	if (topic) sources.push({ kind: "topic", label: topic });
	for (const label of new Set(post.tags.map((t) => t.trim()).filter(Boolean)))
		sources.push({ kind: "tag", label });
	return sources;
}

import { stringify } from "yaml";
import { type Citation, languageTag } from "./citation";
import { postPath } from "./post-source";
import { publicContent } from "./public-content";

type Source = {
	id: string;
	body?: string;
	data: {
		title: string;
		published: Date;
		author?: string;
		lang?: string;
		translationKey?: string;
		draft?: boolean;
		password?: string;
		visibility?: string;
	};
};
type Defaults = { author: string; site: string; lang: string };
export type Translation = { lang: string; title: string; href: string };

export function citationFor(
	p: Source,
	defaults: Defaults,
	credit?: string,
): Citation {
	const { id, data } = p;
	return {
		slug: id,
		title: data.title.trim(),
		author: data.author?.trim() || defaults.author,
		published: data.published.toISOString().slice(0, 10),
		url: new URL(postPath(id), defaults.site).href,
		language: languageTag(data.lang || defaults.lang),
		credit,
	};
}
export function translationsFor(
	p: Source,
	posts: Source[],
	lang: string,
): Translation[] {
	const key = p.data.translationKey?.trim();
	if (!key || !publicContent(p.data)) return [];
	return posts
		.filter(
			(q) =>
				q.id !== p.id &&
				publicContent(q.data) &&
				q.data.translationKey?.trim() === key,
		)
		.map((q) => ({
			lang: languageTag(q.data.lang || lang),
			title: q.data.title,
			href: postPath(q.id),
		}))
		.filter((q) => q.lang !== languageTag(p.data.lang || lang));
}
export function articleMarkdown(p: Source, info: Citation): string {
	if (!publicContent(p.data) || p.id !== info.slug)
		throw new Error("unavailable_article");
	const front = stringify({
		title: info.title,
		author: info.author,
		published: info.published,
		lang: info.language,
		source: info.url,
		...(info.credit ? { provenance: info.credit } : {}),
	});
	// Keep code samples intact when making root-relative asset links portable.
	const body = (p.body ?? "")
		.split(
			/(^```[^\n]*\n[\s\S]*?^```[^\n]*$|^~~~[^\n]*\n[\s\S]*?^~~~[^\n]*$)/gm,
		)
		.map((part, i) =>
			i % 2
				? part
				: part
						.replace(/<!--[\s\S]*?-->/g, "")
						.replace(
							/(\]\(|\b(?:src|href)=["'])(\/(?!\/)[^)"'\s]*)/g,
							(_all, start, path) => start + new URL(path, info.url).href,
						),
		)
		.join("");
	return `---\n${front}---\n\n${body.trim()}\n`;
}

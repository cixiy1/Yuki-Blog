export type Citation = {
	slug: string;
	title: string;
	author: string;
	published: string;
	url: string;
	language: string;
	credit?: string;
};
export function accessDate(date: Date = new Date()): string {
	return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
		.map((d) => String(d).padStart(2, "0"))
		.join("-");
}
// GB/T 7714—2025, webpage form (EB/OL). Use the creation date from the article.
export function webCitation(info: Citation, accessed: string): string {
	return `${info.author}. ${info.title}[EB/OL]. (${info.published})[${accessed}]. ${info.url}.`;
}
const tex: Record<string, string> = {
	"\\": "\\textbackslash{}",
	"^": "\\textasciicircum{}",
	"~": "\\textasciitilde{}",
};
function escapeTeX(s: string) {
	return s
		.replace(/\s+/g, " ")
		.replace(/[\\#%$_&{}^~]/g, (c) => tex[c] ?? `\\${c}`);
}
export function bibtex(info: Citation, accessed: string): string {
	// Unicode slugs must remain distinct even on BibTeX implementations with ASCII keys.
	const key = encodeURIComponent(info.slug)
		.replace(/%([a-f0-9]{2})/gi, "_$1")
		.replace(/[^\w-]/g, "-");
	return `@misc{yuki-${key},
  author = {{${escapeTeX(info.author)}}},
  title = {{${escapeTeX(info.title)}}},
  year = {${info.published.slice(0, 4)}},
  date = {${info.published}},
  url = {${info.url.replaceAll("{", "%7B").replaceAll("}", "%7D")}},
  urldate = {${accessed}}
}`;
}
export function languageTag(raw: string): string {
	try {
		return (
			Intl.getCanonicalLocales(raw.trim().replaceAll("_", "-"))[0] || "zh-CN"
		);
	} catch {
		return "zh-CN";
	}
}
export function languageLabel(lang: string): string {
	if (/^en(?:-|$)/i.test(lang)) return "English";
	if (/^zh(?:-|$)/i.test(lang))
		return /(?:TW|HK|Hant)/i.test(lang) ? "繁體中文" : "中文";
	try {
		return (
			new Intl.DisplayNames(["zh-CN"], { type: "language" }).of(lang) ?? lang
		);
	} catch {
		return lang;
	}
}

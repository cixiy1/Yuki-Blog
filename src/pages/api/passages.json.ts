import { render } from "astro:content";
import { labelPassages } from "@/config/evidenceConfig";
import { profileConfig } from "@/config/profileConfig";
import { topicFor } from "@/config/researchConfig";
import type { Corpus, DocumentRecord, Passage } from "@/lib/discovery";
import { publicContent } from "@/lib/public-content";
import { getSortedPosts } from "@/utils/content-utils";

export async function GET(): Promise<Response> {
	const posts = (await getSortedPosts()).filter((p) => publicContent(p.data));
	const documents: DocumentRecord[] = [];
	for (const p of posts) {
		const { remarkPluginFrontmatter } = await render(p);
		const { title, published, tags, category, author } = p.data;
		const blocks: Passage[] = remarkPluginFrontmatter.yukiPassages ?? [];
		const topic = topicFor(tags);
		documents.push({
			slug: p.id,
			allowNotes: p.data.comment,
			title,
			published: published.toISOString().slice(0, 10),
			tags,
			topic,
			category: category ?? "",
			author: author.trim() || profileConfig.name,
			summary: p.data.description,
			blocks: labelPassages(p.id, blocks),
		});
	}
	return Response.json({ documents } satisfies Corpus, {
		headers: { "cache-control": "no-store" },
	});
}

import type { CollectionEntry } from "astro:content";
import { profileConfig, siteConfig } from "@/config";
import { citationFor } from "@/lib/article-export";
import type { Citation } from "@/lib/citation";
import { resolveProvenance } from "./provenance-utils";

export function getCitation(entry: CollectionEntry<"posts">): Citation {
	return citationFor(
		entry,
		{
			author: profileConfig.name,
			site: siteConfig.site_url,
			lang: siteConfig.lang,
		},
		resolveProvenance(entry.data.provenance)?.text,
	);
}

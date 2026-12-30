import { siteConfig } from "@/config/siteConfig";
import { buildGarden } from "@/lib/build-garden";
import type { Graph } from "@/lib/garden";
import { getSortedPosts } from "./content-utils";

let snapshot: Promise<Graph> | undefined;
export async function getGarden(): Promise<Graph> {
	if (snapshot && import.meta.env.PROD) return snapshot;
	snapshot = getSortedPosts().then((posts) =>
		buildGarden(posts, siteConfig.site_url),
	);
	return snapshot;
}

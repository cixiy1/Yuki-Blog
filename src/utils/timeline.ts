import { siteConfig } from "@/config/siteConfig";
import history from "@/constants/project-history.json";
import { buildTimeline } from "@/lib/build-timeline";
import type { RepoEvent } from "@/lib/timeline";
import { getSortedPosts, getSortedProjects } from "./content-utils";

let snapshot: Promise<ReturnType<typeof buildTimeline>> | undefined;
export function getTimeline(): Promise<ReturnType<typeof buildTimeline>> {
	if (snapshot && import.meta.env.PROD) return snapshot;
	snapshot = Promise.all([getSortedPosts(), getSortedProjects()]).then(
		([posts, projects]) =>
			buildTimeline(
				posts,
				projects,
				history as Record<string, RepoEvent[]>,
				siteConfig.site_url,
			),
	);
	return snapshot;
}

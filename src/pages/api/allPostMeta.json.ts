import { getSortedPosts } from "@/utils/content-utils";

export async function GET(): Promise<Response> {
	const posts = await getSortedPosts();

	const allPostsData = posts.map((post) => ({
		id: post.id,
		title: post.data.title,
		description: post.data.description,
		published: post.data.published.getTime(),
		category: post.data.category || "",
		password: !!post.data.password,
	}));

	return Response.json(allPostsData);
}

/** Shared by public discovery features. This also applies during local previews. */
export function publicContent(data: {
	draft?: boolean;
	password?: string;
	visibility?: string;
}): boolean {
	return (
		!data.draft && !data.password && (data.visibility ?? "public") === "public"
	);
}

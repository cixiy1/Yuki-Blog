import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { globSync } from "glob";
import type { Corpus } from "../src/lib/discovery";
import { resolveSiteRoot } from "./site-root";

// An ignored wrapper cannot reliably suppress a nested data-pagefind-body.
// Give the indexer only permitted HTML, even if a future component adds a marker.
const root = resolveSiteRoot();
const read = (file: string) =>
	JSON.parse(readFileSync(join(root, "api", file), "utf8"));
const { documents }: Corpus = read("passages.json");
const restricted = read("protected-posts.json").posts;
const publicArticles = new Set(
	documents
		.filter((p) => !Object.hasOwn(restricted, p.slug))
		.map((p) => p.slug),
);
const stage = mkdtempSync(join(tmpdir(), "yuki-search-"));
const build = mkdtempSync(join(root, ".search-"));
try {
	for (const file of globSync("**/*.html", {
		cwd: root,
		ignore: ["admin/**", "me/**", "reader/**", "pagefind/**"],
		posix: true,
	})) {
		if (file.startsWith("posts/")) {
			const match = /^posts\/(.+)\/index\.html$/.exec(file);
			if (!match || !publicArticles.has(decodeURIComponent(match[1]))) continue;
		}
		const from = join(root, file);
		const html = readFileSync(from, "utf8");
		if (
			!html.includes("data-pagefind-body") ||
			/<meta\b[^>]*\bnoindex\b/i.test(html)
		)
			continue;
		const to = join(stage, file);
		mkdirSync(dirname(to), { recursive: true });
		copyFileSync(from, to);
	}
	const result = spawnSync(
		"pagefind",
		["--site", stage, "--output-path", build],
		{ stdio: "inherit", shell: process.platform === "win32" },
	);
	if (result.status !== 0)
		throw result.error ?? new Error("Pagefind build failed");
	// Replace the whole bundle. Incremental runs must remove obsolete fragments.
	const target = join(root, "pagefind");
	rmSync(target, { recursive: true, force: true });
	renameSync(build, target);
} finally {
	rmSync(stage, { recursive: true, force: true });
	rmSync(build, { recursive: true, force: true });
}

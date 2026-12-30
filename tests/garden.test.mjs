import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGarden } from "../src/lib/build-garden.ts";
import { matches, neighbors, relationship } from "../src/lib/garden.ts";
import { positions } from "../src/lib/garden-layout.ts";

const site = "https://example.test/";
function post(id, body = "", data = {}) {
	return {
		id,
		body,
		filePath: `src/content/posts/${id}.md`,
		data: {
			title: id.toUpperCase(),
			published: new Date(2026, 0, 2),
			tags: ["研究"],
			...data,
		},
	};
}
test("garden resolves links, arXiv aliases, explicit citations and never serializes inaccessible data", () => {
	const g = buildGarden(
		[
			post(
				"a",
				"[b](/posts/b/#intro) [doc](https://arxiv.org/pdf/1234.5678.pdf) [[secret]] [x](/posts/secret/)",
				{ maturity: "growing" },
			),
			post("b", "[[a|other]] [doc](https://arxiv.org/abs/1234.5678v2)"),
			post("c", "", { references: ["a"] }),
			post("secret", "", { visibility: "users", description: "PRIVATE" }),
			post("concealed", "", { visibility: "login", description: "HIDDEN" }),
			post("future", "", { draft: true }),
			post("locked", "", { password: "pw" }),
		],
		site,
	);
	assert.deepEqual(
		g.nodes.map((n) => n.slug),
		["a", "b", "c"],
	);
	assert.doesNotMatch(
		JSON.stringify(g),
		/secret|PRIVATE|HIDDEN|future|concealed|locked/,
	);
	const entries = neighbors(g, "a");
	assert.equal(entries.length, 2);
	assert.deepEqual(entries[0].edge.links, ["a", "b"]);
	assert.equal(entries[0].edge.citations, 1);
	assert.ok(matches(entries[0].edge, "link"));
	assert.equal(matches(entries[1].edge, "citation"), false);
	assert.match(relationship(entries[0].edge, "a"), /引用本文/);
	assert.equal(g.nodes[0].stage, "growing");
	assert.equal(g.nodes[0].catalogued, false);
});
test("local and full graph layouts are stable and centered on narrow viewports", () => {
	const g = buildGarden([post("a"), post("b"), post("c")], site);
	for (const focus of ["", "a"]) {
		const result = positions(g, focus, 300, 350);
		assert.deepEqual(result, positions(g, focus, 300, 350));
		assert.ok(
			result.every((p) => p.x < 300 && p.x > 0 && p.y < 350 && p.y > 0),
		);
		if (focus) assert.equal(result[0].x, 150);
	}
});

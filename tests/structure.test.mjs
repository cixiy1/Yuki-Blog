import assert from "node:assert/strict";
import { test } from "node:test";
import { checkConfig } from "../server/lib/site-config.ts";
import { booknavConfig } from "../src/config/booknavConfig.ts";
import { navBarConfig } from "../src/config/navBarConfig.ts";
import { sidebarLayoutConfig } from "../src/config/sidebarConfig.ts";
import {
	buildBooks,
	buildNav,
	buildSidebar,
	flattenBooks,
	flattenNav,
	flattenSidebar,
} from "../src/config/structure.ts";
import { fixture } from "./worker-fixture.mjs";

test("navigation, bookmarks and sidebar settings preserve presets and validate updates", async (t) => {
	const structure = {
		navigation: flattenNav(navBarConfig.links),
		...flattenBooks(booknavConfig),
		...flattenSidebar(sidebarLayoutConfig),
	};
	const config = {
		structure,
		site: { bangumi: { userId: "test", mode: "dynamic" } },
	};
	const result = checkConfig(config);
	assert.deepEqual(result.issues, []);
	assert.deepEqual(buildNav(structure.navigation), navBarConfig.links);
	assert.equal(
		buildBooks([], structure)[0].items[0].url,
		booknavConfig[0].items[0].url,
	);
	structure.left[0].enable = false;
	const changed = buildSidebar(sidebarLayoutConfig, structure);
	assert.equal(changed.leftComponents[0].enable, false);
	assert.deepEqual(
		changed.rightComponents.map((i) => i.specificConfig),
		sidebarLayoutConfig.rightComponents.map((i) => i.specificConfig),
	);
	for (const bad of [
		{ navigation: [{ name: "a", url: "javascript:1" }] },
		{ left: [{ type: "unknown", enable: true }] },
		{ navigation: [{ name: "x", parent: "missing", url: "/" }] },
	])
		assert.equal(checkConfig({ structure: bad }).ok, false);
	assert.equal(checkConfig({ site: { vndb: { apiToken: "no" } } }).ok, false);
	const { request } = fixture(t);
	const url = "/api/admin/site-config";
	const before = await (await request(url, 1)).json();
	assert.ok(before.repo.sponsor.sponsors.length);
	assert.equal((await request(url, 1, "PUT", { config })).status, 200);
	assert.deepEqual((await (await request(url, 1)).json()).draft, config);
	assert.equal((await request(url, 3, "PUT", { config })).status, 403);
});

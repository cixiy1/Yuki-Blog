import assert from "node:assert/strict";
import test from "node:test";
import { parseFeed } from "../scripts/project-feed.ts";
import { buildTimeline } from "../src/lib/build-timeline.ts";
import { sortTimeline } from "../src/lib/timeline.ts";
import { fixture } from "./worker-fixture.mjs";

test("Atom entries stay on this project, preserve same-day order and omit post commits", () => {
	const xml = (href, title, time) =>
		`<entry><title>${title}</title><link href="${href}"/><updated>2026-10-22T${time}:00:00Z</updated></entry>`;
	const base = "https://github.com/cixiy1/Yuki-blog";
	const first = xml(`${base}/releases/tag/v1`, "ok", "02");
	const next = xml(`${base}/releases/tag/v2`, "ok", "10");
	const fake = xml(
		"https://github.com/other/Yuki-blog/releases/tag/v1",
		"bad",
		"10",
	);
	const traversal = xml(`${base}/releases/tag/../other`, "bad", "04");
	const logs = xml(
		`${base}/commit/${"a".repeat(40)}`,
		"docs: publish post",
		"10",
	);
	const feed = `<feed>${first}${next}${fake}${logs}${traversal}</feed>`;
	assert.deepEqual(
		sortTimeline(parseFeed(feed, "cixiy1/Yuki-blog", "release")).map(
			(e) => e.title,
		),
		["v2", "v1"],
	);
	assert.deepEqual(parseFeed(feed, "cixiy1/Yuki-blog", "log"), []);
});

test("project and technology histories use published sources only, and labels are not claims about awards", () => {
	const published = new Date("2026-02-23");
	const entry = (id, props = {}) => ({
		id,
		data: { title: id, published, tags: ["Vue"], ...props },
	});
	const result = buildTimeline(
		[
			entry("public", { projects: ["demo", "secret-key"] }),
			entry("external", { projects: ["demo"] }),
			{
				...entry("repo"),
				body: "[code](https://github.com/Author/Repo/tree/main)",
			},
			entry("speech-contest-2026"),
			entry("secret", { password: "test" }),
			entry("blocked", { visibility: "users", projects: ["demo"] }),
			entry("future", { draft: true }),
		],
		[
			entry("demo", {
				link: [
					{ value: "https://github.com/Author/Repo" },
					{ value: "/posts/external/" },
					{ value: "/posts/secret/" },
				],
			}),
			entry("hidden", { draft: true }),
		],
		{},
		"https://example.test",
	);
	assert.equal(result.groups.length, 1);
	assert.equal(result.groups[0].events.length, 4);
	assert.equal(result.events.filter((e) => e.kind === "award").length, 0);
	assert.equal(result.events.filter((e) => e.kind === "competition").length, 1);
	assert.equal(result.events.filter((e) => e.kind === "technology").length, 1);
	assert.doesNotMatch(JSON.stringify(result), /secret|blocked|future|hidden/);
});

test("site timeline supplements stay private by default and require explicit publication", async (t) => {
	const { request, db } = fixture(t);
	const url = "/api/me/timeline";
	const write = (data = {}, uid = 1, method = "PUT") =>
		request(url, uid, method, {
			uid,
			id: 0,
			version: 0,
			kind: "life",
			date: "2026-02-01",
			title: "test day",
			...data,
		});
	const list = async (uid) => (await (await request(url, uid)).json()).entries;
	assert.equal((await write({}, 0)).status, 401);
	assert.equal((await write({}, 2)).status, 403);
	assert.equal((await write({ uid: 4 })).status, 403);
	assert.equal((await write({ date: "2026-02-29" })).status, 400);
	assert.equal((await write({ href: "javascript:alert(1)" })).status, 400);
	const row = await (await write()).json();
	assert.equal(row.version, 1);
	assert.equal((await list(1))[0].visible, false);
	assert.deepEqual(await list(0), []);
	db.exec("UPDATE users SET role='admin' WHERE uid=4");
	assert.deepEqual(await list(4), []);
	assert.equal((await write({ ...row, visible: true }, 4)).status, 409);
	const visible = await (await write({ ...row, visible: true })).json();
	assert.equal((await list(0))[0].title, "test day");
	assert.equal((await write(row)).status, 409);
	const rev = await (await write(visible)).json();
	assert.deepEqual(await list(0), []);
	assert.equal((await write(rev, 1, "DELETE")).status, 200);
	assert.deepEqual(await list(1), []);
});

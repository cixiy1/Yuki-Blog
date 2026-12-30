import assert from "node:assert/strict";
import { test } from "node:test";
import { writeSecret } from "../server/lib/site-config.ts";
import {
	checkWidget,
	widgetDocument,
	widgetImport,
	widgetSource,
} from "../src/lib/widget-document.ts";
import { remarkWidgets } from "../src/plugins/remark-widgets.mjs";
import { fixture } from "./worker-fixture.mjs";

const widget = {
	name: "Score",
	imports: [],
	height: 140,
	html: '<p id="result"></p>',
	css: "p{color:red}",
	js: "document.querySelector('#result').textContent=data.score",
	data: '{"score":4}',
};

test("widget paths are canonicalized inside the author directory; untrusted content stays out of Astro code", () => {
	assert.equal(widgetImport(3, "Demo/Card", "../Score.astro"), "Score");
	for (const path of [
		"../Score.astro",
		"../../../Other.astro",
		"node:fs",
		"https://example.test",
		"@/components/user/1/Other.astro",
		"@/config/siteConfig.ts",
		"./Score.astro",
		"./%2e%2e/Other.astro",
	])
		assert.throws(() => widgetImport(3, "Score", path));
	assert.throws(() => checkWidget(3, { ...widget, data: "undefined" }));
	const source = widgetSource(3, {
		...widget,
		js: '---\nimport Unsafe from "node:fs"\n---',
		imports: ["./Other.astro"],
	});
	assert.match(
		source,
		/import Part0 from "@\/components\/user\/3\/Other\.astro"/,
	);
	assert.doesNotMatch(source, /node:fs|allow-same-origin/);
	assert.match(widgetDocument(widget), /default-src 'none'/);
	const tree = {
		type: "root",
		children: [
			{ type: "code", lang: "yuki-page", value: JSON.stringify(widget) },
		],
	};
	remarkWidgets()(tree);
	const frame = tree.children[0].data.hChildren[0];
	assert.deepEqual(frame.properties.sandbox, ["allow-scripts"]);
	assert.match(frame.properties.srcDoc, /window\.data=\{"score":4\}/);
});

test("widget submissions require administrator approval and matching revision; isolated drafts never write git", async (t) => {
	const { env, request, db } = fixture(t);
	await writeSecret(env.DB, env.PASSWORD_ENC_KEY, "github_token", "test", 1);
	const path = "/api/me/components";
	const writes = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		writes.push({ url, body: JSON.parse(init.body) });
		return Response.json({
			commit: { sha: "a".repeat(40) },
			content: { sha: "b".repeat(40) },
		});
	});
	const { id } = await (
		await request(path, 3, "POST", { source: widget, submit: true })
	).json();
	assert.ok(id);
	assert.equal((await (await request(path, 4)).json()).items.length, 0);
	assert.equal(
		(await (await request(path, 1)).json()).items[0].state,
		"pending",
	);
	const url = `${path}/${id}/review`;
	const action = { revision: 1, approve: true };
	assert.equal((await request(url, 3, "POST", action)).status, 403);
	assert.equal(
		(await request(url, 1, "POST", { ...action, revision: 2 })).status,
		409,
	);
	assert.equal(writes.length, 0);
	assert.equal((await request(url, 1, "POST", action)).status, 200);
	assert.match(writes[0].url, /\/3\/Score.astro$/);
	assert.equal(
		(
			await request(path, 3, "POST", {
				id,
				revision: 2,
				source: { ...widget, imports: ["./Absent.astro"] },
				submit: true,
			})
		).status,
		200,
	);
	assert.equal(
		(await request(url, 1, "POST", { ...action, revision: 3 })).status,
		422,
	);
	assert.equal(writes.length, 1);
	assert.equal(
		db.prepare("SELECT state FROM user_widgets").get().state,
		"pending",
	);
});

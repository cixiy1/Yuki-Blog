import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./worker-fixture.mjs";

const path = "/api/me/library";
const base = {
	kind: "article",
	title: "仅供课题组查阅",
	body: "private_marker_421",
};
test("private documents require a live grant on list, preview, search, history, and every attachment read", async (t) => {
	const { request, db } = fixture(t);
	const find = async (user) =>
		(
			await (
				await request(`${path}/find`, user, "POST", { q: "marker_421" })
			).json()
		).items;
	const { id } = await (await request(path, 3, "POST", base)).json();
	const doc = `${path}/${id}`;
	assert.ok(id);
	const blob = Buffer.from("<script>0</script>");
	const file = await (
		await request(`${doc}/files`, 3, "POST", {
			data: blob.toString("base64"),
			name: "file.html",
		})
	).json();
	const fileUrl = `${doc}/files/${file.id}`;
	const grant = () => request(`${doc}/share`, 3, "POST", { account: "test4" });
	assert.equal((await request(doc)).status, 401);
	assert.equal((await request(doc, 1)).status, 404);
	assert.equal((await find(1)).length, 0);
	assert.equal((await find(3)).length, 1);
	assert.equal((await grant()).status, 200);
	assert.equal((await find(4)).length, 1);
	assert.equal((await request(`${doc}/versions`, 4)).status, 404);
	assert.equal((await request(`${doc}/access`, 4)).status, 200);
	const preview = await request(doc, 4);
	assert.match(preview.headers.get("cache-control"), /no-store/);
	assert.equal((await preview.json()).body, base.body);
	const result = await request(fileUrl, 4);
	assert.match(result.headers.get("cache-control"), /no-store/);
	assert.match(result.headers.get("content-disposition"), /^attachment/);
	assert.equal(await result.text(), blob.toString());
	assert.equal(
		(await request(`${doc}/share`, 4, "POST", { account: "test5" })).status,
		404,
	);
	assert.equal(
		(await request(doc, 4, "PUT", { ...base, base: 1 })).status,
		404,
	);
	assert.equal((await request(`${doc}/share/4`, 3, "DELETE")).status, 200);
	for (const url of [
		doc,
		`${doc}/access`,
		fileUrl,
		`${fileUrl}?download=1`,
		`${doc}/versions?version=1`,
	])
		assert.equal((await request(url, 4)).status, 404);
	assert.equal((await find(4)).length, 0);
	assert.equal((await request("/api/me/posts", 3)).status, 200);
	assert.equal(db.prepare("SELECT count(*) n FROM posts").get().n, 0);
	assert.equal(
		db
			.prepare(
				"SELECT count(*) n FROM audit_log WHERE detail_json LIKE '%marker_421%'",
			)
			.get().n,
		0,
	);
});
test("private notebook version rollback preserves all revisions and rejects stale saves", async (t) => {
	const { request, db } = fixture(t);
	const { id } = await (
		await request(path, 3, "POST", { ...base, kind: "note" })
	).json();
	const doc = `${path}/${id}`;
	assert.equal(
		(await request(doc, 3, "PUT", { ...base, body: "edit", base: 1 })).status,
		200,
	);
	assert.equal(
		(await request(doc, 3, "PUT", { ...base, base: 1 })).status,
		409,
	);
	assert.equal(
		(
			await request(`${doc}/versions/restore`, 3, "POST", {
				version: "1",
				base: 2,
			})
		).status,
		200,
	);
	assert.equal((await (await request(doc, 3)).json()).kind, "note");
	assert.equal(
		(await (await request(`${doc}/versions`, 3)).json()).items.length,
		3,
	);
	assert.equal((await request(doc, 3, "DELETE", { base: 2 })).status, 409);
	assert.equal((await request(doc, 3, "DELETE", { base: 3 })).status, 200);
	assert.equal(
		db.prepare("SELECT count(*) n FROM library_versions").get().n,
		0,
	);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { writeSetting } from "../server/lib/site-config.ts";
import { fixture } from "./worker-fixture.mjs";

const api = "/api/comments";
const target = "dynamic:/dynamic/2026-10-28-201006/";
const list = `${api}?target=${encodeURIComponent(target)}`;
const moderate = (id) => `/api/admin/comments/${id}/status`;

test("guest proof restores only the matching pending comment; editing invalidates old reviews", async (t) => {
	const { env, request, db } = fixture(t);
	await writeSetting(env.DB, "comments.config", { requireApproval: true }, 1);
	const created = await request(api, 0, "POST", {
		body: "第一版",
		name: "测试",
		target,
	});
	assert.equal(created.status, 201);
	const { id, guest_token: token } = await created.json();
	assert.equal((await (await request(list)).json()).items.length, 0);
	async function mine(key, slug = target) {
		const res = await request(`${api}/mine`, 0, "POST", {
			target: slug,
			proofs: [[id, key]],
		});
		assert.equal(res.status, 200);
		return (await res.json()).items;
	}
	assert.deepEqual(await mine("wrong".repeat(8)), []);
	assert.deepEqual(await mine(token, "guestbook"), []);
	const [item] = await mine(token);
	assert.equal(item.pending, true);
	assert.equal(item.body_md, "第一版");
	assert.doesNotMatch(JSON.stringify(item), /guest_token|ip_hash|email_hash/);
	const patch = { body: "修订", revision: 1 };
	const url = `${api}/${id}`;
	const headers = { "x-comment-token": token };
	assert.equal((await request(url, 0, "PATCH", patch)).status, 403);
	assert.equal((await request(url, 0, "PATCH", patch, headers)).status, 200);
	assert.equal((await request(url, 0, "PATCH", patch, headers)).status, 409);
	assert.equal(
		(
			await request(moderate(id), 2, "POST", {
				status: "approved",
				revision: 1,
			})
		).status,
		409,
	);
	assert.equal(
		(
			await request(moderate(id), 2, "POST", {
				status: "approved",
				revision: 2,
			})
		).status,
		200,
	);
	assert.equal((await (await request(list)).json()).items[0].body_md, "修订");
	assert.equal(
		(await request(url, 0, "PATCH", { ...patch, revision: 3 }, headers)).status,
		200,
	);
	assert.equal((await (await request(list)).json()).total, 0);
	assert.equal((await mine(token))[0].revision, 4);
	assert.equal(
		db
			.prepare("SELECT count(*) n FROM audit_log WHERE action='comment.edit'")
			.get().n,
		2,
	);
});
test("reply mail waits for approval, honors preference and cannot double send", async (t) => {
	const { request, db, env } = fixture(t);
	env.RESEND_API_KEY = "resend-test";
	const sent = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		assert.equal(url, "https://api.resend.com/emails");
		sent.push(JSON.parse(options.body));
		return Response.json({ id: 1 });
	});
	const parent = await (
		await request(api, 3, "POST", { body: "正文", target })
	).json();
	await writeSetting(env.DB, "comments.config", { requireApproval: true }, 1);
	async function reply(user) {
		db.exec("DELETE FROM rate_limits");
		const res = await request(api, user, "POST", {
			body: "回复原文",
			target,
			parentId: parent.id,
		});
		assert.equal(res.status, 201);
		return res.json();
	}
	const pending = await reply(4);
	assert.equal((await (await request(list, 4)).json()).items.length, 2);
	assert.equal((await (await request(list, 3)).json()).items.length, 1);
	assert.equal(sent.length, 0);
	for (const revision of [1, 2]) {
		const approved = await request(moderate(pending.id), 2, "POST", {
			revision,
			status: "approved",
		});
		assert.equal(approved.status, 200);
	}
	assert.equal(sent.length, 1);
	assert.deepEqual(sent[0].to, ["user3@example.test"]);
	assert.match(sent[0].text, /dynamic\/comments\/\?path=/);
	assert.doesNotMatch(sent[0].html, /回复原文/);
	await writeSetting(env.DB, "comments.config", { requireApproval: false }, 1);
	await reply(3);
	assert.equal(sent.length, 1);
	await reply(4);
	assert.equal(sent.length, 2);
	const saved = await request("/api/me/profile", 3, "PATCH", {
		display_name: "测试",
		bio: "",
		avatar_url: "",
		reply_mail: false,
	});
	assert.equal(saved.status, 200);
	assert.equal(
		(await (await request("/api/auth/me", 3)).json()).user.reply_mail,
		0,
	);
	await reply(4);
	assert.equal(sent.length, 2);
	db.exec("UPDATE users SET reply_mail=1,email_verified_at=NULL WHERE uid=3");
	await reply(4);
	assert.equal(sent.length, 2);
	const counts = await (
		await request(`${api}/count?targets=${encodeURIComponent(target)}`)
	).json();
	assert.equal(counts.counts[target], 6);
});

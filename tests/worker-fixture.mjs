import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { app } from "../server/app.ts";
import { issueSession, sessionCookieName } from "../server/lib/session.ts";

// D1 subset used by the Worker. No credentials, network or persistent databases.
export function fixture(t, assets = {}) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	for (const name of readdirSync("server/db/migrations")
		.filter((s) => s.endsWith(".sql"))
		.sort())
		db.exec(readFileSync(`server/db/migrations/${name}`, "utf8"));
	const DB = {
		prepare(query) {
			const sql = db.prepare(query);
			let args = [];
			return {
				bind(...values) {
					args = /\?\d+/.test(query)
						? [Object.fromEntries(values.map((v, i) => [String(i + 1), v]))]
						: values;
					return this;
				},
				async first(key) {
					const row = sql.get(...args);
					return (key ? row?.[key] : row) ?? null;
				},
				async all() {
					return { success: true, results: sql.all(...args) };
				},
				async run() {
					const results = sql.all(...args);
					return {
						success: true,
						results,
						meta: db
							.prepare(
								"SELECT changes() AS changes,last_insert_rowid() AS last_row_id",
							)
							.get(),
					};
				},
			};
		},
		async batch(statements) {
			db.exec("BEGIN");
			try {
				const result = await Promise.all(
					statements.map((statement) => statement.run()),
				);
				db.exec("COMMIT");
				return result;
			} catch (e) {
				db.exec("ROLLBACK");
				throw e;
			}
		},
	};
	const env = {
		DB,
		SESSION_SECRET: randomBytes(32).toString("hex"),
		AUTH_PEPPER: randomBytes(32).toString("hex"),
		PASSWORD_ENC_KEY: randomBytes(32).toString("hex"),
		ASSETS: {
			async fetch(input) {
				const url = new URL(input.url ?? input);
				const content = assets[url.pathname];
				if (content === undefined)
					return new Response("Not found", { status: 404 });
				return typeof content === "string"
					? new Response(content)
					: Response.json(content);
			},
		},
	};
	for (const [id, role] of [
		"admin",
		"reviewer",
		"user",
		"user",
		"user",
	].entries()) {
		db.prepare(
			"INSERT INTO users(uid,role,status,display_name,account,email,email_verified_at) VALUES(?,?,'active',?,?,?,datetime('now'))",
		).run(
			id + 1,
			role,
			`Test ${id + 1}`,
			`test${id + 1}`,
			`user${id + 1}@example.test`,
		);
	}
	const origin = "https://blog.example.test";
	async function request(
		path,
		uid = 0,
		method = "GET",
		body = undefined,
		headers = {},
	) {
		const opts = { method, headers: new Headers(headers) };
		if (uid) {
			const token = await issueSession(
				env.SESSION_SECRET,
				uid,
				0,
				3600,
				Math.floor(Date.now() / 1000),
			);
			opts.headers.set("cookie", `${sessionCookieName(origin)}=${token}`);
		}
		if (body !== undefined) {
			opts.headers.set("content-type", "application/json");
			opts.body = JSON.stringify(body);
		}
		const waits = [];
		const res = await app.request(origin + path, opts, env, {
			waitUntil: (p) => waits.push(p),
		});
		await Promise.all(waits);
		return res;
	}
	return { request, db, env };
}

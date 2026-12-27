// Run with pnpm test from the blog root. Uses in-memory SQLite only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import vm from "node:vm";

import { readOverview, recordVisit } from "../server/lib/stats-store.ts";
import { statsConfig } from "../src/config/statsConfig.ts";

const client = readFileSync("public/assets/js/site-stats.js", "utf8");
const schema = readFileSync("server/db/migrations/0016_stats.sql", "utf8");

// Only the D1 methods used by recordVisit and readOverview are needed here.
function database(sqlite) {
	return {
		prepare(sql) {
			const stmt = sqlite.prepare(sql);
			let args = {};
			return {
				bind(...values) {
					args = Object.fromEntries(values.map((v, i) => [String(i + 1), v]));
					return this;
				},
				run() {
					const results = stmt.all(args);
					const { changes } = sqlite
						.prepare("SELECT changes() AS changes")
						.get();
					return { meta: { changes }, results };
				},
				all: () => ({ results: stmt.all(args) }),
			};
		},
		batch(statements) {
			sqlite.exec("BEGIN");
			try {
				const results = statements.map((stmt) => stmt.run());
				sqlite.exec("COMMIT");
				return results;
			} catch (error) {
				sqlite.exec("ROLLBACK");
				throw error;
			}
		},
	};
}

function fixture(t) {
	const sqlite = new DatabaseSync(":memory:");
	sqlite.exec(schema);
	t.after(() => sqlite.close());
	const db = database(sqlite);
	const values = new Map();
	const localStorage = {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, v) => values.set(key, v),
	};
	let instant = 0;
	t.mock.method(Date, "now", () => instant);
	class BrowserDate extends Date {
		constructor(...args) {
			super(...(args.length ? args : [Date.now()]));
		}
	}
	return async (time, response = "success") => {
		instant = Date.parse(`2026-12-${time}:00+08:00`);
		const window = { __YUKI_STATS__: { enable: true } };
		let error;
		let calls = 0;
		vm.runInNewContext(client, {
			window,
			localStorage,
			Date: BrowserDate,
			navigator: {},
			location: { hostname: "example.org", pathname: "/", search: "" },
			document: {
				querySelector: () => null,
				querySelectorAll: () => [],
				addEventListener() {},
			},
			async fetch(url, req) {
				calls++;
				if (response === "offline") throw new Error("Simulated disconnect");
				try {
					assert.equal(url, "/api/stats/hit");
					if (response === "success") {
						await recordVisit(db, {
							...JSON.parse(req.body),
							client: "browser-a",
						});
					}
				} catch (err) {
					error = err;
				}
				return { ok: true, json: async () => ({ ok: response === "success" }) };
			},
		});
		await window.YukiStats.ready;
		assert.equal(calls, 1);
		if (error) throw error;
		const { totals, week } = await readOverview(db, { trendDays: 3 });
		return [totals.uv, totals.uvToday, week.uvWeek, totals.pv];
	};
}

test("同一浏览器连续两天访问，累计访客只计一次", async (t) => {
	const visit = fixture(t);
	assert.deepEqual(await visit("23T12:00"), [1, 1, 1, 1]);
	assert.deepEqual(await visit("23T12:10"), [1, 1, 1, 1]);
	assert.deepEqual(await visit("24T12:00"), [1, 1, 2, 2]);
});

test("跨午夜两分钟，日访客单独计数，浏览量仍按 30 分钟去重", async (t) => {
	const visit = fixture(t);
	assert.deepEqual(await visit("23T23:59"), [1, 1, 1, 1]);
	assert.deepEqual(await visit("24T00:01"), [1, 1, 2, 1]);
	assert.deepEqual(await visit("24T12:00"), [1, 1, 2, 2]);
});

for (const failure of ["offline", "write_failed"]) {
	test(`首次上报失败后可重试 ${failure}`, async (t) => {
		const visit = fixture(t);
		assert.deepEqual(await visit("23T12:00", failure), [0, 0, 0, 0]);
		assert.deepEqual(await visit("23T14:00"), [1, 1, 1, 1]);
	});
}

function store(t) {
	const sql = new DatabaseSync(":memory:");
	sql.exec(schema);
	t.after(() => sql.close());
	const db = database(sql);
	const visit = (changes = {}) =>
		recordVisit(db, {
			client: "a",
			path: "/posts/demo",
			postId: "demo1",
			firstVisit: true,
			uv: true,
			...changes,
		});
	return { sql, visit, read: () => readOverview(db, { trendDays: 7 }) };
}

test("重复上报只累计人次，切换路径不重复计算访客", async (t) => {
	const { visit, read } = store(t);
	const rows = await Promise.all([visit(), visit(), visit()]);
	assert.deepEqual(
		rows.map((r) => r.counted),
		[true, false, false],
	);
	assert.equal(rows[0].postViews, 1);
	await visit({ path: "/archive", postId: null, uv: false, firstVisit: false });
	const { totals, posts } = await read();
	assert.deepEqual(
		[totals.hitsToday, totals.pv, totals.uv, totals.uvToday],
		[4, 2, 1, 1],
	);
	assert.deepEqual(posts, [{ postId: "demo1", value: 1 }]);
});

test("事务中断后重试可完整计数", async (t) => {
	const { sql, visit, read } = store(t);
	sql.exec(`CREATE TRIGGER reject_uv BEFORE INSERT ON stats_counter
		WHEN NEW.name = 'visits' BEGIN SELECT RAISE(ABORT,'test rollback'); END`);
	await assert.rejects(visit(), /test rollback/);
	assert.equal((await read()).totals.hitsToday, 0);
	assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM stats_seen").get().n, 0);
	sql.exec("DROP TRIGGER reject_uv");
	assert.deepEqual(await visit(), { counted: true, postViews: 1 });
});

test("配置窗口到期后恢复浏览计数，零分钟禁用路径去重", async (t) => {
	const { visit, read } = store(t);
	const previous = statsConfig.dedupeMinutes;
	t.after(() => {
		statsConfig.dedupeMinutes = previous;
	});
	let now = Date.parse("2026-12-24T00:00:00+08:00");
	t.mock.method(Date, "now", () => now);
	statsConfig.dedupeMinutes = 1;
	await visit();
	now += 59999;
	assert.equal((await visit()).counted, false);
	now += 1;
	assert.equal((await visit()).postViews, 2);
	statsConfig.dedupeMinutes = 0;
	assert.equal((await visit()).postViews, 3);
	assert.equal((await visit()).postViews, 4);
	assert.equal((await read()).totals.uv, 1);
});

test("Swup 跨页上报只读取当前正文，普通页面不沿用上一篇的阅读量 ID", async () => {
	const calls = [];
	const listeners = new Map();
	const values = new Map();
	const location = { hostname: "example.org", pathname: "/", search: "" };
	const window = { __YUKI_STATS__: { enable: true, excludePaths: ["/me"] } };
	let article = null;
	vm.runInNewContext(client, {
		window,
		location,
		localStorage: {
			getItem: (key) => values.get(key) ?? null,
			setItem: (key, val) => values.set(key, val),
		},
		navigator: {},
		document: {
			querySelector: (selector) =>
				article && selector.includes("data-article-stats-id")
					? { getAttribute: () => article }
					: null,
			querySelectorAll: () => [],
			addEventListener: (name, callback) => listeners.set(name, callback),
		},
		async fetch(_, request) {
			calls.push(JSON.parse(request.body));
			return { ok: true, json: async () => ({ ok: true }) };
		},
	});
	await window.YukiStats.ready;
	const go = async (path, id = null) => {
		location.pathname = path;
		article = id;
		listeners.get("swup:page:view")();
		await window.YukiStats.ready;
	};
	await go("/archive/");
	await go("/");
	await go("/posts/demo/", "demo1");
	await go("/posts/demo/", "demo1");
	await go("/archive/");
	await go("/me/profile/");
	assert.deepEqual(
		calls.map(({ path, postId }) => [path, postId]),
		[
			["/", null],
			["/archive", null],
			["/", null],
			["/posts/demo", "demo1"],
			["/archive", null],
		],
	);
	assert.ok(calls[0].uv && calls[0].firstVisit);
	assert.ok(calls.slice(1).every((row) => !row.uv && !row.firstVisit));
});

test("浏览器阻止访问本地存储时仍能上报和读取概览", async () => {
	const window = { __YUKI_STATS__: { enable: true } };
	const requests = [];
	const context = {
		window,
		navigator: {},
		location: { hostname: "example.org", pathname: "/", search: "" },
		document: {
			querySelector: () => null,
			querySelectorAll: () => [],
			addEventListener() {},
		},
		async fetch(url) {
			requests.push(url);
			return { ok: true, json: async () => ({ ok: true, totals: { pv: 2 } }) };
		},
	};
	for (const key of ["localStorage", "sessionStorage"]) {
		Object.defineProperty(context, key, {
			get() {
				throw new Error("storage blocked");
			},
		});
	}
	vm.runInNewContext(client, context);
	await window.YukiStats.ready;
	assert.equal((await window.YukiStats.getOverview()).totals.pv, 2);
	assert.deepEqual(requests, ["/api/stats/hit", "/api/stats"]);
});

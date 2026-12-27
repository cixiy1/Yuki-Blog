import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import {
	createSearchController,
	emptySearch,
} from "../src/utils/search-controller.ts";

function delayedSearch() {
	const started = Promise.withResolvers();
	const slow = Promise.withResolvers();
	const done = Promise.withResolvers();
	const states = [];
	const controller = createSearchController(
		async (term) => {
			if (term === "Go2") {
				started.resolve();
				return slow.promise;
			}
			return { results: [{ url: term }], total: 1 };
		},
		(state) => {
			states.push(state);
			if (state.status === "ready") done.resolve();
		},
	);
	controller.submit("Go2", 0);
	return {
		controller,
		states,
		started: started.promise,
		slow,
		done: done.promise,
	};
}

test("慢查询完成后不覆盖后输入的关键词", async () => {
	const { controller, states, started, slow, done } = delayedSearch();
	await started;
	controller.submit(" CTM ", 0);
	await done;
	slow.resolve({ results: [{ url: "Go2" }], total: 1 });
	await tick();
	assert.deepEqual(states.at(-1).results, [{ url: "CTM" }]);
	assert.equal(states.filter((s) => s.status === "ready").length, 1);
});

test("清空输入框后丢弃仍在执行的查询", async () => {
	const { controller, states, started, slow } = delayedSearch();
	await started;
	controller.submit("  ");
	slow.resolve({ results: [{ url: "Go2" }], total: 1 });
	await tick();
	assert.deepEqual(states.at(-1), emptySearch);
});

test("关闭面板或卸载组件时忽略迟到的网络错误", async () => {
	const { controller, states, started, slow } = delayedSearch();
	await started;
	controller.cancel();
	slow.reject(new Error("offline"));
	await tick();
	assert.deepEqual(
		states.map((s) => s.status),
		["loading"],
	);
});

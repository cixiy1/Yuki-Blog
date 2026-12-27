/**
 * site-stats.js —— 站内访问统计运行时（计数 + 阅读量展示 + 数据读取）
 *
 * 数据从哪来
 * ----------
 * 全部来自本站 Worker 的 /api/stats（D1 存储），不再访问第三方计数服务。
 *
 * 早先用 abacus（abacus.jasoncameron.dev），它限流 30 次 / 10 秒 / IP，而 /stats
 * 首屏要「概览 11 + 趋势 30 + 排行 N 篇」共 60 多个请求 —— 必然撞 429，
 * 表现是日均显示「—」、排行榜停在「…」。现在整页数字一次请求取回。
 *
 * 口径（三种「量」不要互相比较）
 * ----------------------------
 *   浏览量 site   同一页面 dedupeMinutes 内重复打开只计一次
 *   访客   visits 按浏览器首次访问和每日首次访问分别计数（依赖本地存储）
 *   人次   hits   完全不去重，每次打开都 +1（仅受 2 秒导航防抖保护）
 *
 * 访客的「当日」值按浏览器当天去重（ykstats.uv.day），所以
 *   Σ 每日访客 ≥ 总访客 —— 同一人跨天访问会被重复计入，这是口径差异不是 bug。
 * 浏览量没有这个问题：site 与 site_<日> 在同一次写入里一起 +1。
 *
 * 对外 API：window.YukiStats
 *   ready                    （属性）最近一次「记录」完成的 Promise，进 /stats 前先 await
 *   record()                 手动触发一次记录
 *   getOverview()            → 整页数据（一次请求）
 *   getSiteTotals()          → {pv, uv, pvToday, uvToday, hitsToday, date}
 *   getWeekTotals()          → {pvWeek, uvWeek, hitsWeek, weekStart, weekEnd, days}
 *   getDaySeries(days, cb)   → {dates, values}
 *   getPostValues(ids, cb)   → {values, cached}
 *   formatNumber(n)          数字格式化（1.2w）
 *   today()                  东八区日期 YYYY-MM-DD
 */
(function () {
	"use strict";

	var CFG = window.__YUKI_STATS__;
	if (!CFG || !CFG.enable) return;

	/* ------------------------------------------------------------------ */
	/* 基础工具                                                             */
	/* ------------------------------------------------------------------ */

	var ENDPOINT = String(CFG.endpoint || "/api/stats").replace(/\/+$/, "");
	var POST_TTL = clampInt(CFG.leaderboardCacheTtlMs, 3600000, 60000, 7 * 86400000);
	var EXCLUDES = Array.isArray(CFG.excludePaths) ? CFG.excludePaths : [];
	var DEBUG = !!CFG.debug;

	var LS_UV_ONCE = "ykstats.uv.once";
	var LS_UV_DAY = "ykstats.uv.day";
	var SS_OVERVIEW = "ykstats.overview";
	var LS_POSTS = "ykstats.posts";

	function clampInt(v, dflt, min, max) {
		var n = parseInt(v, 10);
		if (isNaN(n)) n = dflt;
		return Math.min(max, Math.max(min, n));
	}

	function log() {
		if (!DEBUG || !window.console) return;
		var args = ["%c[stats]", "color:#888"].concat([].slice.call(arguments));
		console.log.apply(console, args);
	}

	function storeGet(store, key) {
		try {
			return globalThis[store].getItem(key);
		} catch (e) {
			return null;
		}
	}

	function storeSet(store, key, value) {
		try {
			globalThis[store].setItem(key, value);
		} catch (e) {
			/* 隐私模式下可能抛错，忽略 */
		}
	}

	function jsonGet(store, key) {
		var raw = storeGet(store, key);
		if (!raw) return null;
		try {
			return JSON.parse(raw);
		} catch (e) {
			return null;
		}
	}

	function jsonSet(store, key, value) {
		try {
			globalThis[store].setItem(key, JSON.stringify(value));
		} catch (e) {
			/* 忽略 */
		}
	}

	/* ------------------------------------------------------------------ */
	/* 日期                                                                 */
	/* ------------------------------------------------------------------ */

	function todayStr() {
		// 与 Worker 使用同一自然日，避免浏览器所在时区不同导致错计。
		return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
	}

	/* ------------------------------------------------------------------ */
	/* 页面识别 / 计数条件                                                  */
	/* ------------------------------------------------------------------ */

	function currentPath() {
		var p = location.pathname || "/";
		if (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
		return p.toLowerCase() || "/";
	}

	function isExcluded(path) {
		for (var i = 0; i < EXCLUDES.length; i++) {
			if (EXCLUDES[i] && path.indexOf(String(EXCLUDES[i]).toLowerCase()) === 0) return true;
		}
		return false;
	}

	function canCount() {
		var host = location.hostname;
		if (!host) return false;
		if (host === "localhost" || host === "127.0.0.1" || /\.local$/.test(host)) return false;
		if (navigator.webdriver) return false; // 自动化/爬虫
		if (document.visibilityState === "prerender") return false;
		if (/(^|[?&])(nopv|preview|draft)(=|&|$)/.test(location.search)) return false;
		return true;
	}

	/* ------------------------------------------------------------------ */
	/* 请求                                                                 */
	/* ------------------------------------------------------------------ */

	function getJSON(url, refresh) {
		return fetch(url, {
			method: "GET",
			cache: refresh ? "no-cache" : "default",
			credentials: "same-origin",
			headers: { accept: "application/json" },
		})
			.then(function (res) {
				if (!res.ok) throw new Error("HTTP " + res.status);
				return res.json();
			})
			.catch(function (error) {
				log("GET 失败", url, error && error.message);
				return null;
			});
	}

	function postJSON(url, body) {
		return fetch(url, {
			method: "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			keepalive: true,
		})
			.then(function (res) {
				if (!res.ok) throw new Error("HTTP " + res.status);
				return res.json();
			})
			.catch(function (error) {
				log("POST 失败", url, error && error.message);
				return null;
			});
	}

	/* ------------------------------------------------------------------ */
	/* 文章 id                                                              */
	/* ------------------------------------------------------------------ */

	function postIdsOnPage() {
		var nodes = document.querySelectorAll("[data-post-stats][data-stats-id]");
		var seen = {};
		var out = [];
		for (var i = 0; i < nodes.length; i++) {
			var id = nodes[i].getAttribute("data-stats-id");
			if (id && !seen[id]) {
				seen[id] = true;
				out.push(id);
			}
		}
		return out;
	}

	/**
	 * 当前正文文章的统计 id。
	 *
	 * 正文区每次站内跳转都会被 Swup 换成新文章的 HTML，
	 * 文章 ID 由正文容器提供，与徽章是否可见无关。
	 */
	function currentArticleId() {
		// 只信任当前正文，避免切回非文章页时把访问计到旧侧栏的文章。
		var article = document.querySelector("#swup-container [data-article-stats-id]");
		return article ? article.getAttribute("data-article-stats-id") : null;
	}

	/**
	 * 同步「静态侧栏」里统计徽章的 data-stats-id。
	 *
	 * 右侧栏与左侧栏用静态容器承载，**不被 Swup 替换**：站内跳转后 DOM 仍是首屏那一份，
	 * 侧栏的 data-stats-id 会停留在最初硬加载的文章上。这里以正文 id 为准反向纠正。
	 * **绝不能顺手 display:none / 清空**：取值失败时要保留旧值，让卡片仍然可见。
	 */
	function syncStaticSidebarBadges() {
		var id = currentArticleId();
		if (!id) return;
		var wraps = document.querySelectorAll("#right-sidebar-static, #left-sidebar-wrapper");
		for (var w = 0; w < wraps.length; w++) {
			var nodes = wraps[w].querySelectorAll("[data-post-stats][data-stats-id]");
			for (var i = 0; i < nodes.length; i++) {
				if (nodes[i].getAttribute("data-stats-id") !== id) {
					nodes[i].style.display = "none";
					nodes[i].removeAttribute("data-loaded");
					nodes[i].setAttribute("data-stats-id", id);
				}
			}
		}
	}

	/* ------------------------------------------------------------------ */
	/* 阅读量展示                                                           */
	/* ------------------------------------------------------------------ */

	function formatNumber(n) {
		var v = Number(n);
		if (!isFinite(v) || v < 0) return "0";
		if (v >= 100000) return Math.round(v / 10000) + "w";
		if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, "") + "w";
		return String(Math.round(v));
	}

	function setBadge(id, value) {
		var nodes = document.querySelectorAll('[data-post-stats][data-stats-id="' + id + '"]');
		if (!nodes.length) return;
		var text = formatNumber(value);
		for (var i = 0; i < nodes.length; i++) {
			var slot = nodes[i].querySelector("[data-post-stats-value]");
			if (slot) slot.textContent = text;
			nodes[i].style.display = "";
			nodes[i].setAttribute("data-loaded", "1");
		}
	}

	function refreshBadges(ids, liveValues) {
		if (!ids.length) return Promise.resolve();

		var pending = [];
		for (var i = 0; i < ids.length; i++) {
			var id = ids[i];
			if (liveValues && typeof liveValues[id] === "number") {
				setBadge(id, liveValues[id]);
			} else {
				pending.push(fetchBadge(id));
			}
		}
		return Promise.all(pending);
	}

	/** 单篇文章徽章：一次请求取回这一篇的阅读量 */
	function fetchBadge(id) {
		return getJSON(ENDPOINT + "/posts?ids=" + encodeURIComponent(id)).then(function (res) {
			if (!res || !res.posts) return null;
			for (var i = 0; i < res.posts.length; i++) {
				if (res.posts[i].postId === id) {
					setBadge(id, res.posts[i].value);
					return res.posts[i].value;
				}
			}
			// 新文章还没被读过：显示 0
			setBadge(id, 0);
			return 0;
		});
	}

	/* ------------------------------------------------------------------ */
	/* 记录一次访问                                                         */
	/* ------------------------------------------------------------------ */

	var lastPath = "";
	var lastPathAt = 0;

	function record() {
		// 先纠正静态侧栏的徽章 id（Swup 跳转后侧栏 DOM 不被替换，会残留上一篇的 id）
		syncStaticSidebarBadges();
		var ids = postIdsOnPage();

		if (!canCount()) return refreshBadges(ids, null);
		if (isExcluded(currentPath())) return refreshBadges(ids, null);

		var path = currentPath();
		var now = Date.now();
		// Swup 同一次导航可能触发两次记录，2 秒内同路径直接跳过
		if (lastPath === path && now - lastPathAt < 2000) {
			log("skip: 同一路径 2 秒内重复触发");
			return refreshBadges(ids, null);
		}
		lastPath = path;
		lastPathAt = now;

		var today = todayStr();

		var firstVisit = storeGet("localStorage", LS_UV_ONCE) !== "1";
		var uv = storeGet("localStorage", LS_UV_DAY) !== today;
		var postId = currentArticleId();

		return postJSON(ENDPOINT + "/hit", { path: path, postId: postId, uv: uv, firstVisit: firstVisit })
			.then(function (res) {
				// 服务端确认成功后才记录，失败时下一次访问仍可重试。
				if (res && res.ok === true) {
					if (firstVisit) storeSet("localStorage", LS_UV_ONCE, "1");
					if (uv && today === todayStr()) storeSet("localStorage", LS_UV_DAY, today);
				}
				var live = postId && res && typeof res.postViews === "number"
					? { [postId]: res.postViews } : null;
				return refreshBadges(ids, live);
			})
			.then(function () {
				return ids;
			});
	}

	/* ------------------------------------------------------------------ */
	/* 对外数据接口                                                         */
	/* ------------------------------------------------------------------ */

	/** 整页数据：一次请求。30 秒内的重复读取走 sessionStorage，减少 D1 查询 */
	function getOverview(force) {
		var cache = jsonGet("sessionStorage", SS_OVERVIEW);
		if (!force && cache && cache.at && Date.now() - cache.at < 30000) {
			return Promise.resolve(cache.data);
		}
		return getJSON(ENDPOINT, force).then(function (data) {
			if (!data) return null;
			jsonSet("sessionStorage", SS_OVERVIEW, { at: Date.now(), data: data });
			return data;
		});
	}

	function getSiteTotals() {
		return getOverview().then(function (data) {
			return data && data.totals ? data.totals : null;
		});
	}

	function getWeekTotals() {
		return getOverview().then(function (data) {
			return data && data.week ? data.week : null;
		});
	}

	/**
	 * 近 N 天浏览量。
	 * 服务端一次取回 trendDays 天的序列；这里按请求天数做切片。
	 */
	function getDaySeries(days, onEach) {
		var total = clampInt(days, 30, 1, 90);
		return getOverview().then(function (data) {
			if (!data || !data.series) return { dates: [], values: [] };
			var dates = data.series.dates || [];
			var values = data.series.values || [];
			var start = Math.max(0, dates.length - total);
			var out = {
				dates: dates.slice(start),
				values: values.slice(start),
			};
			if (typeof onEach === "function") onEach(out.dates.length, out.dates.length);
			return out;
		});
	}

	/**
	 * 批量取文章阅读量（带缓存）。
	 * @param {string[]} ids
	 * @param {function} [onEach] 兼容旧签名，现在只会在取完时调用一次
	 * @param {boolean} [force]   忽略缓存强制重取
	 */
	function getPostValues(ids, onEach, force) {
		if (!ids || !ids.length) return Promise.resolve({ values: [], cached: true });

		var cache = jsonGet("localStorage", LS_POSTS);
		if (!force && cache && cache.v && Date.now() - Number(cache.at || 0) < POST_TTL) {
			var complete = true;
			for (var i = 0; i < ids.length; i++) {
				if (typeof cache.v[ids[i]] !== "number") {
					complete = false;
					break;
				}
			}
			if (complete) {
				log("leaderboard: 命中缓存");
				return Promise.resolve({
					cached: true,
					values: ids.map(function (id) {
						return cache.v[id];
					}),
				});
			}
		}

		return getJSON(ENDPOINT + "/posts?ids=" + encodeURIComponent(ids.join(","))).then(function (res) {
			var map = {};
			if (res && res.posts) {
				for (var i = 0; i < res.posts.length; i++) {
					map[res.posts[i].postId] = res.posts[i].value;
				}
			}
			var values = ids.map(function (id) {
				return typeof map[id] === "number" ? map[id] : 0;
			});
			values.forEach(function (v, i) {
				map[ids[i]] = v;
			});
			jsonSet("localStorage", LS_POSTS, { at: Date.now(), v: map });
			if (typeof onEach === "function") onEach(ids.length, ids.length);
			return { cached: false, values: values };
		});
	}

	function clearCache() {
		try {
			localStorage.removeItem(LS_POSTS);
			sessionStorage.removeItem(SS_OVERVIEW);
		} catch (e) {
			/* 忽略 */
		}
	}

	/* ------------------------------------------------------------------ */
	/* 生命周期                                                             */
	/* ------------------------------------------------------------------ */

	var readyPromise = Promise.resolve();

	function boot() {
		readyPromise = record().catch(function () {
			return [];
		});
		return readyPromise;
	}

	window.YukiStats = {
		config: CFG,
		record: boot,
		getOverview: getOverview,
		getSiteTotals: getSiteTotals,
		getWeekTotals: getWeekTotals,
		getDaySeries: getDaySeries,
		getPostValues: getPostValues,
		clearCache: clearCache,
		formatNumber: formatNumber,
		postIdsOnPage: postIdsOnPage,
		today: todayStr,
	};

	Object.defineProperty(window.YukiStats, "ready", {
		get: function () {
			return readyPromise;
		},
	});

	// Swup 站内跳转后要重新记一次
	document.addEventListener("swup:page:view", function () {
		boot();
	});

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot);
	} else {
		boot();
	}
})();

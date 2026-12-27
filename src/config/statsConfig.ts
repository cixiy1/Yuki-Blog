import type { StatsConfig } from "../types/statsConfig";

// ============================================================================
// 站内访问统计配置
// ============================================================================
// 计数后端是本站自己的 Worker + D1（server/routes/stats.ts、server/lib/stats-store.ts），
// 前端只访问 /api/stats，一次请求取回整页数字。
//
// 2026-12-01 换掉了原来的 abacus（abacus.jasoncameron.dev）：
// 它限流 30 次 / 10 秒 / IP，而 /stats 首屏需要「概览 11 + 趋势 30 + 排行 N 篇」
// 共 60 多个请求，必然撞 429，表现是日均显示「—」、排行榜停在「…」。
// apiBase / namespace / requestIntervalMs 三个字段保留只为兼容，运行时已不再使用。
//
// 数据存在三张表里（迁移 0016_stats.sql）：
//   stats_seen       服务端路径和访客去重窗口
//   stats_counter    按「天 + 计数器名」聚合，day='' 表示累计
//   stats_post_view  单篇阅读量（id 由 src/utils/stats-utils.ts 对 slug 做哈希得到）
//
// 计数器名与原有口径一一对应：
//   site / site_<d>              浏览量（同一页面 dedupeMinutes 内只计一次）
//   visits / visits_<d>          访客（按浏览器本地记录估计，首次和当日分别计数）
//   hits / hits_<d>              访问人次（完全不去重）
//   p_<id>                       单篇文章阅读量
//
// 周访客按每天去重后相加，同一人跨天会重复计入，可能超过累计访客数。
// ============================================================================

// 仅为旧版 /api/stats-config.json 保留。站内读写都使用 Worker。
export const legacyStatsConfig = {
	apiBase: "https://abacus.jasoncameron.dev",
	namespace: "yiyu14.top",
} as const;

export const statsConfig: StatsConfig = {
	enable: true,
	...legacyStatsConfig,

	// 文章页显示「N 阅读」
	showPostView: true,

	// 已废弃：自建接口没有限流
	requestIntervalMs: 400,

	// 同一路径在该分钟内重复浏览只计一次（由 Worker 按 IP+UA 去重）
	dedupeMinutes: 30,

	// 排行榜缓存时长（毫秒）
	leaderboardCacheTtlMs: 60 * 60 * 1000,

	// 前缀匹配（site-stats.js 里是 indexOf === 0），登录页与个人中心不计入访问统计
	excludePaths: [
		"/login",
		"/me",
		"/register",
		"/forgot-password",
		"/reset-password",
		"/verify",
	],

	debug: false,

	page: {
		enable: true,
		title: "数据统计",
		description: "本站访问量、文章阅读排行与近期趋势",
		// 历史天数永久缓存，只有「今天」每次进入都会重新取，因此调大不会明显变慢
		trendDays: 30,
		topN: 10,
	},
};

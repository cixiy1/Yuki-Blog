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
// 数据存在两张表里（迁移 0016_stats.sql）：
//   stats_counter    按「天 + 计数器名」聚合，day='' 表示累计
//   stats_post_view  单篇阅读量（id 由 src/utils/stats-utils.ts 对 slug 做哈希得到）
//
// 计数器名与原有口径一一对应：
//   site / site_<d>              浏览量（同一页面 dedupeMinutes 内只计一次）
//   visits / visits_<d>          访客（浏览器去重：累计永久、当日按天）
//   hits / hits_<d>              访问人次（完全不去重）
//   p_<id>                       单篇文章阅读量
//
// ⚠️ 去重基线不同，三个「访客相关」数字的相互关系是：
//     · Σ visits_<日>（取一周）＝「本周去重访客」，它把同一人跨天访问重复计了 ⇒ **可能大于 visits（总访客）**。
//       这是口径差异而不是 bug（2026-10-10 用户曾就此发问），当前按用户要求保留该口径，
//       只在 /stats 页用「去重 / 未去重」标签 + 小字说明把话说清楚。
//     · 浏览量没有这个问题：site 与 site_<日> 在同一次写入里一起 +1。
//
// ⚠️ 换掉命名空间等于换了一套计数器，历史数据不会跟过来。
// ============================================================================

export const statsConfig: StatsConfig = {
	enable: true,

	// ⚠️ 以下三项已废弃：自建计数后前端不再直连第三方服务。
	//    保留字段是为了不让类型检查报错、也方便将来需要回退时对照。
	apiBase: "https://abacus.jasoncameron.dev",
	namespace: "yiyu14.top",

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

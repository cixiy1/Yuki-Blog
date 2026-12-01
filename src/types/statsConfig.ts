// 站内访问统计（阅读量 / 数据统计页）配置类型
// 说明：这里的"统计"指的是站内可见的计数（阅读量、PV/UV），
// 与 analyticsConfig 注入的第三方行为分析脚本（Clarity / GA / Umami）是两件事。

export interface StatsPageConfig {
	/** 是否启用 /stats 数据统计页 */
	enable: boolean;
	/** 页面标题 */
	title: string;
	/** 页面描述 */
	description: string;
	/** 趋势图统计天数（1-90）；历史天数的取值不会变，会永久缓存在浏览器 */
	trendDays: number;
	/** 排行榜默认展示条数；0 表示全部平铺 */
	topN: number;
}

export interface StatsConfig {
	/** 总开关：关闭后不计数、不展示阅读量，/stats 页也不渲染 */
	enable: boolean;
	/** @deprecated 已改用站内 /api/stats，保留字段只为兼容旧配置 */
	apiBase: string;
	/** @deprecated 同上 */
	namespace: string;
	/** 文章页显示阅读量 */
	showPostView: boolean;
	/** @deprecated 自建接口没有限流，前端已不再使用该值 */
	requestIntervalMs: number;
	/** 同一路径在该分钟内重复浏览只计一次（防刷新/回退刷量），0 表示每次都计 */
	dedupeMinutes: number;
	/** 排行榜缓存时长（毫秒），避免每次进 /stats 都发几十个请求 */
	leaderboardCacheTtlMs: number;
	/** 不参与计数的路径前缀，如 ["/admin"] */
	excludePaths: string[];
	/** 控制台输出调试日志 */
	debug: boolean;
	/** 数据统计页配置 */
	page: StatsPageConfig;
}

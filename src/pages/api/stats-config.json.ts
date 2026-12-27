import { legacyStatsConfig, statsConfig } from "@/config/statsConfig";

/** 暴露站内统计参数，兼容仍在读取旧配置字段的客户端。 */
export function GET(): Response {
	const { enable, dedupeMinutes } = statsConfig;
	return Response.json(
		{ ...legacyStatsConfig, enable, dedupeMinutes, endpoint: "/api/stats" },
		{ headers: { "cache-control": "public, max-age=3600" } },
	);
}

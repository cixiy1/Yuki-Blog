import { mkdirSync, writeFileSync } from "node:fs";
import { siteConfig } from "../src/config/siteConfig";
import { inspectSite } from "./site-health";
import { resolveSiteRoot } from "./site-root";

const report = await inspectSite({
	root: resolveSiteRoot(),
	site: siteConfig.site_url,
	external:
		process.argv.includes("--external") ||
		process.env.CHECK_EXTERNAL_LINKS === "1",
});
mkdirSync(".reports", { recursive: true });
writeFileSync(
	".reports/site-health.json",
	`${JSON.stringify(report, null, 2)}\n`,
);
const count = (status: string) =>
	report.findings.filter((f) => f.status === status).length;
const summary = `${report.articles} 篇公开文章，${report.checked} 个检查点，${report.external} 个外部地址（可访问 ${report.verified}，跳过 ${report.skipped}）。确认失效 ${count("broken")}，超时 ${count("timeout")}，暂不可用 ${count("temporary")}，访问受限 ${count("restricted")}，无入链文章 ${count("orphan")}。`;
const scope = report.attempted
	? "本次使用 HEAD 检查适合公开访问的外部地址。仅 404 和 410 计入确认失效。"
	: "本次仅检查站内目标，使用 `pnpm health:links` 检查外部地址。";
const rows = [
	summary,
	scope,
	"孤立文章指其他公开内容正文没有直接链接到该文。分类、归档和自动推荐不计入。",
];
const labels = {
	broken: "确认失效",
	timeout: "超时",
	temporary: "暂不可用",
	restricted: "访问受限",
	orphan: "无正文入链",
	skipped: "未检查",
};
const safe = (s: string) => s.replace(/[|\r\n<>`]/g, " ");
for (const [key, label] of Object.entries(labels)) {
	const items = report.findings.filter((f) => f.status === key);
	if (!items.length) continue;
	rows.push(
		`## ${label}`,
		`| 位置 | 对象 | 说明 |\n| --- | --- | --- |\n${items.map((i) => `| ${safe(i.file)}:${i.line}:${i.column} | ${safe(i.target)} | ${safe(i.detail)} |`).join("\n")}`,
	);
}
writeFileSync(
	".reports/site-health.md",
	`# 站点健康检查\n\n${rows.join("\n\n")}\n`,
);
console.log("[health]", summary, ".reports/site-health.md");
for (const item of report.findings
	.filter((f) => f.status === "broken")
	.slice(0, 10))
	console.warn(
		"[health]",
		item.file,
		item.line,
		item.column,
		item.detail,
		item.target,
	);
if (process.argv.includes("--strict") && count("broken")) process.exitCode = 1;

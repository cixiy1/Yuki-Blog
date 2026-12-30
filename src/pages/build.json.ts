import { execFileSync } from "node:child_process";

// Worker 通过 ASSETS 读取同一份构建产物，不用 GitHub 检查状态推断发布成功。
export function GET(): Response {
	let sha =
		process.env.CF_PAGES_COMMIT_SHA || process.env.WORKERS_CI_COMMIT_SHA;
	if (!sha) {
		try {
			sha = execFileSync("git", ["rev-parse", "HEAD"], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			}).trim();
		} catch {
			sha = undefined;
		}
	}
	return Response.json({
		sha: sha && /^[\da-f]{40}$/.test(sha) ? sha : null,
		builtAt: new Date().toISOString(),
	});
}

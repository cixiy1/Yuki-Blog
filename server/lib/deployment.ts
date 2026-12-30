import { BLOG, gh } from "./github-contents";

interface Check {
	name: string;
	status: string;
	updatedAt: string | null;
}
interface Deployment {
	build: { sha: string | null; builtAt: string | null };
	head: { sha: string; message: string; date: string } | null;
	checks: Check[];
	warning: string;
}
type Commit = {
	sha: string;
	commit: { message: string; committer: { date: string } };
};
type Checks = {
	check_runs: Array<{
		name: string;
		status: string;
		conclusion: string | null;
		completed_at: string | null;
	}>;
};
type Status = {
	statuses: Array<{ context: string; state: string; updated_at: string }>;
};

export async function readDeployment(
	assets: AssetsFetcher,
	origin: string,
	token: string | null,
): Promise<Deployment> {
	const result: Deployment = {
		build: { sha: null, builtAt: null },
		head: null,
		checks: [],
		warning: "",
	};
	try {
		const res = await assets.fetch(new URL("/build.json", origin).toString());
		if (res.ok) {
			const doc = (await res.json()) as Deployment["build"];
			if (doc?.builtAt) result.build = { sha: doc.sha, builtAt: doc.builtAt };
		}
	} catch {
		/* 较早的版本没有构建标记 */
	}
	if (!token)
		return { ...result, warning: "未配置仓库令牌，无法对比最新提交。" };
	const commit = await gh<Commit>(BLOG.repo, `/commits/${BLOG.branch}`, token);
	if (!commit.ok || !commit.data?.sha)
		return {
			...result,
			warning: "无法读取最新提交，请检查网络与仓库读取权限。",
		};
	const { sha, commit: info } = commit.data;
	result.head = {
		sha,
		message: info.message.split("\n")[0].slice(0, 180),
		date: info.committer.date,
	};
	const [runs, status] = await Promise.all([
		gh<Checks>(BLOG.repo, `/commits/${sha}/check-runs`, token),
		gh<Status>(BLOG.repo, `/commits/${sha}/status`, token),
	]);
	if (runs.ok)
		for (const run of runs.data?.check_runs ?? [])
			result.checks.push({
				name: run.name,
				status: run.conclusion || run.status,
				updatedAt: run.completed_at,
			});
	if (status.ok)
		for (const check of status.data?.statuses ?? [])
			result.checks.push({
				name: check.context,
				status: check.state,
				updatedAt: check.updated_at,
			});
	if (!runs.ok || !status.ok)
		result.warning =
			"部分 GitHub 检查不可读，请核对令牌的 Checks 和 Commit statuses 读取权限。";
	return result;
}

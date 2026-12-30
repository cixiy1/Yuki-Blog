import { lookup } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { isIP } from "node:net";
export type CheckStatus =
	| "ok"
	| "broken"
	| "timeout"
	| "temporary"
	| "restricted"
	| "skipped";
export type CheckResult = { status: CheckStatus; detail: string };

export function classify(status: number): CheckResult {
	const detail = `HTTP ${status}`;
	if (status === 404 || status === 410) return { status: "broken", detail };
	if (status === 408 || status === 504) return { status: "timeout", detail };
	if ([401, 403, 405, 407, 451].includes(status))
		return { status: "restricted", detail };
	return { status: status >= 200 && status < 300 ? "ok" : "temporary", detail };
}
export function canProbe(url: URL): boolean {
	// Never send unpublished data, credentials, tracking parameters or media requests.
	return (
		/^(https?):$/.test(url.protocol) &&
		!url.username &&
		!url.password &&
		!url.port &&
		!url.search &&
		!isIP(url.hostname) &&
		/^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
		!/(?:^|\.)(?:localhost|local|test|internal|invalid|example|onion|lan|home|arpa|example\.com|example\.org|example\.net)$/i.test(
			url.hostname,
		) &&
		!/(?:macked|music|audio|spotify|soundcloud|netease|bandcamp|itunes|video|youtu\.?be|bilibili|douyin|vimeo|cloud189|lanzou|pan\.baidu|magnet|weixin\.qq|activation|crack)/i.test(
			url.hostname + url.pathname,
		) &&
		!/\.(?:avi|mkv|m4[av]|mp[34]|aac|mov|flac|wav|ogg|opus|webm|m3u8|zip|7z|rar|tar|gz|iso|dmg|exe|pkg|apk|msi|bin|glb|safetensors)$/i.test(
			url.pathname,
		)
	);
}
function publicAddress(ip: string) {
	const [a, b] = ip.split(".").map(Number);
	return (
		isIP(ip) === 4 &&
		a > 0 &&
		a < 224 &&
		![10, 127].includes(a) &&
		!(a === 100 && b >= 64 && b <= 127) &&
		!(a === 169 && b === 254) &&
		!(a === 172 && b >= 16 && b <= 31) &&
		!(a === 192 && [0, 168].includes(b)) &&
		!(a === 198 && [18, 19, 51].includes(b)) &&
		!(a === 203 && b === 0)
	);
}
async function check(
	url: URL,
	signal: AbortSignal,
	remaining: number,
): Promise<CheckResult> {
	if (!canProbe(url)) return { status: "skipped", detail: "不自动访问该地址" };
	const { address } = await lookup(url.hostname, { family: 4 });
	// Local split-DNS proxies may return synthetic 198.18/15 addresses. This
	// exception requires a reviewed, exact HTTPS hostname, including after a redirect.
	const proxy =
		url.protocol === "https:" &&
		/^198\.1[89]\./.test(address) &&
		(process.env.HEALTH_PROXY_HOSTS ?? "").split(",").includes(url.hostname);
	if (!publicAddress(address) && !proxy)
		return { status: "skipped", detail: "非公网地址" };
	if (signal.aborted) return { status: "timeout", detail: "连接超时" };
	const { status, next } = await new Promise<{ status: number; next?: string }>(
		(resolve, reject) => {
			const request = url.protocol === "https:" ? requestHttps : requestHttp;
			const req = request(
				url,
				{
					method: "HEAD",
					family: 4,
					agent: false,
					signal,
					headers: { "user-agent": "YukiBlog-LinkCheck/1.0" },
					// Pin the validated address instead of resolving the target a second time.
					lookup: (_host, _options, done) => done(null, address, 4),
				},
				(res) => {
					res.destroy();
					resolve({ status: res.statusCode ?? 0, next: res.headers.location });
				},
			);
			req.once("error", reject);
			req.end();
		},
	);
	if (next && status >= 300 && status < 400 && remaining > 0)
		return check(new URL(next, url), signal, remaining - 1);
	return classify(status);
}
export async function checkExternal(url: URL): Promise<CheckResult> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 6000);
	try {
		return await Promise.race([
			check(url, controller.signal, 3),
			new Promise<CheckResult>((resolve) =>
				controller.signal.addEventListener(
					"abort",
					() => resolve({ status: "timeout", detail: "6 秒超时" }),
					{ once: true },
				),
			),
		]);
	} catch {
		return controller.signal.aborted
			? { status: "timeout", detail: "6 秒超时" }
			: { status: "temporary", detail: "域名、网络或证书暂不可用" };
	} finally {
		clearTimeout(timer);
	}
}

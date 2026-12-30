// Run against a built site served by a local Worker. No real account or network access.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const port = Number(process.env.BLOG_TEST_PORT ?? 8787);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const origin = `http://127.0.0.1:${port}`;
let browser;
before(async () => {
	const res = await fetch(`${origin}/build.json`, { redirect: "error" });
	assert.ok(
		res.ok && (await res.json()).builtAt,
		"Start the local Worker after pnpm build",
	);
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
});
after(() => browser?.close());

async function localPage(t, width) {
	const page = await browser.newPage({
		baseURL: origin,
		viewport: { width, height: width < 1024 ? 844 : 920 },
		serviceWorkers: "block",
		locale: "zh-CN",
		colorScheme: "light",
		reducedMotion: "reduce",
	});
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.setDefaultTimeout(10000);
	t.after(async () => {
		await page.close();
		assert.deepEqual(errors, []);
	});
	await page.route("**/*", (route) => {
		const r = route.request();
		if (new URL(r.url()).origin !== origin || r.resourceType() === "media")
			return route.abort();
		return route.continue();
	});
	return page;
}

// A sandboxed document can have a DOM before Chrome has painted its hit targets.
// Wait for the parent transition and inner frame, then make a single real click.
async function clickEmbedded(locator) {
	await locator.scrollIntoViewIfNeeded();
	await locator.evaluate(
		() =>
			new Promise((done) =>
				requestAnimationFrame(() => requestAnimationFrame(() => done(true))),
			),
	);
	await locator.click();
}

for (const width of [1360, 390]) {
	test(`${width}px 阅读偏好、沉浸模式和 Swup 往返`, async (t) => {
		const page = await localPage(t, width);
		await page.goto("/posts/ctm-training-order/");
		const settings = page
			.getByRole("button", { name: "阅读设置", exact: true })
			.first();
		const toggle = page.locator("#immersive-reading-btn");
		const checkTitle = () =>
			page.waitForFunction(
				() => document.querySelector(".article-title-block")?.clientWidth > 220,
			);
		if (width >= 1024) {
			await toggle.click();
			await checkTitle();
			await page.keyboard.press("Escape");
		}
		await settings.click();
		await page.getByLabel("隐藏侧栏").check();
		await settings.click();
		await checkTitle();
		await page.waitForFunction(() =>
			document.body.classList.contains("reader-focus"),
		);
		assert.equal(
			await page.evaluate(() => document.documentElement.scrollWidth),
			width,
		);
		if (width >= 1024) {
			await toggle.click();
			await page.waitForFunction(() =>
				document.body.classList.contains("immersive-reading"),
			);
			await checkTitle();
			await page.keyboard.press("Escape");
			assert.ok(
				await page.locator("body.reader-focus:not(.immersive-reading)").count(),
			);
		} else {
			const box = await page
				.locator(".floating-controls-container")
				.boundingBox();
			assert.ok(box.width === width && box.height < 75);
			await page.locator("#floating-toc-btn").click();
			const toc = page.locator("#floating-toc-panel.show");
			await toc.waitFor();
			const rect = await toc.boundingBox();
			assert.ok(rect.x >= 0 && rect.x + rect.width <= width);
			await page.locator("#floating-toc-btn").click();
		}
		await settings.click();
		await page.getByLabel("纸张").selectOption("night");
		await page.reload();
		await page
			.locator('body.reader-focus #post-container[data-paper="night"]')
			.waitFor();
		await settings.click();
		await page
			.getByRole("button", { name: "恢复默认", exact: true })
			.first()
			.click();
		await page.locator("#post-container:not([data-paper])").waitFor();
		await page.getByLabel("隐藏侧栏").check();
		await settings.click();
		await page.evaluate(() => {
			window.previousDocument = document;
		});
		await page.locator(".relations summary").click();
		await page.locator(".relations .map").click();
		await page.locator(".network").waitFor();
		assert.ok(
			await page.evaluate(
				() =>
					window.previousDocument === document &&
					!document.body.classList.contains("reader-focus"),
			),
		);
		await page.goBack();
		await page.locator("body.reader-focus .yb-reader .quick").waitFor();
	});
	test(`${width}px CTM 内嵌图谱支持点击、回车和输入验证`, async (t) => {
		const page = await localPage(t, width);
		await page.goto("/labs/ctm/");
		await page
			.locator(".demo astro-island:not([ssr])")
			.waitFor({ state: "attached" });
		await page
			.locator("#content-wrapper")
			.evaluate((el) =>
				Promise.all(el.getAnimations().map((a) => a.finished)).then(() => true),
			);
		const frame = page.frameLocator(".lab iframe");
		const input = frame.locator("#unit");
		const selected = () =>
			frame.locator("#grid [aria-pressed=true]").getAttribute("data-id");
		await input.fill("42");
		await clickEmbedded(frame.getByRole("button", { name: "定位" }));
		assert.equal(await selected(), "42");
		await input.fill("88");
		await input.press("Enter");
		assert.equal(await selected(), "88");
		await input.fill("128");
		await input.press("Enter");
		assert.equal(await selected(), "88");
		await page.locator("#lab-ctm").selectOption({ label: "作答时机" });
		await clickEmbedded(frame.locator("#reveal"));
		await frame.locator("#later").waitFor();
	});
}

test("切换 Pagefind 版本后，打开的导航栏不再返回原文章", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "blog-browser-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const version of ["first", "next"]) {
		const src = join(root, version, "site");
		const dest = join(root, version, "index");
		mkdirSync(src, { recursive: true });
		writeFileSync(
			join(src, `${version}.html`),
			`<html lang="zh-CN"><body data-pagefind-body><h1 data-pagefind-meta="title">${version}</h1>TestArticle</body></html>`,
		);
		execFileSync("pagefind", ["--site", src, "--output-path", dest], {
			shell: process.platform === "win32",
		});
	}
	const page = await localPage(t, 1360);
	let version = "first";
	await page.route(`${origin}/pagefind/**`, (route) => {
		const asset = new URL(route.request().url()).pathname.slice(
			"/pagefind/".length,
		);
		assert.ok(!asset.includes(".."));
		return route.fulfill({ path: join(root, version, "index", asset) });
	});
	await page.goto("/posts/ctm-training-order/");
	const input = page.locator("#search-input-desktop");
	await input.fill("TestArticle");
	const panel = page.locator("#search-panel");
	const old = panel.locator("a[href*='first']");
	await old.waitFor();
	version = "next";
	await input.fill("");
	await input.fill("TestArticle");
	await panel.locator("a[href*='next']").waitFor();
	assert.equal(await old.count(), 0);
	await page.mouse.click(500, 700);
	await panel.locator("a[href*='next']").waitFor({ state: "detached" });
});

test("浅色和深色主题的四种纸张均可辨识阅读工具和文末操作", async (t) => {
	for (const theme of ["light", "dark"]) {
		const page = await localPage(t, 1360);
		await page.addInitScript(
			(name) => localStorage.setItem("theme", name),
			theme,
		);
		await page.goto("/posts/ctm-training-order/");
		const settings = page
			.getByRole("button", { name: "阅读设置", exact: true })
			.first();
		await settings.click();
		await page.getByLabel("隐藏侧栏").check();
		await settings.click();
		await page.mouse.move(1, 40);
		await page.locator(".notes summary").waitFor({ state: "attached" });
		assert.equal(
			await page.locator("html.dark").count(),
			Number(theme === "dark"),
		);
		for (const paper of ["theme", "night", "cream", "green"]) {
			if (paper !== "theme") {
				await settings.click();
				await page.getByLabel("纸张").selectOption(paper);
				await settings.click();
				await page.mouse.move(1, 40);
			}
			await page.locator(`#post-container[data-paper="${paper}"]`).waitFor();
			if (paper === "night") {
				await page.emulateMedia({ media: "print" });
				assert.deepEqual(
					await page
						.locator(".markdown-content p")
						.first()
						.evaluate((paragraph) => [
							getComputedStyle(paragraph).color,
							getComputedStyle(paragraph.closest("#post-container"))
								.backgroundColor,
							getComputedStyle(document.querySelector(".yb-print-source"))
								.display,
						]),
					["rgb(20, 23, 26)", "rgb(255, 255, 255)", "block"],
				);
				await page.emulateMedia({ media: "screen" });
			}
			// Composite CSS colors (including OKLCH and opacity) over the actual paper.
			const ratios = await page
				.locator("#post-container")
				.evaluate(async (card) => {
					await Promise.allSettled(
						[card, document.querySelector("#navbar")]
							.flatMap((el) => el.getAnimations({ subtree: true }))
							.filter(
								(a) =>
									a instanceof CSSTransition &&
									a.transitionProperty.includes("color"),
							)
							.map((a) => a.finished),
					);
					const ctx = document
						.createElement("canvas")
						.getContext("2d", { willReadFrequently: true });
					const luminance = () => {
						const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(
							(v) => {
								const c = v / 255;
								return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
							},
						);
						return r * 0.2126 + g * 0.7152 + b * 0.0722;
					};
					return [
						".quick a.home",
						...(card.dataset.paper === "night"
							? ["#navbar .btn-plain > div", "#search-input-desktop"]
							: []),
						".markdown-content p a",
						...(card.dataset.paper === "theme"
							? []
							: [
									".post-meta-root .text-50",
									".post-actions h3",
									".post-actions p",
									".post-actions a",
								]),
						".article-tools summary",
						".relations summary",
						".notes summary",
						".markdown-content th",
						".markdown-content tr:nth-child(even) td",
					].map((selector) => {
						const target = selector.startsWith("#")
							? document.querySelector(selector)
							: card.querySelector(selector);
						const style = getComputedStyle(target);
						ctx.globalAlpha = 1;
						ctx.clearRect(0, 0, 1, 1);
						const stack = [];
						for (let node = target; node; node = node.parentElement) {
							stack.push(getComputedStyle(node).backgroundColor);
							if (node === card || node === document.documentElement) break;
						}
						for (const background of stack.reverse()) {
							ctx.fillStyle = background;
							ctx.fillRect(0, 0, 1, 1);
						}
						const bg = luminance();
						ctx.globalAlpha = Number(style.opacity);
						ctx.fillStyle = style.color;
						ctx.fillRect(0, 0, 1, 1);
						const fg = luminance();
						return [
							selector,
							(Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05),
						];
					});
				});
			for (const [selector, ratio] of ratios)
				assert.ok(
					ratio >= 4.5,
					`${theme}/${paper} ${selector} contrast ${ratio.toFixed(2)}`,
				);
		}
	}
});

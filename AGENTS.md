# Repository Guidelines

Guidance for AI coding agents (Claude Code, Codex, etc.) working in this repository. This is the only agent-instructions file; the former `CLAUDE.md` has been folded into it, so do not add a separate `CLAUDE.md`.

## Project Overview

This repository is 雪穗博客 (yiyu14.top), a personal blog running the Firefly theme — Astro 7 with Svelte 5 islands, Tailwind CSS 4, TypeScript 6, and Biome for formatting and linting. Content lives in `src/content/posts/`; all site behaviour is configured through TypeScript modules in `src/config/`. Pushing to `main` deploys the site through Cloudflare Pages.

## Project Structure & Module Organization

Astro routes, layouts, and reusable UI live in `src/pages/`, `src/layouts/`, and `src/components/`. Keep site configuration in `src/config/` and matching definitions in `src/types/`. Prefer imports from `@/config`. Place source images in `src/assets/` and directly served files in `public/`. The Vue dashboard lives in `admin/`. The Worker API and D1 migrations live in `server/` and `server/db/migrations/`.

## Build, Test, and Development Commands

Use Node.js 22.23.0 or later. Install dependencies with `pnpm install` from the repository root.

- `pnpm dev` starts Astro at `http://localhost:4321`. Use `pnpm admin:dev` for the dashboard.
- `pnpm check` runs Astro diagnostics. `pnpm type-check` checks TypeScript in `src/`, `scripts/`, and `server/`.
- `pnpm test` runs search and statistics regression tests with Node's test runner and in-memory SQLite.
- `pnpm build` builds the dashboard, generates assets, renders Astro pages, and indexes them with Pagefind. Use `pnpm preview` to inspect the result.
- `pnpm test:build` checks the generated pages, feeds, dashboard assets, and search index in `dist/` after a full build.
- `pnpm format` and `pnpm lint` write Biome changes to `src/`, `scripts/`, `server/`, and `tests/`. Review the diff.
- `pnpm new-post my-post` scaffolds a post. Use `pnpm new-dynamic` for a microblog entry.
- `pnpm lqips` regenerates tracked image placeholders in `src/constants/lqips.json`.

## Architecture

### Astro + Svelte Hybrid

- `.astro` components for static content and layouts
- `.svelte` components for interactive UI (search, settings, pagination, archive), mounted with `client:load` or `client:visible`
- Swup.js handles SPA-like page transitions with multiple container targets

### Configuration-Driven

All features are toggled through TypeScript files in `src/config/`, exported via the barrel at `src/config/index.ts`. Key modules: `siteConfig.ts` (site settings, theme, pagination), `sidebarConfig.ts` (layout and widget order), `backgroundWallpaper.ts`, `musicConfig.ts`, `profileConfig.ts`, `navBarConfig.ts`, `friendsConfig.ts`, `commentConfig.ts`, `analyticsConfig.ts`, `fontConfig.ts`, `provenanceConfig.ts` (text provenance labels shown next to post meta).

### Layout System

- `Layout.astro` — base HTML shell (head, body, theme init, analytics, Swup hooks)
- `MainGridLayout.astro` — page grid with sidebar(s), navbar, wallpaper, footer

### Scroll Performance Constraints

Scroll-linked work in `src/utils/` is rAF-throttled and must stay cheap on mobile — do not regress these:

- `fullscreen-wallpaper-utils.ts` — fullscreen title fade and blur ramp. The blur value `--fullscreen-blur` is quantized to 2px steps and the max blur (`--overlay-blur`) is cached; avoid per-frame `getComputedStyle` or continuous full-screen `filter: blur()` writes, since each change re-rasterizes the viewport on mobile.
- `grid-layout-utils.ts` — `updateSidebarStickySpacing()` runs on every scroll and must not read layout (`offsetHeight` etc.). The sidebar top-container visibility is cached by `refreshSidebarStickyState()`, which only runs on init and navigation.
- The fullscreen blur ramp can be disabled per device via `backgroundWallpaper.fullscreen.blurRamp.enable.{desktop,mobile}`.

### Content Collections

Defined in `src/content.config.ts`:

- `posts` — blog posts (`.md`/`.mdx`) with frontmatter: title, published, tags, category, draft, pinned, password, comment, series, provenance, and so on.
- `dynamic` — microblog entries with `published`, `pinned`, `location`, `provenance`.
- `projects` — project showcase data with `title`, `published`, `order`, `description`, `image`, `tags`, `link`, `status`.
- `spec` — special pages (about, guestbook).

### Key Directories

- `src/components/` — grouped by domain: `analytics/`, `comment/`, `common/`, `controls/`, `features/`, `layout/`, `misc/`, `pages/`, `widget/`
- `src/plugins/` — custom remark/rehype plugins (Mermaid, PlantUML, KaTeX, GitHub cards, reading time, wiki links, etc.)
- `src/i18n/` — keys in `i18nKey.ts`, language files in `languages/*.ts`, lookup via `translation.ts`
- `src/utils/` — content sorting, crypto for encrypted posts, date formatting, image processing/LQIP, TOC generation
- `scripts/` — build-time utilities (`generate-lqips.ts`, `generate-vndb-covers.ts`, `subset-fonts.ts`, `new-post.js`, `new-dynamic.js`)

### Path Aliases (tsconfig.json)

`@components/*`, `@assets/*`, `@constants/*`, `@utils/*`, `@i18n/*`, `@layouts/*` → `./src/<dir>/*`; `@/*` → `./src/*`

## Build Pipeline

The build runs `npm --prefix admin run build` → `generate-github-card-data.ts` → `generate-lqips.ts` → `generate-vndb-covers.ts` → `astro build` → `prune-pio-assets.ts` → `subset-fonts.ts` → `minify-inline-scripts.ts` → Pagefind.

LQIP data is generated into `src/constants/lqips.json` and committed — regenerate with `pnpm lqips`. `generate-vndb-covers.ts` downloads VNDB cover art into `public/vndb-covers/` (gitignored) and no-ops unless `siteConfig.vndb` has a `userId`, `downloadCovers: true`, and `mode: "static"`. `prune-pio-assets.ts` deletes unused 看板娘 assets from `dist/` after the build (Live2D, Spine, or all of `dist/pio` depending on which widgets are disabled).

## Coding Style & Naming Conventions

Biome is the formatter and linter: tabs for indentation, double quotes for JavaScript/TypeScript strings. Keep Astro and Svelte components in `PascalCase` (`PostCard.astro`, `Search.svelte`), config modules in `camelCase` ending with `Config.ts`, and utilities in descriptive kebab case such as `date-utils.ts`. Keep `src/types` aligned with `src/config`. Avoid unrelated formatting churn.

## Testing Guidelines

Run `pnpm check`, `pnpm type-check`, `pnpm test`, `pnpm build`, and `pnpm test:build` before submitting changes. Name regression tests `tests/*.test.mjs`. For local API tests, run `pnpm db:migrate:local` and `pnpm exec wrangler dev --local` after building. Check direct loads and Swup navigation on desktop and mobile with `pnpm dev` or `pnpm preview`. Include screenshots for UI changes.

## Commit & Pull Request Guidelines

Use Conventional Commits, matching the current history: `feat: ...`, `fix: ...`, and `chore: ...`. Keep commits and PRs focused on one concern. PRs should include a concise summary, linked issues when relevant, validation commands run, and screenshots for UI changes.

## Security & Configuration Tips

Do not commit secrets, tokens, or service keys in config files. Keep deployment-specific settings in the target platform environment, and review generated files such as `dist`, `src/constants/lqips.json`, and `src/constants/icons.ts` before committing them.

## Deployment

Pushing to `main` triggers deployment. Static output goes to `dist/`. The Worker entry point and D1 bindings are configured in `wrangler.jsonc`. Use `pnpm exec wrangler deploy --dry-run` to verify bundling locally.

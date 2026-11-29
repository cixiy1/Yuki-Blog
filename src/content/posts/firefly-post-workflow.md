---
title: 给 Firefly 博客加一篇文章：路径、frontmatter、附件、本地预览
published: 2026-11-29
description: 放对目录、写对六个字段，4331 端口能直接看到 200。
tags:
  - Astro
  - Firefly
  - 博客
category: 技术
slug: firefly-post-workflow
---

文章没出现，九成不是 Markdown 写错了，是路径或 frontmatter。这个仓库的 content collection 用 glob loader 扫 `src/content/posts`，类型不对就在构建期报错，url 不对就在 dev 期 404。先按下面四条核一遍，再开始写正文。

## 一、先确认目录，再动笔

文章放 `src/content/posts/` 下，`.md` 和 `.mdx` 都收。loader 的配置在 `src/content.config.ts`：

```ts
pattern: ["**/*.{md,mdx}", "!_templates/**"],
base: "./src/content/posts",
```

两层匹配，第二行把 `_templates/` 排掉了，模板放进这个目录不会进站点。文件名和 slug 我习惯写成同一个值：`adobe-activation-tool.md` 配 `slug: adobe-activation-tool`，URL 就是 `/posts/adobe-activation-tool/`。

**尾斜杠不能省。** `getPostUrlBySlug` 返回的是 `/posts/${slug}/`，dev 服务器不做补全：同一篇文章，带斜杠返回 200，不带返回 404，404 页面 4630 字节。我一开始就是漏了斜杠，白白翻了两遍路由代码。

## 二、frontmatter 六个字段

| 字段 | 类型 | 我这篇的值 | 影响 |
| --- | --- | --- | --- |
| title | 字符串 | 给 Firefly 博客加一篇文章… | 页面标题、卡片 |
| published | 日期 | 2026-11-29 | 排序、时间显示 |
| description | 字符串 | 放对目录、写对六个字段… | 卡片摘要、og:description |
| tags | 列表 | Astro / Firefly / 博客 | 标签页聚合 |
| category | 字符串 | 技术 | 分类页归类 |
| slug | 字符串 | firefly-post-workflow | 决定 URL |

`published` 在 schema 里是 `z.date()`，写 `YYYY-MM-DD` 由 Astro 转成 Date；`description` 超过 30 字，卡片会被截断。除此之外的字段都有默认值：`draft` 默认 `false`、`comment` 默认 `true`、`pinned` 默认 `false`，不写就是关、开、不置顶。

## 三、封面放 images，附件放 public/files

封面走 `image: ./images/adobe-activation/cover.jpg`，文件在 `src/content/posts/images/adobe-activation/cover.jpg`。路径按 posts 目录解析，不是按 `.md` 文件解析。渲染完在 HTML 里 `grep` 得到两处引用，封面图和 og:image 都拿到了。

附件不进 content，放 `public/files/`，访问路径就是 `/files/文件名`：

```bash
mkdir -p public/files
cp ~/Downloads/adobe-activation-tool-kit.zip public/files/
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' \
  http://localhost:4331/files/adobe-activation-tool-kit.zip
# 200 5849
```

正文里写 `[下载](/files/adobe-activation-tool-kit.zip)`。文件在 `public/` 下，构建时原样拷进 `dist/`，不加哈希、不加前缀。

## 四、本地预览只允许一个实例

`pnpm dev` 起 Astro，默认端口 4321。第二次执行会被直接拒绝：

```text
$ pnpm dev --port 4399
Another astro dev server is already running.
  URL: http://localhost:4331
  PID:  98101
```

exit code 1。Astro 在 `.astro/` 目录里记了当前实例，第二个进程启动时读到记录就退出，不管你的 `--port` 传了什么。这时换端口重试没用，先复用已有实例：

1. `lsof -nP -iTCP -sTCP:LISTEN | grep node` → 看到 `[::1]:4331` 在监听。
2. `curl -s -o /dev/null -w '%{http_code}' http://localhost:4331/posts/<slug>/` → 200 说明旧实例还活着，直接开浏览器。
3. 真要重启，`npx astro dev stop` 后再 `pnpm dev`。

有两点容易踩：服务绑在 `[::1]` 上，`curl 127.0.0.1:4331` 会得到 `000`（连不上），用 `localhost`；改完正文 dev 会热更新，但新加的文件如果目录不存在，要重启才认。

## 五、提交前跑一次 build

`pnpm build` 是八段流水线：admin 子项目 → GitHub 卡片数据 → LQIP → VNDB 封面 → `astro build` → 清理 pio 资源 → 字体子集 → Pagefind 索引。frontmatter 类型错误在 `astro build` 那一步抛，dev 阶段不一定会拦你。

只想快筛类型：`pnpm check`。`astro build` 成功后再看 `dist/posts/<slug>/index.html` 有没有生成，这是最硬的验证。

## 已知边界

1. 我没跑完整的 `pnpm build`，只验证了 dev 渲染：`/posts/adobe-activation-tool/` 返回 200，`<title>` 是文章标题，封面路径在 HTML 里出现两次。
2. 部署走 Cloudflare Pages，push `main` 才触发，这条链路我没验证。
3. `slug` 省略时 URL 具体怎么回落到文件路径，没实测；稳妥做法是显式写 `slug`。

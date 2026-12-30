# 在 Markdown 文章中插入交互实验

正文仍写在 `src/content/posts/*.md`。标题、公式和表格由博客渲染。需要交互的位置另起一行插入 iframe，上下各留一行空白。下面的写法直接引用 CTM 教程的第二个实验。

```md
增加查询参数，观察第一行的读取比例怎样变化。

<iframe data-article-embed title="改变查询参数" src="/embeds/ctm-head-learning/lab-2.html" width="100%" height="355" sandbox="allow-scripts" loading="lazy"></iframe>

参数变成 0.25 时，第一行的读取比例约为 73.11%。
```

## 新增实验

1. 在 `src/embeds/` 下新建目录，例如 `my-demo`。把正文片段写进 `example.html`，省略 html、head 和 body 外壳。每个片段会生成一份独立页面，对应 `/embeds/my-demo/example.html`。
2. 同目录的 `embed.css` 和 `embed.js` 可选。该组所有片段共用它们。脚本启动时先检查对应控件是否存在。使用普通浏览器脚本，构建器会把两份文件直接放入页面，避免沙箱跨域加载问题。
3. 在 Markdown 中换成新路径，并为每个实验写具体的 title。height 是加载前的预留高度。页面会按内容变化自动调整，范围为 80 到 4096 像素。正文中仍要保留关键数据和解释，方便订阅读者和禁用脚本的读者阅读。
4. 用 `pnpm dev` 打开文章。在新建动态路由后若首次返回 404，重启开发服务器。检查窄屏、切换主题和站内返回。后台编辑器的预览可能和 Astro 成品不同，以实际文章路由为准。

## 边界

仅将自己维护和审核过的代码放进仓库。保留 `sandbox="allow-scripts"`。子页面只发送尺寸，父页面仅对发信窗口对应的本地嵌入更新高度。文章的草稿或访问权限不自动作用于独立静态资源。嵌入内容和 `public/` 中的附件在部署后可单独访问，请勿放入私密材料。

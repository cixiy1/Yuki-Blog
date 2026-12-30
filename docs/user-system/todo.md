# 用户系统 · TODO

截至 2026-12-30，勾选表示已有实现和本地验收记录。历史条目中的上线记录只适用于当时的版本。本地验收记录与正式发布状态分开核对。功能入口、验证方法与限制见[本地验收说明](acceptance.md)，设计背景见 [design.md](design.md)。

## 待线上或实机确认

- [ ] P2 在正式域名完成一次 GitHub 授权与回调。本地用模拟服务验证了成功与拒绝路径。
- [ ] P4 记录真实提交到站点更新的时间，核对目标区间 1–3 分钟。对照应用版本与 GitHub 提交，单看构建状态无法判断站点是否更新。
- [ ] P5 在实体手机测试说说内嵌评论，核对真实邮箱的回复通知、退订及投递情况。
- [ ] P6.1 在获准的发布环境上传、插入、保存并检查前台图片。当前 GitHub 写入由本地替身处理。
- [ ] P11 在实体设备安装阅读器，验证跨设备同步。本地覆盖了独立浏览器会话、断网重连、冲突和账号切换。

## P0 文档与前置清理

- [x] 需求与设计文档落库（本目录）
- [x] 核实 slug 机制：Astro glob loader 已用 frontmatter `slug` 当 entry.id，不需要改路由
- [x] `src/content.config.ts` posts schema 补 `slug` 声明（只为 `entry.data.slug` 可读）
- [x] `.gitignore` 解开旧管理台的 6 条忽略规则
- [x] 删除 `astro.config.mjs` 里旧的 dev-only Vite 中间件
- [x] 验收：`astro check`、`biome ci ./src`、`pnpm build` 通过，文章 URL 逐条一致

## P1 Worker 运行时骨架

已完成于 `89bb9aa5`。

- [x] `server/index.ts`（Hono 入口）+ `app.ts`：`/api/*` 由 Worker 接，未命中的 API 返回 JSON 404，非 API 路径回落 `env.ASSETS.fetch`
- [x] `wrangler.jsonc` 加 `main`、`assets.binding`、`run_worker_first`、`not_found_handling: 404-page`
- [x] 建 D1 库 `yuki-blog`（`b1a82660-fba5-4586-9799-a73ce5b04ab7`），迁移在 `server/db/migrations/`
- [x] ~~建 R2 桶，绑 `media.yiyu14.top`~~ —— 媒体改走仓库静态文件（见 P6.1），R2 不再是前提
- [x] `GET /api/health`（探 D1，不通返回 503）
- [x] ~~本地三进程开发脚本~~ —— 实际只需要 `astro dev` + `wrangler dev` 两个进程，不做
- [x] 验收：`wrangler dev` 下 health 200、两个静态 JSON 内容与 dist 一致、首页与文章页字节一致、未知路径返回站点 404 页；`deploy --dry-run` 打包 81 KiB

## P2 认证

已完成（`2487d42e` 主链路、`399702b4` GitHub OAuth、登录页随第四步提交），本地验收通过，未部署。

- [x] `server/auth/` 拆成 `lib/` + `middleware/` + `routes/`（原计划的单目录会把算法、中间件、路由混在一起，P5 评论也要中间件）
- [x] 验证码生成、Resend 发送、校验（6 位、10 分钟、只存 hash、attempts 上限 5）
- [x] 会话表与 cookie 签发、校验（32 字节 token 存 sha256、30 天、Secure 按协议推导）
- [x] 角色中间件（user / reviewer / admin），401 与 403 分开
- [x] GitHub OAuth start + callback（HMAC state + cookie 绑定、只认 verified 邮箱）
- [x] 限流（用 `email_codes` 自身计数，一条 SQL 出五个额度）
- [x] 登录页：Worker 直出 `GET /login`，不进 Astro 构建；P3 admin SPA 上线后删
- [x] 验收：注册、登录、刷新保持、退出；401 / 403 分支正确；限流 429；开放重定向兜底
- [x] 线上发信可用：Resend 实测 `sent:true`（`POST /api/admin/mail-test`）
- [x] GitHub 登录在本地以模拟回调验证，生产验收见文首。

## P3 用户中心与编辑器

已完成（`a79fc02d` 骨架、`0ec9d254` 草稿接口、`b842b04e` 列表与编辑器、`48fef3ad` 媒体），本地验收通过，未部署。

- [x] `admin/` Vite + Vue 3 骨架，`base: "/admin/"`，hash 路由，产物落 `public/admin/`（不进 git）
- [x] 路由守卫与登录态注入（401 跳 `/login/?next=/admin/`，登录后跳回）
- [x] 主题跟随：tokens.css 与主站 variables.styl 对齐，共用 localStorage 的 `theme` 与 `hue`
- [x] Vditor 封装：工具栏裁剪、主题联动、上传钩子、资源自托管（只拷 lute/icons/i18n/highlight/katex）
- [x] 「我的文章」列表（全部/草稿/待审/已发布/被退 + 计数 + 状态徽标 + 被退理由）
- [x] 草稿编辑与自动保存（1.5 秒防抖 + Ctrl/Cmd+S），待审与已发布只读
- [x] 草稿图片上传：客户端压缩 → D1 `media_blobs` → `/api/media/<id>` 直出
- [x] 验收：能写能存、刷新不丢、能传图并回填、深浅色正常
- [x] 用户级组件管理，见 P4。
- [x] 页面型文章的实时预览，见 P4。

## P3.5 账号系统重建（2026-11-02，参考 Fatfish-Study-Platform）

已完成，本地验收通过，未部署。详见 design.md 第十二节。

- [x] `0005_accounts.sql`：重建 users（account / password_enc / email_verified_at / session_epoch，status 改 pending/active/disabled/deleted），删 sessions 与 email_codes
- [x] `0006_auth_tokens.sql`：email_verification_tokens / password_reset_tokens / rate_limits + 审计索引
- [x] `server/lib/password.ts`：HKDF + AES-256-GCM，信封 `v1.<iv>.<ct>`，AAD 绑 uid，`PASSWORD_ENC_KEY_PREV` 惰性重加密
- [x] `server/lib/session.ts`：无状态 HMAC cookie，载荷只有 uid/epoch/时间戳；`__Host-` 双轨
- [x] `server/lib/ratelimit.ts`：D1 固定窗口计数，替掉进程内 Map 式的思路
- [x] `server/lib/tokens.ts` / `users.ts` / `audit.ts`：一次性 token 原子消费、用户查询、审计写入
- [x] 认证端点重写：注册 / 登录 / 登出 / 退出所有设备 / me / 验证邮箱 / 重发验证 / 忘记密码 / 重置密码 / 改密
- [x] GitHub OAuth 走三级匹配，去掉占位邮箱
- [x] 前端：登录表单换密码、账号安全块（改密 + 退出所有设备），新增注册 / 找回 / 重置 / 验证四个页面
- [x] sitemap、统计、robots 同步排除新页面
- [x] 验收：注册 202 → 激活自动登录 → 账号与邮箱两种 identifier 登录 → 错密码 401 → 未验证 403 → 禁用 403 → 第 11 次错密码 429 → 篡改 cookie 401 → 封禁后旧票失效

## P3.6 管理端用户管理 + 审计（2026-11-02）

已完成，本地验收通过，未部署。

- [x] `GET /api/admin/users`（q/role/status/page，显式列白名单，响应无 password_enc）
- [x] `GET /api/admin/users/:uid`（附最近 20 条审计）
- [x] `PATCH /api/admin/users/:uid`：禁改自己、禁改任何 admin、禁写 deleted，
      封禁时 `session_epoch + 1` 让旧 cookie 立刻失效，`WHERE status = ?` 乐观并发
- [x] `GET /api/admin/audit`（按 action 筛、分页）
- [x] 管理端 `/admin/#/users` 用户表与 `/admin/#/audit` 审计页
- [x] 验收：未登录 401 / 普通用户 403 / admin 200；改自己 409；提管理员 409；
      停用后其旧 cookie 401、重新登录 403；恢复并改角色 200；写 deleted 400；
      审计按动作筛选可用且 detail 里没有密码

### P3.6.1 补齐增删改查（2026-11-02）

上一版只有「列表 + 改状态/角色」，而且「管理员一律不可改」——站点通常只有一个
管理员，于是那一行永远锁着，看起来就是「下拉点不了」。改法是把「一律禁止」换成
一条可校验的不变式：**任何操作之后至少还有一个 active 管理员**。

- [x] `POST /api/admin/users`：管理员建号（登录名/邮箱/昵称/初始密码/角色/状态），
      复用注册的账号规则、密码策略与 `encryptPassword`（uid 参与 AAD）
- [x] `DELETE /api/admin/users/:uid`：软删除。释放账号名与邮箱（`deleted_<uid>` /
      `deleted+<uid>@deleted.invalid`），清密码与头像，`session_epoch + 1`
- [x] `PATCH` 扩展：`display_name`、`email`（改后 `email_verified_at` 清空）、
      `password`（重置并踢下线）
- [x] 守卫：不再禁改 admin / 禁提 admin；改为 `otherActiveAdmins(uid) === 0` 时拒绝
- [x] 自己那一行：角色/状态/密码仍禁（`self_forbidden`），前端不再摆一个点不动的
      下拉，改成文字 + 「锁」标记 + title 说明
- [x] 前端 `UserEditor.vue`：新建/编辑共用一个右侧抽屉，含资料、权限、重置密码、
      最近审计（中文标签）、删除（输入登录名二次确认）
- [x] 已注销行只读，详情按钮禁用；状态筛选补「已删除」
- [x] 审计新增 `admin.user.create` / `.delete` / `.profile` / `.password`，
      `detail` 白名单补 `field` / `reset` / `uid` / `role`
- [x] 验收（本地 wrangler dev + 本地 D1）：改他人昵称 200；把另一个 admin 降级 200；
      改自己角色 409；新建 201；重复登录名 409；弱密码 400；改邮箱后
      `email_verified=0`；删除后账号名/邮箱释放、再删 409；删自己 409；
      浏览器走完「新建 → 列表出现 → 详情 → 删除 → 列表消失」

## P3.7 站点设置（管理端配置全站，2026-11-02）

已完成，本地验收通过，未部署。设计与落地细节见 `site-config-design.md`。

- [x] `config/site.json` 改为分区文档（site / profile / music / friends / banner / announcement）
- [x] 六个 config 模块接覆盖层：`siteConfig` / `profileConfig` / `musicConfig` / `friendsConfig` / `backgroundWallpaper` / `announcementConfig`
- [x] `src/utils/deep-merge.ts` + `src/config/site-overrides.ts`：只合并 patch 里真实存在的键，数组整体替换
- [x] `0007_site_config_versions.sql`：发布历史表
- [x] `server/lib/site-config.ts`：嵌套白名单 `CONFIG_SPEC`（含 list 类型）、草稿/已发布读写、密钥加密存取
- [x] `server/routes/site-config.ts`：公开热字段接口 + 草稿/发布/回滚/立即应用/密钥六组端点
- [x] `server/lib/github-contents.ts`：Contents API 写文件（GET sha → PUT，冲突报 409）
- [x] `src/pages/site-defaults.json.ts`：构建期导出六分区默认值，给管理端当表单底座
- [x] 管理端 `/admin/#/settings` 九组 tab + 字段级热/冷标记 + 列表编辑器 + 状态卡 + 版本历史
- [x] 热通道：`src/utils/hot-config.ts` 运行时改 `--hue` 与 `data-wallpaper-mode`，`hueAuto` / `wallpaperModeAuto` 区分「热配置」与「访客自选」，`yb-hot-hue` 同步设置面板；管理端保存后自动 apply 热字段
- [x] 移除占位的「站点管理」页
- [x] 验收：六分区覆盖均进构建产物；接口 13 项（六分区保存、未知分区/字段、类型、越界、枚举、列表项、列表上限、立即应用、无令牌 412、公开接口只吐热字段）；浏览器 16 步（含列表增删移动、保存不丢、热色相跨刷新保持、访客自选不被覆盖）
- [x] 发布链路需要 fine-grained PAT —— 线上 `site.secrets.github_token` 已可写，审核通过能直接提交
- [x] 结构设置覆盖导航、左右侧栏、移动端组件与书签分组。追番与游戏页可设置公开账号和更新方式。

## P3.8 个人中心与交互

- [x] **账号设置独立成页**：`/me/profile/`（`src/components/user/ProfileEditor.astro`）+
      `PATCH /api/me/profile`，改昵称、头像链接、简介；账号 / 邮箱 / UID 只读展示。
      - 校验：昵称 1–32 字；头像只收 `https` 外链与以 `/` 开头的站内路径（`http` 会混合内容、
        `data:` 会把库撑大），空串即清空；简介 ≤200 字。`session_epoch` 不动。
      - `SessionUser` 补 `bio`，`/api/auth/me` 一并返回；审计动作 `user.profile.update`。
      - 入口在个人中心账号信息下方，样式与「写文章」等卡片一致。
- [x] **改密码并入同一页**：`POST /api/auth/password`（当前密码 + 新密码 + 确认框），
      改完 `session_epoch + 1` 踢掉其它设备，当前浏览器原地续票。个人中心原来那张单独的
      「修改密码」卡已删，入口只留一处；GitHub 登录、从没设过密码的，当前密码可留空。
      - ⚠️ 同一容器里放两个 form 时，submit 监听要绑在具体 form 上。绑在容器上会把密码表单的
        提交一起收走，改密与保存资料并发，后者带着旧 epoch 换回 401「请先登录」。
- [x] 改邮箱（`fc029dde`）：`POST /api/auth/change-email` 复验当前密码 → 发确认信到**新**地址，
      点确认后换绑并同步 `email_verified_at`；旧地址另发一封「邮箱已更换」告知信。
      换邮箱分支不改会话、不动 `session_epoch`。资料页「更换邮箱」区块（无密码账号隐藏）。
- [x] `/me/profile/` 可上传头像，从个人媒体库选择图片，或填写站内地址和 HTTPS 外链。
- [x] 管理端右侧抽屉改成居中弹窗（`fc029dde`）：遮罩 + 居中卡片（`min(32rem, 92vw)`，
      `max-height: 90vh` 内部滚动），Esc 与点遮罩关闭，关闭后焦点回触发按钮；新建与编辑共用一套。

## P4 审核与发布

- [x] ~~`inbox/` 目录约定~~ —— 没采用。通过时直接写 `src/content/posts/<slug>.md`，一次 commit；
      旧数据的 `repo_path` 可能是 `inbox/...`，读取时兼容即可
- [x] 用户组件在 `/admin/#/components` 管理，管理员审核版本后生成 `src/components/user/<uid>/` 下的文件。子组件路径须解析到本人的目录。
- [x] 沙箱 iframe 支持 Markdown、HTML 与 `yuki-page` 的即时预览，可切换宽度与主题。原生 MDX 和 Astro 组件要经构建确认。
- [x] 审核队列 UI：列表只给标题/摘要/字数，点标题或「看正文」进 `#/review/<id>` 读全文
      （`GET /api/admin/review/:id` 返回正文与 meta，正文用 Vditor 静态预览渲染，深浅主题跟着切）
- [x] 通过：写 `src/content/posts/<slug>.md` → 一次 commit（`putRepoFile`），不经过 `inbox/`
- [x] 退回：写理由、作者可见
- [x] 划词批注（`post_notes`）：审核员选中正文任意一段写建议，正文高亮并标序号，
      作者在编辑页顶部「审核意见」卡里按条看到引用与建议；通过时清空批注
      - 作者侧正文同步高亮：用 CSS Custom Highlight API（`::highlight(yb-review-note)`）给被划的
        句子染色，点一下弹出批注气泡；点卡片里的某条会滚到对应高亮。**不往 DOM 插 `<mark>`**——
        编辑器保存时读的是 DOM，插标签会被序列化进 Markdown。引用找不到时提示换个说法。
- [x] 新稿待审邮件提醒：收件人在「站点设置 → 集成 → 发信 → 管理员邮箱」配置（可填多个，
      留空回退到所有启用中的管理员与审核员账号），提交审核时异步发出，同一篇 10 分钟内不重复提醒
- [x] 作者撤回审核：待审稿在「我的文章」或编辑页直接撤回成草稿继续改，不用等退回；
      撤回同时给审核人发一封「不用再审」，并清空提醒时间戳，改完重提必发新提醒
- [x] 通过时回信给作者：审核页「通过并发布」先展开备注框（可留空），确认后异步发一封
      「已通过」到作者邮箱，备注作正文；作者没填邮箱则提示发不出去，通过本身照常完成
- [x] GitHub API 封装（token 从 secret 取，Contents API + 批量 tree 提交）
      - 单文件写走 Contents API（`putRepoFile`，发布链路在用）
      - 多文件合并走 Git Data API（`putRepoFiles`：ref → blobs → tree → commit → 移动分支），
        非快进映射成 409
- [x] `/admin/#/deployments` 对照主分支、GitHub 检查和站点 `/build.json`，未取得版本时显示未知状态。
- [x] 本地已验证审核、模拟提交和构建后的前台内容。生产发布时长见文首。

## P5 评论（第一版已完成）

**运行方式先说清楚**：评论只在 D1，**不进构建**。前端每次进文章页现拉，审核与开关改完立即生效；
只有改评论组件代码才需要重新部署。`config/site.json` 里没有评论相关配置，别往里加。

- [x] 评论表 `0011_comments.sql`：`target`（文章 slug / `guestbook` / `dynamic:<路径>`）+ `parent_id`
      一层嵌套 + 游客昵称；`0001` 里那张占位表是空的，直接 DROP 重建。
      `guest_email_hash` 列留着兼容老数据，但**现在不收邮箱**（没人核验，存了也认不了人）
- [x] 接口 `server/routes/comments.ts`：`GET /api/comments?target=`（列表 + 运行配置 + 当前访客）、
      `GET /api/comments/count?targets=`、`POST /api/comments`、`DELETE /api/comments/:id`；
      管理端 `GET/POST/DELETE /api/admin/comments*` 挂在 reviewer 权限下
- [x] 审核开关：`enabled` / `requireApproval` / `allowGuest` / `maxLength` / `rateSeconds`
      存 `settings` 的 `comments.config`，管理端改完下一次请求即生效（不走站点配置的发布通道）。
      **入口在「站点设置 → 评论」**，`#/settings/comments` 可直接落到那一组。
      `allowGuest` 在界面上是二选一：「游客身份发送」/「仅登录」，后者游客只看得到
      一句提示和登录入口，不给编辑器
- [x] 默认先发后审（发出即显示）；站长与审核员发言同样直接 approved。
      「先审后发」是可选开关，管理端打开后新评论才进 pending
- [x] 反刷：同一 IP 最小间隔（默认 20 秒）+ 每小时 20 条，复用 `rate_limits`；IP 只存 HMAC
- [x] XSS：正文存 Markdown，客户端 `marked` 解析后**按白名单重建 DOM**（不用 innerHTML，
      也不用 sanitize-html 那种 Node 向的包）。`script/img/iframe` 整棵丢弃，`href` 只放行
      `http(s)/mailto/站内路径`——`javascript:` 链接会被剥成纯文本
- [x] 文章页、留言板、说说三处接入：`Comment/index.astro` 加 `self-hosted` 分支；
      说说 iframe 用 `?path=` 拼成 `dynamic:<路径>`
- [x] `commentConfig.type` 已切到 `"self-hosted"`；想换回 giscus/twikoo 改这一行即可（要重新构建）
- [x] 管理端 `#/comments`：待审/已通过/已拒绝/全部、按 target 筛选、通过/拒绝/删除；
      开关不在这里，按钮直接跳到「站点设置 → 评论」，同一个开关不留两处入口
- [x] 游客凭证：游客没有 uid，评论发出去原本谁都删不掉（连他自己）。发表时服务端返回一次
      32 字节令牌，摘要存 `comments.guest_token_hash`（`0012`），原文由浏览器 localStorage 保管，
      删除时走 `x-comment-token` header 比对。
      **不用邮箱做认领**——邮箱从没核验过，填别人的地址就能接管别人的评论。
      已知限制：换设备/清缓存即失效，这是没有账号的必然代价，不做补救。
- [x] 在窄屏浏览器测试说说 iframe 与 `?path=` 下的发表和待审状态。
- [x] 登录用户可以关闭回复通知。回复通过审核后，才向已验证且允许通知的邮箱发送，重复审核不重复发送。
- [x] 游客凭本机凭证查看本人待审内容、编辑或删除评论。编辑后按审核设置处理。
- [x] 文章卡片批量读取已公开评论数，收到响应前不预填计数。
- [x] 管理端侧栏按权限显示待审稿件与评论数量。
- [x] 迁移远端 D1：`0011_comments`、`0012_comment_guest_token` 已 apply

## P6 管理端其余模块

- [x] 用户管理（列表、新建、改资料/角色/状态、软删除）
- [x] 组织管理 —— 见 P2.5
- [x] 说说管理 `/admin/#/dynamic`
- [x] 项目管理 `/admin/#/projects`
- [x] 友链管理 `/admin/#/settings/friends`，支持标签、头像与链接编辑。
- [x] 媒体库（文件管理系统，见 P6.1）
- [x] 站点配置编辑（含密钥写入，只写不回显）—— P3.7
- [x] 审计日志 —— P3.6，管理端 `#/audit`
- [x] 本地验证管理端读写、过期版本冲突及审计记录。仓库写操作使用模拟 GitHub 接口。

### P6.1 文件管理系统（媒体库，同 WordPress 的「媒体 → 媒体库」）

仓库媒体使用构建快照、GitHub 目录与最近变更记录。个人媒体沿用 D1。
外链登记地址和归属，文件本身仍由原站托管。

- [x] 媒体库页 `/admin/#/media`：网格 + 搜索 + 按来源筛选（站点静态 / 文章内嵌），
      每项显示缩略图、文件名、格式、大小；点开详情看路径、引用写法、引用它的文章。
      支持分页、尺寸显示和宽高筛选。
- [x] **索引文件系统**，不新建一套存储。扫 `public/assets`、`public/gallery`、
      `public/files`、`src/content/posts/images`；跳过 `public/pio`（live2d 贴图）、
      `public/admin`（构建产物）、`public/favicon`
      - [x] 列出本人 D1 `media_blobs` 历史文件，保留旧地址。
      - [x] 登记、检索和复用本人的外链，按账号去重。
- [x] 文件索引走构建期快照（`src/pages/api/media-index.json.ts` → `dist/api/media-index.json`），
      Worker 读快照不扫仓库；「刷新索引」走 `GET /git/trees?recursive=1` 现拉一份
- [x] 上传：拖拽 / 粘贴 / 选文件，客户端压缩后写仓库（`public/assets/uploads/<yyyy>/<mm>/`），
      多文件合并成一次提交。文件名是 `<词干>-<内容摘要8位>.<ext>`，同一张图重复传会复用
- [x] **统一选择器弹窗**（`MediaPickerDialog.vue`）：三个入口——从库选 / 上传新图 / 外链。
      已接：封面图（编辑页属性栏）、编辑器插图（工具栏「从媒体库插图」）
      - [x] 个人头像和友链头像已接入媒体选择。
- [x] 选择后回填可直接用的路径：仓库静态图给 `/assets/...`；文章内嵌图给相对路径，
      按文章所在目录深度补 `../`（子目录文章也能用）；外链原样写入
- [x] 删除前检查引用。仍有引用时返回 409，仅显示可公开的文章名称。
      需要管理员权限才能删除仓库媒体。
- [x] 本地已走通上传、选图、插入、审核和构建，浏览器验证图片加载。真实仓库写入见文首。

已知约束：

- GitHub Contents API 单文件上限 100 MB，单目录条目上限 1000，超出要分目录
- 上传即一次 commit，等于一次构建；批量上传必须合并成一次提交
- `raw.githubusercontent.com` 只适合当预览源，长期直出仍走站点域名的静态产物
- 图片进仓库会把仓库越撑越大，需要考虑上限与清理策略（先按 5 MB/张、2000 张两条线卡）
- 原计划用 R2 存媒体（P1 那条），改走仓库静态文件后 R2 不再是前提，可不做

## 已确认的设计选择

- [x] 评论是否也要审核 —— 做成开关：先审后发 / 先发后审，管理端可切
- [x] 审核员怎么产生 —— 管理员手动指定；组织可向管理员申请审核自己成员文章的权限（`orgs.can_review`）
- [x] 组织是协作组还是分类 —— 两者都是，但独立成页，另开维度，不复用 frontmatter 的 category
- [x] 文章可以使用 `yuki-widget` 引用已发布组件，组件内部的相对导入限制在本人目录。
- [x] 旧 dev 中间件删还是改 —— 已删（鉴权只比对时间戳，可伪造）
- [x] 历史发信地址为 `mail@yiyu14.top`。线上回复邮件投递另行核验。

## P2.5 组织与邀请（2026-11-17 落地）

组织是「一块带页面的归属」，同时决定两件事：谁能读我的文章、谁跟我一起改稿。
**已上线**，迁移 `0015`（`org_invites` 表 + `orgs.cover`）。

- [x] 组织 CRUD：`server/lib/orgs.ts` + `server/routes/orgs.ts`。建组只开给管理员
      （站主一个人维护，谁都能建就会堆出一堆空组）；改名称/简介/封面给主人与组织管理员
- [x] 成员：用 0001 就有的 `org_members`。角色 owner / admin / member；
      最后一位主人不能被移出、也不能被降级——没人管的组谁都改不了
- [x] 邀请要过一道「同意」：建票 → 发信 → 站内落地页 `#/orgs/invite/<token>` 接受或拒绝。
      票 7 天过期，撤回即失效；`(org_id, uid, status='pending')` 唯一，重复邀请回 409
- [x] 等对方确认的邀请常驻管理端「组织」页顶部，不依赖邮件：信发不出去也能进组
- [x] 主站 `/orgs/` 与 `/orgs/<slug>/`：构建期渲染。组织名/简介/封面来自仓库里的
      `config/orgs.json`，保存组织时自动同步（一次提交 = 一次构建）
- [x] 文章 frontmatter 加 `org`（写 slug）。草稿记 `posts.org_id`，发布时由
      `buildPostFrontmatter` 折成 `org` 字段
- [x] 渲染：文章页元信息加组织徽标（`PostMeta.astro`）、导航「文章 → 组织」
- [x] 组织可见：`visibleTo` 里写 `org:<slug>`。构建期只把 slug 塞进
      `protected-posts.json`，Worker 判定时仅这条路径查一次 D1（按账号的名单仍然零查询）
- [x] `POST /api/collab/invite-org` 批量发出待确认的邀请，可选择自动邀请后续成员。上限 8 人。
- [x] 审计：`org.*` 系列（沿用 0001 定下的动作名，新增 `org.delete` /
      `org.member.role` / `org.invite.decline`）

当前权限与边界

- [x] 组织申请由站点管理员审批。获批组织的所有者和管理员只可审核本组成员的待审稿件，排除本人和本人参与共创的稿件。
- [x] 分类和归档支持按组织筛选公开文章，例如 `/archive/?org=lab`。
- 改名要等一次构建；**slug 不能改**——它写在文章 frontmatter 里，改了等于换了个组织
- 删组织不动文章：`posts.org_id` 置空，frontmatter 里的 `org` 留着，页面上当没配
- 没配 GitHub 令牌时「保存组织」只更新 D1，`/orgs/` 要等下次手动推送；
      接口会回 `site.warning` 把这件事说清楚
- 自动邀请启用后，新成员仍须接受邀请。离组时收回组织授予的权限，独立邀请单独管理。

## P7 文章共创（2026-11-17 第一版）

首次上线版本使用迁移 `0013` 和 `0014`。本轮确认流程、协作状态和冲突处理以本地验证为准。

范围是「草稿 + 已发布文章」两种都覆盖：草稿改的是 D1 里的 `posts.body`，
已发布文章改的是仓库文件（保存即一次 commit，与管理员走同一条路径）。

- [x] `0013_post_collaborators.sql` 建立协作表。后续引入独立的草稿和仓库权限范围，
      防止草稿阶段邀请自动取得已发布文件的写入权限。
- [x] `server/lib/collab.ts`：成员查询、`canEditPost`（管理员 / 作者 / 协作者）、
      `canManageCollaborators`（只给管理员与作者）、邀请与撤销（撤销是置 `revoked` 留痕，不删行）
- [x] `server/routes/collab.ts`：`GET /api/collab?slug=`、`POST /api/collab/invite`、
      `POST /api/collab/revoke`。slug 走 query 不走路径参数——子目录文章的 slug 本身带 `/`
- [x] 权限改造：草稿详情/保存/批注改走 `findEditable`（自己的 + 共享的）；
      仓库文章 `GET/PUT /api/me/repo-posts` 从「仅管理员」放宽到「管理员 + 这篇的协作者」；
      删除、提交审核、撤回仍只属于作者本人
- [x] `/api/me/posts` 带上「共享给我」的草稿与仓库文章（`shared: 1` + 原作者昵称），
      管理端列表打虚线「共享给我」徽标
- [x] **乐观锁**：`0014` 给 `posts` 加 `rev`，保存时带 `base_rev`，不一致回 409 `stale`。
      不能用 `updated_at` 比对——`datetime('now')` 只到秒，自动保存 1.5 秒一次，
      两人的改动常常落在同一秒里，比不出来（第一版就是这么写的，实测冲突漏判）
- [x] 管理端：`CollabDialog.vue`（邀请 / 移除 / 人数上限 8）、编辑页页头「协作」入口与人数徽标、
      共享稿的说明条。协作者看不到「提交审核 / 发布 / 删除」——服务端也拦着，按钮只是别摆出来
- [x] 审计：`post.collab.invite` / `post.collab.revoke`
- [x] 邮件通知：邀请与撤销协作时给被邀请人发一封信（`server/lib/collab-notify.ts`），
      结果回给前端 `mail: sent | no_email | no_mailer | failed`，对话框照实际情况提示。
      发信通道没配时是 `no_mailer`，邀请本身仍然成功——邮件只是附带的提醒

本轮补充（迁移 `0020`）

- [x] 显示活跃编辑者、光标与选区。草稿按版本号检测冲突，非重叠修改可合并，重叠部分由编辑者选择。仓库文章按文件 SHA 检查并发修改。
- [x] 邀请需对方接受后生效，也可以拒绝或撤销。待确认邀请占用名额。
- 邮件失败不影响邀请结果：对方账号没填邮箱是 `no_email`，站点没配发信通道是 `no_mailer`
- 已发布文章的协作编辑会直接提交仓库。草稿发布后需要重新授权。
- 撤销只影响后续访问：对方已经打开的编辑器里仍留着正文，再保存会被 401/403 挡回
- [x] 整组邀请可选后续自动邀请，详见 P2.5。

## 博客功能路线图

目标是把博客逐步建设为个人知识库、研究档案和作品展示平台。星级表示功能优先级，P8–P11 表示建议的开发阶段。

以下 22 项已在本地实现。在线实验室包含四个演示，按一项功能统计。验证范围和试验数据来源见[本地验收说明](acceptance.md)。

### P8 第二阶段 · 内容管理与阅读记录

- [x] **文章版本管理** ★★★★★　记录每次保存的作者与时间，支持查看历史版本、对比差异和一键回滚。回滚生成新版本，保留原有历史。
- [x] **私人知识库** ★★★★　支持个人笔记、私密文章和指定成员共享。撤销授权后，正文、附件、搜索结果和预览同步收回访问权限。
- [x] **阅读进度同步** ★★★★　按账号和文章记录阅读位置，同步收藏和阅读历史，在其他设备打开时可继续阅读。正文修改后优先定位到原章节。
- [x] 收藏与稍后阅读。支持建立阅读清单、标记已读、移除收藏，并与阅读历史分开管理。
- [x] **数据分析中心** ★★★★　按时间范围查看热门文章、访问趋势、来源、阅读完成率和访客地域。说明统计口径，地域仅展示汇总数据。
- [x] 站点健康检查。构建时检查失效链接、缺失图片和孤立文章，报告源文件及位置，区分暂时超时与确认失效。

### P9 第三阶段 · 知识组织与研究档案

- [x] 数字花园。支持按知识成熟度筛选，展示双向链接、反向引用并推荐相关文章。
  - 🌱 萌芽表示初步想法。
  - 🌿 生长表示研究仍在进行。
  - 🌳 成熟表示已有完整论证。
  - 🍂 归档表示停止维护。
- [x] **知识图谱** ★★★★★　根据文章链接、标签和引用生成交互式关系图，支持查看局部关系、筛选节点和跳转原文。图中只展示读者有权访问的内容。
- [x] **研究档案** ★★★★★　按课题汇总研究问题、假设、方法、实验数据、结论、局限和后续进展，关联论文、代码、数据集与演示。
- [x] **项目时间线** ★★★★★　按项目自动关联版本发布、开发日志和相关文章，按时间排列并链接到原始记录。
- [x] 个人成长时间轴。按年汇总文章、项目、比赛、奖项和技术栈变化，自动提取已有记录，支持手动补充和控制生活记录的可见性。
- [x] 文章导出与引用。支持导出 PDF、Markdown，生成 BibTeX 与 GB/T 7714 引用，核对作者、标题、日期及原文地址。

### P10 第四阶段 · 实验室与智能检索

- [x] 在线实验室（Labs）。建立实验目录与独立演示页，每项关联源码、论文、开发日志和视频。每个演示都能从目录直接访问。
  - [x] CTM 神经网络实验可视化
  - [x] 北校区三维模型浏览
  - [x] 机器人视觉与导航演示
  - [x] 自制算法交互实验
- [x] **全站智能搜索** ★★★★★　结合关键词和语义检索，支持自然语言查询及按标签、日期、研究方向筛选。结果显示命中段落并定位到原文。
- [x] 博客 AI 助手。仅索引公开文章，回答附原文引用，区分实验结果与作者观点。资料不足时说明缺口，文章撤回或转为私密后从索引与回答缓存中移除。
  - 用「Yuki 对 CTM 持续认知有什么看法？做过哪些相关实验？」验收，核对每个结论的出处，并确认私密文章的标题、摘要和正文均未进入回答。

### P11 第五阶段 · 读者互动与跨平台体验

- [x] 划词批注。选中文字发起段落评论，保留引用与位置。原文修改导致定位失效时提示读者。
- [x] 文章勘误。读者可提交原文位置、问题说明和修改建议，作者可查看并标记采纳或驳回。
- [x] 订阅中心。支持按作者、专题或标签订阅与退订，同一篇文章命中多项订阅时只提醒一次。
- [x] 沉浸阅读。支持隐藏侧栏、调整字体、行距和背景，保存偏好并提供恢复默认选项。
- [x] 多语言文章。关联中英文版本，提供语言切换，缺少译文时保留原文入口。
- [x] 年度报告。按年汇总创作、研究进展和阅读数据，支持预览并选择公开内容，默认排除私人记录。
- [x] 跨平台同步。让网页与博客客户端同步阅读进度、清单、历史和阅读偏好，验证离线重连、设备冲突和退出账号后的数据隔离。

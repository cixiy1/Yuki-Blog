# 关于雪穗 / About Me

<p align="center">
  <img src="/assets/images/avatar.jpg" alt="雪穗（Yuki）" width="140" style="border-radius:50%;" />
</p>

[下载 PDF](/files/resume-yuki.pdf)　[下载 Word](/files/resume-yuki.docx)　[下载 Markdown](/files/resume-yuki.md)

**大一学生｜全栈开发｜LLM Agent｜跨平台应用｜AI 工程**

GitHub：[github.com/cixiy1](https://github.com/cixiy1)　技术博客：[yiyu14.top](https://yiyu14.top)

邮箱：`yiyu14@foxmail.com`　/　`yukiho1420@gmail.com`

## 个人简介

大一学生，持续进行全栈应用、LLM Agent、跨平台移动应用、边缘 AI 和具身智能工程实践。具备从需求分析、系统设计、编码实现到 CI/CD 部署、真机验证和技术文档整理的完整项目经验，关注系统可靠性、数据同步、模型调用链和安全设计。

## 核心能力

- **后端与 Agent**：Python、asyncio、SQLite、OpenAI / Anthropic Provider；具备事件总线、记忆、上下文、策略、技能和工具系统设计经验。
- **前端与全栈**：TypeScript、Astro、Svelte、Vue 3、Nuxt 4、Tailwind；能够完成数据驱动页面、实时同步和管理后台。
- **移动端**：Dart、Flutter 3、Material 3、go_router；具备跨平台适配、离线优先同步、应用内更新和发布链路建设经验。
- **工程化与部署**：GitHub Actions、Cloudflare Pages、自动构建、签名 APK、版本发布、日志与运行维护。
- **AI 工程**：多卡训练任务调度、GPU 资源监控、远程日志管理；具备模型服务接入和推理链路分析经验。

## 项目经历

### [CTM 持续计算实验](https://yiyu14.top/projects/ctm/)

设计训练批次顺序对照实验，跟踪输入结束后模型能否保持判断。以四题全对为整表正确，第 128 步两组均答对相同的 48 张表，第 4096 步原序组仍答对 48 张，逆序组为 0 张。公开实验材料与注意力头交互教程。

### [Go2 四足机器人视觉导航](https://yiyu14.top/projects/go2/)

分析约 71 秒真机日志，测得上层决策平均约 0.71 Hz，底层运动策略采样值为 49–51 Hz。结合云端视觉与文本请求耗时、调度限频，设计 Jetson Orin NX 端侧验证方案。

### [ChestSmartDiagnosis 胸片十类多标签分类](https://yiyu14.top/projects/chest-smart-diagnosis/)

使用 PyTorch 从随机初始化训练 DenseNet121，按患者划分数据，按检查聚合多张胸片的预测。主办方单折验证集（1,422 张）Macro-AUC 为 0.7875。开发多机任务队列与网页控制台，统一管理 MPS、RTX 3090 和 RTX 4060 上的任务、日志及检查点。

### [稻安智医 水稻病虫害辅助诊疗系统](https://yiyu14.top/projects/daoan-medintel/)

在树莓派 5 上用 ONNX Runtime 部署 YOLOv8n-seg，实测单帧推理 295–350 ms。将视频流调至 720p 后，客户端 CPU 占用从 41% 降至 11%–17%。通过 FastAPI 连接 Flutter 客户端与本地知识库，断网时保留病斑识别和规程查询。

### [Yuki Agent 可嵌入式智能体内核](https://yiyu14.top/projects/yuki/)

用 Python 将事件、记忆、上下文组装与工具审批封装为独立内核，支持切换 OpenAI 和 Anthropic 接口。开发示例聊天客户端，实现会话恢复与外置工具包热加载。

### [FSP 大肥鱼学习平台](https://yiyu14.top/projects/fatfish-study-platform/)

基于 Nuxt、Vue 和 SQLite 开发个性化学习平台。通过 3–5 轮访谈生成学习方向和分关资料，按阶段测评结果调整后续学习顺序，支持带站内资料引用的答疑。

### [雪穗博客与内容管理后台](https://yiyu14.top/projects/yuki-blog/)

基于 Astro 和 Firefly 开发博客，使用 Svelte 构建交互组件，接入 Pagefind 全文搜索。通过 Vue、Cloudflare Workers 和 D1 实现账号、草稿与评论管理。

### [Yuki Community 社交社区](https://yiyu14.top/projects/yuki-community/)

开发独立的图文与视频社区，支持发布项目动态、按话题浏览、评论交流、关注作者和收藏内容。

### [知流 可交互架构画布](https://yiyu14.top/projects/knowflow-canvas/)

使用 Vue 开发三栏架构画布。通过落点计算与碰撞检测预览拖放位置，根据相邻卡片与栏边界约束缩放，自动排版时保留连接关系。

### [北校区漫游](https://yiyu14.top/projects/north-campus/)

参考校园示意图、实拍照片和视频搭建浏览器三维场景，实现路线选择、地图与拍照功能。开发实景对照页，支持拖动分界线比较照片和虚拟场景，并从对应机位进入漫游。

### [软件 2615 班级考勤](https://yiyu14.top/projects/attendance/)

按教学周登记考勤，自动合并连续节次、拆分间隔时段。支持 Excel 名单导入、周表预览和 JSON 备份，导出时保留学校模板的表头、列宽与打印设置。

### [Yuki-Blog App 跨平台班级应用](https://yiyu14.top/projects/yuki-blog-app/)

用 Flutter 开发五端应用，支持六类课表调整、考勤登记与 Excel 周表导出。课表与博客共用数据源，三个网络来源均不可用时读取内置课表。通过 GitHub Actions 自动测试、签名并发布 Android 安装包。

### [EduSync 学校多媒体设备互联系统](https://yiyu14.top/projects/edusync/)

与同学合作开发面向 Windows 电脑和希沃一体机的集中管理系统，完成终端状态采集、实时上报和服务端数据库设计。

## 竞赛与荣誉

- 2026 年第八届全国高校计算机能力挑战赛人工智能挑战赛，参赛作品《ChestSmartDiagnosis》。
- 2026 年“一带一路”暨金砖国家技能发展与技术创新大赛，AI+应用创新与安全设计赛项，高职组大湾区赛区，参赛作品《稻安智医》。
- 2025 年粤港澳学生信息科技创新大赛，计算思维类代码编程高中组二等奖，作品《学校多媒体设备互联系统》；与同学合作完成。
- 2024 年粤澳学生信息科技创新大赛，计算思维类代码编程高中组三等奖，作品《校园语声》。
- 第三届市级青少年编程大赛，信息学算法挑战赛高中组三等奖。
- 2025 年市级普通高中信息技术学科竞赛高二组三等奖。

## 技术写作

持续在个人博客输出全栈工程、LLM Agent、逆向分析、前端架构、边缘 AI 和具身智能文章，代表主题包括 macOS 微信本地数据库分析、只读数据工作台、QQ 机器人接入、IDE 无头静态检查、动态课表、稻安智医和 Go2 VLA 推理瓶颈分析。

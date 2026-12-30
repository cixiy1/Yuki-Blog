export type LabInfo = {
	id: string;
	title: string;
	field: string;
	intro: string;
	note: string;
	log: string;
	source: string[];
	paper: [string, string];
	resources?: [string, string][];
	post?: string;
};
export const labs: LabInfo[] = [
	{
		id: "ctm",
		title: "连续思维机的内部状态",
		field: "神经网络",
		intro:
			"选择一个神经元，观察交换状态前后的判断变化。再沿着同一问题的时间线，检查模型从哪一步开始改选答案。",
		note: "展示冻结权重的实测记录。选择作答时机的判断器独立于原模型。",
		log: "把已有实验的 128 个神经元、四条逐步轨迹与注意力头练习放在同一页面。切换实验会重新载入该组观测值，不向模型发起新的推理请求。",
		source: [
			"src/components/labs/CTM.svelte",
			"src/embeds/ctm-neuron-atlas/embed.js",
			"src/embeds/ctm-readiness/embed.js",
		],
		paper: ["Continuous Thought Machines", "https://arxiv.org/abs/2505.05522"],
		resources: [
			["研究档案", "/research/ctm/"],
			["图谱与逐问记录", "/assets/research/ctm-neuron-atlas/observations.zip"],
		],
		post: "ctm-neuron-atlas",
	},
	{
		id: "north-campus",
		title: "北校区三维模型",
		field: "三维图形",
		intro:
			"以广东机电北校区为例，转动视角查看操场、图书馆、教学区和生活区的空间关系。",
		note: "场景按校园示意图和实拍资料估算，树冠与地形经过简化，部分建筑细节已省略。实际通行请以现场指引为准。",
		log: "从北校区完整 GLB 中提取主要建筑、运动场和道路，按原网格插值重建地面，将植被按位置聚合。预览以每面一种颜色和量化坐标保存，加载后仅在视角或窗口尺寸发生变化时重绘。下方论文提供网格简化的研究背景。",
		source: [
			"src/components/labs/Campus.svelte",
			"src/lib/labs/campus.ts",
			"scripts/campus-preview.mjs",
		],
		paper: ["Progressive Meshes · 网格简化", "https://hhoppe.com/proj/pm/"],
		resources: [
			["完整漫游", "https://gdmec.yiyu14.top/"],
			["实景对照", "https://gdmec.yiyu14.top/compare/"],
			["原模型与源码", "https://gdmec.yiyu14.top/download/"],
		],
	},
	{
		id: "go2",
		title: "四足机器人的视觉与导航",
		field: "具身智能",
		intro:
			"让目标在视野内移动，比较拍摄时刻和决策时刻的位置。调整两个处理阶段的耗时，检查旧观测会带来多大偏差。",
		note: "日志提供各阶段的统计量。运动轨迹和串行时序均为模拟，演示不连接机械设备。",
		log: "将拍摄、视觉描述、决策和局部导航分开显示，支持回放指定时刻。以原文两组独立样本的中位数或 P95 设置延迟。相加得到的是串行假设下的场景值，无法代表链路耗时的实测分位数。ViNT 论文供延伸阅读。",
		source: [
			"src/components/labs/Navigation.svelte",
			"src/lib/labs/navigation.ts",
		],
		paper: [
			"ViNT · 视觉导航",
			"https://proceedings.mlr.press/v229/shah23a.html",
		],
		resources: [
			["导航研究档案", "/research/embodied-ai/"],
			["控制研究档案", "/research/go2/"],
		],
		post: "go2-jetson-local-vlm",
	},
	{
		id: "paths",
		title: "最短路径与搜索范围",
		field: "算法",
		intro:
			"在网格中画出障碍物，逐步观察 Dijkstra 与 A* 如何选择下一个格子。比较走到终点所需的步数与搜索范围。",
		note: "每步只能水平或竖直移动一格，代价均为 1。两种算法在同一张地图上独立计算。",
		log: "用同一条优先队列规则处理等代价候选。Dijkstra 仅考虑已走距离，A* 另计到终点的曼哈顿距离。保留每一步取出的节点和新发现的邻居，便于暂停、拖动回看以及修改地图后重算。",
		source: ["src/components/labs/Paths.svelte", "src/lib/labs/paths.ts"],
		paper: [
			"A* · 启发式最短路径搜索",
			"https://doi.org/10.1109/TSSC.1968.300136",
		],
	},
];

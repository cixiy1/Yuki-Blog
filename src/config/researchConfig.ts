/** 专题按顺序匹配。具体研究方向优先于“具身智能”这个较宽的系列。 */
type ResearchTopic = {
	slug: string;
	label: string;
	title: string;
	description: string;
	tags: string[];
};

export const researchTopics: ResearchTopic[] = [
	{
		slug: "ctm",
		label: "CTM",
		title: "CTM 的记忆与自主纠错",
		description:
			"没有新的外部输入时，网络能否维持记忆、发现错误并修正判断？这里记录 CTM 的实验设计与验证思路。",
		tags: ["CTM"],
	},
	{
		slug: "go2",
		label: "Go2 控制",
		title: "Go2 四足机器人控制",
		description:
			"从十二个关节的控制接口到强化学习步态，梳理 Go2 的运动控制与仿真训练。",
		tags: ["MuJoCo", "运动控制"],
	},
	{
		slug: "embodied-ai",
		label: "具身智能",
		title: "具身智能与视觉决策",
		description:
			"围绕端侧视觉推理、动作生成与分层导航，分析具身智能系统的架构和时延约束。",
		tags: ["具身智能", "VLA"],
	},
];

export const pinnedLabels: Record<string, string> = {
	todo: "待办清单",
	"software-2615-schedule": "动态课表",
	"hello-yuki-blog": "自我介绍",
};

export function topicFor(tags: string[]): string {
	return (
		researchTopics.find((t) => t.tags.some((tag) => tags.includes(tag)))
			?.slug ?? ""
	);
}

import type { Evidence, Passage } from "@/lib/discovery";

// Editorial labels identify a claim's status. An excerpt is included only when
// its complete, verbatim text is still in the matching public paragraph.
// This module runs at build time. Never bundle it into a client application.
type Selection = [status: Evidence["kind"], subject: string, quote: string];
const selections: Record<string, Selection[]> = {
	"ctm-after-the-conversation": [
		[
			"proposal",
			"持续认知的研究设想",
			"当人类停止与人工智能交互时，人工智能的认知活动依然能够继续。",
		],
		[
			"limit",
			"自主纠错的证据边界",
			"现有数据不足以判断这些现象在更大模型、更长训练或其他任务上是否成立。自主纠错与主动表达仍属于待验证的研究假设。",
		],
		[
			"method",
			"自主纠错的拟议对照",
			"通过比较冻结状态、持续计算与重新读取材料三种条件，估计额外内部计算对自主纠错的贡献，并在此基础上检验模型能否选择合适的时机主动报告错误。",
		],
	],
	"ctm-autonomous-dynamics": [
		[
			"observation",
			"输入停止后的活动与预测",
			"在训练中加入活动约束后，模型的神经元在输入结束 4000 步后仍保持活动。然而，模型区分候选字符的平均得分从输入结束时的 1.212 降至第 49–64 步的 0.039。",
		],
	],
	"ctm-training-order": [
		[
			"observation",
			"改变训练批次顺序",
			"在一组配对实验中，原序与逆序模型在第 128 个内部步完整答对同样的 48 张四格表，共测试 64 张。继续运行到第 4096 步，原序模型仍答对这 48 张，逆序模型对全部 256 个问题给出同一答案，整表全对数降至零。",
		],
		[
			"limit",
			"判断保持与新增解答",
			"第 2048 步之后没有新的整表首次答对记录。实验证据支持撤除输入后的早期联合计算和部分模型的长期判断保持。延长计算时间能否持续带来新的解答，仍待验证。",
		],
	],
	"ctm-neuron-atlas": [
		[
			"observation",
			"只读判断器与作答时机",
			"在 2,048 个未经干预的复核判断中，只看当下神经元激活的判断器选择回答 1,655 个，其中 1,651 个从回答时一直正确到第 512 步。",
		],
		[
			"limit",
			"谁在选择回答",
			"本次作答时机由独立判断器选择，原模型尚未自主控制发言。",
		],
	],
	"ctm-head-learning": [
		[
			"observation",
			"切断注意力头的干预",
			"把第 1 头单独切断，净少答对 2 题。把第 4 头单独切断，净少答对 3 题。假设影响可以直接相加，同时切断它们应剩 225−2−3=220 题。实测只剩 209 题，比这个简单预测又低 11 题。",
		],
	],
	"go2-jetson-local-vlm": [
		[
			"observation",
			"机器狗的视觉与决策时延",
			"对一次 70.9 秒真机运行的分析表明，云端视觉描述与文本决策的样本耗时中位数分别为 1.01 秒和 1.07 秒。两类请求异步执行，现有日志无法还原每条指令对应的源图像及其采集时刻。",
		],
		[
			"method",
			"端侧时延估算条件",
			"为考察结果对参数的敏感性，本文选取 T1 为 0.35～0.75 秒，r 为 25～40 词元/秒。",
		],
		[
			"limit",
			"决策耗时的样本范围",
			"仅有 35 条命令记录可用于上述决策耗时统计，其余轮次缺少同口径数据。",
		],
	],
};
export function labelPassages(slug: string, blocks: Passage[]): Passage[] {
	if (!Object.hasOwn(selections, slug)) return blocks;
	return blocks.map((b) => {
		const match = selections[slug].find(([, , quote]) =>
			b.text.includes(quote),
		);
		if (!match) return b;
		const [kind, subject, quote] = match;
		return { ...b, evidence: { kind, subject, quote } };
	});
}

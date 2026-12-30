/**
 * Source keys point to public entries, and anchors point to the exact sections
 * that support the note. Do not import this module into a client-side island.
 */
type Field =
	| "研究问题"
	| "工作假设"
	| "方法"
	| "数据"
	| "结论"
	| "局限"
	| "后续";
type Note = [field: Field, text: string, source: string, anchor: string];
type Material = [name: string, href: string, source: string];
type RecordSet = { notes: Note[]; materials: Material[] };
const atlas = "ctm-neuron-atlas";
const dynamics = "ctm-autonomous-dynamics";
const order = "ctm-training-order";
const proposal = "ctm-after-the-conversation";
const heads = "ctm-head-learning";
const gait = "go2-rl-cerebellum";
const controller = "go2-controller-structure";
const edge = "go2-jetson-local-vlm";
const vla = "go2-vla-structure-and-inference-bottleneck";

export const researchRecords: Record<string, RecordSet> = {
	ctm: {
		notes: [
			[
				"研究问题",
				"停止输入后，持续计算能否帮助模型维持判断、发现错误并主动报告修正结果？",
				proposal,
				"1研究背景与问题定义",
			],
			[
				"工作假设",
				"在初始答案与可用证据相同的条件下，继续计算有可能提高最终正确率。需要用冻结状态和重新读取材料的对照条件检验。",
				proposal,
				"3拟开展的自主纠错实验",
			],
			[
				"方法",
				"固定初始权重、训练材料与优化方法，只改变 300 个训练批次的先后次序。撤除外部输入后，比较不同时间步的整表正确数。",
				order,
				"4相同的训练题不同的训练顺序",
			],
			[
				"数据",
				"文本预实验 B 组的 1,024 个样本在第 4,000 步仍达到活动阈值，第 3,985 至 4,000 步的平均辨别得分为 −0.046。",
				dynamics,
				"43-预测能力下降后神经元还在活动吗",
			],
			[
				"数据",
				"一组配对模型在第 128 步都答对 48 张表。第 4,096 步，原顺序模型仍答对 48 张，逆序模型为 0 张。测试集共 64 张表。",
				order,
				"3早期能算对长期能否保持",
			],
			[
				"结论",
				"这组实验表明，训练顺序可以影响判断保持时间。保持已有答案和获得新增解答需要分别评价。",
				order,
				"8长期保持与新增解答",
			],
			[
				"局限",
				"上述结果不能单独证明持续计算带来自主纠错。文本任务的辨别能力、合成任务的整表正确率与主动报告行为对应不同的测量目标。",
				proposal,
				"5研究局限与展望",
			],
			[
				"后续",
				"后续记录追踪模型保存点和注意力头屏蔽结果。跨随机种子的复现与分任务恢复实验仍待完成。",
				heads,
				"12四个头最后学到了四种不同的工作吗",
			],
			[
				"后续",
				"在一份冻结权重上，独立判断器从 2,048 个正常条件下的复核问题中选择回答 1,655 个，1,651 个从作答时持续正确至第 512 步。判断器使用开发数据，作答时机仍由外部选择。",
				atlas,
				"摘要",
			],
		],
		materials: [
			[
				"神经元图谱与逐问记录 · ZIP",
				"/assets/research/ctm-neuron-atlas/observations.zip",
				atlas,
			],
			["在线实验 · 神经元与作答时机", "/labs/ctm/", atlas],
			["原始论文 · CTM", "https://arxiv.org/abs/2505.05522", dynamics],
			[
				"参考实现 · Sakana AI",
				"https://github.com/SakanaAI/continuous-thought-machines",
				dynamics,
			],
			[
				"实验数据与复算脚本 · ZIP",
				"/assets/research/ctm-training-order/ctm-training-order.zip",
				order,
			],
			[
				"双头训练代码 · Python",
				"/assets/research/ctm-head-learning/two_heads.py",
				heads,
			],
			[
				"保存点复算日志",
				"/assets/research/ctm-head-learning/replay.txt",
				heads,
			],
			["交互实验 · 注意力头", "/embeds/ctm-head-learning/lab-4.html", heads],
		],
	},
	go2: {
		notes: [
			[
				"研究问题",
				"手工设定的步态在速度提高时出现怎样的稳定性边界？",
				gait,
				"一前提手写步态的局限",
			],
			[
				"工作假设",
				"可以分别检验强化学习搜索步态参数，以及直接学习运动策略这两条路径，比较它们对现有控制器的改进。",
				gait,
				"二两个思路",
			],
			[
				"方法",
				"先分离训练环境与在线通信，再用较低频率的策略提供目标，由高频伺服执行。文中的分层控制属于设计方案。",
				gait,
				"六小脑上机50-hz-出目标200-hz-执行",
			],
			[
				"数据",
				"手写步态在平地仿真中以 0.20 m/s 稳定运行 10 秒。目标速度提高到 0.30 m/s 后，约 5 秒出现失速。",
				gait,
				"一前提手写步态的局限",
			],
			[
				"结论",
				"现有仿真记录给出了手写控制器在特定配置下的限制，尚未测出候选训练策略的相对增益。",
				gait,
				"一前提手写步态的局限",
			],
			[
				"局限",
				"仿真与实机的接触条件不同，步幅和抬脚高度等参数的适用范围需分别评估。",
				controller,
				"十一仿真和真机之间哪些数能搬",
			],
			[
				"后续",
				"文中列出了仿真到实机迁移的检查项目。后续进展需以独立评测和实机记录更新。",
				gait,
				"七sim2real-清单",
			],
		],
		materials: [
			[
				"控制调用路径与代码",
				"/posts/go2-controller-structure/#四一次-forward20-走哪条路",
				controller,
			],
			[
				"仿真记录与参数表",
				"/posts/go2-rl-cerebellum/#一前提手写步态的局限",
				gait,
			],
		],
	},
	"embodied-ai": {
		notes: [
			[
				"研究问题",
				"相机获取的画面在导航模块采用识别结果时是否仍然有效？",
				edge,
				"13从图像采集到决策采纳",
			],
			[
				"工作假设",
				"将目标方位识别放到端侧，并缩短生成结果，可能减少观测过期。端侧资源竞争也可能抵消这一收益。",
				edge,
				"42端侧资源竞争",
			],
			[
				"方法",
				"分别统计视觉描述、文本决策和运动策略的记录。端侧方案用首词元时延和解码速率做敏感性分析。",
				edge,
				"32输出长度的敏感性分析",
			],
			[
				"数据",
				"在 70.9 秒的运行窗口内，58 次视觉描述的中位耗时为 1.01 秒，35 条带命令的决策记录为 1.07 秒。两类请求异步执行。",
				edge,
				"12日志统计与样本范围",
			],
			[
				"数据",
				"估算结果为 5 个词元用时 0.45 至 0.91 秒。假设首词元时延为 0.35 至 0.75 秒，解码速率为每秒 25 至 40 个词元。",
				edge,
				"32输出长度的敏感性分析",
			],
			[
				"结论",
				"现有系统把视觉描述、任务决策、规则导航和运动控制分开执行。各模块的独立耗时无法直接相加作为端到端时延。",
				vla,
				"结论先说",
			],
			[
				"局限",
				"现有日志缺少指令与源图像之间的完整对应关系，端侧估算尚未在目标板上测量。",
				edge,
				"6结论",
			],
			[
				"后续",
				"记录采集与采纳时间戳，对比观测时效、目标方位识别准确率和控制周期分布。",
				edge,
				"5实验设计与评价指标",
			],
		],
		materials: [
			[
				"实机日志统计表",
				"/posts/go2-jetson-local-vlm/#12日志统计与样本范围",
				edge,
			],
			["在线实验 · 机器人视觉与导航", "/labs/go2/", edge],
			[
				"参考论文 · 端侧视觉任务",
				"https://doi.org/10.3390/electronics15153305",
				edge,
			],
			[
				"端侧模型与分词器",
				"https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct",
				edge,
			],
			[
				"多模态推理参考实现",
				"https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md",
				edge,
			],
		],
	},
};

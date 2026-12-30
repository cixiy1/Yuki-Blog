import type {
	DocumentRecord,
	Evidence,
	Filter,
	Passage,
	Result,
} from "./discovery";

const meanings: Record<string, string[]> = {
	ctm: [
		"ctm",
		"连续思维机",
		"持续认知",
		"continuous thought machine",
		"连续思考模型",
	],
	autonomous: [
		"对话结束",
		"输入结束",
		"自主动力学",
		"继续计算",
		"持续计算",
		"持续运行",
		"继续思考",
		"持续思考",
		"停止输入",
		"撤除输入",
		"没有新输入",
		"停止接收",
		"停止对话",
		"结束对话",
		"停止交互",
		"持续认知",
		"无输入",
		"持续活动",
	],
	correct: [
		"自主纠错",
		"自己纠错",
		"自我纠错",
		"自我修正",
		"修正答案",
		"纠正错误",
		"更正错误",
	],
	retain: [
		"判断保持",
		"保持判断",
		"维持判断",
		"长期保持",
		"记住答案",
		"维持答案",
		"保持答案",
		"记忆保持",
	],
	timing: [
		"作答时机",
		"回答时机",
		"什么时候回答",
		"何时作答",
		"主动表达",
		"主动报告",
		"主动发言",
		"选择回答",
	],
	neuron: ["神经元", "内部激活", "神经网络", "神经活动"],
	train: [
		"批次顺序",
		"训练顺序",
		"训练次序",
		"训练批次",
		"样本顺序",
		"数据顺序",
		"批次次序",
	],
	heads: [
		"注意力头",
		"注意力机制",
		"多头注意力",
		"attention head",
		"分工",
		"屏蔽头",
	],
	go2: [
		"go2",
		"机器狗",
		"四足机器人",
		"四足机器狗",
		"机械狗",
		"四足机器犬",
		"机器犬",
		"quadruped",
	],
	delay: [
		"很慢",
		"时延",
		"延迟",
		"耗时",
		"响应时间",
		"推理速度",
		"lag",
		"latency",
		"慢在哪里",
		"反应慢",
		"时间开销",
	],
	vision: [
		"视觉描述",
		"视觉决策",
		"视觉识别",
		"看图",
		"相机",
		"摄像头",
		"视觉推理",
		"视觉导航",
		"视觉语言",
		"vlm",
	],
	edge: [
		"jetson",
		"orin nx",
		"端侧",
		"本地部署",
		"板载",
		"边缘推理",
		"本地推理",
	],
	navigation: ["避障", "导航", "绕开障碍", "绕障", "躲避障碍", "路径规划"],
	control: [
		"步态",
		"走路",
		"行走",
		"走得稳",
		"平衡",
		"强化学习",
		"步伐",
		"运动控制",
	],
	campus: ["北校区", "校园", "大学生活", "新生入学", "校内"],
	textbook: ["教材", "课本", "买书", "购书", "买教材"],
	schedule: ["课表", "课程表", "排课", "上课时间"],
	tools: ["开发工具", "开发环境", "编程工具", "ide"],
	ai: ["人工智能", "机器学习", "机器智能", "ai", "深度学习"],
	network: ["胸片", "胸部影像", "胸部x光"],
	writing: ["博客", "写作", "博客系统"],
};
const patterns = Object.entries(meanings).map(
	([name, aliases]) =>
		[
			`@${name}`,
			aliases.map(
				(str) =>
					new RegExp(/^[a-z0-9 ]+$/.test(str) ? `\\b${str}s?\\b` : str, "i"),
			),
		] as const,
);
const normalize = (s: string) =>
	s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
function concepts(s: string): string[] {
	return patterns
		.filter(([, regexes]) => regexes.some((r) => r.test(s)))
		.map(([id]) => id);
}
const filler =
	/(?:yuki\s*对|雪穗对|我想找|讲一下|输入结束后还能|能不能|真的能|是多少|为什么|在哪里|有多|位置|关于|相关的|的看法|我的博客|博客里|请问|帮我|能否|是否|作者|研究方向|哪些|什么|介绍一下|有没有|干过|做过|提供|具体|相关|以及|问题|怎么|有什么|为什么|如何|的话|持有|看法|观点|态度|想法|认为|有哪些|个实验|实验结果|实验|研究|结果|[的是了和在对跟有与着呢吗及过])|(?:\b(?:what|which|when|where|the|a|an|of|does|is|about|are|has|have)\b)/giu;
function terms(text: string, query = false) {
	const s = normalize(text);
	const lean = query ? s.replace(filler, " ") : s;
	const tokens: string[] = [];
	for (const m of lean.matchAll(
		/[\p{Script=Han}]+|[a-z\d]+(?:\.[\da-z]+)*/gu,
	)) {
		const word = m[0];
		if (!/^\p{Script=Han}/u.test(word)) tokens.push(word);
		else if (word.length > 1)
			for (let i = 0; i < word.length - 1; i++)
				tokens.push(word.slice(i, i + 2));
	}
	return [...tokens, ...concepts(s)];
}
type Counts = Map<string, number>;
function counts(tokens: string[]) {
	const c: Counts = new Map();
	for (const k of tokens) c.set(k, (c.get(k) ?? 0) + 1);
	return c;
}
type Chunk = { passage: Passage; tokens: Counts; size: number };
type Indexed = {
	document: DocumentRecord;
	all: Counts;
	meta: Counts;
	chunks: Chunk[];
	context: Float32Array;
};
function unit(v: Float32Array) {
	let sum = 0;
	for (const x of v) sum += x * x;
	if (sum > 0) for (let j = 0; j < v.length; j++) v[j] /= Math.sqrt(sum);
	return v;
}
function dot(a: Float32Array, b: Float32Array) {
	let sum = 0;
	for (let j = 0; j < a.length; j++) sum += a[j] * b[j];
	return sum;
}
export function inScope(doc: DocumentRecord, f: Filter): boolean {
	return (
		(!(f.from || f.to) || !!doc.published) &&
		(!f.tag || doc.tags.includes(f.tag)) &&
		(!f.topic || doc.topic === f.topic) &&
		(!f.from || doc.published >= f.from) &&
		(!f.to || doc.published <= f.to)
	);
}
export type AnswerLine = {
	kind: Evidence["kind"];
	subject: string;
	quote: string;
	document: DocumentRecord;
	passage: Passage;
};
export type Answer = { lines: AnswerLine[]; gap: string };
function excerpt(text: string, q: string[], max = 175) {
	const pieces = text.split(/(?<=[。！？])\s*/u).filter(Boolean);
	const score = (s: string) =>
		q.reduce(
			(n, w) => n + (w.length > 1 && normalize(s).includes(w) ? 1 : 0),
			0,
		);
	const best = pieces.toSorted((a, b) => score(b) - score(a))[0] || text;
	if (best.length <= max) return best;
	const k = q.find((s) => s.length > 1 && normalize(best).includes(s));
	const start = Math.max(0, k ? normalize(best).indexOf(k) - 35 : 0);
	return (
		(start ? "…" : "") +
		best.slice(start, start + max) +
		(best.length > start + max ? "…" : "")
	);
}
function queryTokens(s: string) {
	const t = terms(s, true);
	return [...new Set(t.length ? t : terms(s))].slice(0, 72);
}

/** The term vector is its normalized frequency profile across public articles.
 * Cosine similarity supplies corpus-specific associations beyond literal terms.
 * Concept groups give rare synonyms a shared representation on small sites.
 * No query or reader state leaves the browser. */
export class StudyIndex {
	readonly documents: DocumentRecord[];
	private readonly items: Indexed[] = [];
	private readonly profile = new Map<string, Float32Array>();
	private readonly weights = new Map<string, number>();
	private average = 0;
	constructor(docs: DocumentRecord[]) {
		this.documents = docs;
		let n = 0;
		const df: Counts = new Map();
		for (const [i, document] of docs.entries()) {
			const blocks = document.blocks.length
				? document.blocks
				: [
						{
							id: "post-container",
							section: document.extraPath ? "简介" : "文章简介",
							text: document.summary || document.title,
						},
					];
			const meta = counts(
				terms(
					[
						document.title,
						...document.tags,
						document.author,
						document.category,
					].join(" "),
				),
			);
			const all = new Map(meta);
			const chunks = blocks.map((passage) => {
				const tokens = terms(
					[passage.text, passage.section, passage.evidence?.subject ?? ""].join(
						" ",
					),
				);
				const freq = counts(tokens);
				for (const [key, f] of freq) {
					df.set(key, (df.get(key) ?? 0) + 1);
					all.set(key, (all.get(key) ?? 0) + f);
				}
				n++;
				this.average += tokens.length;
				return { passage, tokens: freq, size: tokens.length };
			});
			this.items.push({
				document,
				all,
				meta,
				chunks,
				context: new Float32Array(0),
			});
			for (const [key, value] of all) {
				let vec = this.profile.get(key);
				if (!vec) {
					vec = new Float32Array(docs.length);
					this.profile.set(key, vec);
				}
				vec[i] = Math.log1p(value) / Math.sqrt(1 + Math.log1p(all.size));
			}
		}
		this.average = Math.max(1, this.average / Math.max(1, n));
		for (const [k, v] of this.profile) {
			this.weights.set(k, Math.log(1 + (n + 0.5) / ((df.get(k) ?? 0) + 0.5)));
			unit(v);
		}
		for (const item of this.items)
			item.context = this.embed([...item.all.keys()]);
	}
	private embed(words: string[]): Float32Array {
		const vec = new Float32Array(this.items.length);
		for (const word of words) {
			const v = this.profile.get(word);
			if (!v) continue;
			const weight = word.startsWith("@") ? 2 : 1;
			for (let j = 0; j < vec.length; j++) vec[j] += v[j] * weight;
		}
		return unit(vec);
	}
	search(raw: string, filter: Filter = {}): Result[] {
		const q = normalize(raw).slice(0, 200);
		const keys = queryTokens(q);
		const latent = this.embed(keys);
		const results: Result[] = [];
		for (const item of this.items) {
			const { document, meta, chunks } = item;
			if (!inScope(document, filter)) continue;
			const matchesTitle = !!q && normalize(document.title).includes(q);
			const words = keys.filter((k) => item.all.has(k));
			const affinity = dot(latent, item.context);
			const focus = keys.filter((k) => k === "@ctm" || k === "@go2");
			if (focus.length && !focus.some((k) => item.all.has(k))) continue;
			if (q && !matchesTitle && !words.length && q.length > 1) continue;
			let best: Result | undefined;
			for (const chunk of chunks) {
				const { passage, tokens, size } = chunk;
				const literal = !!q && normalize(passage.text).includes(q);
				let score = literal ? 14 : 0;
				if (matchesTitle) score += 12;
				if (q && !keys.length && !literal && !matchesTitle) continue;
				for (const word of words) {
					const weight =
						(this.weights.get(word) ?? 1) * (word.startsWith("@") ? 1.45 : 1);
					const tf = tokens.get(word) ?? 0;
					const lexical =
						(tf * 2.3) / (tf + 1.3 * (0.25 + (0.75 * size) / this.average));
					score += weight * (lexical + (meta.has(word) ? 1.22 : 0));
				}
				if (passage.evidence && score > 0) score += 1.5;
				if (q && score === 0) continue;
				if (!best || score > best.score)
					best = { document, passage, score, literal };
			}
			if (best) {
				best.score += affinity * 4 + words.length * 2;
				results.push(best);
			}
		}
		return results.sort(
			(a, b) =>
				b.score - a.score ||
				b.document.published.localeCompare(a.document.published),
		);
	}
	snippet(hit: Result, q: string): string {
		const body = hit.passage.text;
		return body.length <= 190
			? body
			: excerpt(body, [normalize(q), ...queryTokens(q)], 180);
	}
	answer(raw: string, filter: Filter = {}): Answer {
		const q = normalize(raw).slice(0, 200);
		const keys = queryTokens(q);
		const none = {
			lines: [],
			gap: "公开文章中没有足够的段落支持这个问题。可以缩短问题或放宽筛选条件。",
		};
		if (!q || q.length < 2 || !keys.length) return none;
		const important = keys.filter((k) => k.startsWith("@"));
		const hasSubject = important.some(
			(k) => k !== "@go2" && k !== "@ctm" && k !== "@ai",
		);
		if (
			keys.filter((k) => this.profile.has(k)).length <
			keys.length * (hasSubject ? 0.32 : 0.56)
		)
			return none;
		const results = this.search(q, filter);
		if (!results.length) return none;
		const lines: AnswerLine[] = [];
		const asksOpinion = /看法|观点|态度|设想|认为|持续认知|假设|展望/.test(q);
		const asksEvidence = /实验|结果|观察|证据|实测|验证/.test(q);
		const tags = keys.filter((k) => k.startsWith("@"));
		const vars = keys.filter((k) => !k.startsWith("@"));
		const charGroups = vars.filter((k) => k.length > 1);
		const overview =
			(asksEvidence || asksOpinion) &&
			tags.length > 0 &&
			tags.every((t) => ["@ctm", "@go2", "@autonomous", "@ai"].includes(t));
		const candidates: Array<AnswerLine & { value: number }> = [];
		for (const hit of results.slice(0, 9)) {
			const doc = hit.document;
			if (doc.extraPath || !doc.blocks.length) continue;
			if (overview && tags.includes("@ctm") && doc.topic !== "ctm") continue;
			for (const passage of doc.blocks) {
				const ev = passage.evidence;
				if (!ev || !passage.text.includes(ev.quote)) continue;
				const words = new Set(
					terms(
						`${doc.title} ${ev.subject} ${ev.quote} ${passage.section} ${doc.tags.join(" ")}`,
					),
				);
				const score = keys.filter((k) => words.has(k)).length;
				const specific = tags.filter(
					(k) => !["@ctm", "@go2", "@ai"].includes(k),
				);
				if (
					!score ||
					(!overview &&
						!specific.length &&
						score < Math.ceil(keys.length * 0.6))
				)
					continue;
				const sourceTerms = new Set(terms(`${ev.subject} ${ev.quote}`));
				if (
					!overview &&
					specific.length &&
					!specific.some((k) => sourceTerms.has(k))
				)
					continue;
				if (
					!overview &&
					!specific.length &&
					vars.length > 1 &&
					!vars.some((k) => sourceTerms.has(k) && k !== "go2" && k !== "ctm")
				)
					continue;
				if (!overview && tags.length > 0 && !tags.some((t) => words.has(t)))
					continue;
				candidates.push({
					...ev,
					passage,
					document: doc,
					value: score + hit.score * 0.003,
				});
			}
		}
		const order: Evidence["kind"][] = [
			"proposal",
			"observation",
			"method",
			"limit",
		];
		for (const kind of order) {
			const max =
				kind === "observation" && overview
					? 4
					: kind === "limit" && overview
						? 3
						: 1;
			if (overview && kind === "method" && !/对照|方法|设计|怎么/.test(q))
				continue;
			lines.push(
				...candidates
					.filter((c) => c.kind === kind)
					.sort((a, b) => b.value - a.value)
					.slice(0, max),
			);
		}
		if (!lines.length) {
			for (const hit of results.slice(0, 4)) {
				const { document, passage } = hit;
				if (
					document.extraPath ||
					!document.blocks.length ||
					passage.text.length < 12
				)
					continue;
				const words = new Set(
					terms(`${passage.section} ${passage.text} ${document.title}`),
				);
				const broad =
					keys.filter((k) => words.has(k)).length >= keys.length * 0.58;
				const named =
					charGroups.length &&
					charGroups.some((k) => normalize(passage.text).includes(k));
				if (
					!hit.literal &&
					(!broad ||
						(!named && (!tags.length || !tags.every((k) => words.has(k)))))
				)
					continue;
				const quote = excerpt(passage.text, keys, 170);
				if (!quote || lines.some((x) => x.quote === quote)) continue;
				lines.push({
					kind: "excerpt",
					subject: passage.section || "原文",
					quote,
					document,
					passage,
				});
				if (lines.length >= 3) break;
			}
		}
		if (!lines.length) return none;
		const missing: string[] = [];
		if (asksOpinion && !lines.some((l) => l.kind === "proposal"))
			missing.push("没有可归为作者观点的明确陈述");
		if (asksEvidence && !lines.some((l) => l.kind === "observation"))
			missing.push("没有可核对的实验结论");
		return {
			lines,
			gap: missing.length
				? `${missing.join("，")}。仅展示当前筛选范围内的相关原文。`
				: "",
		};
	}
}

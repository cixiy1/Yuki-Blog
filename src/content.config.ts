import { defineCollection } from "astro:content";
import type { CollectionConfig } from "astro/content/config";
import { glob } from "astro/loaders";
import { type ZodType, z } from "astro/zod";

/**
 * 文章可见范围。
 *
 * - `public`：所有人可读（默认）
 * - `login`：任何登录账号可读
 * - `users`：只有 `visibleTo` 里的账号或 uid 可读
 *
 * 页面本身照常构建，访问控制由 Worker 在请求时判定（server/routes/pages.ts）。
 * 列表、归档、RSS、搜索索引在构建期就把非 public 的文章摘掉——静态站没法按人
 * 渲染不同的列表，所以它们对所有访客都不出现。
 */
type PostVisibility = "public" | "login" | "users";

type PostData = {
	title: string;
	slug: string;
	published: Date;
	updated?: Date;
	draft: boolean;
	description: string;
	image: string;
	tags: string[];
	category: string | null;
	lang: string;
	pinned: boolean;
	author: string;
	sourceLink: string;
	licenseName: string;
	licenseUrl: string;
	comment: boolean;
	password: string;
	passwordHint: string;
	visibility: PostVisibility;
	visibleTo: string[];
	series: string;
	seriesOrder?: number;
	/** 所属组织的 slug；空串表示没有归属（老文章就是这种） */
	org: string;
	maturity?: "seed" | "growing" | "mature" | "archived";
	references: string[];
	projects: string[];
	translationKey: string;
	provenance: string | ProvenanceDetail;
	prevTitle: string;
	prevSlug: string;
	nextTitle: string;
	nextSlug: string;
};

type DynamicData = {
	published: Date;
	pinned: boolean;
	location: string;
	provenance: string | ProvenanceDetail;
};

/** frontmatter 里 provenance 的对象写法，样式定义见 src/config/provenanceConfig.ts */
type ProvenanceDetail = {
	kind: string;
	model: string;
	agent: string;
	note: string;
};

/** 字符串简写与对象写法都收：「本人手写 / 代笔（模型-代理）/ 代笔后本人二次写作」 */
const provenanceSchema = z
	.union([
		z.string(),
		z.object({
			kind: z.string().optional().default(""),
			model: z.string().optional().default(""),
			agent: z.string().optional().default(""),
			note: z.string().optional().default(""),
		}),
	])
	.optional()
	.default("");

type ProjectLink = {
	label: string;
	icon: string;
	value: string;
};

type ProjectData = {
	title: string;
	published: Date;
	draft: boolean;
	order?: number;
	description: string;
	image: string;
	tags: string[];
	link: ProjectLink[];
	status: string;
	lang: string;
};

type ContentCollection<T> = CollectionConfig<
	ZodType<T>,
	ReturnType<typeof glob>
>;

const postsCollection: ContentCollection<PostData> = defineCollection({
	loader: glob({
		pattern: ["**/*.{md,mdx}", "!_templates/**"],
		base: "./src/content/posts",
	}),
	schema: z.object({
		title: z.string(),
		// 文章地址来源。Astro 的 glob loader 会用它作为 entry.id（改动前就已生效），
		// 这里声明只是为了让 entry.data.slug 可读；不写则回落到文件路径。
		slug: z.string().optional().default(""),
		published: z.date(),
		updated: z.date().optional(),
		draft: z.boolean().optional().default(false),
		description: z.string().optional().default(""),
		image: z.string().optional().default(""),
		tags: z.array(z.string()).optional().default([]),
		category: z.string().optional().nullable().default(""),
		lang: z.string().optional().default(""),
		pinned: z.boolean().optional().default(false),
		author: z.string().optional().default(""),
		sourceLink: z.string().optional().default(""),
		licenseName: z.string().optional().default(""),
		licenseUrl: z.string().optional().default(""),
		comment: z.boolean().optional().default(true),
		password: z.string().optional().default(""),
		passwordHint: z.string().optional().default(""),
		// Unknown access modes must never make a private post public.
		visibility: z
			.enum(["public", "login", "users"])
			.optional()
			.default("public"),
		maturity: z.enum(["seed", "growing", "mature", "archived"]).optional(),
		references: z.array(z.string()).optional().default([]),
		projects: z.array(z.string()).optional().default([]),
		translationKey: z.string().trim().optional().default(""),
		visibleTo: z.array(z.string()).optional().default([]),
		series: z.string().optional().default(""),
		seriesOrder: z.number().optional(),
		// 组织 slug，与 config/orgs.json 的 key 对应；写了不存在的 slug 就是没有归属
		org: z.string().optional().default(""),
		provenance: provenanceSchema,

		/* For internal use */
		prevTitle: z.string().default(""),
		prevSlug: z.string().default(""),
		nextTitle: z.string().default(""),
		nextSlug: z.string().default(""),
	}),
});

const specCollection: ContentCollection<Record<string, never>> =
	defineCollection({
		loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/spec" }),
		schema: z.object({}),
	});

const dynamicCollection: ContentCollection<DynamicData> = defineCollection({
	loader: glob({ pattern: "**/*.md", base: "./src/content/dynamic" }),
	schema: z.object({
		published: z.date(),
		pinned: z.boolean().optional().default(false),
		location: z.string().optional().default(""),
		provenance: provenanceSchema,
	}),
});

const projectsCollection: ContentCollection<ProjectData> = defineCollection({
	loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/projects" }),
	schema: z.object({
		title: z.string(),
		published: z.date(),
		draft: z.boolean().optional().default(false),
		order: z.number().optional(),
		description: z.string().optional().default(""),
		image: z.string().optional().default(""),
		tags: z.array(z.string()).optional().default([]),
		link: z
			.array(
				z.object({
					label: z.string(),
					icon: z.string().optional().default(""),
					value: z.string(),
				}),
			)
			.optional()
			.default([]),
		status: z.string().optional().default(""),
		lang: z.string().optional().default(""),
	}),
});

export const collections: {
	dynamic: typeof dynamicCollection;
	posts: typeof postsCollection;
	spec: typeof specCollection;
	projects: typeof projectsCollection;
} = {
	dynamic: dynamicCollection,
	posts: postsCollection,
	spec: specCollection,
	projects: projectsCollection,
};

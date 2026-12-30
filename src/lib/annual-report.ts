export const sectionNames = {
	writing: "公开创作",
	research: "研究进展",
	reading: "阅读概况",
};
export type ReportSection = keyof typeof sectionNames;
export const allSections: ReportSection[] = ["writing", "research", "reading"];
export type Entry = {
	slug: string;
	title: string;
	date: string;
	scope: "site" | "author";
};
export type ResearchEntry = Entry & { topic: string; summary: string };
export type YearReport = {
	year: number;
	writing?: Entry[];
	research?: ResearchEntry[];
	reading?: {
		days: number;
		articles: number;
		nearEnd: number;
		months: number[];
	};
};
export type AnnualPreview = {
	uid: number;
	available: number[];
	report: YearReport;
	fingerprint: string;
	active: {
		version: string;
		sections: ReportSection[];
		created: string;
	} | null;
};
export function restrictReport(
	report: YearReport,
	sections: ReportSection[],
): YearReport {
	const out: YearReport = { year: report.year };
	if (sections.includes("writing")) out.writing = report.writing;
	if (sections.includes("research")) out.research = report.research;
	if (sections.includes("reading")) out.reading = report.reading;
	return out;
}

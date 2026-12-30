import type { BooknavGroup, BooknavItem } from "../types/booknavConfig";
import type { NavBarLink } from "../types/navBarConfig";
import type {
	MobileBottomComponentConfig,
	SidebarLayoutConfig,
	WidgetComponentType,
} from "../types/sidebarConfig";

export interface NavRow extends Omit<NavBarLink, "children"> {
	parent: string;
}
export interface SidebarRow {
	type: WidgetComponentType;
	enable: boolean;
	sticky: boolean;
	showOnPostPage: boolean;
	showTitle: boolean;
	source?: number;
}
export interface Structure {
	navigation: NavRow[];
	left: SidebarRow[];
	right: SidebarRow[];
	mobile: SidebarRow[];
	groups: Omit<BooknavGroup, "items">[];
	bookmarks: (BooknavItem & { group: string })[];
}
export function flattenNav(links: NavBarLink[]): NavRow[] {
	return links.flatMap(({ children, ...link }) => [
		{ ...link, parent: "" },
		...(children ?? []).map(({ children: _, ...item }) => ({
			...item,
			parent: link.name,
		})),
	]);
}
export function buildNav(rows: NavRow[]): NavBarLink[] {
	return rows
		.filter((row) => !row.parent)
		.map(({ parent: _, ...row }) => {
			const children = rows
				.filter((child) => child.parent === row.name)
				.map(({ parent: __, ...child }) => child);
			return children.length ? { ...row, children } : row;
		});
}

export function flattenBooks(
	books: BooknavGroup[],
): Pick<Structure, "groups" | "bookmarks"> {
	return {
		groups: books.map(({ items: _, ...row }) => ({
			...row,
			enabled: row.enabled !== false,
		})),
		bookmarks: books.flatMap((group) =>
			group.items.map((row) => ({
				...row,
				enabled: row.enabled !== false,
				group: group.id,
			})),
		),
	};
}
export function buildBooks(
	base: BooknavGroup[],
	config: Partial<Structure>,
): BooknavGroup[] {
	const { groups, bookmarks } = flattenBooks(base);
	return (config.groups ?? groups).map((group) => ({
		...group,
		items: (config.bookmarks ?? bookmarks)
			.filter((item) => item.group === group.id)
			.map(({ group: _, ...item }) => item),
	}));
}
export function flattenSidebar(
	layout: SidebarLayoutConfig,
): Pick<Structure, "left" | "right" | "mobile"> {
	function extract(list: MobileBottomComponentConfig[]): SidebarRow[] {
		return list.map((item, source) => ({
			type: item.type,
			source,
			enable: item.enable,
			showTitle: item.showTitle !== false,
			showOnPostPage: item.showOnPostPage !== false,
			sticky: "position" in item && item.position === "sticky",
		}));
	}
	return {
		left: extract(layout.leftComponents),
		right: extract(layout.rightComponents),
		mobile: extract(layout.mobileBottomComponents),
	};
}

export function buildSidebar(
	base: SidebarLayoutConfig,
	config: Partial<Structure>,
): SidebarLayoutConfig {
	const apply = (row: SidebarRow, defaults: MobileBottomComponentConfig[]) => {
		const saved =
			typeof row.source === "number" ? defaults[row.source] : undefined;
		const original =
			saved?.type === row.type
				? saved
				: defaults.find((item) => item.type === row.type);
		const { source: _, sticky, ...common } = row;
		return {
			...original,
			...common,
			position: sticky ? ("sticky" as const) : ("top" as const),
		};
	};
	return {
		...base,
		leftComponents:
			config.left?.map((item) => apply(item, base.leftComponents)) ??
			base.leftComponents,
		rightComponents:
			config.right?.map((item) => apply(item, base.rightComponents)) ??
			base.rightComponents,
		mobileBottomComponents:
			config.mobile?.map((item) => apply(item, base.mobileBottomComponents)) ??
			base.mobileBottomComponents,
	};
}

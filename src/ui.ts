// How World's screen looks: the People & things table, a thing's drawer and the New dialog, all
// drawn from the declaration (declared.ts) so they can't drift from what agents are told.
import type { Context, Node, Row, View } from "@toolbelt/sdk";
import { ARCHIVED, SCREEN_ID, TABLE, thingFacts, ui } from "./declared";
import { KINDS, kindOf, type Kind, type Thing } from "./store";

/** The New dialog's draft, per instance, until Save or Cancel. */
export type Draft = { name: string; kind: Kind; notes: string; error?: string };
export const emptyDraft = (): Draft => ({ name: "", kind: "person", notes: "" });

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Whether a thing matches the search: every word in its name, kind or notes. */
export function matches(t: Thing, search: string): boolean {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	const text = `${t.name}\n${kindOf(t.kind).label}\n${t.notes}`.toLowerCase();
	return words.every((w) => text.includes(w));
}

/** The things a view shows: its search and filters applied. Without the Archive filter, archived ones are left out. */
export function visible(things: Thing[], view: Pick<View, "search" | "filters">): Thing[] {
	const kinds = view.filters.kind ?? [];
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	return things.filter((t) => t.archived === archived && (!kinds.length || kinds.includes(t.kind)) && matches(t, view.search));
}

function thingPane(t: Thing, ctx: Context): Node[] {
	return [
		ui.form("thing", {
			appearance: "inline",
			facts: thingFacts(t),
			values: { name: t.name, kind: t.kind, notes: t.notes },
			fields: { name: { heading: true, placeholder: "Name" }, notes: { markdown: true, placeholder: "What to remember about it" } },
		}),
		// ToolBelt fills it with the thing's changes; hosts without it get no History section.
		...(ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(t.id), created: t.created }] } satisfies Node] : []),
	];
}

function thingRow(t: Thing, ctx: Context): Row {
	const kind = kindOf(t.kind);
	return ui.row(TABLE, {
		id: String(t.id),
		group: [{ id: kind.value, label: kind.group, icon: kind.icon }],
		facts: thingFacts(t),
		cells: {
			name: { text: t.name, icon: kind.icon },
			kind: kind.label,
			updated: { text: "", at: t.updated },
		},
		pane: thingPane(t, ctx),
	});
}

/** The order rows go in: by kind as KINDS lists them, then by name. */
const kindOrder = new Map(KINDS.map((k, i) => [k.value, i]));
const byKind = (a: Thing, b: Thing) => kindOrder.get(a.kind)! - kindOrder.get(b.kind)! || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;

function newDialog(draft: Draft) {
	return ui.dialog("thing-new", {
		submit: { label: "Save" },
		children: [
			...(draft.error ? [{ type: "text", text: draft.error, tone: "danger" } satisfies Node] : []),
			ui.form("thing-draft", {
				values: { name: draft.name, kind: draft.kind, notes: draft.notes },
				fields: { name: { placeholder: "Dr. Kim, Blue Civic, Lake house…", autofocus: true }, notes: { markdown: true } },
			}),
		],
	});
}

export function thingsPage(things: Thing[], view: View, ctx: Context, draft: Draft | undefined): Node {
	const shown = visible(things, view).sort(byKind);
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const filtered = !!view.search.trim() || !!(view.filters.kind ?? []).length;
	const counts = Object.fromEntries(KINDS.map((k) => [k.value, { count: things.filter((t) => t.kind === k.value && t.archived === archived).length }]));
	return {
		type: "page",
		search: { placeholder: "Search people & things" },
		actions: ui.toolbar(SCREEN_ID),
		filters: [ui.filter(SCREEN_ID, "kind", { options: counts }), ui.filter(SCREEN_ID, "archived")],
		summary: plural(shown.length, archived ? "archived" : "thing", archived ? "archived" : "things"),
		children: [
			{
				type: "table",
				id: TABLE,
				columns: [
					{ key: "name", title: "Name", grow: true },
					{ key: "kind", title: "Kind", width: 130, optional: true },
					{ key: "updated", title: "Updated", width: 120, optional: true },
				],
				actions: ui.rowActions(TABLE),
				rows: shown.map((t) => thingRow(t, ctx)),
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" }
					: archived
						? { title: "Nothing archived", icon: "archive" }
						: { title: "No people or things yet", description: "Add the people, things and places in your life: your car, your home, your doctor.", icon: "earth" },
			},
		],
		...(draft && { dialog: newDialog(draft) }),
	};
}

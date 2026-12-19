// How World's screens look, all drawn from the declaration (declared.ts) so they can't drift from
// what agents are told: People & things (a thing's drawer lists its arrangements and what happened
// to it), Arrangements and Happenings, each with its New dialog.
import type { Context, Node, Row, View } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { ARCHIVED, arrangementFacts, ARRANGEMENTS, HAPPENINGS, THINGS, thingFacts, ui } from "./declared";
import type { Task } from "./services";
import { ARRANGEMENT_TYPES, arrangementTypeOf, dateWords, fileName, KINDS, kindOf, measured, monthWords, type Arrangement, type Document, type ArrangementState, type Happening, type HappeningState, type Kind, type Thing, type World } from "./model";

/** A New dialog's draft, per instance, until Save or Cancel. */
export type ThingDraft = { dialog: "thing-new"; name: string; kind: Kind; notes: string; error?: string };
export type ArrangementDraft = { dialog: "arrangement-new"; error?: string } & Omit<ArrangementState, "a" | "b"> & { a: string; b: string };
export type HappeningDraft = { dialog: "happening-new"; error?: string } & HappeningState;
export type MeasurementDraft = { dialog: "measurement-new"; thing: number; quantity: string; value: string; unit: string; date: string; notes: string; error?: string };
/** Add document's draft, or Edit document's (with the document's id). */
export type DocumentDraft = { dialog: "document-new" | "document-edit"; thing: number; doc?: number; path: string; title: string; expires: string; notes: string; error?: string };
/** Make a task's draft, until Save makes it in OnTrack. */
export type TaskDraft = { dialog: "task-new"; title: string; due: string; about: number[]; notes: string; error?: string };
export type Draft = ThingDraft | ArrangementDraft | HappeningDraft | MeasurementDraft | DocumentDraft | TaskDraft;

/** What a screen knows of OnTrack's tasks: whether they can be used, why not, and the last answer. */
export type TasksView = { available: boolean; reason?: string; answer?: { tasks: Task[] } | { error: string } };
export const NO_TASKS: TasksView = { available: false };
export const thingDraft = (): ThingDraft => ({ dialog: "thing-new", name: "", kind: "person", notes: "" });
export const arrangementDraft = (self: number): ArrangementDraft => ({ dialog: "arrangement-new", type: "ownership", a: String(self), b: "", name: "", starts: "", renews: "", ends: "", notes: "" });

export const happeningDraft = (today: string, things: number[] = []): HappeningDraft => ({ dialog: "happening-new", title: "", date: today, things, notes: "" });

export const measurementDraft = (thing: number, today: string): MeasurementDraft => ({ dialog: "measurement-new", thing, quantity: "", value: "", unit: "", date: today, notes: "" });
export const documentDraft = (thing: number, d?: Document, shown = ""): DocumentDraft =>
	d ? { dialog: "document-edit", thing, doc: d.id, path: shown, title: d.title, expires: d.expires, notes: d.notes } : { dialog: "document-new", thing, path: "", title: "", expires: "", notes: "" };

export const taskDraft = (about: number[], title = "", due = ""): TaskDraft => ({ dialog: "task-new", title, due, about, notes: "" });

/** How many measurements a thing's drawer lists, and how many quantities its figures show. */
export const MEASUREMENTS_SHOWN = 20;
export const STATS_SHOWN = 4;

/** How many happenings a thing's drawer lists; the rest are on Happenings. */
export const HAPPENED_SHOWN = 10;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (search: string) => search.toLowerCase().split(/\s+/).filter(Boolean);
const history = (ctx: Context, row: number, created: number): Node[] =>
	ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(row), created }] }] : [];
const errorText = (error?: string): Node[] => (error ? [{ type: "text", text: error, tone: "danger" }] : []);

// ── People & things ─────────────────────────────────────────────────────

/** Whether a thing matches the search: every word in its name, kind or notes. */
export function matches(t: Thing, search: string): boolean {
	const text = `${t.name}\n${kindOf(t.kind).label}\n${t.notes}`.toLowerCase();
	return words(search).every((w) => text.includes(w));
}

/** The things a view shows: its search and filters applied. Without the Archive filter, archived ones are left out. */
export function visible(things: Thing[], view: Pick<View, "search" | "filters">): Thing[] {
	const kinds = view.filters.kind ?? [];
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	return things.filter((t) => t.archived === archived && (!kinds.length || kinds.includes(t.kind)) && matches(t, view.search));
}

/** A thing's arrangements, as its drawer lists them: how each reads, its role in it and its next date. */
function arrangementsCard(w: World, t: Thing, labels: Map<number, string>, ctx: Context): Node[] {
	const mine = w.arrangementsOf(t.id).sort((x, y) => Number(w.ended(x)) - Number(w.ended(y)) || w.title(x, labels).localeCompare(w.title(y, labels)));
	if (!mine.length) return [];
	return [
		{
			type: "card",
			title: "Arrangements",
			children: [
				{
					type: "list",
					id: "arrangements",
					items: mine.map((a) => {
						const kind = arrangementTypeOf(a.type);
						const next = w.ended(a) ? `Ended ${dateWords(a.ends)}` : a.renews ? `Renews ${dateWords(a.renews)}` : a.ends ? `Ends ${dateWords(a.ends)}` : undefined;
						return { id: String(a.id), title: w.title(a, labels), subtitle: a.a === t.id ? kind.a : kind.b, icon: kind.icon, ...(next && { meta: next }) };
					}),
					...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-arrangement") }),
				},
			],
		},
	];
}

/** What happened to a thing, newest first, with Log a happening. */
function happenedCard(w: World, t: Thing, labels: Map<number, string>, ctx: Context): Node {
	const all = w.happeningsOf(t.id);
	const shown = all.slice(0, HAPPENED_SHOWN);
	const items = shown.map((h) => {
		const others = w.involved({ things: h.things.filter((id) => id !== t.id) }, labels);
		return { id: String(h.id), title: h.title, icon: "history", meta: dateWords(h.date), ...(others.length && { subtitle: others.join(", ") }) };
	});
	return {
		type: "card",
		title: "What happened",
		actions: [ui.action("log-happening")],
		children: !all.length
			? [{ type: "text", text: "Nothing yet: an oil change, a checkup or a purchase goes here.", tone: "muted" }]
			: [
					{ type: "list", id: "happened", items, ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-happening") }) },
					...(all.length > shown.length ? [{ type: "text" as const, text: `${plural(all.length - shown.length, "earlier one")} on Happenings.`, tone: "muted" as const }] : []),
				],
	};
}

/** A thing's documents: links to files where they are, each with whether it's there and its expiry. */
function documentsCard(w: World, t: Thing): Node {
	const docs = w.documentsOf(t.id);
	return {
		type: "card",
		title: "Documents",
		actions: [ui.action("add-document")],
		children: !docs.length
			? [{ type: "text", text: "Link a policy, a manual or a receipt where it is: World never copies it.", tone: "muted" }]
			: [
					{
						type: "list",
						id: "documents",
						of: "documents",
						items: docs.map((d) => {
							const file = w.filePath(d);
							const there = existsSync(file);
							const meta = !there ? "File missing" : w.expired(d) ? `Expired ${dateWords(d.expires)}` : d.expires ? `Expires ${dateWords(d.expires)}` : undefined;
							return { id: String(d.id), title: d.title, subtitle: w.shownPath(d), icon: there ? `file:${file}` : "file-x", ...(meta && { meta }), actions: ui.itemActions("documents") };
						}),
					},
				],
	};
}

/** A thing's measurements: the latest of each quantity as figures, then every reading, newest first. */
function measurementsCard(w: World, t: Thing): Node {
	const all = w.measurementsOf(t.id);
	const shown = all.slice(0, MEASUREMENTS_SHOWN);
	return {
		type: "card",
		title: "Measurements",
		actions: [ui.action("add-measurement")],
		children: !all.length
			? [{ type: "text", text: "Readings over time: an odometer, a weight, a meter.", tone: "muted" }]
			: [
					{ type: "stats", items: latest(w, t) },
					{
						type: "list",
						id: "measurements",
						of: "measurements",
						items: shown.map((m) => ({ id: String(m.id), title: measured(m), subtitle: m.notes ? `${m.quantity} · ${m.notes}` : m.quantity, meta: dateWords(m.date), icon: "ruler", actions: ui.itemActions("measurements") })),
					},
					...(all.length > shown.length ? [{ type: "text" as const, text: `And ${plural(all.length - shown.length, "earlier reading")}.`, tone: "muted" as const }] : []),
				],
	};
}

/** The latest of a thing's quantities, the most recently measured first, as figures. */
const latest = (w: World, t: Thing) =>
	w
		.quantities(t.id)
		.slice(0, STATS_SHOWN)
		.map((q) => ({ label: q.quantity, value: measured(q.latest), hint: dateWords(q.latest.date) }));

/**
 * The tasks in OnTrack about some of World's things, with an action to make one. Nothing when
 * OnTrack's tasks can't be used, unless the person could allow them: then why not.
 */
function tasksCard(view: TasksView, about: number[], action: ReturnType<typeof ui.action> | undefined, empty: string): Node[] {
	if (!view.available) return view.reason ? [{ type: "card", title: "Tasks", children: [{ type: "text", text: view.reason, tone: "muted" }] }] : [];
	const mine = view.answer && "tasks" in view.answer ? view.answer.tasks.filter((t) => t.subjects.some((s) => about.includes(Number(s)))) : [];
	const children: Node[] =
		view.answer && "error" in view.answer
			? [{ type: "text", text: view.answer.error, tone: "muted" }]
			: !mine.length
				? [{ type: "text", text: view.answer ? empty : "Asking OnTrack…", tone: "muted" }]
				: [
						{
							type: "list",
							id: "tasks",
							items: mine.map((t) => ({ id: t.id, title: `#${t.number} ${t.title}`, subtitle: t.stateLabel, icon: t.done ? "circle-check" : "circle", ...(t.due && { meta: `Due ${dateWords(t.due.slice(0, 10))}` }) })),
						},
					];
	return [{ type: "card", title: "Tasks", ...(action && { actions: [action] }), children }];
}

function thingRow(w: World, t: Thing, labels: Map<number, string>, ctx: Context, tasks: TasksView): Row {
	const kind = kindOf(t.kind);
	const self = w.isSelf(t);
	const facts = thingFacts(t, self, tasks.available);
	return ui.row("things", {
		id: String(t.id),
		group: [{ id: kind.value, label: kind.group, icon: kind.icon }],
		facts,
		cells: {
			name: { text: t.name, icon: kind.icon, ...(self && { suffix: { text: "You" } }) },
			kind: kind.label,
			updated: { text: "", at: t.updated },
		},
		pane: [
			ui.form("thing", {
				appearance: "inline",
				facts,
				values: { name: t.name, kind: t.kind, notes: t.notes },
				fields: { name: { heading: true, placeholder: "Name" }, notes: { markdown: true, placeholder: "What to remember about it" } },
			}),
			...tasksCard(tasks, [t.id], ui.action("make-task"), "No open tasks about it."),
			...arrangementsCard(w, t, labels, ctx),
			documentsCard(w, t),
			measurementsCard(w, t),
			happenedCard(w, t, labels, ctx),
			...history(ctx, t.id, t.created),
		],
	});
}

/** The order rows go in: by kind as KINDS lists them, Me first among people, then by name. */
const kindOrder = new Map(KINDS.map((k, i) => [k.value, i]));

function thingDialog(d: ThingDraft) {
	return ui.dialog("thing-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("thing-draft", {
				values: { name: d.name, kind: d.kind, notes: d.notes },
				fields: { name: { placeholder: "Dr. Kim, Blue Civic, Lake house…", autofocus: true }, notes: { markdown: true } },
			}),
		],
	});
}

export function thingsPage(w: World, view: View, ctx: Context, draft: Draft | undefined, tasks: TasksView = NO_TASKS): Node {
	const all = w.things();
	const self = w.selfId();
	const labels = w.labels(all);
	const shown = visible(all, view).sort((a, b) => kindOrder.get(a.kind)! - kindOrder.get(b.kind)! || Number(b.id === self) - Number(a.id === self) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const filtered = !!view.search.trim() || !!(view.filters.kind ?? []).length;
	const counts = Object.fromEntries(KINDS.map((k) => [k.value, { count: all.filter((t) => t.kind === k.value && t.archived === archived).length }]));
	return {
		type: "page",
		search: { placeholder: "Search people & things" },
		actions: ui.toolbar(THINGS),
		filters: [ui.filter(THINGS, "kind", { options: counts }), ui.filter(THINGS, "archived")],
		summary: plural(shown.length, archived ? "archived" : "thing", archived ? "archived" : "things"),
		children: [
			{
				type: "table",
				id: "things",
				columns: [
					{ key: "name", title: "Name", grow: true },
					{ key: "kind", title: "Kind", width: 130, optional: true },
					{ key: "updated", title: "Updated", width: 120, optional: true },
				],
				actions: ui.rowActions("things"),
				rows: shown.map((t) => thingRow(w, t, labels, ctx, tasks)),
				empty: filtered ? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" } : { title: "Nothing archived", icon: "archive" },
			},
		],
		...(draft?.dialog === "thing-new" && { dialog: thingDialog(draft) }),
		...(draft?.dialog === "happening-new" && { dialog: happeningDialog(draft) }),
		...(draft?.dialog === "measurement-new" && { dialog: measurementDialog(draft) }),
		...((draft?.dialog === "document-new" || draft?.dialog === "document-edit") && { dialog: documentDialog(draft) }),
		...(draft?.dialog === "task-new" && { dialog: taskDialog(draft) }),
	};
}

function taskDialog(d: TaskDraft) {
	return ui.dialog("task-new", {
		submit: { label: "Make it" },
		children: [
			...errorText(d.error),
			ui.form("task-draft", {
				values: { title: d.title, due: d.due, about: d.about.map((id) => ({ key: String(id) })), notes: d.notes },
				fields: { title: { placeholder: "Renew the car insurance", autofocus: true }, notes: { markdown: true } },
			}),
		],
	});
}

function measurementDialog(d: MeasurementDraft) {
	return ui.dialog("measurement-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("measurement-draft", {
				values: { quantity: d.quantity, value: d.value, unit: d.unit, date: d.date, notes: d.notes },
				fields: { quantity: { placeholder: "Odometer, Weight…", autofocus: true }, value: { placeholder: "84,900" }, unit: { placeholder: "km, kg…" } },
			}),
		],
	});
}

function documentDialog(d: DocumentDraft) {
	return ui.dialog(d.dialog, {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("document-draft", {
				values: { path: d.path, title: d.title, expires: d.expires, notes: d.notes },
				fields: { path: { placeholder: "~/Documents/Car insurance policy.pdf", autofocus: d.dialog === "document-new" }, title: { placeholder: d.path.trim() ? fileName(d.path.trim()) : "The file's name" } },
			}),
		],
	});
}

// ── Arrangements ────────────────────────────────────────────────────────

const typeOrder = new Map(ARRANGEMENT_TYPES.map((t, i) => [t.value, i]));
const ENDED = { id: "ended", label: "Ended", icon: "history" };

/** The party fields' choices are the `things` vocabulary; their labels are the kind's roles. */
const partyFields = (type: Arrangement["type"]) => {
	const kind = arrangementTypeOf(type);
	return { a: { label: kind.a, placeholder: "Choose…" }, b: { label: kind.b, placeholder: "Choose…" } };
};

/** Who a renewal task is about: an arrangement's parties other than Me, or Me when that's all. */
export const renewalAbout = (w: World, a: Pick<Arrangement, "a" | "b">) => {
	const parties = [a.a, a.b].filter((id): id is number => id !== null);
	const others = parties.filter((id) => id !== w.selfId());
	return others.length ? others : parties;
};

function arrangementRow(w: World, a: Arrangement, labels: Map<number, string>, ctx: Context, tasks: TasksView): Row {
	const kind = arrangementTypeOf(a.type);
	const facts = arrangementFacts(a, tasks.available);
	const ended = w.ended(a);
	const parties = ([a.a, a.b] as const).flatMap((id, i) => (id === null ? [] : [{ id: String(id), title: labels.get(id) ?? "—", subtitle: i === 0 ? kind.a : kind.b, icon: kindOf(w.thing(id)!.kind).icon }]));
	return ui.row("arrangements", {
		id: String(a.id),
		group: [ended ? ENDED : { id: kind.value, label: kind.label, icon: kind.icon }],
		facts,
		cells: {
			title: { text: w.title(a, labels), icon: kind.icon, ...(ended && { tone: "muted" as const }) },
			kind: kind.label,
			renews: a.renews ? dateWords(a.renews) : null,
			ends: a.ends ? dateWords(a.ends) : null,
		},
		pane: [
			ui.form("arrangement", {
				appearance: "inline",
				facts,
				values: { type: a.type, a: a.a === null ? "" : String(a.a), b: a.b === null ? "" : String(a.b), name: a.name, starts: a.starts, renews: a.renews, ends: a.ends, notes: a.notes },
				fields: { ...partyFields(a.type), name: { heading: true, placeholder: w.title({ ...a, name: "" }, labels) }, notes: { markdown: true, placeholder: "Policy number, terms, who to call" } },
			}),
			...tasksCard(tasks, renewalAbout(w, a), facts.dated ? ui.action("make-renewal-task") : undefined, facts.dated ? "No open tasks about its parties." : "No open tasks about its parties. Give it a renewal or end date to make a renewal task."),
			...(parties.length ? [{ type: "card", title: "Parties", children: [{ type: "list", id: "parties", items: parties, ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-party") }) }] } satisfies Node] : []),
			...history(ctx, a.id, a.created),
		],
	});
}

function arrangementDialog(d: ArrangementDraft) {
	return ui.dialog("arrangement-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("arrangement-draft", {
				values: { type: d.type, a: d.a, b: d.b, name: d.name, starts: d.starts, renews: d.renews, ends: d.ends, notes: d.notes },
				fields: { ...partyFields(d.type), notes: { markdown: true } },
			}),
		],
	});
}

/** Whether an arrangement matches the search: every word in how it reads, its kind or its notes. */
const arrangementMatches = (w: World, a: Arrangement, labels: Map<number, string>, search: string) => {
	const text = `${w.title(a, labels)}\n${w.title({ ...a, name: "" }, labels)}\n${arrangementTypeOf(a.type).label}\n${a.notes}`.toLowerCase();
	return words(search).every((x) => text.includes(x));
};

export function arrangementsPage(w: World, view: View, ctx: Context, draft: Draft | undefined, tasks: TasksView = NO_TASKS): Node {
	const labels = w.labels();
	const all = w.arrangements();
	const types = view.filters.type ?? [];
	const shown = all
		.filter((a) => (!types.length || types.includes(a.type)) && arrangementMatches(w, a, labels, view.search))
		.sort((x, y) => Number(w.ended(x)) - Number(w.ended(y)) || typeOrder.get(x.type)! - typeOrder.get(y.type)! || w.title(x, labels).localeCompare(w.title(y, labels)) || x.id - y.id);
	const counts = Object.fromEntries(ARRANGEMENT_TYPES.map((t) => [t.value, { count: all.filter((a) => a.type === t.value).length }]));
	const filtered = !!view.search.trim() || !!types.length;
	return {
		type: "page",
		search: { placeholder: "Search arrangements" },
		actions: ui.toolbar(ARRANGEMENTS),
		filters: [ui.filter(ARRANGEMENTS, "type", { options: counts })],
		summary: plural(shown.length, "arrangement"),
		children: [
			{
				type: "table",
				id: "arrangements",
				columns: [
					{ key: "title", title: "Arrangement", grow: true },
					{ key: "kind", title: "Kind", width: 120, optional: true },
					{ key: "renews", title: "Renews", width: 120, optional: true },
					{ key: "ends", title: "Ends", width: 120, optional: true },
				],
				actions: ui.rowActions("arrangements"),
				rows: shown.map((a) => arrangementRow(w, a, labels, ctx, tasks)),
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filter.", icon: "search" }
					: { title: "No arrangements yet", description: "Who insures, owns, employs or cares for what: your car insurance, your doctor, your lease.", icon: "link" },
			},
		],
		...(draft?.dialog === "arrangement-new" && { dialog: arrangementDialog(draft) }),
		...(draft?.dialog === "task-new" && { dialog: taskDialog(draft) }),
	};
}

// ── Happenings ──────────────────────────────────────────────────────────

/** A tags field's value for a happening's things. */
const tagsOf = (things: number[]) => things.map((id) => ({ key: String(id) }));

function happeningDialog(d: HappeningDraft) {
	return ui.dialog("happening-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("happening-draft", {
				values: { title: d.title, date: d.date, things: tagsOf(d.things), notes: d.notes },
				fields: { title: { placeholder: "Oil change, checkup, bought…", autofocus: true }, notes: { markdown: true } },
			}),
		],
	});
}

function happeningRow(w: World, h: Happening, labels: Map<number, string>, ctx: Context): Row {
	const involved = h.things.flatMap((id) => {
		const t = w.thing(id);
		return t ? [{ id: String(id), title: labels.get(id)!, subtitle: kindOf(t.kind).label, icon: kindOf(t.kind).icon }] : [];
	});
	return ui.row("happenings", {
		id: String(h.id),
		group: [{ id: h.date.slice(0, 7), label: monthWords(h.date), icon: "calendar" }],
		cells: {
			title: { text: h.title, icon: "history" },
			involved: involved.map((i) => i.title).join(", ") || null,
			date: dateWords(h.date),
		},
		pane: [
			ui.form("happening", {
				appearance: "inline",
				values: { title: h.title, date: h.date, things: tagsOf(h.things), notes: h.notes },
				fields: { title: { heading: true, placeholder: "What happened" }, notes: { markdown: true, placeholder: "Mileage, cost, who did it, what to remember" } },
			}),
			...(involved.length ? [{ type: "card", title: "Involved", children: [{ type: "list", id: "involved", items: involved, ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-involved") }) }] } satisfies Node] : []),
			...history(ctx, h.id, h.created),
		],
	});
}

/** Whether a happening matches the search: every word in what happened, who it involved or its notes. */
const happeningMatches = (w: World, h: Happening, labels: Map<number, string>, search: string) => {
	const text = `${h.title}\n${w.involved(h, labels).join("\n")}\n${h.notes}`.toLowerCase();
	return words(search).every((x) => text.includes(x));
};

export function happeningsPage(w: World, view: View, ctx: Context, draft: Draft | undefined): Node {
	const labels = w.labels();
	const shown = w.happenings().filter((h) => happeningMatches(w, h, labels, view.search));
	return {
		type: "page",
		search: { placeholder: "Search happenings" },
		actions: ui.toolbar(HAPPENINGS),
		summary: plural(shown.length, "happening"),
		children: [
			{
				type: "table",
				id: "happenings",
				columns: [
					{ key: "title", title: "What happened", grow: true },
					{ key: "involved", title: "Involved", width: 220, optional: true },
					{ key: "date", title: "When", width: 120 },
				],
				actions: ui.rowActions("happenings"),
				rows: shown.map((h) => happeningRow(w, h, labels, ctx)),
				empty: view.search.trim()
					? { title: "Nothing matches", description: "Try other words.", icon: "search" }
					: { title: "Nothing has happened yet", description: "What happened and when: an oil change, a vaccination, a purchase.", icon: "history" },
			},
		],
		...(draft?.dialog === "happening-new" && { dialog: happeningDialog(draft) }),
	};
}

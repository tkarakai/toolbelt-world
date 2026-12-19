// World: the people, things and places in a person's life, the arrangements between them and what
// happened to them, with notes and a permanent record of every change (store.ts, model.ts). Screens are drawn in ui.ts;
// everything they offer is declared in declared.ts. Every change is written before its event
// returns, so there's never pending work.
import { dataDir, InvalidInput, PERSON, type Context, type PluginDefinition, type RecordChange, type RevertRecord } from "@toolbelt/sdk";
import { join } from "node:path";
import { ARRANGEMENTS, bindThings, HAPPENINGS, surface, THINGS, ui } from "./declared";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { arrangementTypeOf, isArrangementType, isKind, localDate, measured, World, type ArrangementState, type Document } from "./model";
import { SAMPLE, SAMPLE_ARRANGEMENTS, SAMPLE_DOCUMENTS, SAMPLE_HAPPENINGS, SAMPLE_MEASUREMENTS } from "./sample";
import { Invalid, Store } from "./store";
import { subjectsService, Tasks, TASKS_POLL_MS } from "./services";
import { arrangementDraft, arrangementsPage, documentDraft, happeningDraft, happeningsPage, measurementDraft, renewalAbout, taskDraft, thingDraft, thingsPage, type ArrangementDraft, type Draft, type TasksView } from "./ui";

/** Opens a file, or shows it in Finder (`reveal`), on the person's Mac. */
export type Opener = (path: string, reveal: boolean) => void;
const openWithMac: Opener = (path, reveal) => void Bun.spawn(["/usr/bin/open", ...(reveal ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });

/** Tests pass their own clock, database file, file opener and how often to ask OnTrack again. */
export type Options = { now?: () => number; file?: string; open?: Opener; pollMs?: number };

/** What an archive or unarchive's record puts back. */
type ArchiveRevert = { archived: boolean };

const ARRANGEMENT_FIELDS = ["type", "a", "b", "name", "starts", "renews", "ends", "notes"] as const;

/** Turns `Invalid` from the model into `InvalidInput`, which the person and agents read. */
function guard<T>(fn: () => T): T {
	try {
		return fn();
	} catch (e) {
		if (e instanceof Invalid) throw new InvalidInput(e.message);
		throw e;
	}
}

/** A party field's value: a thing's id as text, or "" for none. */
const partyOf = (value: unknown): number | null => (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null);

/** An Involved field's value: tags keyed by things' ids. */
function involvedOf(value: unknown): number[] {
	if (!Array.isArray(value)) throw new InvalidInput("Choose who or what it involved.");
	return value.map((t) => {
		const id = partyOf(t?.key);
		if (id === null) throw new InvalidInput("That person or thing is no longer in World.");
		return id;
	});
}

export function world(options: Options = {}): PluginDefinition {
	const now = options.now ?? Date.now;
	const open = options.open ?? openWithMac;
	let model: World | undefined;
	const w = () => (model ??= new World(new Store(options.file ?? join(dataDir(), "world.sqlite")), now, dataDir));
	/** The context of the running plugin, to draw its screens again when OnTrack's tasks come. */
	let live: Context | undefined;
	const tasks = new Tasks(now, () => live?.invalidate());
	/** Asks OnTrack again while one of World's screens is in view (`in-view`). */
	let polling: ReturnType<typeof setInterval> | undefined;
	function watchTasks(ctx: Context, inView: boolean) {
		if (!inView) {
			clearInterval(polling);
			polling = undefined;
			return;
		}
		if (polling) return;
		void tasks.check(ctx);
		polling = setInterval(() => void tasks.check(ctx), options.pollMs ?? TASKS_POLL_MS);
	}
	/** What a screen shows of OnTrack's tasks. */
	async function tasksView(ctx: Context): Promise<TasksView> {
		const status = Tasks.status(ctx);
		if (!status.available) return { available: false, ...(status.reason && { reason: status.reason }) };
		const answer = await tasks.current(ctx);
		return { available: true, ...(answer && { answer }) };
	}
	/** The New dialogs' drafts, per surface and instance. */
	const drafts = new Map<string, Draft>();
	const key = (surface: string, instance: string) => `${surface}\n${instance}`;

	/** The record a row event names, or an error the person reads. */
	const idOf = (rowId: unknown) => (typeof rowId === "string" && /^\d+$/.test(rowId) ? Number(rowId) : -1);
	function thingOf(rowId: unknown) {
		const t = w().thing(idOf(rowId));
		if (!t) throw new InvalidInput("That's no longer here.");
		return t;
	}
	function arrangementOf(rowId: unknown) {
		const a = w().arrangement(idOf(rowId));
		if (!a) throw new InvalidInput("That arrangement is no longer here.");
		return a;
	}

	function happeningOf(rowId: unknown) {
		const h = w().happening(idOf(rowId));
		if (!h) throw new InvalidInput("That happening is no longer here.");
		return h;
	}

	/** The document a list item names, on the row it's in. */
	function documentOf(rowId: unknown, item: unknown): Document {
		const d = w().document(idOf(item));
		if (!d || String(d.thing) !== rowId) throw new InvalidInput("That document is no longer here.");
		return d;
	}

	/** What a history record says about a document. */
	const docWords = (d: Document) => `${d.title} (${w().shownPath(d)}${d.expires ? `, expires ${d.expires}` : ""})`.slice(0, 200);

	function setArchived(id: number, archived: boolean, ctx: Context) {
		const t = thingOf(String(id));
		if (t.archived === archived) return { unchanged: true };
		guard(() => w().changeThing(t.id, { archived }));
		const revert: ArchiveRevert = { archived: !archived };
		ctx.recorded({ row: String(t.id), field: "Archived", from: archived ? "No" : "Yes", to: archived ? "Yes" : "No", revert });
		ctx.invalidate();
	}

	/** Saves a New dialog's draft: adds the record, closes the dialog and, given a screen, selects the new row there. */
	function save(k: string, instance: string, screen: string | null, ctx: Context, add: (d: Draft) => { id: number; title: string; record?: RecordChange }) {
		const draft = drafts.get(k);
		if (!draft) return false;
		try {
			const made = guard(() => add(draft));
			drafts.delete(k);
			ctx.recorded(made.record ?? { row: String(made.id), kind: "add" });
			ctx.toast(`Added ${made.title}`, "success");
			if (instance === PERSON && screen) ctx.navigate(screen, { select: String(made.id) });
			ctx.invalidate();
			return { data: { id: String(made.id) } };
		} catch (e) {
			if (e instanceof InvalidInput) {
				drafts.set(k, { ...draft, error: e.message });
				ctx.invalidate();
			}
			throw e;
		}
	}

	/** Make a task's Save: makes the task in OnTrack; a refusal shows in the dialog. */
	async function saveTask(k: string, ctx: Context) {
		const d = drafts.get(k);
		if (d?.dialog !== "task-new") return false;
		try {
			const title = d.title.replace(/\s+/g, " ").trim();
			if (!title) throw new InvalidInput("Say what the task is.");
			const made = await tasks.create(ctx, { title, subjects: d.about, due: d.due, notes: d.notes });
			drafts.delete(k);
			ctx.toast(made.number ? `Made #${made.number} ${made.title} in OnTrack` : `Made ${made.title} in OnTrack`, "success");
			ctx.invalidate();
		} catch (e) {
			if (e instanceof InvalidInput && drafts.get(k) === d) {
				drafts.set(k, { ...d, error: e.message });
				ctx.invalidate();
			}
			throw e;
		}
	}

	function draftField(k: string, field: string, value: unknown, ctx: Context) {
		const d = drafts.get(k);
		if (!d) return false;
		if (d.dialog === "happening-new") {
			if (field === "title" || field === "date" || field === "notes") drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined });
			else if (field === "things") drafts.set(k, { ...d, things: involvedOf(value), error: undefined });
			else return false;
		} else if (d.dialog === "thing-new") {
			if (field === "name" || field === "notes") drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined });
			else if (field === "kind" && isKind(value)) drafts.set(k, { ...d, kind: value, error: undefined });
			else return false;
		} else if (d.dialog === "measurement-new") {
			if (["quantity", "value", "unit", "date", "notes"].includes(field)) drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined });
			else return false;
		} else if (d.dialog === "document-new" || d.dialog === "document-edit") {
			if (["path", "title", "expires", "notes"].includes(field)) drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined });
			else return false;
		} else if (d.dialog === "task-new") {
			if (field === "title" || field === "due" || field === "notes") drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined });
			else if (field === "about") drafts.set(k, { ...d, about: involvedOf(value), error: undefined });
			else return false;
		} else if (d.dialog === "arrangement-new") {
			if (field === "type" && isArrangementType(value)) drafts.set(k, { ...d, type: value, error: undefined });
			else if ((ARRANGEMENT_FIELDS as readonly string[]).includes(field) && field !== "type") drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined } as ArrangementDraft);
			else return false;
		} else return false;
		ctx.invalidate();
	}

	return {
		declared: ui,
		services: { subjects: subjectsService(w) },
		onServiceState(service, _status, ctx) {
			if (service !== "tasks") return;
			tasks.stale();
			ctx.invalidate();
		},
		onInView(inView, ctx) {
			watchTasks(ctx, inView?.plugin === "world");
		},
		views: {
			[surface(THINGS)]: { search: true, filters: { kind: [], archived: [] } },
			[surface(ARRANGEMENTS)]: { search: true, filters: { type: [] } },
			[surface(HAPPENINGS)]: { search: true },
		},
		start(ctx) {
			live = ctx;
			const world = w();
			// The `things` vocabulary: every thing, by the name choices show for it.
			bindThings(() => [...world.labels()].map(([id, label]) => ({ id: String(id), label })));
			const self = world.selfId();
			// A sandboxed profile starts with fictional people and things, so the screens have something to show.
			if (ctx.sandbox && world.things().length === 1) {
				const ids = new Map(SAMPLE.map((t) => [t.name, world.addThing(t).id]));
				const id = (name: string) => (name === "Me" ? self : ids.get(name)!);
				for (const a of SAMPLE_ARRANGEMENTS) world.addArrangement({ ...a, a: id(a.a), b: id(a.b) });
				const day = (ago: number) => localDate(now() - ago * 86_400_000);
				for (const h of SAMPLE_HAPPENINGS) world.addHappening({ title: h.title, date: day(h.daysAgo), things: h.things.map(id), notes: h.notes ?? "" });
				for (const m of SAMPLE_MEASUREMENTS) world.addMeasurement({ thing: id(m.thing), quantity: m.quantity, value: m.value, unit: m.unit, date: day(m.daysAgo) });
				// Sample files live in World's own data folder: the person's files are never touched.
				const folder = join(dataDir(), "Sample documents");
				mkdirSync(folder, { recursive: true });
				for (const d of SAMPLE_DOCUMENTS) {
					const path = join(folder, d.file);
					if (d.text !== undefined && !existsSync(path)) writeFileSync(path, d.text);
					world.addDocument({ thing: id(d.thing), path: join("Sample documents", d.file), title: d.title, expires: d.expires ?? "" }, { inData: true });
				}
			}
		},
		prepare: () => ({ ready: true }),
		stop() {
			clearInterval(polling);
			polling = undefined;
			model?.store.close();
			model = undefined;
		},
		render: {
			[surface(THINGS)]: async (ctx, view) => thingsPage(w(), view, ctx, drafts.get(key(surface(THINGS), view.instance)), await tasksView(ctx)),
			[surface(ARRANGEMENTS)]: async (ctx, view) => arrangementsPage(w(), view, ctx, drafts.get(key(surface(ARRANGEMENTS), view.instance)), await tasksView(ctx)),
			[surface(HAPPENINGS)]: (ctx, view) => happeningsPage(w(), view, ctx, drafts.get(key(surface(HAPPENINGS), view.instance))),
		},
		onClose(s, _ctx, { instance }) {
			drafts.delete(key(s, instance));
		},
		onEvent(s, name, payload, ctx, { instance }) {
			const k = key(s, instance);
			switch (name) {
				case "new-thing":
					drafts.set(k, thingDraft());
					ctx.invalidate();
					return;
				case "new-arrangement":
					drafts.set(k, arrangementDraft(w().selfId()));
					ctx.invalidate();
					return;
				case "new-happening":
					drafts.set(k, happeningDraft(localDate(now())));
					ctx.invalidate();
					return;
				case "log-happening":
					drafts.set(k, happeningDraft(localDate(now()), [thingOf(payload?.rowId).id]));
					ctx.invalidate();
					return;
				case "add-measurement":
					drafts.set(k, measurementDraft(thingOf(payload?.rowId).id, localDate(now())));
					ctx.invalidate();
					return;
				case "add-document":
					drafts.set(k, documentDraft(thingOf(payload?.rowId).id));
					ctx.invalidate();
					return;
				case "edit-document": {
					const d = documentOf(payload?.rowId, payload?.item);
					drafts.set(k, documentDraft(d.thing, d, w().shownPath(d)));
					ctx.invalidate();
					return;
				}
				case "make-task":
					drafts.set(k, taskDraft([thingOf(payload?.rowId).id]));
					ctx.invalidate();
					return;
				case "make-renewal-task": {
					const a = arrangementOf(payload?.rowId);
					drafts.set(k, taskDraft(renewalAbout(w(), a), `Renew ${w().title(a)}`, a.renews || a.ends));
					ctx.invalidate();
					return;
				}
				case "save-task":
					return saveTask(k, ctx);
				case "dialog-close":
					drafts.delete(k);
					ctx.invalidate();
					return;
				case "save":
					if (drafts.get(k)?.dialog !== "thing-new") return false;
					return save(k, instance, THINGS, ctx, (d) => {
						if (d.dialog !== "thing-new") throw new Error("unreachable");
						const t = w().addThing({ name: d.name, kind: d.kind, notes: d.notes });
						return { id: t.id, title: t.name };
					});
				case "save-arrangement":
					if (drafts.get(k)?.dialog !== "arrangement-new") return false;
					return save(k, instance, ARRANGEMENTS, ctx, (d) => {
						if (d.dialog !== "arrangement-new") throw new Error("unreachable");
						const a = w().addArrangement({ type: d.type, a: partyOf(d.a), b: partyOf(d.b), name: d.name, starts: d.starts, renews: d.renews, ends: d.ends, notes: d.notes });
						return { id: a.id, title: w().title(a) };
					});
				case "save-happening":
					if (drafts.get(k)?.dialog !== "happening-new") return false;
					// From a thing's drawer, the person stays with the thing.
					return save(k, instance, s === surface(HAPPENINGS) ? HAPPENINGS : null, ctx, (d) => {
						if (d.dialog !== "happening-new") throw new Error("unreachable");
						const h = w().addHappening({ title: d.title, date: d.date, things: d.things, notes: d.notes });
						return { id: h.id, title: h.title };
					});
				case "save-measurement":
					if (drafts.get(k)?.dialog !== "measurement-new") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "measurement-new") throw new Error("unreachable");
						const m = w().addMeasurement({ thing: d.thing, quantity: d.quantity, value: d.value, unit: d.unit, date: d.date, notes: d.notes });
						return { id: m.id, title: `${m.quantity}: ${measured(m)}`, record: { row: String(m.thing), field: "Measurement", to: `${m.quantity}: ${measured(m)} on ${m.date}` } };
					});
				case "save-document":
					if (drafts.get(k)?.dialog !== "document-new") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "document-new") throw new Error("unreachable");
						const doc = w().addDocument({ thing: d.thing, path: d.path, title: d.title, expires: d.expires, notes: d.notes });
						return { id: doc.id, title: doc.title, record: { row: String(doc.thing), field: "Document", to: docWords(doc) } };
					});
				case "save-document-edit": {
					const draft = drafts.get(k);
					if (draft?.dialog !== "document-edit") return false;
					try {
						const doc = w().document(draft.doc!);
						if (!doc) throw new InvalidInput("That document is no longer here.");
						// A path left as shown stays as it is (World's own sample files are shown, not kept, that way).
						const path = draft.path.trim() === w().shownPath(doc) ? {} : { path: draft.path };
						const changed = guard(() => w().changeDocument(doc.id, { ...path, title: draft.title, expires: draft.expires, notes: draft.notes }));
						if (!changed) throw new InvalidInput("That document is no longer here.");
						drafts.delete(k);
						if (changed.before !== changed.after) ctx.recorded({ row: String(draft.thing), field: "Document", from: docWords(changed.before), to: docWords(changed.after) });
						ctx.invalidate();
						return changed.before === changed.after ? { unchanged: true } : undefined;
					} catch (e) {
						if (e instanceof InvalidInput) {
							drafts.set(k, { ...draft, error: e.message });
							ctx.invalidate();
						}
						throw e;
					}
				}
				case "delete-measurement": {
					const m = w().measurement(idOf(payload?.item));
					if (!m || String(m.thing) !== payload?.rowId) throw new InvalidInput("That measurement is no longer here.");
					w().deleteMeasurement(m.id);
					ctx.recorded({ row: String(m.thing), field: "Measurement", from: `${m.quantity}: ${measured(m)} on ${m.date}`, to: "—" });
					ctx.invalidate();
					return;
				}
				case "remove-document": {
					const d = documentOf(payload?.rowId, payload?.item);
					w().deleteDocument(d.id);
					ctx.recorded({ row: String(d.thing), field: "Document", from: docWords(d), to: "—" });
					ctx.toast(`Removed the link to ${d.title}`);
					ctx.invalidate();
					return;
				}
				case "open-document":
				case "reveal-document": {
					const d = documentOf(payload?.rowId, payload?.item);
					const file = w().filePath(d);
					if (!existsSync(file)) throw new InvalidInput(`${d.title} isn't at ${w().shownPath(d)} any more. Edit the link to where it is now.`);
					// A sandboxed profile never opens the person's apps.
					if (ctx.sandbox) ctx.toast(`Sandbox: World would ${name === "open-document" ? "open" : "show in Finder"} ${w().shownPath(d)}`);
					else open(file, name === "reveal-document");
					return;
				}
				case "archive":
					return setArchived(thingOf(payload?.rowId).id, true, ctx);
				case "unarchive":
					return setArchived(thingOf(payload?.rowId).id, false, ctx);
				case "delete": {
					const t = thingOf(payload?.rowId);
					const gone = guard(() => w().deleteThing(t.id))!;
					ctx.recorded({ row: String(t.id), kind: "remove" });
					for (const a of gone.arrangements) ctx.recorded({ row: String(a.id), field: "Party", from: t.name, to: "—" });
					for (const h of gone.happenings) ctx.recorded({ row: String(h.id), field: "Involved", from: t.name, to: "—" });
					ctx.toast(`Deleted ${t.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-arrangement": {
					const a = arrangementOf(payload?.rowId);
					const title = w().title(a);
					w().deleteArrangement(a.id);
					ctx.recorded({ row: String(a.id), kind: "remove" });
					ctx.toast(`Deleted ${title}`);
					ctx.invalidate();
					return;
				}
				case "delete-happening": {
					const h = happeningOf(payload?.rowId);
					w().deleteHappening(h.id);
					ctx.recorded({ row: String(h.id), kind: "remove" });
					ctx.toast(`Deleted ${h.title}`);
					ctx.invalidate();
					return;
				}
				case "open-happening":
					ctx.navigate(HAPPENINGS, { select: String(happeningOf(payload?.item ?? payload?.rowId).id) });
					return;
				case "open-involved":
					ctx.navigate(THINGS, { select: String(thingOf(payload?.item ?? payload?.rowId).id) });
					return;
				case "open-arrangement": {
					const a = arrangementOf(payload?.item ?? payload?.rowId);
					ctx.navigate(ARRANGEMENTS, { select: String(a.id) });
					return;
				}
				case "open-party": {
					const t = thingOf(payload?.item ?? payload?.rowId);
					ctx.navigate(THINGS, { select: String(t.id) });
					return;
				}
				case "field": {
					const { form, field, value, rowId } = payload ?? {};
					if (typeof form === "string" && form.endsWith("-draft")) return draftField(k, field, value, ctx);
					if (form === "thing") {
						const t = thingOf(rowId);
						if (field !== "name" && field !== "kind" && field !== "notes") return false;
						const { before, after } = guard(() => w().changeThing(t.id, { [field]: String(value ?? "") }))!;
						ctx.invalidate();
						return before === after ? { unchanged: true } : undefined;
					}
					if (form === "happening") {
						const h = happeningOf(rowId);
						if (field !== "title" && field !== "date" && field !== "things" && field !== "notes") return false;
						const { before, after } = guard(() => w().changeHappening(h.id, field === "things" ? { things: involvedOf(value) } : { [field]: String(value ?? "") }))!;
						ctx.invalidate();
						return before === after ? { unchanged: true } : undefined;
					}
					if (form === "arrangement") {
						const a = arrangementOf(rowId);
						if (!(ARRANGEMENT_FIELDS as readonly string[]).includes(field)) return false;
						const patch: Partial<ArrangementState> = field === "a" || field === "b" ? { [field]: partyOf(value) } : { [field]: String(value ?? "") };
						if ((field === "a" || field === "b") && patch[field as "a" | "b"] === null) throw new InvalidInput(`Choose its ${arrangementTypeOf(a.type)[field as "a" | "b"]}.`);
						const { before, after } = guard(() => w().changeArrangement(a.id, patch))!;
						ctx.invalidate();
						return before === after ? { unchanged: true } : undefined;
					}
					return false;
				}
			}
			return false;
		},
		onRevert(record: RevertRecord, ctx) {
			if (record.name !== "archive" && record.name !== "unarchive") return false;
			const revert = record.revert as ArchiveRevert | undefined;
			if (typeof revert?.archived !== "boolean") return false;
			const t = thingOf(record.row);
			if (t.archived === revert.archived) throw new InvalidInput(`${t.name} is ${t.archived ? "archived" : "not archived"} already.`);
			setArchived(t.id, revert.archived, ctx);
		},
	};
}

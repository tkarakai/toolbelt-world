// World: the people, things and places in a person's life, the arrangements between them and what
// happened to them, with notes and a permanent record of every change (store.ts, model.ts). Screens are drawn in ui.ts;
// everything they offer is declared in declared.ts. Every change is written before its event
// returns, so there's never pending work.
import { dataDir, InvalidInput, PERSON, type Context, type PluginDefinition, type RevertRecord } from "@toolbelt/sdk";
import { join } from "node:path";
import { ARRANGEMENTS, bindThings, HAPPENINGS, surface, THINGS, ui } from "./declared";
import { arrangementTypeOf, isArrangementType, isKind, localDate, World, type ArrangementState } from "./model";
import { SAMPLE, SAMPLE_ARRANGEMENTS, SAMPLE_HAPPENINGS } from "./sample";
import { Invalid, Store } from "./store";
import { arrangementDraft, arrangementsPage, happeningDraft, happeningsPage, thingDraft, thingsPage, type ArrangementDraft, type Draft } from "./ui";

/** Tests pass their own clock and database file. */
export type Options = { now?: () => number; file?: string };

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
	let model: World | undefined;
	const w = () => (model ??= new World(new Store(options.file ?? join(dataDir(), "world.sqlite")), now));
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

	function setArchived(id: number, archived: boolean, ctx: Context) {
		const t = thingOf(String(id));
		if (t.archived === archived) return { unchanged: true };
		guard(() => w().changeThing(t.id, { archived }));
		const revert: ArchiveRevert = { archived: !archived };
		ctx.recorded({ row: String(t.id), field: "Archived", from: archived ? "No" : "Yes", to: archived ? "Yes" : "No", revert });
		ctx.invalidate();
	}

	/** Saves a New dialog's draft: adds the record, closes the dialog and, given a screen, selects the new row there. */
	function save(k: string, instance: string, screen: string | null, ctx: Context, add: (d: Draft) => { id: number; title: string }) {
		const draft = drafts.get(k);
		if (!draft) return false;
		try {
			const made = guard(() => add(draft));
			drafts.delete(k);
			ctx.recorded({ row: String(made.id), kind: "add" });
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
		} else {
			if (field === "type" && isArrangementType(value)) drafts.set(k, { ...d, type: value, error: undefined });
			else if ((ARRANGEMENT_FIELDS as readonly string[]).includes(field) && field !== "type") drafts.set(k, { ...d, [field]: String(value ?? ""), error: undefined } as ArrangementDraft);
			else return false;
		}
		ctx.invalidate();
	}

	return {
		declared: ui,
		views: {
			[surface(THINGS)]: { search: true, filters: { kind: [], archived: [] } },
			[surface(ARRANGEMENTS)]: { search: true, filters: { type: [] } },
			[surface(HAPPENINGS)]: { search: true },
		},
		start(ctx) {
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
			}
		},
		prepare: () => ({ ready: true }),
		stop() {
			model?.store.close();
			model = undefined;
		},
		render: {
			[surface(THINGS)]: (ctx, view) => thingsPage(w(), view, ctx, drafts.get(key(surface(THINGS), view.instance))),
			[surface(ARRANGEMENTS)]: (ctx, view) => arrangementsPage(w(), view, ctx, drafts.get(key(surface(ARRANGEMENTS), view.instance))),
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
					if (form === "thing-draft" || form === "arrangement-draft" || form === "happening-draft") return draftField(k, field, value, ctx);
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

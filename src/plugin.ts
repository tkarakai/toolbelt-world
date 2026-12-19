// World: the people, things and places in a person's life, with notes and a permanent record of
// every change (store.ts). One screen, People & things (ui.ts); everything it offers is declared
// in declared.ts. Every change is written before its event returns, so there's never pending work.
import { dataDir, InvalidInput, PERSON, type Context, type PluginDefinition, type RevertRecord } from "@toolbelt/sdk";
import { join } from "node:path";
import { SCREEN, SCREEN_ID, ui } from "./declared";
import { SAMPLE } from "./sample";
import { checkFields, InvalidThing, isKind, Store, type Thing, type ThingFields } from "./store";
import { emptyDraft, thingsPage, type Draft } from "./ui";

/** Tests pass their own clock and database file. */
export type Options = { now?: () => number; file?: string };

/** What an archive or unarchive's record puts back. */
type ArchiveRevert = { archived: boolean };

export function world(options: Options = {}): PluginDefinition {
	const now = options.now ?? Date.now;
	let store: Store | undefined;
	const db = () => (store ??= new Store(options.file ?? join(dataDir(), "world.sqlite")));
	/** The New dialog's draft, per instance. */
	const drafts = new Map<string, Draft>();

	/** The thing a row event names, or an error the person reads. */
	function thingOf(rowId: unknown): Thing {
		const t = typeof rowId === "string" && /^\d+$/.test(rowId) ? db().get(Number(rowId)) : undefined;
		if (!t) throw new InvalidInput("That's no longer here.");
		return t;
	}

	/** Makes a change from the person's or an agent's words, refusing what can't be written. */
	function change(t: Thing, fields: ThingFields) {
		try {
			return db().change(t.id, fields, now())!;
		} catch (e) {
			if (e instanceof InvalidThing) throw new InvalidInput(e.message);
			throw e;
		}
	}

	function setArchived(t: Thing, archived: boolean, ctx: Context) {
		if (t.archived === archived) return { unchanged: true };
		change(t, { archived });
		const revert: ArchiveRevert = { archived: !archived };
		ctx.recorded({ row: String(t.id), field: "Archived", from: archived ? "No" : "Yes", to: archived ? "Yes" : "No", revert });
		ctx.invalidate();
	}

	function save(instance: string, ctx: Context) {
		const draft = drafts.get(instance);
		if (!draft) return false;
		try {
			const f = checkFields({ name: draft.name, kind: draft.kind, notes: draft.notes });
			const t = db().add({ name: f.name!, kind: f.kind!, notes: f.notes ?? "" }, now());
			drafts.delete(instance);
			ctx.recorded({ row: String(t.id), kind: "add" });
			ctx.toast(`Added ${t.name}`, "success");
			if (instance === PERSON) ctx.navigate(SCREEN_ID, { select: String(t.id) });
			ctx.invalidate();
			return { data: { id: String(t.id) } };
		} catch (e) {
			if (!(e instanceof InvalidThing)) throw e;
			drafts.set(instance, { ...draft, error: e.message });
			ctx.invalidate();
			throw new InvalidInput(e.message);
		}
	}

	return {
		declared: ui,
		views: { [SCREEN]: { search: true, filters: { kind: [], archived: [] } } },
		start(ctx) {
			const s = db();
			// A sandboxed profile starts with fictional people and things, so the screen has something to show.
			if (ctx.sandbox && !s.list().length) for (const t of SAMPLE) s.add(t, now());
		},
		prepare: () => ({ ready: true }),
		stop() {
			store?.close();
			store = undefined;
		},
		render: {
			[SCREEN]: (ctx, view) => thingsPage(db().list(), view, ctx, drafts.get(view.instance)),
		},
		onClose(_surface, _ctx, { instance }) {
			drafts.delete(instance);
		},
		onEvent(surface, name, payload, ctx, { instance }) {
			if (surface !== SCREEN) return false;
			switch (name) {
				case "new-thing":
					drafts.set(instance, emptyDraft());
					ctx.invalidate();
					return;
				case "dialog-close":
					drafts.delete(instance);
					ctx.invalidate();
					return;
				case "save":
					return save(instance, ctx);
				case "archive":
					return setArchived(thingOf(payload?.rowId), true, ctx);
				case "unarchive":
					return setArchived(thingOf(payload?.rowId), false, ctx);
				case "delete": {
					const t = thingOf(payload?.rowId);
					db().delete(t.id);
					ctx.recorded({ row: String(t.id), kind: "remove" });
					ctx.toast(`Deleted ${t.name}`);
					ctx.invalidate();
					return;
				}
				case "field": {
					const { form, field, value, rowId } = payload ?? {};
					if (form === "thing-draft") {
						const draft = drafts.get(instance);
						if (!draft) return false;
						if (field === "name" || field === "notes") drafts.set(instance, { ...draft, [field]: String(value ?? ""), error: undefined });
						else if (field === "kind" && isKind(value)) drafts.set(instance, { ...draft, kind: value, error: undefined });
						else return false;
						ctx.invalidate();
						return;
					}
					if (form === "thing") {
						const t = thingOf(rowId);
						if (field !== "name" && field !== "kind" && field !== "notes") return false;
						if (field === "kind" && !isKind(value)) throw new InvalidInput(`There's no kind "${String(value)}".`);
						const { before, after } = change(t, { [field]: String(value ?? "") });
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
			setArchived(t, revert.archived, ctx);
		},
	};
}

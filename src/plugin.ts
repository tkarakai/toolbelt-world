// World: the people, things and places in a person's life, the arrangements between them and what
// happened to them, with notes and a permanent record of every change (store.ts, model.ts). Screens are drawn in ui.ts;
// everything they offer is declared in declared.ts. Every change is written before its event
// returns, so there's never pending work.
import { dataDir, DECLARED_LIMITS, HUES, InvalidInput, LIMITS, PERSON, type Context, type PluginDefinition, type RecordChange, type RevertRecord } from "@toolbelt/sdk";
import { join } from "node:path";
import { ARRANGEMENTS, bindIcons, bindLists, HAPPENINGS, ROLE_SLOTS, SETTINGS, SUBJECT_TYPES, surface, THINGS, ui } from "./declared";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { ARRANGEMENT, ARRANGEMENT_KIND, HAPPENING, ICONS, isHue, isParticipation, KIND, listWords, MEASUREMENT, THING, localDate, measured, roleColor, World, type ArrangementKindState, type ArrangementState, type Document, type KindState, type SubjectType } from "./model";
import { SAMPLE, SAMPLE_ARRANGEMENTS, SAMPLE_DOCUMENTS, SAMPLE_HAPPENINGS, SAMPLE_MEASUREMENTS } from "./sample";
import { Invalid, Store } from "./store";
import { changedSubjects, subjectAnswers, subjectsService, Tasks, TASKS_POLL_MS } from "./services";
import { arrangementDraft, arrangementDraftIn, arrangementsPage, documentDraft, happeningDraft, happeningsPage, measurementDraft, settingsPage, taskDraft, thingDraft, thingDraftIn, thingsPage, type ArrangementKindDraft, type AssignmentDraft, type Draft, type KindChangeDraft, type KindDraft, type MoveDraft, type RoleDraft, type TasksView } from "./ui";

/** Opens a file, or shows it in Finder (`reveal`), on the person's Mac. */
export type Opener = (path: string, reveal: boolean) => void;
const openWithMac: Opener = (path, reveal) => void Bun.spawn(["/usr/bin/open", ...(reveal ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });

/** Tests pass their own clock, database file, file opener and how often to ask OnTrack again. */
export type Options = { now?: () => number; file?: string; open?: Opener; pollMs?: number };

/** What an archive or unarchive's record puts back. */
type ArchiveRevert = { archived: boolean };

/** An arrangement's text fields, in its drawer and its New dialog. */
const ARRANGEMENT_TEXT = ["name", "starts", "renews", "ends", "notes"] as const;

/** Turns `Invalid` from the model into `InvalidInput`, which the person and agents read. */
function guard<T>(fn: () => T): T {
	try {
		return fn();
	} catch (e) {
		if (e instanceof Invalid) throw new InvalidInput(e.message);
		throw e;
	}
}

/** A choice's value: a record's id as text, or "" for none. */
const idOrNull = (value: unknown): number | null => (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null);

/** An Involved or role field's value: tags keyed by things' ids. */
function involvedOf(value: unknown): number[] {
	if (!Array.isArray(value)) throw new InvalidInput("Choose who or what.");
	return value.map((t) => {
		const id = idOrNull(t?.key);
		if (id === null) throw new InvalidInput("That person or thing is no longer in World.");
		return id;
	});
}

/** A one-key tags field's value (Kind, Icon): the tag's value, or "" when it was taken off. */
function tagValue(value: unknown, key: string): string {
	if (!Array.isArray(value)) throw new InvalidInput("That isn't a value this field takes.");
	const tag = value.find((t) => t?.key === key);
	return typeof tag?.value === "string" ? tag.value.replace(/\s+/g, " ").trim() : "";
}

/**
 * A field over subject types' value (Involved, About): tags keyed by type, each by its label, as
 * ids. `types` are the keys it takes.
 */
function subjectsOf(w: World, value: unknown, types: readonly SubjectType[]): number[] {
	if (!Array.isArray(value)) throw new InvalidInput("Choose who or what.");
	const labels = w.subjectLabels();
	const ids = value.map((t) => {
		const type = t?.key as SubjectType;
		if (!types.includes(type)) throw new InvalidInput(`Choose ${listWords(types.map((x) => SUBJECT_TYPES[x].toLowerCase()), "or")}.`);
		const name = typeof t?.value === "string" ? t.value.trim().toLowerCase() : "";
		const found = [...labels[type]].find(([, label]) => label.toLowerCase() === name);
		if (!found) throw new InvalidInput(`World has no ${SUBJECT_TYPES[type].toLowerCase()} called "${t?.value ?? ""}".`);
		return found[0];
	});
	return [...new Set(ids)];
}
const INVOLVES = ["thing", "arrangement"] as const;
const ABOUT = ["thing", "arrangement", "happening"] as const;

/** A Takes field's value: tags keyed by kinds' ids. */
function kindsOf(value: unknown): number[] {
	if (!Array.isArray(value)) throw new InvalidInput("Choose the kinds it takes.");
	return value.map((t) => idOrNull(t?.key) ?? -1);
}

/** The group keys a header's + sends (`ui.group-add`), outermost first. */
const groupsOf = (payload: unknown): unknown[] => (payload && typeof payload === "object" && Array.isArray((payload as { groups?: unknown }).groups) ? (payload as { groups: unknown[] }).groups : []);

export function world(options: Options = {}): PluginDefinition {
	const now = options.now ?? Date.now;
	const open = options.open ?? openWithMac;
	let model: World | undefined;
	const w = () => {
		if (model) return model;
		const store = new Store(options.file ?? join(dataDir(), "world.sqlite"));
		store.onWrite = written;
		return (model = new World(store, now, dataDir));
	};
	/** The context of the running plugin, to draw its screens again when OnTrack's tasks come. */
	let live: Context | undefined;
	const tasks = new Tasks(now, () => live?.invalidate());

	// Change signals for `subjects` (capability `services.changes`): after a change commits, World
	// tells its consumers the ids of the things, arrangements and happenings it wrote, and of every
	// subject whose answer differs from the last one World looked at (a thing renamed renames the
	// arrangements it's in; a document's expiry is in its thing's dates). A change to a kind or a
	// kind of arrangement (renamed, recolored, reordered, its roles) can change how many read, and
	// the order `list` answers in: it says anything may have changed.
	/** Every subject's answer when World last looked: set once running on a host that passes signals. */
	let answers: Map<string, string> | undefined;
	/** A comparison waits for the end of this tick, after the change's transaction committed. */
	let comparing = false;
	/** A kind or a kind of arrangement was written since the last comparison. */
	let kindsWritten = false;
	/** The subjects written since the last comparison. */
	const subjectsWritten = new Set<string>();
	function written(type: string, id: number) {
		// A measurement isn't in any subject's answer.
		if (!answers || type === MEASUREMENT) return;
		if (type === KIND || type === ARRANGEMENT_KIND) kindsWritten = true;
		if (type === THING || type === ARRANGEMENT || type === HAPPENING) subjectsWritten.add(String(id));
		if (comparing) return;
		comparing = true;
		// Scheduled from the change's own async context: a change made answering a consumer's call
		// (`recordHappening`) reaches that consumer as `yours`.
		queueMicrotask(() => {
			comparing = false;
			const all = kindsWritten;
			const wrote = [...subjectsWritten];
			kindsWritten = false;
			subjectsWritten.clear();
			if (!model || !answers || !live) return;
			const after = subjectAnswers(model);
			const changed = [...new Set([...wrote, ...changedSubjects(answers, after)])];
			answers = after;
			if (all || changed.length > LIMITS.serviceChangeIds) live.services.notify("subjects");
			else if (changed.length) live.services.notify("subjects", { ids: changed });
		});
	}

	/** Whether one of World's screens is in view (`in-view`). */
	let inView = false;
	/** Asks OnTrack again on a timer while one of World's screens is in view, unless it says when its tasks change. */
	let polling: ReturnType<typeof setInterval> | undefined;
	function pollTasks(ctx: Context) {
		if (inView && !Tasks.signals(ctx)) polling ??= setInterval(() => void tasks.check(ctx), options.pollMs ?? TASKS_POLL_MS);
		else {
			clearInterval(polling);
			polling = undefined;
		}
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

	/** A kind's name as a Kind field sends it (a name; a "kind" tag, as before, too). */
	const kindName = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : tagValue(value, "kind"));
	/** A Kind field's kind: one of the person's, or a new one by that name (`create`). It can't be emptied. */
	function kindFrom(value: unknown, create: boolean) {
		const name = kindName(value);
		if (!name) throw new InvalidInput("Choose its kind.");
		const kind = w().kindNamed(name);
		if (kind) return kind;
		if (!create) return undefined;
		return guard(() => w().addKind({ name }));
	}
	function arrangementKindFrom(value: unknown, create: boolean) {
		const name = kindName(value);
		if (!name) throw new InvalidInput("Choose its kind.");
		const kind = w().arrangementKindNamed(name);
		if (kind) return kind;
		if (!create) return undefined;
		return guard(() => w().addArrangementKind({ name }));
	}
	/** An Icon field's icon, by its name (or its id): a kind always has one. */
	function iconFrom(value: unknown) {
		const named = tagValue(value, "icon");
		if (!named) throw new InvalidInput("A kind always has an icon: choose another one instead.");
		const icon = ICONS.find((i) => i.label.toLowerCase() === named.toLowerCase() || i.icon === named);
		if (!icon) throw new InvalidInput("Choose one of the icons.");
		return icon.icon;
	}

	/** A new role's key in the kind of arrangement dialog. */
	let roleKeys = 0;
	/**
	 * The roles list as its options field sends it: an item with a key is that role (renamed or
	 * moved), one without is a new participant, and one left out is gone.
	 */
	function rolesFrom(roles: RoleDraft[], value: unknown): RoleDraft[] {
		if (!Array.isArray(value)) throw new InvalidInput("Send the roles as a list.");
		return value.map((item) => {
			const text = String((item as { text?: unknown })?.text ?? "").replace(/\s+/g, " ").trim();
			const known = roles.find((r) => r.key === (item as { key?: unknown })?.key);
			// The host gives a new item the color the list uses least; a picked dot sends its hue.
			const sent = (item as { color?: unknown })?.color;
			const color = isHue(sent) ? sent : known?.color;
			return known ? { ...known, name: text || known.name, ...(color && { color }) } : { key: `new${++roleKeys}`, name: text, participation: "participant" as const, kinds: [], ...(color && { color }) };
		});
	}

	function draftField(k: string, field: string, value: unknown, ctx: Context) {
		const d = drafts.get(k);
		if (!d) return false;
		const text = String(value ?? "");
		const set = (patch: object) => drafts.set(k, { ...d, ...patch, error: undefined } as Draft);
		if (d.dialog === "happening-new") {
			if (field === "title" || field === "date" || field === "notes") set({ [field]: text });
			else if (field === "involved") set({ involved: subjectsOf(w(), value, INVOLVES) });
			else return false;
		} else if (d.dialog === "thing-new") {
			if (field === "name" || field === "notes") set({ [field]: text });
			else if (field === "kind") set({ kind: kindName(value) });
			else return false;
		} else if (d.dialog === "measurement-new") {
			if (["quantity", "value", "unit", "date", "notes"].includes(field)) set({ [field]: text });
			else return false;
		} else if (d.dialog === "document-new" || d.dialog === "document-edit") {
			if (["path", "title", "expires", "notes"].includes(field)) set({ [field]: text });
			else return false;
		} else if (d.dialog === "task-new") {
			if (field === "title" || field === "due" || field === "notes") set({ [field]: text });
			else if (field === "about") set({ about: subjectsOf(w(), value, ABOUT) });
			else return false;
		} else if (d.dialog === "arrangement-new") {
			if (field === "kind") {
				// A new name becomes a kind when the arrangement is saved; until then it has a new kind's roles.
				const name = kindName(value);
				const kind = name ? w().arrangementKindNamed(name) : undefined;
				set({ kind: kind?.id ?? 0, newKind: kind ? "" : name, roles: d.roles.slice(0, (kind?.roles ?? (name ? World.NEW_ROLES : [])).length) });
			} else if (ROLE_SLOTS.includes(field)) {
				const roles = [...d.roles];
				roles[ROLE_SLOTS.indexOf(field)] = involvedOf(value);
				set({ roles: Array.from(roles, (r) => r ?? []) });
			} else if ((ARRANGEMENT_TEXT as readonly string[]).includes(field) || field === "replaces" || field === "parent") set({ [field]: text });
			else return false;
		} else if (d.dialog === "assignment-edit") {
			if (field === "from" || field === "to") set({ [field]: text });
			else return false;
		} else if (d.dialog === "kind" || d.dialog === "arrangement-kind") {
			if (field === "name" || field === "plural" || field === "verb") set({ [field]: text });
			else if (field === "color" && isHue(value)) set({ color: value });
			else if (field === "icon") set({ icon: iconFrom(value) });
			else if (d.dialog === "arrangement-kind" && field === "roles") set({ roles: rolesFrom(d.roles, value) });
			else if (d.dialog === "arrangement-kind" && /^(place|takes)[1-9]$/.test(field)) {
				const at = Number(field.slice(5)) - 1;
				if (!d.roles[at]) throw new InvalidInput("That role is no longer here.");
				const roles = [...d.roles];
				if (field.startsWith("place")) {
					if (!isParticipation(value)) throw new InvalidInput("A role is a participant or the subject.");
					roles[at] = { ...roles[at], participation: value };
				} else roles[at] = { ...roles[at], kinds: kindsOf(value) };
				set({ roles });
			} else return false;
		} else if (d.dialog === "kind-delete" || d.dialog === "arrangement-kind-delete") {
			if (field === "to") set({ to: text });
			else return false;
		} else return false;
		ctx.invalidate();
	}

	/** Runs a dialog's change on its draft: closes it when it works, shows why in it when refused. */
	function inDialog<D extends Draft>(k: string, is: (d: Draft) => d is D, ctx: Context, run: (d: D) => void) {
		const d = drafts.get(k);
		if (!d || !is(d)) return false;
		try {
			guard(() => run(d));
			drafts.delete(k);
			ctx.invalidate();
		} catch (e) {
			if (e instanceof InvalidInput) {
				drafts.set(k, { ...d, error: e.message });
				ctx.invalidate();
			}
			throw e;
		}
	}

	/** The order a kind moves to: before the one above it (up), or before the one two below (down). */
	function moveKind(type: typeof KIND | typeof ARRANGEMENT_KIND, rowId: unknown, up: boolean, ctx: Context) {
		const list = type === KIND ? w().kinds() : w().arrangementKinds();
		const at = list.findIndex((k) => k.id === idOf(rowId));
		if (at < 0) throw new InvalidInput("That kind is no longer here.");
		const target = up ? at - 1 : at + 1;
		if (target < 0 || target >= list.length) return { unchanged: true };
		const before = up ? list[target].id : (list[target + 1]?.id ?? null);
		guard(() => w().reorder(type, list[at].id, before));
		ctx.recorded({ row: String(list[at].id), field: "Order", from: String(at + 1), to: String(target + 1) });
		ctx.invalidate();
	}

	function assignmentOf(rowId: unknown, item: unknown) {
		const a = arrangementOf(rowId);
		const s = a.assignments.find((x) => x.id === idOf(item));
		if (!s) throw new InvalidInput("That's no longer in the arrangement.");
		return { a, s };
	}
	function arrangementKindOf(rowId: unknown) {
		const k = w().arrangementKind(idOf(rowId));
		if (!k) throw new InvalidInput("That kind of arrangement is no longer here.");
		return k;
	}
	/** Records what a kind's dialog changed on its row, field by field, as History shows them. */
	function recordKind(row: string, before: Partial<ArrangementKindState & KindState>, after: Partial<ArrangementKindState & KindState>, ctx: Context) {
		const icon = (id: string | undefined) => ICONS.find((i) => i.icon === id)?.label ?? id ?? "";
		const roles = (r: ArrangementKindState["roles"] | undefined) => (r ?? []).map((x) => `${x.name}${x.participation === "subject" ? " (subject)" : ""}${x.kinds.length ? ` [${x.kinds.map((k) => w().kind(k)?.name ?? "—").join(", ")}]` : ""}`).join(", ");
		// A kept role whose color changed, as "Insured slate" → "Insured green".
		const hue = (k: Partial<ArrangementKindState>, x: ArrangementKindState["roles"][number]) => roleColor({ color: k.color ?? "slate" }, x);
		const recolored = (after.roles ?? []).flatMap((x) => {
			const was = before.roles?.find((r) => r.id === x.id);
			return was && hue(before, was) !== hue(after, x) ? [[`${x.name} ${hue(before, was)}`, `${x.name} ${hue(after, x)}`]] : [];
		});
		const fields: [string, string, string][] = [
			["Name", before.name ?? "", after.name ?? ""],
			["Group", before.plural ?? "", after.plural ?? ""],
			["Reads as", before.verb ?? "", after.verb ?? ""],
			["Color", before.color ?? "", after.color ?? ""],
			["Icon", icon(before.icon), icon(after.icon)],
			["Roles", roles(before.roles), roles(after.roles)],
			["Role colors", recolored.map((c) => c[0]).join(", "), recolored.map((c) => c[1]).join(", ")],
		];
		for (const [field, from, to] of fields) if (from !== to) ctx.recorded({ row, field, from: from || "—", to: to || "—" });
	}
	function kindOfRow(rowId: unknown) {
		const k = w().kind(idOf(rowId));
		if (!k) throw new InvalidInput("That kind is no longer here.");
		return k;
	}
	/** Moves an arrangement to another kind (`drop`: those with no place there leave it), recording what changed. */
	function changeKind(id: number, kind: number, drop: boolean, ctx: Context) {
		const before = w().arrangement(id);
		const changed = guard(() => w().setArrangementKind(id, kind, drop));
		if (before && changed) {
			ctx.recorded({ row: String(id), field: "Kind", from: w().arrangementKindOf(before).name, to: w().arrangementKindOf(changed.after).name });
			const left = before.assignments.filter((s) => !changed.after.assignments.some((x) => x.id === s.id));
			for (const s of left) ctx.recorded({ row: String(id), field: w().arrangementKindOf(before).roles.find((r) => r.id === s.role)?.name ?? "People & things", from: thingName(s.thing), to: "—" });
		}
		ctx.invalidate();
	}

	/** A thing's words in history records. */
	const thingName = (id: number) => w().thing(id)?.name ?? "—";

	return {
		declared: ui,
		services: { subjects: subjectsService(w) },
		onServiceState(service, _status, ctx) {
			if (service !== "tasks") return;
			tasks.stale();
			ctx.invalidate();
			pollTasks(ctx);
		},
		// OnTrack says its tasks changed: ask again, and draw again if they differ. World's own
		// changes (`yours`, a task it made) are checked too: the answer says whether anything differs.
		onServiceChange(service, _change, ctx) {
			if (service === "tasks") return tasks.check(ctx, true);
		},
		onInView(view, ctx) {
			const was = inView;
			inView = view?.plugin === "world";
			if (inView && !was) void tasks.check(ctx);
			pollTasks(ctx);
		},
		views: {
			[surface(THINGS)]: { search: true, filters: { kind: [], archived: [] } },
			[surface(ARRANGEMENTS)]: { search: true, filters: { kind: [] } },
			[surface(HAPPENINGS)]: { search: true },
			[surface(SETTINGS)]: {},
		},
		start(ctx) {
			live = ctx;
			const world = w();
			// The vocabularies: every thing by the name choices show for it, the kinds and the arrangements.
			bindLists({
				things: () => [...world.labels()].map(([id, label]) => ({ id: String(id), label })),
				kinds: () => world.kinds().map((k) => ({ id: String(k.id), label: k.name })),
				arrangementKinds: () => world.arrangementKinds().map((k) => ({ id: String(k.id), label: k.name })),
				arrangements: () => [...world.arrangementLabels()].map(([id, label]) => ({ id: String(id), label })),
				// The newest happenings, as many as a vocabulary entry's values hold.
				happenings: () => [...world.happeningLabels(world.happenings().slice(0, DECLARED_LIMITS.values))].map(([id, label]) => ({ id: String(id), label })),
			});
			bindIcons(ICONS.map((i) => i.label));
			const self = world.selfId();
			// A sandboxed profile starts with fictional people and things, so the screens have something to show.
			if (ctx.sandbox && world.things().length === 1) {
				const ids = new Map(SAMPLE.map((t) => [t.name, world.addThing({ name: t.name, notes: t.notes, kind: world.kindNamed(t.kind)!.id }).id]));
				const id = (name: string) => (name === "Me" ? self : ids.get(name)!);
				const made = new Map<string, number>();
				for (const a of SAMPLE_ARRANGEMENTS) {
					const { kind, parties, replaces, ...rest } = a;
					const added = world.addArrangement({ ...rest, kind: world.arrangementKindNamed(kind)!.id, parties: parties.map((names) => names.map(id)), ...(replaces && { replaces: made.get(replaces)! }) });
					if (a.name) made.set(a.name, added.id);
				}
				const day = (ago: number) => localDate(now() - ago * 86_400_000);
				for (const h of SAMPLE_HAPPENINGS) world.addHappening({ title: h.title, date: day(h.daysAgo), involved: [...h.things.map(id), ...(h.arrangements ?? []).map((n) => made.get(n)!)], notes: h.notes ?? "" });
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
			// What consumers of `subjects` see now, to tell them what each change alters.
			if (ctx.capabilities.has("services.changes")) answers = subjectAnswers(world);
		},
		prepare: () => ({ ready: true }),
		stop() {
			clearInterval(polling);
			polling = undefined;
			inView = false;
			answers = undefined;
			kindsWritten = false;
			subjectsWritten.clear();
			model?.store.close();
			model = undefined;
		},
		render: {
			[surface(THINGS)]: async (ctx, view) => thingsPage(w(), view, ctx, drafts.get(key(surface(THINGS), view.instance)), await tasksView(ctx)),
			[surface(ARRANGEMENTS)]: async (ctx, view) => arrangementsPage(w(), view, ctx, drafts.get(key(surface(ARRANGEMENTS), view.instance)), await tasksView(ctx)),
			[surface(HAPPENINGS)]: async (ctx, view) => happeningsPage(w(), view, ctx, drafts.get(key(surface(HAPPENINGS), view.instance)), await tasksView(ctx)),
			[surface(SETTINGS)]: (ctx, view) => settingsPage(w(), ctx, drafts.get(key(surface(SETTINGS), view.instance))),
		},
		onClose(s, _ctx, { instance }) {
			drafts.delete(key(s, instance));
		},
		onEvent(s, name, payload, ctx, { instance }) {
			const k = key(s, instance);
			switch (name) {
				case "new-thing":
					drafts.set(k, thingDraft((w().kindNamed("Person") ?? w().kinds()[0]).name));
					ctx.invalidate();
					return;
				case "new-arrangement":
					drafts.set(k, arrangementDraft());
					ctx.invalidate();
					return;
				// A kind group's +: New with that kind already chosen.
				case "new-thing-in":
					drafts.set(k, thingDraftIn(w(), groupsOf(payload), (w().kindNamed("Person") ?? w().kinds()[0]).name));
					ctx.invalidate();
					return;
				case "new-arrangement-in":
					drafts.set(k, arrangementDraftIn(w(), groupsOf(payload)));
					ctx.invalidate();
					return;
				case "new-happening":
					drafts.set(k, happeningDraft(localDate(now())));
					ctx.invalidate();
					return;
				case "log-happening":
					drafts.set(k, happeningDraft(localDate(now()), [(s === surface(ARRANGEMENTS) ? arrangementOf(payload?.rowId) : thingOf(payload?.rowId)).id]));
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
					drafts.set(k, taskDraft([(s === surface(ARRANGEMENTS) ? arrangementOf(payload?.rowId) : s === surface(HAPPENINGS) ? happeningOf(payload?.rowId) : thingOf(payload?.rowId)).id]));
					ctx.invalidate();
					return;
				case "make-renewal-task": {
					const a = arrangementOf(payload?.rowId);
					drafts.set(k, taskDraft([a.id], `Renew ${w().title(a)}`, a.renews || a.ends));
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
						const kind = kindFrom(d.kind, true)!;
						const t = w().addThing({ name: d.name, kind: kind.id, notes: d.notes });
						return { id: t.id, title: t.name };
					});
				case "save-arrangement":
					if (drafts.get(k)?.dialog !== "arrangement-new") return false;
					return save(k, instance, ARRANGEMENTS, ctx, (d) => {
						if (d.dialog !== "arrangement-new") throw new Error("unreachable");
						const kind = d.kind ? w().arrangementKind(d.kind) : d.newKind ? arrangementKindFrom(d.newKind, true) : undefined;
						if (!kind) throw new InvalidInput("Choose its kind.");
						const a = w().addArrangement({ kind: kind.id, parties: d.roles, name: d.name, starts: d.starts, renews: d.renews, ends: d.ends, notes: d.notes, replaces: idOrNull(d.replaces), parent: idOrNull(d.parent) });
						return { id: a.id, title: w().title(a) };
					});
				case "save-happening":
					if (drafts.get(k)?.dialog !== "happening-new") return false;
					// From a thing's or an arrangement's drawer, the person stays with it.
					return save(k, instance, s === surface(HAPPENINGS) ? HAPPENINGS : null, ctx, (d) => {
						if (d.dialog !== "happening-new") throw new Error("unreachable");
						const h = w().addHappening({ title: d.title, date: d.date, involved: d.involved, notes: d.notes });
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
					for (const a of gone.arrangements) ctx.recorded({ row: String(a.id), field: "People & things", from: t.name, to: "—" });
					for (const h of gone.happenings) ctx.recorded({ row: String(h.id), field: "Involved", from: t.name, to: "—" });
					ctx.toast(`Deleted ${t.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-arrangement": {
					const a = arrangementOf(payload?.rowId);
					const title = w().title(a);
					const links = w().linkedTo(a.id);
					const gone = w().deleteArrangement(a.id);
					ctx.recorded({ row: String(a.id), kind: "remove" });
					for (const h of gone?.happenings ?? []) ctx.recorded({ row: String(h.id), field: "Involved", from: title, to: "—" });
					for (const x of links.replacedBy) ctx.recorded({ row: String(x.id), field: "Replaces", from: title, to: "—" });
					for (const x of links.parts) ctx.recorded({ row: String(x.id), field: "Part of", from: title, to: "—" });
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
				// ── an arrangement's kind, and who is in its roles ──
				case "confirm-kind-change":
					return inDialog(k, (d): d is KindChangeDraft => d.dialog === "kind-change", ctx, (d) => changeKind(d.arrangement, d.kind || arrangementKindFrom(d.newKind, true)!.id, true, ctx));
				case "edit-assignment": {
					const { a, s: x } = assignmentOf(payload?.rowId, payload?.item);
					drafts.set(k, { dialog: "assignment-edit", arrangement: a.id, assignment: x.id, from: x.from, to: x.to });
					ctx.invalidate();
					return;
				}
				case "save-assignment":
					return inDialog(k, (d): d is AssignmentDraft => d.dialog === "assignment-edit", ctx, (d) => {
						const changed = w().changeAssignment(d.arrangement, d.assignment, { from: d.from, to: d.to });
						const x = changed?.after.assignments.find((y) => y.id === d.assignment);
						if (x && changed!.before !== changed!.after) ctx.recorded({ row: String(d.arrangement), field: thingName(x.thing), to: `${x.from || "start"} – ${x.to || "still"}` });
					});
				case "delete-assignment": {
					const { a, s: x } = assignmentOf(payload?.rowId, payload?.item);
					guard(() => w().deleteAssignment(a.id, x.id));
					ctx.recorded({ row: String(a.id), field: w().roles(a).find((r) => r.id === x.role)?.name ?? "People & things", from: thingName(x.thing), to: "—" });
					ctx.invalidate();
					return;
				}
				// ── settings: kinds ──
				case "new-kind":
					drafts.set(k, { dialog: "kind", name: "", plural: "", color: HUES[w().kinds().length % HUES.length], icon: "shapes" });
					ctx.invalidate();
					return;
				case "edit-kind": {
					const kind = kindOfRow(payload?.rowId);
					drafts.set(k, { dialog: "kind", id: kind.id, name: kind.name, plural: kind.plural, color: kind.color, icon: kind.icon });
					ctx.invalidate();
					return;
				}
				case "save-kind": {
					const d = drafts.get(k);
					if (d?.dialog !== "kind") return false;
					if (d.id === undefined)
						return save(k, instance, SETTINGS, ctx, () => {
							const kind = w().addKind({ name: d.name, plural: d.plural, color: d.color, icon: d.icon });
							return { id: kind.id, title: kind.name };
						});
					return inDialog(k, (x): x is KindDraft => x === d, ctx, () => {
						const changed = w().changeKind(d.id!, { name: d.name, plural: d.plural, color: d.color, icon: d.icon });
						if (changed && changed.before !== changed.after) recordKind(String(d.id), changed.before, changed.after, ctx);
					});
				}
				case "delete-kind": {
					const kind = kindOfRow(payload?.rowId);
					guard(() => w().deleteKind(kind.id));
					ctx.recorded({ row: String(kind.id), kind: "remove" });
					ctx.toast(`Deleted ${kind.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-used-kind":
					drafts.set(k, { dialog: "kind-delete", id: kindOfRow(payload?.rowId).id, to: "" });
					ctx.invalidate();
					return;
				case "confirm-delete-kind":
					return inDialog(k, (d): d is MoveDraft => d.dialog === "kind-delete", ctx, (d) => {
						if (!d.to) throw new InvalidInput("Choose the kind its things move to.");
						if (Number(d.to) === d.id) throw new InvalidInput("Choose another kind for its things: this one is going.");
						const gone = w().deleteKind(d.id, Number(d.to));
						if (!gone) throw new InvalidInput("That kind is no longer here.");
						ctx.recorded({ row: String(d.id), kind: "remove" });
						for (const t of gone.moved) ctx.recorded({ row: String(t.id), field: "Kind", from: gone.kind.name, to: w().kindOf(t).name });
						ctx.toast(`Deleted ${gone.kind.name}`);
					});
				case "move-up":
				case "move-down":
					return moveKind(KIND, payload?.rowId, name === "move-up", ctx);
				// ── settings: kinds of arrangement ──
				case "new-arrangement-kind":
					drafts.set(k, { dialog: "arrangement-kind", name: "", verb: "", color: HUES[(w().arrangementKinds().length * 3) % HUES.length], icon: "link", roles: World.NEW_ROLES.map((r) => ({ ...r, key: `new${++roleKeys}` })) });
					ctx.invalidate();
					return;
				case "edit-arrangement-kind": {
					const kind = arrangementKindOf(payload?.rowId);
					drafts.set(k, { dialog: "arrangement-kind", id: kind.id, name: kind.name, verb: kind.verb, color: kind.color, icon: kind.icon, roles: kind.roles.map((r) => ({ key: `r${r.id}`, id: r.id, name: r.name, participation: r.participation, kinds: r.kinds, ...(r.color && { color: r.color }) })) });
					ctx.invalidate();
					return;
				}
				case "save-arrangement-kind":
				case "save-arrangement-kind-losing": {
					const d = drafts.get(k);
					if (d?.dialog !== "arrangement-kind") return false;
					// Every role saves the color its dot shows, picked or not.
					const roles = d.roles.map(({ id, name, participation, kinds, ...r }) => ({ ...(id !== undefined && { id }), name, participation, kinds, color: roleColor(d, { participation, ...r }) }));
					if (d.id === undefined)
						return save(k, instance, SETTINGS, ctx, () => {
							const kind = w().addArrangementKind({ name: d.name, verb: d.verb, color: d.color, icon: d.icon, roles });
							return { id: kind.id, title: kind.name };
						});
					// Saving takes people out with the roles removed: only the Save that asks first does that.
					const losses = w().roleLosses(d.id, roles);
					if (losses.length && name !== "save-arrangement-kind-losing") throw new InvalidInput("Roles you removed have people or things in them: save again to take them out.");
					return inDialog(k, (x): x is ArrangementKindDraft => x === d, ctx, () => {
						const before = w().arrangementKind(d.id!)!;
						const done = w().saveArrangementKind(d.id!, { name: d.name, verb: d.verb, color: d.color, icon: d.icon }, roles);
						recordKind(String(d.id), before, done.kind, ctx);
						for (const a of done.touched) {
							const gone = losses.filter((l) => l.arrangement.id === a.id);
							for (const role of new Set(gone.map((l) => l.role))) ctx.recorded({ row: String(a.id), field: role, from: listWords(gone.filter((l) => l.role === role).map((l) => thingName(l.assignment.thing))), to: "—" });
						}
					});
				}
				case "delete-arrangement-kind": {
					const kind = arrangementKindOf(payload?.rowId);
					guard(() => w().deleteArrangementKind(kind.id));
					ctx.recorded({ row: String(kind.id), kind: "remove" });
					ctx.toast(`Deleted ${kind.name}`);
					ctx.invalidate();
					return;
				}
				case "delete-used-arrangement-kind":
					drafts.set(k, { dialog: "arrangement-kind-delete", id: arrangementKindOf(payload?.rowId).id, to: "" });
					ctx.invalidate();
					return;
				case "confirm-delete-arrangement-kind":
					return inDialog(k, (d): d is MoveDraft => d.dialog === "arrangement-kind-delete", ctx, (d) => {
						if (!d.to) throw new InvalidInput("Choose the kind its arrangements move to.");
						if (Number(d.to) === d.id) throw new InvalidInput("Choose another kind for its arrangements: this one is going.");
						const gone = w().deleteArrangementKind(d.id, Number(d.to));
						if (!gone) throw new InvalidInput("That kind of arrangement is no longer here.");
						ctx.recorded({ row: String(d.id), kind: "remove" });
						for (const a of gone.moved) ctx.recorded({ row: String(a.id), field: "Kind", from: gone.kind.name, to: w().arrangementKindOf(a).name });
						ctx.toast(`Deleted ${gone.kind.name}`);
					});
				case "move-arrangement-kind-up":
				case "move-arrangement-kind-down":
					return moveKind(ARRANGEMENT_KIND, payload?.rowId, name === "move-arrangement-kind-up", ctx);
				// ── going around ──
				case "open-happening":
					ctx.navigate(HAPPENINGS, { select: String(happeningOf(payload?.item ?? payload?.rowId).id) });
					return;
				case "open-involved": {
					const id = idOf(payload?.item);
					if (w().arrangement(id)) ctx.navigate(ARRANGEMENTS, { select: String(id) });
					else ctx.navigate(THINGS, { select: String(thingOf(payload?.item).id) });
					return;
				}
				case "open-arrangement": {
					const a = arrangementOf(payload?.item ?? payload?.rowId);
					ctx.navigate(ARRANGEMENTS, { select: String(a.id) });
					return;
				}
				case "open-party": {
					const { s: x } = assignmentOf(payload?.rowId, payload?.item);
					ctx.navigate(THINGS, { select: String(thingOf(String(x.thing)).id) });
					return;
				}
				case "open-task": {
					// The provider's screen that shows the task; the provider is whoever serves `tasks` now.
					const task = typeof payload?.item === "string" ? tasks.task(payload.item) : undefined;
					const s = ctx.services.state("tasks");
					if (!task?.screen || s.state !== "available") throw new InvalidInput("OnTrack can't show that task from here: update it, or open it in OnTrack.");
					ctx.navigate(task.screen, { plugin: s.provider.id, select: task.id });
					return;
				}
				case "open-linked":
					ctx.navigate(ARRANGEMENTS, { select: String(arrangementOf(payload?.item).id) });
					return;
				case "field": {
					const { form, field, value, rowId } = payload ?? {};
					if (typeof form === "string" && (form.endsWith("-draft") || form === "arrangement-kind-roles")) return draftField(k, field, value, ctx);
					const done = (r: { before: unknown; after: unknown } | undefined) => {
						ctx.invalidate();
						return r && r.before === r.after ? { unchanged: true } : undefined;
					};
					if (form === "thing") {
						const t = thingOf(rowId);
						if (field === "name" || field === "notes") return done(guard(() => w().changeThing(t.id, { [field]: String(value ?? "") })));
						if (field === "kind") return done(guard(() => w().changeThing(t.id, { kind: kindFrom(value, true)!.id })));
						return false;
					}
					if (form === "happening") {
						const h = happeningOf(rowId);
						if (field !== "title" && field !== "date" && field !== "involved" && field !== "notes") return false;
						return done(guard(() => w().changeHappening(h.id, field === "involved" ? { involved: subjectsOf(w(), value, INVOLVES) } : { [field]: String(value ?? "") })));
					}
					if (form === "arrangement") {
						const a = arrangementOf(rowId);
						if ((ARRANGEMENT_TEXT as readonly string[]).includes(field)) return done(guard(() => w().changeArrangement(a.id, { [field]: String(value ?? "") } as Partial<ArrangementState>)));
						if (field === "kind") {
							// Everyone fits the new kind's roles: it changes. Some don't: the Change kind dialog asks first.
							// A new name is a new kind, made only once the change is sure (or confirmed).
							const kind = arrangementKindFrom(value, false);
							if (kind?.id === a.kind) return { unchanged: true };
							if (w().kindChange(a, kind ? kind.id : World.NEW_ROLES).dropped.length) {
								drafts.set(k, { dialog: "kind-change", arrangement: a.id, kind: kind?.id ?? 0, newKind: kind ? "" : kindName(value) });
								ctx.invalidate();
								return;
							}
							return changeKind(a.id, (kind ?? arrangementKindFrom(value, true)!).id, false, ctx);
						}
						if (field === "replaces" || field === "parent") return done(guard(() => w().changeArrangement(a.id, { [field]: idOrNull(value) })));
						const slot = ROLE_SLOTS.indexOf(field);
						if (slot >= 0) {
							const role = w().roles(a)[slot];
							if (!role) throw new InvalidInput("That role is no longer here.");
							return done(guard(() => w().setRole(a.id, role.id, involvedOf(value))));
						}
						return false;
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

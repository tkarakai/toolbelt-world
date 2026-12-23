// World: the people, things and places in a person's life, the arrangements between them and what
// happened to them, with notes and a permanent record of every change (store.ts, model.ts). Screens are drawn in ui.ts;
// everything they offer is declared in declared.ts. Every change is written before its event
// returns, so there's never pending work.
import { dataDir, DECLARED_LIMITS, HUES, InvalidInput, LIMITS, PERSON, type Context, type PluginDefinition, type RecordChange, type RevertRecord } from "@toolbelt/sdk";
import { join } from "node:path";
import { ARRANGEMENTS, bindIcons, bindLists, EVENTS, NONE, ROLE_SLOTS, rolesWords, SETTINGS, SHARE_SLOTS, SUBJECT_TYPES, surface, THINGS, ui } from "./declared";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { meaning, meaningPart, partWords, suggestParts, termsMissing, type MeaningPart } from "./meanings";
import { ARRANGEMENT, ARRANGEMENT_KIND, EVENT, ICONS, isHue, isParticipation, KIND, listWords, MAX_ROLES, MEASUREMENT, parseShare, shareWords, THING, localDate, measured, roleColor, World, type ArrangementKindState, type ArrangementState, type Document, type KindState, type SubjectType, type Term } from "./model";
import { preferences, readAmount, readNumber, setPreferences } from "./format";
import { formatFields, formId, IDENTIFIER, maskNumber, parseFields, settled, switchOn, termRefFieldId, termRefs, termType, TERM_TYPES, type RawFields, type TermFields } from "./terms";
import { sampleFor } from "./sample";
import { Invalid, Store } from "./store";
import { Money, type As } from "./money";
import { ACCOUNTS, Balances } from "./balances";
import { changedSubjects, occurrenceStates, subjectAnswers, subjectsService, Tasks, TASKS_POLL_MS } from "./services";
import { MONEY_START_MS, Obligations, OBLIGATIONS } from "./obligations";
import { DEPOSIT, fromMoneyKey, isPayment, OCCURRENCE_TERMS, occurrencesNow, SCHEDULE, SERVICE, termOccurrences, termReminder, type Occurrence } from "./occurrences";
import { DEFAULT_DAYS, MAX_DAYS, REMINDER, REMINDER_CHECK_MS, ReminderRunner, reminderOf, reminders, setReminder, type ReminderFor } from "./reminders";
import { shiftDate } from "./terms";
import { renewalDates } from "./facets";
import { draftLoanPayment, NO_COORDINATION, type CoordinationView, type ReminderDraft } from "./ui";
import { arrangementDraft, arrangementDraftIn, arrangementsPage, documentDraft, eventDraft, eventsPage, measurementDraft, settingsPage, taskDraft, thingDraft, thingDraftIn, thingsPage, type ArrangementKindDraft, type AssignmentDraft, type AssignmentNewDraft, type Days, type Draft, type DraftParty, type KindChangeDraft, type KindDraft, type MoveDraft, type RoleDraft, type TasksView, type TermDraft } from "./ui";

const NEEDS_EXPIRES = "A reminder counts back from Expires: set when it expires, or leave Remind me before empty.";

/** Opens a file, or shows it in Finder (`reveal`), on the person's Mac. */
export type Opener = (path: string, reveal: boolean) => void;
const openWithMac: Opener = (path, reveal) => void Bun.spawn(["/usr/bin/open", ...(reveal ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });

/** Tests pass their own clock, database file, file opener and how often to ask OnTrack again. */
/** `moneyStartMs`: how long after starting World waits for Money to start too (`MONEY_START_MS`). */
export type Options = { now?: () => number; file?: string; open?: Opener; pollMs?: number; moneyStartMs?: number };

/** What an archive or unarchive's record puts back. */
type ArchiveRevert = { archived: boolean };

/** An arrangement's text fields, in its drawer and its New dialog. */
const ARRANGEMENT_TEXT = ["name", "starts", "renews", "ends", "notes"] as const;

/** The types of term an assistant adds one of to an arrangement: what it says later of such a term is a detail of the one there. */
const ONE_OF_ITS_TYPE = new Set(["credit-line", "renewal"]);
/** A name's words as they are compared: lower case, without a title before a person's name or the marks around a word. */
const nameWords = (name: string) =>
	name
		.toLowerCase()
		.split(/\s+/)
		.map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
		.filter((w, i) => w && !(i === 0 && ["dr", "doctor", "mr", "mrs", "ms", "prof", "professor"].includes(w)));
/**
 * Whether two names may be one thing's: the same words, or one's words in a row within the
 * other's ("Daniel" and "Daniel Reyes", "Subaru Outback" and "Gray Subaru Outback", "Dr. Amara
 * Singh" and "Amara Singh").
 */
export function namedAlike(a: string, b: string): boolean {
	const [x, y] = [nameWords(a), nameWords(b)].sort((p, q) => p.length - q.length);
	if (!x.length) return false;
	return y.some((_, i) => x.every((w, j) => y[i + j] === w));
}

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

/** A role field that carries shares: tags keyed by things' ids, each with its share as a percentage (none: not known). */
function partiesOf(value: unknown): DraftParty[] {
	if (!Array.isArray(value)) throw new InvalidInput("Choose who or what.");
	return value.map((t) => {
		const thing = idOrNull(t?.key);
		if (thing === null) throw new InvalidInput("That person or thing is no longer in World.");
		try {
			return { thing, share: parseShare(t?.value) };
		} catch (e) {
			if (e instanceof Invalid) throw new InvalidInput(e.message);
			throw e;
		}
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
const ABOUT = ["thing", "arrangement", "event"] as const;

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
	/** What Money's books say about World's subjects (`attributions`), asked when a screen draws. */
	const money = new Money(now, () => live?.invalidate());
	/** What a screen shows of Money: things as what money was for, arrangements and events as what it was part of. */
	const moneyView = (ctx: Context, as: As, ids: number[]) => money.current(ctx, as, ids.map(String));
	/** The balances of the financial accounts linked to each arrangement in Money (`accounts`), asked when Arrangements draws. */
	const balances = new Balances(now, () => live?.invalidate());
	/** Whether schedule occurrences are paid (Money's `obligations`), asked when World answers or draws them. */
	// An answer that comes after World stopped waiting tells `subjects` consumers, draws again and
	// lets reminders held back for it go ahead.
	const moneyStartMs = options.moneyStartMs ?? MONEY_START_MS;
	const obligations = new Obligations(now, (keys) => {
		occurrencesChanged(keys);
		live?.invalidate();
		if (live) void runner.run(live);
	});
	/** Fires once World stops waiting for Money to start: then it says when Money isn't there. */
	let moneyStartTimer: ReturnType<typeof setTimeout> | undefined;
	const paid = (ctx: Context, keys: string[]) => obligations.paid(ctx, keys);
	/** Makes the tasks reminders are due to make (OnTrack's `tasks`), one run at a time. */
	const runner = new ReminderRunner({ world: w, paid, now, made: () => tasks.stale() });
	let reminderTimer: ReturnType<typeof setInterval> | undefined;
	/** Runs the reminders on a later tick, once a change has committed. */
	let remindSoon = false;
	function remindLater() {
		if (remindSoon || !live) return;
		remindSoon = true;
		setTimeout(() => {
			remindSoon = false;
			if (live && model) void runner.run(live);
		}, 0);
	}
	/**
	 * The occurrences a term's drawer shows: a schedule's two before today and the next; a deposit's
	 * payment (from the last 400 days on) and its return, however far ahead; a service interval's
	 * last done and its open one.
	 */
	function shownOccurrences(): Occurrence[] {
		const world = w();
		const today = world.today();
		return world.terms().flatMap((t) => {
			if (!(OCCURRENCE_TERMS as readonly string[]).includes(t.type)) return [];
			const all = termOccurrences(world, t, shiftDate(today, -400, "days"), t.type === DEPOSIT ? "9999-12-31" : shiftDate(today, 400, "days"), true);
			if (t.type === DEPOSIT) return all;
			const past = all.filter((o) => o.date < today);
			const next = all.filter((o) => o.date >= today);
			return t.type === SCHEDULE ? [...past.slice(-2), ...next.slice(0, 1)] : [...all.filter((o) => o.done).slice(-1), ...all.filter((o) => !o.done).slice(0, 1)];
		});
	}
	/** Whether an arrangement has a term of a type: what a new term starts from (an interest rate, on borrowing beside a loan). */
	const hasTerm = (arrangement: number) => (type: string) => w().termsOf(arrangement).some((t) => t.type === type);
	/** What the drawers show of occurrences and reminders. */
	async function coordination(ctx: Context, withOccurrences: boolean): Promise<CoordinationView> {
		const world = w();
		const t = Tasks.status(ctx);
		const view: CoordinationView = { ...NO_COORDINATION, reminders: reminders(world), tasks: { available: t.available, ...(!t.available && t.reason && { reason: t.reason }), policies: Tasks.policies(ctx) }, ...(runner.problem && { problem: runner.problem }) };
		if (!withOccurrences) return view;
		const list = shownOccurrences();
		const states = await occurrenceStates(world, list, ctx, ctx.capabilities.has("services") ? paid : undefined);
		const byTerm = new Map<number, { o: Occurrence; state: ReturnType<typeof states.get> & object }[]>();
		for (const o of list) byTerm.set(o.term, [...(byTerm.get(o.term) ?? []), { o, state: states.get(o.id)! }]);
		return { ...view, occurrences: byTerm };
	}
	/** Tells `subjects` consumers the occurrences Money's answers changed for (no ids: anything may have). */
	function occurrencesChanged(keys: string[] | undefined) {
		if (!live || !answers) return;
		if (!keys) return live.services.notify("subjects", { ids: occurrencesNow(w()).filter(isPayment).map((o) => o.id).slice(0, LIMITS.serviceChangeIds) });
		const ids = [...new Set(keys.flatMap((k) => fromMoneyKey(k) ?? []))];
		if (ids.length > LIMITS.serviceChangeIds) live.services.notify("subjects");
		else if (ids.length) live.services.notify("subjects", { ids });
	}

	// Change signals for `subjects` (capability `services.changes`): after a change commits, World
	// tells its consumers the ids of the things, arrangements and events it wrote, and of every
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
		// Reminders follow terms, events, arrangements and documents: look again once this commits.
		if (type !== REMINDER && type !== MEASUREMENT) remindLater();
		// A measurement and a reminder aren't in any subject's answer.
		if (!answers || type === MEASUREMENT || type === REMINDER) return;
		if (type === KIND || type === ARRANGEMENT_KIND) kindsWritten = true;
		if (type === THING || type === ARRANGEMENT || type === EVENT) subjectsWritten.add(String(id));
		if (comparing) return;
		comparing = true;
		// Scheduled from the change's own async context: a change made answering a consumer's call
		// (`recordEvent`) reaches that consumer as `yours`.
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
	/** New things' names an assistant was asked about once, for being like one that's there (`namedAlike`): sent again, such a name is added. */
	const askedAlike = new Set<string>();
	/**
	 * The terms whose hidden number the person chose to show, per surface and instance: on their own
	 * screen only, until they choose Hide or close it. Never kept, and never an agent's.
	 */
	const revealed = new Map<string, Set<number>>();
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

	function eventOf(rowId: unknown) {
		const h = w().event(idOf(rowId));
		if (!h) throw new InvalidInput("That event is no longer here.");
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

	/** A Remind me before field's days: null for none (empty), else a whole number of days. */
	function remindDays(value: Days): number | null {
		const typed = guard(() => readNumber(value, "Remind me before", 0));
		if (typed === null) return null;
		if (!Number.isInteger(typed) || typed < 0 || typed > MAX_DAYS) throw new InvalidInput(`Remind me before: a whole number of days from 0 to ${MAX_DAYS}, or empty for no reminder.`);
		return typed;
	}
	const typedDays = (value: unknown): Days => (typeof value === "number" || value === null ? value : String(value ?? ""));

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
			return known ? { ...known, name: text || known.name, ...(color && { color }) } : { key: `new${++roleKeys}`, name: text, participation: "participant" as const, kinds: [], shares: false, owns: false, part: "", ...(color && { color }) };
		});
	}

	/** A role playing a part (or none): its part decides whether it's a party or the subject, and the owner holds shares that own. */
	function playing(r: RoleDraft, p: MeaningPart | undefined): RoleDraft {
		if (!p) return { ...r, part: "" };
		return { ...r, part: p.id, participation: p.place, ...(p.place === "subject" && { owns: false }), ...(p.owns && { shares: true, owns: true }) };
	}

	/**
	 * A kind's draft once its meaning is chosen: each role is offered its part, the kind's own where
	 * the meaning is the one it is saved with, else by its name (`suggestParts`). The person checks
	 * them before Save. Without a meaning, no role plays a part.
	 */
	function understoodAs(d: ArrangementKindDraft, means: string): Partial<ArrangementKindDraft> {
		const m = meaning(means);
		if (means && !m) throw new InvalidInput("Choose one of the things a kind can be understood as.");
		const kind = d.id !== undefined ? w().arrangementKind(d.id) : undefined;
		const saved = kind && (kind.means ?? "") === means;
		const offered = m && !saved ? suggestParts(means, d.roles) : [];
		const roles = d.roles.map((r, i) => playing(r, m?.parts.find((p) => p.id === (saved ? kind.roles.find((x) => x.id === r.id)?.part : offered[i]))));
		// Back to what it is saved as: nothing changed, so nothing to say about when.
		return { means, roles, ...(saved && { since: "", from: "" }) };
	}

	function draftField(k: string, field: string, value: unknown, ctx: Context) {
		const d = drafts.get(k);
		if (!d) return false;
		const text = String(value ?? "");
		const set = (patch: object) => drafts.set(k, { ...d, ...patch, error: undefined } as Draft);
		if (d.dialog === "event-new") {
			if (field === "title" || field === "date" || field === "notes") set({ [field]: text });
			else if (field === "involved") set({ involved: subjectsOf(w(), value, INVOLVES) });
			else return false;
		} else if (d.dialog === "thing-new") {
			if (field === "name" || field === "notes") set({ [field]: text });
			else if (field === "kind") set({ kind: kindName(value) });
			else return false;
		} else if (d.dialog === "measurement-new") {
			if (field === "value") set({ value: typeof value === "number" || value === null ? value : text });
			// A quantity it has had before brings its unit.
			else if (field === "quantity") set({ quantity: text, unit: w().quantityUnit(text) || d.unit });
			else if (["unit", "date", "notes"].includes(field)) set({ [field]: text });
			else return false;
		} else if (d.dialog === "document-new" || d.dialog === "document-edit") {
			if (["path", "title", "expires", "notes"].includes(field)) set({ [field]: text });
			else if (field === "remind") set({ remind: typedDays(value) });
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
				} else if (ROLE_SLOTS.includes(field) || SHARE_SLOTS.includes(field)) {
					const roles = [...d.roles];
					const at = ROLE_SLOTS.includes(field) ? ROLE_SLOTS.indexOf(field) : SHARE_SLOTS.indexOf(field);
					roles[at] = ROLE_SLOTS.includes(field) ? involvedOf(value).map((thing) => ({ thing, share: null })) : partiesOf(value);
					set({ roles: Array.from(roles, (r) => r ?? []) });
			} else if ((ARRANGEMENT_TEXT as readonly string[]).includes(field) || field === "replaces") set({ [field]: text });
			else if (field === "partOf") set({ parent: text });
			else if (field === "remind") set({ remind: typedDays(value) });
			else return false;
		} else if (d.dialog === "assignment-new") {
			if (field === "into") {
				const a = w().arrangement(d.arrangement);
				const at = Number(text);
				if (!a || !Number.isInteger(at) || at < 1 || at > w().roles(a).length) throw new InvalidInput("Choose one of its roles.");
				set({ role: at });
			} else if (field === "who" || field === "from" || field === "to") set({ [field]: text });
			else if (field === "share") set({ share: typeof value === "number" || value === null ? value : text });
			else return false;
		} else if (d.dialog === "assignment-edit") {
			if (field === "from" || field === "to") set({ [field]: text });
			else if (field === "share") set({ share: typeof value === "number" || value === null ? value : text });
			else return false;
		} else if (d.dialog === "reminder") {
			if (field === "active") set({ active: value === true });
			else if (field === "days") set({ days: typeof value === "number" || value === null ? value : text });
			else return false;
		} else if (d.dialog === "term-new" || d.dialog === "term-edit" || d.dialog === "term-change") {
			const a = w().arrangement(d.arrangement);
			if (!a) throw new InvalidInput("That arrangement is no longer here.");
			const roles = w().termRoles(a);
			const term = d.term ? w().term(d.term) : undefined;
			if (field === "type" && d.dialog === "term-new") {
				const type = termType(text);
				if (!type) throw new InvalidInput("Choose one of the types of term.");
				if (type.id !== d.type) set({ type: type.id, raw: type.initial(roles, defaultCurrency(), a.starts || localDate(now()), hasTerm(a.id)), touched: false, filled: undefined });
			} else if (field === "name" || field === "notes") set({ [field]: text });
			else if (field === "remind" && d.dialog === "term-new") set({ remind: typedDays(value) });
			// A number or ID's name: one of the common ones, or any other.
			else if (field === "idName") set({ name: text });
			else if (field === "at" && d.dialog === "term-edit" && term) {
				// Another period: its fields, and when it starts.
				const at = Math.max(0, w().segmentOn(term.timeline, text.slice(0, 10) || localDate(now())));
				const seg = term.timeline[at];
				set({ at: text, segment: at, from: seg.from, raw: termRaw(k, term, seg.fields), touched: false });
			} else if (field === "from" && d.dialog !== "term-new") {
				// A change starts from the fields in effect that day, until the person changes one.
				const day = text.slice(0, 10);
				const at = term && day ? w().segmentOn(term.timeline, day) : -1;
				set(d.dialog === "term-change" && !d.touched && term && at >= 0 ? { from: text, raw: termRaw(k, term, term.timeline[at].fields) } : { from: text });
			} else {
				const type = termType(d.type)!;
				const refs = w().termRefs(a.id).filter((t) => t.id !== d.term);
				const f = type.fields.find((x) => (x.type === "term" ? termRefFieldId(x, termRefs(x, refs).length) : formId(x)) === field);
				if (!f) return false;
				// Money fields send { minor, currency } and number fields numbers; an agent may write either as text.
				const kept = value === null || typeof value === "number" || (f.type === "money" && typeof value === "object");
				// Another term is named by its position: a switch for the only one, a choice among several.
				const position = value === true ? "1" : value === false ? "0" : text || "0";
				const v = f.type === "switch" ? switchOn(f, value) : f.type === "term" ? position : f.type === "recurrence" ? (value ?? null) : ["money", "number", "decimal"].includes(f.type) && kept ? value : text;
				// An amount's currency, picked in its field, is the term's.
				const picked = f.type === "money" && v && typeof v === "object" && "currency" in v ? String(v.currency) : "";
				const currency = picked && f.currency;
				// A reading chosen for a service interval brings its unit, unless one is given.
				const unit = f.type === "quantity" && text && type.fields.some((x) => x.id === "unit") && !String(d.raw.unit ?? "") ? w().quantityUnit(text) : "";
				let raw: RawFields = { ...d.raw, [f.id]: v, ...(currency && { [currency]: picked }), ...(unit && { unit }) };
				// Add term: what follows the changed field starts again (an interest rate's Quoted as and Compounds with Interest on).
				if (d.dialog === "term-new" && type.follow) raw = type.follow(raw, f.id, roles);
				// Add term, a schedule that starts repaying a loan: it's paid to the loan's servicer when the
				// arrangement has one, as a mortgage's payments are; without Repays, to the one it started with again.
				if (d.dialog === "term-new" && d.type === SCHEDULE && f.id === "repays") {
					// The servicer is the role that plays that part; on a kind that doesn't say what it is, the one named Servicer.
					const meant = roles.some((r) => r.part);
					const servicer = String(roles.slice(0, MAX_ROLES).findIndex((r) => (meant ? r.part === "servicer" : r.name.toLowerCase() === "servicer") && w().inRole(a, r.id).length > 0) + 1);
					// Where a new schedule's Receives starts: the lender by its part, else the first role.
					const first = String(type.initial(roles, "", "").creditor ?? "");
					if (servicer !== "0" && v !== "0" && raw.creditor === first) raw = { ...raw, creditor: servicer };
					else if (servicer !== "0" && v === "0" && raw.creditor === servicer) raw = { ...raw, creditor: first };
				}
				set({ touched: true, ...loanFill(d, settled(type, raw), f.id) });
			}
		} else if (d.dialog === "kind" || d.dialog === "arrangement-kind") {
			if (field === "name" || field === "plural" || field === "verb") set({ [field]: text });
			else if (field === "color" && isHue(value)) set({ color: value });
			else if (field === "icon") set({ icon: iconFrom(value) });
			else if (d.dialog === "arrangement-kind" && field === "roles") set({ roles: rolesFrom(d.roles, value) });
			else if (d.dialog === "arrangement-kind" && field === "means") set(understoodAs(d, text === NONE ? "" : text));
			else if (d.dialog === "arrangement-kind" && field === "since") {
				if (text !== "always" && text !== "from") throw new InvalidInput("It always was, or it is from a date.");
				set({ since: text, ...(text === "always" && { from: "" }) });
			} else if (d.dialog === "arrangement-kind" && field === "from") set({ from: text.slice(0, 10) });
			else if (d.dialog === "arrangement-kind" && /^part[1-9]$/.test(field)) {
				const at = Number(field.slice(4)) - 1;
				const m = meaning(d.means);
				if (!d.roles[at] || !m) throw new InvalidInput(m ? "That role is no longer here." : "Choose what the kind is understood as first.");
				const p = m.parts.find((x) => x.id === text);
				if (text && text !== NONE && !p) throw new InvalidInput(`That isn't a part of ${m.noun}.`);
				// One role plays each part: it moves here from the role that had it.
				set({ roles: d.roles.map((r, i) => (i === at ? playing(r, p) : p && r.part === p.id ? playing(r, undefined) : r)) });
			} else if (d.dialog === "arrangement-kind" && /^(place|takes)[1-9]$/.test(field)) {
				const at = Number(field.slice(5)) - 1;
				if (!d.roles[at]) throw new InvalidInput("That role is no longer here.");
				const roles = [...d.roles];
					if (field.startsWith("place")) {
						if (!isParticipation(value)) throw new InvalidInput("A role is a party or the subject.");
						const p = meaningPart(d.means, roles[at].part);
						if (p && p.place !== value) throw new InvalidInput(`${roles[at].name} is ${partWords(p)}, so it is ${p.place === "subject" ? "the subject" : "a party"}: change what it is first.`);
						// The subject doesn't own itself.
						roles[at] = { ...roles[at], participation: value, ...(value === "subject" && { owns: false }) };
					} else roles[at] = { ...roles[at], kinds: kindsOf(value) };
					set({ roles });
				} else if (d.dialog === "arrangement-kind" && /^(shares|owns)[1-9]$/.test(field)) {
					const at = Number(field.replace(/\D/g, "")) - 1;
					if (!d.roles[at]) throw new InvalidInput("That role is no longer here.");
					const roles = [...d.roles];
					// Owning is a kind of holding shares: turning shares off turns owning off too.
					roles[at] = field.startsWith("shares") ? { ...roles[at], shares: value === true, ...(value !== true && { owns: false }) } : { ...roles[at], owns: value === true };
					set({ roles });
			} else return false;
		} else if (d.dialog === "kind-delete" || d.dialog === "arrangement-kind-delete") {
			if (field === "to") set({ to: text });
			else return false;
		} else return false;
		// A draft is one screen's: only that screen is drawn again, so the answer isn't kept waiting behind the others.
		ctx.invalidate(k.slice(0, k.indexOf("\n")));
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
		const roles = (r: ArrangementKindState["roles"] | undefined, means: string | undefined) =>
			(r ?? []).map((x) => `${x.name}${meaningPart(means, x.part) ? ` (${partWords(meaningPart(means, x.part)!)})` : ""}${x.participation === "subject" ? " (subject)" : ""}${x.shares ? (x.owns ? " (shares, owns)" : " (shares)") : ""}${x.kinds.length ? ` [${x.kinds.map((k) => w().kind(k)?.name ?? "—").join(", ")}]` : ""}`).join(", ");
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
			["Understood as", meaning(before.means)?.label ?? "", meaning(after.means)?.label ?? ""],
			["Roles", roles(before.roles, before.means), roles(after.roles, after.means)],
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

	/** The currency a new term starts with: the one the newest term with money counts in, else the person's (`ctx.preferences.currency`). */
	const defaultCurrency = () => {
		for (const t of w().terms().reverse()) {
			const code = t.timeline.at(-1)?.fields.currency;
			if (typeof code === "string" && code) return code;
		}
		return preferences().currency;
	};
	/** The term an item names, on the arrangement row it's in. */
	function termOfItem(rowId: unknown, item: unknown): Term {
		const t = w().term(idOf(item));
		if (!t || String(t.arrangement) !== rowId) throw new InvalidInput("That term is no longer here.");
		return t;
	}
	/**
	 * A term dialog's fields, parsed by its type for its arrangement's roles and other terms. A hidden
	 * number left as its mask ("··1234", as Edit shows it until the person chose Show) is the number kept.
	 */
	function termFieldsOf(d: TermDraft) {
		const a = w().arrangement(d.arrangement);
		if (!a) throw new InvalidInput("That arrangement is no longer here.");
		const type = termType(d.type)!;
		const term = d.term ? w().term(d.term) : undefined;
		const typed = typeof d.raw.value === "string" ? d.raw.value.trim() : "";
		const kept = type === IDENTIFIER && term && typed ? [term.timeline[d.segment], ...term.timeline].find((s) => s && type.hides!(s.fields) && maskNumber(String(s.fields.value)) === typed) : undefined;
		const raw = kept ? { ...d.raw, value: kept.fields.value } : d.raw;
		return guard(() => parseFields(type, raw, w().termRoles(a), w().termRefs(a.id).filter((t) => t.id !== d.term)));
	}
	/**
	 * A segment's fields as a term's dialog on a surface starts with them. A number the person hides
	 * shows as its mask, unless they chose Show on that screen: the dialog never shows more than its list.
	 */
	function termRaw(k: string, t: Term, fields: TermFields): RawFields {
		const a = w().arrangement(t.arrangement)!;
		const type = termType(t.type)!;
		const raw = formatFields(type, fields, w().termRoles(a), w().termRefs(a.id).filter((x) => x.id !== t.id), defaultCurrency());
		return type === IDENTIFIER && type.hides!(fields) && !revealed.get(k)?.has(t.id) ? { ...raw, value: maskNumber(String(fields.value ?? "")) } : raw;
	}
	/** Opens Edit or Change from a date over a term: the fields of the period in effect today. */
	function termDraftOf(k: string, t: Term, dialog: "term-edit" | "term-change"): TermDraft {
		const a = w().arrangement(t.arrangement)!;
		const at = w().currentSegment(t);
		const seg = t.timeline[at];
		if (!termType(t.type)) throw new InvalidInput("World doesn't know that type of term any more.");
		return { dialog, arrangement: a.id, term: t.id, type: t.type, name: t.name, notes: t.notes, at: "", from: dialog === "term-edit" ? seg.from : "", segment: at, raw: termRaw(k, t, seg.fields), touched: false };
	}
	/**
	 * Add term, a schedule that repays a loan: its Amount is what the loan's principal and interest
	 * come to each month, plus the escrow, while it's empty or still what World put there. The
	 * person's own amount stays.
	 */
	function loanFill(d: TermDraft, raw: RawFields, changed: string): { raw: RawFields; filled?: number } {
		if (d.dialog !== "term-new" || d.type !== SCHEDULE) return { raw };
		const amount = raw.amount as { minor?: unknown } | string | null | undefined;
		const ours = d.filled !== undefined && !!amount && typeof amount === "object" && amount.minor === d.filled;
		if (changed === "amount" || !(amount === null || amount === undefined || amount === "" || ours)) return { raw, filled: changed === "amount" ? undefined : d.filled };
		const pay = draftLoanPayment(w(), { ...d, raw });
		if (!pay) return ours ? { raw: { ...raw, amount: null }, filled: undefined } : { raw, filled: undefined };
		let escrow = 0;
		try {
			const given = readAmount(raw.escrow, pay.currency);
			if (given?.currency === pay.currency) escrow = given.minor;
		} catch {}
		const total = pay.payment + escrow;
		return { raw: { ...raw, amount: { minor: total, currency: pay.currency }, currency: pay.currency }, filled: total };
	}
	/** A change to an arrangement's terms in its history, sensitive when a term in it holds a number the person hides. */
	const termRecord = (row: number, from: string | undefined, to: string, ...terms: (Pick<Term, "type" | "timeline"> | undefined)[]): RecordChange => ({
		row: String(row),
		field: "Terms",
		...(from !== undefined && { from: from.slice(0, 200) }),
		to: to.slice(0, 200),
		...(terms.some((t) => t && w().termHides(t)) && { sensitive: true as const }),
	});

	/** The reminder an item of a drawer's Reminders names: a term's occurrences, an arrangement's deadline, a document's expiry. */
	function reminderTarget(s: string, rowId: unknown, item: unknown): { target: number; kind: ReminderFor; title: string } {
		const it = typeof item === "string" ? item : "";
		if (s === surface(THINGS)) {
			const t = thingOf(rowId);
			const d = w().documentsOf(t.id).find((x) => `expires:${x.id}` === it);
			if (!d || !d.expires) throw new InvalidInput("That document has no expiry date now.");
			return { target: d.id, kind: "expires", title: `Remind me before ${d.title} expires` };
		}
		const a = arrangementOf(rowId);
		if (it.startsWith("term:")) {
			const t = w().term(Number(it.slice(5)));
			if (!t || t.arrangement !== a.id || !(OCCURRENCE_TERMS as readonly string[]).includes(t.type)) throw new InvalidInput("That term is no longer here.");
			return { target: t.id, kind: "occurrences", title: t.type === SCHEDULE ? `Remind me before each ${t.name}` : t.type === SERVICE ? `Remind me when ${t.name} is due` : `Remind me before ${t.name} is due` };
		}
		if (it === "notice-by") {
			if (!w().noticeBy(a)) throw new InvalidInput("It has no last day to give notice now: give it an end date, or a renewal, and a notice period term.");
			return { target: a.id, kind: "notice-by", title: "Remind me before the last day to give notice" };
		}
		if (it === "cancel-by") {
			if (!renewalDates(w(), a).cancelBy) throw new InvalidInput("It has no last day to cancel now: give it a Renews date and a renewal term with notice.");
			return { target: a.id, kind: "cancel-by", title: "Remind me before the last day to cancel" };
		}
		if (it === "ends") {
			if (!a.ends) throw new InvalidInput("It has no end date now.");
			return { target: a.id, kind: "ends", title: "Remind me before it ends" };
		}
		throw new InvalidInput("That reminder is no longer here.");
	}

	return {
		declared: ui,
		services: { subjects: subjectsService(w, paid) },
		onServiceState(service, _status, ctx) {
			// Money came, went or changed: occurrences' statuses may differ now.
			if (service === OBLIGATIONS) {
				obligations.stale();
				occurrencesChanged(undefined);
				void runner.run(ctx);
				return ctx.invalidate();
			}
			// Money came, went or changed: ask it again when a screen draws.
			if (service === "attributions") {
				money.stale();
				return ctx.invalidate();
			}
			if (service === ACCOUNTS) {
				balances.stale();
				return ctx.invalidate();
			}
			if (service !== "tasks") return;
			tasks.stale();
			ctx.invalidate();
			pollTasks(ctx);
			void runner.run(ctx);
		},
		// OnTrack says its tasks changed: ask again, and draw again if they differ. World's own
		// changes (`yours`, a task it made) are checked too: the answer says whether anything differs.
		onServiceChange(service, change, ctx) {
			if (service === "tasks") return tasks.check(ctx, true);
			// Money says what it knows about some subjects changed: ask again for those, and draw again.
			if (service === "attributions") return money.changed(change.all ? undefined : change.ids);
			// Money says some arrangements' linked accounts or their balances changed: ask again, and draw again.
			if (service === ACCOUNTS) return balances.changed(change.all ? undefined : change.ids);
			// Money says some occurrences' payments changed: ask again, tell `subjects` consumers, draw again.
			if (service === OBLIGATIONS) {
				const keys = change.all ? undefined : change.ids;
				obligations.changed(keys);
				occurrencesChanged(keys);
				ctx.invalidate();
				void runner.run(ctx);
			}
		},
		// The person changed their language and region: World's own text (readings, summaries,
		// reason lines) reads by them from now on; the SDK draws the screens again, and `subjects`
		// consumers hear that every answer may read differently.
		onPreferences(p, ctx) {
			setPreferences(p);
			if (answers && model) {
				answers = subjectAnswers(model);
				ctx.services.notify("subjects");
			}
		},
		onInView(view, ctx) {
			const was = inView;
			inView = view?.plugin === "world";
			if (inView && !was) void tasks.check(ctx);
			// Without Money's change signals, coming back into view asks it again.
			if (inView && !was && !ctx.capabilities.has("services.changes")) {
				money.changed(undefined);
				balances.changed(undefined);
			}
			pollTasks(ctx);
		},
		views: {
			[surface(THINGS)]: { search: true, filters: { kind: [], archived: [], missing: [] } },
			[surface(ARRANGEMENTS)]: { search: true, filters: { kind: [], missing: [] } },
			[surface(EVENTS)]: { search: true },
			[surface(SETTINGS)]: {},
		},
		start(ctx) {
			live = ctx;
			setPreferences(ctx.preferences);
			const world = w();
			// The vocabularies: every thing by the name choices show for it, the kinds and the arrangements.
			bindLists({
				things: () => [...world.labels()].map(([id, label]) => ({ id: String(id), label })),
				kinds: () => world.kinds().map((k) => ({ id: String(k.id), label: k.name })),
				// A kind's roles are its values, by place: what a role field of a dialog about an arrangement of it offers.
				arrangementKinds: () => world.arrangementKinds().map((k) => ({ id: String(k.id), label: k.name, values: k.roles.slice(0, MAX_ROLES).map((r, i) => ({ value: String(i + 1), label: r.name })), describe: rolesWords(k, (id) => world.kind(id)?.name) })),
				arrangements: () => [...world.arrangementLabels()].map(([id, label]) => ({ id: String(id), label })),
				// The newest events, as many as a vocabulary entry's values hold.
				events: () => [...world.eventLabels(world.events().slice(0, DECLARED_LIMITS.values))].map(([id, label]) => ({ id: String(id), label })),
				quantities: () => world.quantityNames().slice(0, DECLARED_LIMITS.entries),
			});
			bindIcons(ICONS.map((i) => i.label));
			const self = world.selfId();
			// A sandboxed profile starts with fictional people and things, so the screens have something to show.
			if (ctx.sandbox && world.things().length === 1) {
				const { things: SAMPLE, arrangements: SAMPLE_ARRANGEMENTS, terms: SAMPLE_TERMS, events: SAMPLE_EVENTS, measurements: SAMPLE_MEASUREMENTS, documents: SAMPLE_DOCUMENTS } = sampleFor(ctx.preferences.currency, ctx.preferences.measurement);
				const ids = new Map(SAMPLE.map((t) => [t.name, world.addThing({ name: t.name, notes: t.notes, kind: world.kindNamed(t.kind)!.id }).id]));
				const id = (name: string) => (name === "Me" ? self : ids.get(name)!);
				const made = new Map<string, number>();
				for (const a of SAMPLE_ARRANGEMENTS) {
					const { kind, parties, replaces, ...rest } = a;
						const party = (p: (typeof parties)[number][number]) => (typeof p === "string" ? id(p) : { thing: id(p.name), ...(p.share !== undefined && { share: p.share * 100 }), ...(p.from && { from: p.from }), ...(p.to && { to: p.to }) });
						const added = world.addArrangement({ ...rest, kind: world.arrangementKindNamed(kind)!.id, parties: parties.map((names) => names.map(party)), ...(replaces && { replaces: made.get(replaces)! }) });
						if (a.name) made.set(a.name, added.id);
					}
					// Terms name their roles, and another term of the arrangement, by name here, by id in World.
					for (const t of SAMPLE_TERMS) {
						const a = world.arrangement(made.get(t.arrangement)!)!;
						const role = (v: unknown) => world.roles(a).find((r) => r.name === v)?.id ?? null;
						const other = (v: unknown) => world.termsOf(a.id).find((x) => x.name === v)?.id ?? null;
						const roleFields = termType(t.type)!.fields.filter((f) => f.type === "role").map((f) => f.id);
						const termFields = termType(t.type)!.fields.filter((f) => f.type === "term").map((f) => f.id);
						const fields = (f: Record<string, unknown>) => ({ ...f, ...Object.fromEntries(roleFields.map((id) => [id, role(f[id])])), ...Object.fromEntries(termFields.map((id) => [id, other(f[id])])) });
						const [first, ...changes] = t.timeline;
						const term = world.addTerm({ arrangement: a.id, type: t.type, name: t.name, fields: fields(first.fields), from: first.from });
						for (const c of changes) world.changeTermFrom(term.id, c.from, fields(c.fields));
					}
				const day = (ago: number) => localDate(now() - ago * 86_400_000);
				for (const h of SAMPLE_EVENTS) world.addEvent({ title: h.title, date: day(h.daysAgo), involved: [...h.things.map(id), ...(h.arrangements ?? []).map((n) => made.get(n)!)], notes: h.notes ?? "" });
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
			// Reminders come due as days pass: look now and every hour while running.
			if (ctx.capabilities.has("services")) {
				// Money may start after World: until it does (or the wait ends), what it would say is unknown, not "isn't available".
				obligations.begin();
				moneyStartTimer = setTimeout(() => {
					moneyStartTimer = undefined;
					obligations.waited();
					if (obligations.status(ctx).available) return;
					occurrencesChanged(undefined);
					ctx.invalidate();
					void runner.run(ctx);
				}, moneyStartMs);
				(moneyStartTimer as { unref?: () => void }).unref?.();
				void runner.run(ctx);
				reminderTimer = setInterval(() => void runner.run(ctx), REMINDER_CHECK_MS);
				(reminderTimer as { unref?: () => void }).unref?.();
			}
		},
		prepare: () => ({ ready: true }),
		stop() {
			clearInterval(polling);
			polling = undefined;
			clearInterval(reminderTimer);
			reminderTimer = undefined;
			clearTimeout(moneyStartTimer);
			moneyStartTimer = undefined;
			obligations.waited();
			inView = false;
			answers = undefined;
			kindsWritten = false;
			subjectsWritten.clear();
			model?.store.close();
			model = undefined;
		},
		// What other plugins say is asked first; the draft and World's own data are read after the last
		// wait, as the page is drawn. A render sent after an event was handled then always shows it: one
		// already waiting when a dialog's field changes isn't sent without that field (ToolBelt takes a
		// render that follows an agent's event for the screen as it is after it).
		render: {
			[surface(THINGS)]: async (ctx, view) => {
				const tasks = await tasksView(ctx);
				const money = await moneyView(ctx, "subject", w().things().map((t) => t.id));
				const c = await coordination(ctx, false);
				return thingsPage(w(), view, ctx, drafts.get(key(surface(THINGS), view.instance)), tasks, money, c);
			},
			[surface(ARRANGEMENTS)]: async (ctx, view) => {
				const k = key(surface(ARRANGEMENTS), view.instance);
				const ids = w().arrangements().map((a) => a.id);
				const tasks = await tasksView(ctx);
				// Money's two answers come together: neither waits for the other.
				const [spent, held] = await Promise.all([moneyView(ctx, "context", ids), balances.current(ctx, ids.map(String))]);
				const c = await coordination(ctx, true);
				return arrangementsPage(w(), view, ctx, drafts.get(k), tasks, spent, { ...c, ...(view.instance === PERSON && { revealed: revealed.get(k) ?? new Set<number>() }) }, held);
			},
			[surface(EVENTS)]: async (ctx, view) => {
				const tasks = await tasksView(ctx);
				const money = await moneyView(ctx, "context", w().events().map((h) => h.id));
				return eventsPage(w(), view, ctx, drafts.get(key(surface(EVENTS), view.instance)), tasks, money);
			},
			[surface(SETTINGS)]: (ctx, view) => settingsPage(w(), ctx, drafts.get(key(surface(SETTINGS), view.instance))),
		},
		onClose(s, _ctx, { instance }) {
			drafts.delete(key(s, instance));
			revealed.delete(key(s, instance));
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
				case "new-event":
					drafts.set(k, eventDraft(localDate(now())));
					ctx.invalidate();
					return;
				case "log-event":
					drafts.set(k, eventDraft(localDate(now()), [(s === surface(ARRANGEMENTS) ? arrangementOf(payload?.rowId) : thingOf(payload?.rowId)).id]));
					ctx.invalidate();
					return;
				case "add-measurement":
				{
					// The thing's latest reading's quantity and unit to start with: a new odometer reading is its value and ⌘↵.
					const thing = thingOf(payload?.rowId).id;
					const last = w().measurementsOf(thing)[0];
					drafts.set(k, measurementDraft(thing, localDate(now()), last && { quantity: last.quantity, unit: last.unit }));
				}
					ctx.invalidate();
					return;
				case "add-document":
					drafts.set(k, documentDraft(thingOf(payload?.rowId).id));
					ctx.invalidate();
					return;
				case "edit-document": {
					const d = documentOf(payload?.rowId, payload?.item);
					const on = reminderOf(w(), d.id, "expires");
					drafts.set(k, documentDraft(d.thing, d, w().shownPath(d), on?.active ? on.days : null));
					ctx.invalidate();
					return;
				}
				case "make-task":
					drafts.set(k, taskDraft([(s === surface(ARRANGEMENTS) ? arrangementOf(payload?.rowId) : s === surface(EVENTS) ? eventOf(payload?.rowId) : thingOf(payload?.rowId)).id]));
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
				case "remind": {
					const { target, kind, title } = reminderTarget(s, payload?.rowId, payload?.item);
					const r = reminderOf(w(), target, kind);
					drafts.set(k, { dialog: "reminder", target, for: kind, title, active: r ? r.active : true, days: r?.days ?? DEFAULT_DAYS[kind] } satisfies ReminderDraft);
					ctx.invalidate();
					return;
				}
				case "save-reminder": {
					const d = drafts.get(k);
					if (d?.dialog !== "reminder") return false;
					try {
						const typed = guard(() => readNumber(d.days, "Days before", 0));
						const days = typed === null ? DEFAULT_DAYS[d.for] : Number.isInteger(typed) ? typed : NaN;
						if (!d.active && !reminderOf(w(), d.target, d.for)) {
							drafts.delete(k);
							ctx.invalidate();
							return { unchanged: true };
						}
						guard(() => setReminder(w(), d.target, d.for, d.active, Number.isNaN(days) ? -1 : days));
					} catch (e) {
						if (e instanceof InvalidInput && drafts.get(k) === d) {
							drafts.set(k, { ...d, error: e.message });
							ctx.invalidate();
						}
						throw e;
					}
					drafts.delete(k);
					ctx.toast(d.active ? `Reminder on: ${d.title}` : `Reminder off: ${d.title}`, "success");
					ctx.invalidate();
					void runner.run(ctx);
					return;
				}
				case "open-occurrence": {
					// A payment's opens its monetary obligation in Money; a service interval's the event that completed it.
					const item = typeof payload?.item === "string" ? payload.item : "";
					const o = occurrencesNow(w()).find((x) => x.id === item) ?? shownOccurrences().find((x) => x.id === item);
					if (!o) throw new InvalidInput("That occurrence is no longer due.");
					if (!isPayment(o)) {
						if (!o.done) throw new InvalidInput(`${o.label} isn't done yet: log an event when it is.`);
						ctx.navigate(EVENTS, { select: String(o.done.event) });
						return;
					}
					const view = obligations.known(ctx);
					const p = view.paid.get(`world:${o.term}:${o.date}`);
					const st = ctx.services.state(OBLIGATIONS);
					if (!p || st.state !== "available") throw new InvalidInput(`Money can't show ${o.label} from here${view.available ? "" : `: ${view.reason}`}.`);
					ctx.navigate(p.screen, { plugin: st.provider.id, select: p.select });
					return;
				}
				case "dialog-close":
					drafts.delete(k);
					ctx.invalidate();
					return;
				case "save":
					if (drafts.get(k)?.dialog !== "thing-new") return false;
					return save(k, instance, THINGS, ctx, (d) => {
						if (d.dialog !== "thing-new") throw new Error("unreachable");
						const kind = kindFrom(d.kind, true)!;
						// An assistant told of "Daniel" and later of "Daniel Reyes" added him twice: it is asked
						// once whether a thing of the kind with such a name is the same one. The person, who
						// sees what is there, adds what they like.
						const alike = instance === PERSON || d.notes.trim() ? undefined : w().things().find((t) => !t.archived && t.kind === kind.id && namedAlike(t.name, d.name));
						if (alike && !askedAlike.has(d.name.trim().toLowerCase())) {
							askedAlike.add(d.name.trim().toLowerCase());
							const same = alike.name.trim().toLowerCase() === d.name.trim().toLowerCase();
							throw new Invalid(
								`World already has "${alike.name}" (${kind.name}), so "${d.name}" wasn't added. If it is the same one, use that row${same ? "" : `, and set its name if this one is fuller (row "${alike.name}", values {"Name": "${d.name.trim()}"})`}. If the person's words don't say whether it is the same, ask them. When it is another one, add it with a note of who or what it is (Notes).`,
							);
						}
						const t = w().addThing({ name: d.name, kind: kind.id, notes: d.notes });
						return { id: t.id, title: t.name };
					});
				case "save-arrangement":
					if (drafts.get(k)?.dialog !== "arrangement-new") return false;
					return save(k, instance, ARRANGEMENTS, ctx, (d) => {
						if (d.dialog !== "arrangement-new") throw new Error("unreachable");
						const kind = d.kind ? w().arrangementKind(d.kind) : d.newKind ? arrangementKindFrom(d.newKind, true) : undefined;
						if (!kind) throw new InvalidInput("Choose its kind.");
						const remind = remindDays(d.remind);
						if (remind !== null && !d.ends.trim()) throw new InvalidInput("A reminder counts back from Ends: set when it ends, or leave Remind me before empty.");
						// An assistant told a policy's start and renewal dates after adding it added the policy
						// again with them. One of the same kind and name with the same in every role is the one
						// there: its dates are its row's fields. The person may add what they like.
						const roles = kind.roles.map((r, i) => [r.id, [...new Set((d.roles[i] ?? []).map((x) => x.thing))].sort()] as const);
						const twin =
							instance === PERSON
								? undefined
								: w()
										.arrangements()
										.find((x) => x.kind === kind.id && !w().ended(x) && x.name.trim().toLowerCase() === d.name.trim().toLowerCase() && roles.some(([, things]) => things.length) && roles.every(([role, things]) => String(w().inRole(x, role).sort()) === String(things)));
						if (twin) {
							const title = w().title(twin);
							throw new Invalid(
								`World already has this ${kind.name.toLowerCase()}: "${title}", with the same in every role, so nothing was added. To set its dates or correct it, set that row's fields (row "${title}", values such as {"Starts": "2026-06-15"}); a number or a payment goes in with Add term on it. If it is a second one between them (another account at the same bank), give it a Name that tells them apart.`,
							);
						}
						if (instance !== PERSON) {
							// Told "I switched my car insurance to Harbor Mutual", an assistant added the new policy
							// under the old one's name and left the old one running: the new premium then went to
							// the old policy, the only "Subaru insurance" there was when it was named. Both are
							// said in one refusal, so one correction settles them.
							const wrong: string[] = [];
							const name = d.name.trim().toLowerCase();
							const namesake = name ? w().arrangements().find((x) => x.kind === kind.id && !w().ended(x) && x.name.trim().toLowerCase() === name) : undefined;
							if (namesake) wrong.push(`World already has a ${kind.name.toLowerCase()} named "${namesake.name.trim()}": give this one a Name that tells them apart, such as who it is with`);
							const replaced = idOrNull(d.replaces) === null ? undefined : w().arrangement(idOrNull(d.replaces)!);
							if (replaced && !replaced.ends.trim()) {
								const before = /^\d{4}-\d{2}-\d{2}$/.test(d.starts.trim()) ? new Date(Date.parse(`${d.starts.trim()}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : "";
								wrong.push(
									`"${w().title(replaced)}", the one it replaces, has no end date: set it in a step before this one (row "${w().title(replaced)}", values {"Ends": "${before || "YYYY-MM-DD"}"}), ${before ? "the day before this one starts unless the person said another day" : "asking the person when it ended if they didn't say"}`,
								);
							}
							if (wrong.length) throw new Invalid(`Nothing was added. ${wrong.join("; and ")}. Then send this again.`);
						}
						const a = w().store.transaction(() => {
							const made = w().addArrangement({ kind: kind.id, parties: d.roles.map((ps) => ps.map((p) => ({ thing: p.thing, share: p.share }))), name: d.name, starts: d.starts, renews: d.renews, ends: d.ends, notes: d.notes, replaces: idOrNull(d.replaces), parent: idOrNull(d.parent) });
							if (remind !== null) setReminder(w(), made.id, "ends", true, remind);
							return made;
						});
						if (remind !== null) void runner.run(ctx);
						return { id: a.id, title: w().title(a) };
					});
				case "save-event":
					if (drafts.get(k)?.dialog !== "event-new") return false;
					// From a thing's or an arrangement's drawer, the person stays with it.
					return save(k, instance, s === surface(EVENTS) ? EVENTS : null, ctx, (d) => {
						if (d.dialog !== "event-new") throw new Error("unreachable");
						const h = w().addEvent({ title: d.title, date: d.date, involved: d.involved, notes: d.notes });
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
						const remind = remindDays(d.remind);
						if (remind !== null && !d.expires.trim()) throw new InvalidInput(NEEDS_EXPIRES);
						const doc = w().store.transaction(() => {
							const made = w().addDocument({ thing: d.thing, path: d.path, title: d.title, expires: d.expires, notes: d.notes });
							if (remind !== null) setReminder(w(), made.id, "expires", true, remind);
							return made;
						});
						if (remind !== null) void runner.run(ctx);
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
						// Its reminder changes only when Remind me does: on with those days, or off when emptied.
						const remind = remindDays(draft.remind);
						const reminds = remind !== (draft.reminded ?? null);
						if (reminds && remind !== null && !draft.expires.trim()) throw new InvalidInput(NEEDS_EXPIRES);
						const changed = guard(() =>
							w().store.transaction(() => {
								const made = w().changeDocument(doc.id, { ...path, title: draft.title, expires: draft.expires, notes: draft.notes });
								if (made && reminds) setReminder(w(), doc.id, "expires", remind !== null, remind ?? draft.reminded ?? DEFAULT_DAYS.expires);
								return made;
							}),
						);
						if (!changed) throw new InvalidInput("That document is no longer here.");
						drafts.delete(k);
						if (changed.before !== changed.after) ctx.recorded({ row: String(draft.thing), field: "Document", from: docWords(changed.before), to: docWords(changed.after) });
						if (reminds) {
							ctx.toast(remind === null ? `Reminder off: ${changed.after.title}` : `Reminder on: ${changed.after.title}`, "success");
							void runner.run(ctx);
						}
						ctx.invalidate();
						return changed.before === changed.after && !reminds ? { unchanged: true } : undefined;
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
					for (const h of gone.events) ctx.recorded({ row: String(h.id), field: "Involved", from: t.name, to: "—" });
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
					for (const h of gone?.events ?? []) ctx.recorded({ row: String(h.id), field: "Involved", from: title, to: "—" });
					for (const x of links.replacedBy) ctx.recorded({ row: String(x.id), field: "Replaces", from: title, to: "—" });
					for (const x of links.parts) ctx.recorded({ row: String(x.id), field: "Part of", from: title, to: "—" });
					ctx.toast(`Deleted ${title}`);
					ctx.invalidate();
					return;
				}
				case "delete-event": {
					const h = eventOf(payload?.rowId);
					w().deleteEvent(h.id);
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
					drafts.set(k, { dialog: "assignment-edit", arrangement: a.id, assignment: x.id, from: x.from, to: x.to, share: x.share === undefined ? null : x.share / 100 });
					ctx.invalidate();
					return;
				}
				case "add-assignment": {
					const a = arrangementOf(payload?.rowId);
					if (!w().roles(a).length) throw new InvalidInput("Its kind has no roles: add one in Settings.");
					// As a role's own field does: from today, or from its start while the arrangement is new today.
					const today = localDate(now());
					drafts.set(k, { dialog: "assignment-new", arrangement: a.id, role: 1, who: "", from: localDate(a.created) === today ? "" : today, to: "", share: null });
					ctx.invalidate();
					return;
				}
				case "save-new-assignment":
					return inDialog(k, (d): d is AssignmentNewDraft => d.dialog === "assignment-new", ctx, (d) => {
						const a = w().arrangement(d.arrangement);
						const role = a && w().roles(a)[d.role - 1];
						if (!a || !role) throw new InvalidInput("That role is no longer here.");
						const thing = Number(d.who);
						if (!d.who || !w().thing(thing)) throw new InvalidInput(`Choose who or what is ${role.name}.`);
						const changed = w().addAssignment(a.id, role.id, thing, { from: d.from, to: d.to, ...(role.shares && { share: parseShare(d.share) }) });
						const x = changed!.after.assignments.at(-1)!;
						ctx.recorded({ row: String(a.id), field: role.name, to: `${thingName(thing)}: ${x.from || "start"} – ${x.to || "still"}${x.share !== undefined ? `, ${shareWords(x.share)}` : ""}` });
						ctx.toast(`Added ${thingName(thing)} as ${role.name}`, "success");
					});
				case "save-assignment":
					return inDialog(k, (d): d is AssignmentDraft => d.dialog === "assignment-edit", ctx, (d) => {
						const a = w().arrangement(d.arrangement);
						const s = a?.assignments.find((y) => y.id === d.assignment);
						const shares = !!s && !!w().roles(a!).find((r) => r.id === s.role)?.shares;
						const changed = w().changeAssignment(d.arrangement, d.assignment, { from: d.from, to: d.to, ...(shares && { share: parseShare(d.share) }) });
						const x = changed?.after.assignments.find((y) => y.id === d.assignment);
						if (x && changed!.before !== changed!.after) ctx.recorded({ row: String(d.arrangement), field: thingName(x.thing), to: `${x.from || "start"} – ${x.to || "still"}${x.share !== undefined && shares ? `, ${shareWords(x.share)}` : ""}` });
					});
				// ── an arrangement's terms ──
				case "add-term": {
					const a = arrangementOf(payload?.rowId);
					// For the person it starts with the first term such an arrangement usually has and this one lacks
					// (a lease without a deposit: Deposit). An assistant's starts as it always did: it says the Type, and
					// one that leaves it out means a commitment schedule.
					const lacking = instance === PERSON ? termsMissing(w().arrangementKindOf(a).means, w().termsOf(a.id).map((t) => t.type))[0] : undefined;
					const type = (lacking && termType(lacking.type)) || TERM_TYPES[0];
					drafts.set(k, { dialog: "term-new", arrangement: a.id, type: type.id, name: "", notes: "", at: "", from: "", segment: 0, raw: type.initial(w().termRoles(a), defaultCurrency(), a.starts || localDate(now()), hasTerm(a.id)), touched: false });
					ctx.invalidate();
					return;
				}
				case "edit-term":
				case "change-term":
					drafts.set(k, termDraftOf(k, termOfItem(payload?.rowId, payload?.item), name === "edit-term" ? "term-edit" : "term-change"));
					ctx.invalidate();
					return;
				// A number or ID the person hides: shown on their own screen until they hide it again or close the screen.
				case "show-term":
				case "hide-term": {
					const t = termOfItem(payload?.rowId, payload?.item);
					if (instance !== PERSON) throw new InvalidInput("Only the person can show a number they hide, on their own screen.");
					const shown = revealed.get(k) ?? new Set<number>();
					if (name === "show-term") shown.add(t.id);
					else shown.delete(t.id);
					revealed.set(k, shown);
					ctx.invalidate();
					return;
				}
				case "copy-term": {
					const t = termOfItem(payload?.rowId, payload?.item);
					if (instance !== PERSON || t.type !== IDENTIFIER.id) throw new InvalidInput("Only the person can copy a number or ID, on their own screen.");
					ctx.copy(String(t.timeline[w().currentSegment(t)].fields.value ?? ""));
					ctx.toast(`Copied ${t.name}`, "success");
					return;
				}
				case "save-term":
					if (drafts.get(k)?.dialog !== "term-new") return false;
					return save(k, instance, null, ctx, (d) => {
						if (d.dialog !== "term-new") throw new Error("unreachable");
						// An assistant adds one term per name in an arrangement: it finds a term by its name,
						// and the second "Credit line" one made for a card's due day was a detail of the first.
						// The person, who sees the terms there are, may name two alike.
						const named = (d.name?.trim() || termType(d.type)?.unnamed || termType(d.type)?.label || "").toLowerCase();
						const there = instance === PERSON ? [] : w().termsOf(d.arrangement);
						// A card's limit, statement day and due day are one credit line, however the second is named.
						const one = ONE_OF_ITS_TYPE.has(d.type) ? there.find((t) => t.type === d.type) : undefined;
						if (one) throw new Invalid(`It already has its ${termType(d.type)!.label.toLowerCase()}, named ${one.name}: all of a ${termType(d.type)!.label.toLowerCase()}'s details are fields of that one term. Set this one with its Edit (item "${one.name}"), passing only what changes.`);
						const same = there.find((t) => t.name.toLowerCase() === named);
						if (same) throw new Invalid(`It already has a term named ${same.name}. To add a detail to that one or correct it, use its Edit (item "${same.name}") with only what changes; a second one needs a Name of its own.`);
						const kind = termReminder(d.type);
						const remind = kind ? remindDays(d.remind ?? null) : null;
						const t = w().store.transaction(() => {
							const made = w().addTerm({ arrangement: d.arrangement, type: d.type, name: d.name, notes: d.notes, fields: termFieldsOf(d) });
							// Its own due dates, or its arrangement's deadline (the last day to cancel, to give notice).
							if (kind && remind !== null) setReminder(w(), kind === "occurrences" ? made.id : made.arrangement, kind, true, remind);
							return made;
						});
						if (remind !== null) void runner.run(ctx);
						return { id: t.id, title: t.name, record: termRecord(t.arrangement, undefined, w().termWords(t), t) };
					});
				case "save-term-edit":
					return inDialog(k, (d): d is TermDraft => d.dialog === "term-edit", ctx, (d) => {
						const before = w().term(d.term!);
						if (!before) throw new InvalidInput("That term is no longer here.");
						const fields = termFieldsOf(d);
						w().store.transaction(() => {
							w().changeTerm(before.id, { name: d.name.trim() || before.name, notes: d.notes });
							w().correctSegment(before.id, d.segment, { from: d.from.slice(0, 10), fields });
						});
						const after = w().term(before.id)!;
						// A hidden number reads the same when only its hidden digits change: what changed still goes into its history.
						if (w().termWords(before) !== w().termWords(after) || JSON.stringify(before.timeline) !== JSON.stringify(after.timeline)) ctx.recorded(termRecord(after.arrangement, w().termWords(before), w().termWords(after), before, after));
					});
				case "save-term-change":
					return inDialog(k, (d): d is TermDraft => d.dialog === "term-change", ctx, (d) => {
						const before = w().term(d.term!);
						if (!before) throw new InvalidInput("That term is no longer here.");
						const changed = w().changeTermFrom(before.id, d.from, termFieldsOf(d));
						if (changed && changed.before !== changed.after) ctx.recorded(termRecord(before.arrangement, w().termWords(changed.before), w().termWords(changed.after), changed.before, changed.after));
					});
				case "delete-term": {
					const t = termOfItem(payload?.rowId, payload?.item);
					const words = w().termWords(t);
					// A term that named it (a schedule repaying a deleted loan) no longer does: its reading changes with it.
					const others = w().termsOf(t.arrangement).filter((o) => o.id !== t.id).map((o) => ({ id: o.id, words: w().termWords(o) }));
					w().deleteTerm(t.id);
					ctx.recorded(termRecord(t.arrangement, words, "—", t));
					for (const o of others) {
						const now = w().term(o.id);
						if (now && w().termWords(now) !== o.words) ctx.recorded(termRecord(t.arrangement, o.words, w().termWords(now), now));
					}
					ctx.toast(`Deleted ${t.name}`);
					ctx.invalidate();
					return;
				}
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
					drafts.set(k, { dialog: "arrangement-kind", name: "", verb: "", color: HUES[(w().arrangementKinds().length * 3) % HUES.length], icon: "link", means: "", since: "", from: "", roles: World.NEW_ROLES.map((r) => ({ ...r, part: "", key: `new${++roleKeys}` })) });
					ctx.invalidate();
					return;
				case "edit-arrangement-kind": {
					const kind = arrangementKindOf(payload?.rowId);
					drafts.set(k, { dialog: "arrangement-kind", id: kind.id, name: kind.name, verb: kind.verb, color: kind.color, icon: kind.icon, means: kind.means ?? "", since: "", from: "", roles: kind.roles.map((r) => ({ key: `r${r.id}`, id: r.id, name: r.name, participation: r.participation, kinds: r.kinds, shares: r.shares, owns: r.owns, part: (kind.means && r.part) || "", ...(r.color && { color: r.color }) })) });
					ctx.invalidate();
					return;
				}
				case "save-arrangement-kind":
				case "save-arrangement-kind-losing": {
					const d = drafts.get(k);
					if (d?.dialog !== "arrangement-kind") return false;
					// Every role saves the color its dot shows, picked or not.
					const roles = d.roles.map(({ id, name, participation, kinds, shares, owns, part, ...r }) => ({ ...(id !== undefined && { id }), name, participation, kinds, shares, owns, ...(d.means && part && { part }), color: roleColor(d, { participation, ...r }) }));
					if (d.id === undefined)
						return save(k, instance, SETTINGS, ctx, () => {
							const kind = w().addArrangementKind({ name: d.name, verb: d.verb, color: d.color, icon: d.icon, ...(d.means && { means: d.means }), roles });
							return { id: kind.id, title: kind.name };
						});
					// Saving takes people out with the roles removed: only the Save that asks first does that.
					const losses = w().roleLosses(d.id, roles);
					if (losses.length && name !== "save-arrangement-kind-losing") throw new InvalidInput("Roles you removed have people or things in them: save again to take them out.");
					return inDialog(k, (x): x is ArrangementKindDraft => x === d, ctx, () => {
						const before = w().arrangementKind(d.id!)!;
						// A meaning that changes holds from a day or always did: only the person can say which.
						const changed = (before.means ?? "") !== d.means;
						const what = meaning(d.means)?.noun ?? `no longer ${meaning(before.means)?.noun ?? "that"}`;
						if (changed && !d.since) throw new InvalidInput(`Say since when ${d.name.trim() || "it"} is ${what}: always, or from a date.`);
						if (changed && d.since === "from" && !d.from) throw new InvalidInput(`Give the day from which ${d.name.trim() || "it"} is ${what}.`);
						const done = w().saveArrangementKind(d.id!, { name: d.name, verb: d.verb, color: d.color, icon: d.icon }, roles, { means: d.means || undefined, ...(changed && d.since === "from" && { from: d.from }) });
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
				case "open-event":
					ctx.navigate(EVENTS, { select: String(eventOf(payload?.item ?? payload?.rowId).id) });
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
				case "open-money-line": {
					// Where Money shows the line's entry; the provider is whoever serves `attributions` now.
					const [as, index] = typeof payload?.item === "string" ? payload.item.split(":") : [];
					const line = (as === "subject" || as === "context") && typeof payload?.rowId === "string" ? money.line(as, payload.rowId, Number(index)) : undefined;
					const s = ctx.services.state("attributions");
					if (!line || s.state !== "available") throw new InvalidInput("Money can't show that from here: open it in Money.");
					ctx.navigate(line.screen, { plugin: s.provider.id, select: line.select });
					return;
				}
				case "open-money-account": {
					// Where Money shows the linked account; the provider is whoever serves `accounts` now. A
					// list's line names its account; the card's button, shown for a single account, doesn't.
					const index = payload?.item === undefined ? 0 : typeof payload.item === "string" ? Number(payload.item) : NaN;
					const account = typeof payload?.rowId === "string" ? balances.account(payload.rowId, index) : undefined;
					const s = ctx.services.state(ACCOUNTS);
					if (!account || s.state !== "available") throw new InvalidInput("Money can't show that account from here: open it in Money.");
					ctx.navigate(account.screen, { plugin: s.provider.id, select: account.select });
					return;
				}
				case "open-linked":
					ctx.navigate(ARRANGEMENTS, { select: String(arrangementOf(payload?.item).id) });
					return;
				case "field": {
					const { form, field, value, rowId } = payload ?? {};
					if (typeof form === "string" && (form.endsWith("-draft") || form === "arrangement-kind-roles" || form === "term-type" || form === "term-head" || form === "term-fields" || form === "term-notes")) return draftField(k, field, value, ctx);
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
					if (form === "event") {
						const h = eventOf(rowId);
						if (field !== "title" && field !== "date" && field !== "involved" && field !== "notes") return false;
						return done(guard(() => w().changeEvent(h.id, field === "involved" ? { involved: subjectsOf(w(), value, INVOLVES) } : { [field]: String(value ?? "") })));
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
						if (field === "replaces" || field === "partOf") return done(guard(() => w().changeArrangement(a.id, { [field === "partOf" ? "parent" : field]: idOrNull(value) })));
						const slot = ROLE_SLOTS.indexOf(field);
						const shared = SHARE_SLOTS.indexOf(field);
						if (slot >= 0 || shared >= 0) {
							const role = w().roles(a)[slot >= 0 ? slot : shared];
							if (!role) throw new InvalidInput("That role is no longer here.");
							return done(guard(() => w().setRole(a.id, role.id, slot >= 0 ? involvedOf(value) : partiesOf(value))));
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

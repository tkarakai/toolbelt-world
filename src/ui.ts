// How World's screens look, all drawn from the declaration (declared.ts) so they can't drift from
// what agents are told: People & things (a thing's drawer lists its arrangements and what happened
// to it), Arrangements (each with its kind's roles and who is in them), Events, and Settings
// (the kinds of people and things, and of arrangement), each with its dialogs.
import { typed, type Context, type Facts, type Field, type Hue, type Node, type Row, type Section, type Segment, type Tag, type TagCatalog, type TagKey, type TextValue, type View } from "@toolbelt/sdk";
import { existsSync } from "node:fs";

import { ARCHIVED, ARRANGEMENT_MISSING, arrangementFacts, ARRANGEMENTS, EVENTS, kindFacts, NO_MEANING, NONE, roleFacts, ROLE_SLOTS, SHARE_SLOTS, SUBJECT_TYPES, termCountFact, THINGS, thingFacts, ui } from "./declared";
import { NO_MONEY, type As, type MoneyView } from "./money";
import { checkMeaning, meaning, meaningPart, nounStart, partWords, termsMissing } from "./meanings";
import { NO_BALANCES, type BalancesView, type LinkedAccount } from "./balances";
import type { Task } from "./services";
import { dateWords, fileName, ICONS, listWords, MAX_ROLES, ME_WORDS, monthWords, pluralName, shareWords, type Arrangement, type ArrangementKind, type Assignment, type Document, type Event, type EventState, type Kind, type Participation, roleColor, type RoleTemplate, type RoleInput, type SubjectType, type Term, type Thing, World } from "./model";
import { currencyChoices, daysBetween, decimalsOf, moneyWords, nearDateWords, nearStyle, numberWords, preferences, suggestedUnits } from "./format";
import { formId, IDENTIFIER, parseFields, rolesNeeded, shown as fieldShown, switchValue, TERM_FACT_CHOICES, TERM_REF_FIELDS, termRefFieldId, termRefs, termType, type RawFields, type TermField, type TermRef } from "./terms";
import { parseRecurrence } from "@toolbelt/sdk";
import { inGrace, renewalDates, type OccurrenceState } from "./facets";
import { DEPOSIT, depositOccurrences, isPayment, OCCURRENCE_TERMS, parseOccurrenceId, termReminder, SCHEDULE, SERVICE, shortMonth, type Occurrence } from "./occurrences";
import { nextDeadline, reminderWords, type Reminder, type ReminderFor } from "./reminders";
import { shiftDate } from "./terms";

/** A New dialog's draft, per instance, until Save or Cancel. */
export type ThingDraft = { dialog: "thing-new"; name: string; kind: string; notes: string; error?: string };
/** A thing in a role of a draft, with its share (null: none given). */
export type DraftParty = { thing: number; share: number | null };
/** New arrangement's draft: its kind's id (0: none chosen yet) or a new kind's name, whether it opened with one (`kindGiven`), and the things in each of its kind's roles, by position. */
export type ArrangementDraft = { dialog: "arrangement-new"; kind: number; kindGiven?: boolean; newKind: string; roles: DraftParty[][]; name: string; starts: string; renews: string; ends: string; remind: Days; replaces: string; parent: string; notes: string; error?: string };
/** A Remind me before field as typed: a number of days, text an agent sent, or null for no reminder. */
export type Days = number | string | null;
export type EventDraft = { dialog: "event-new"; error?: string } & EventState;
/** `value` as the number field sends it (an agent's may be text). */
export type MeasurementDraft = { dialog: "measurement-new"; thing: number; quantity: string; value: number | string | null; unit: string; date: string; notes: string; error?: string };
/** Add document's draft, or Edit document's (with the document's id). */
/** `reminded`: the days of the reminder a document being edited has on, so only a change to it is saved. */
export type DocumentDraft = { dialog: "document-new" | "document-edit"; thing: number; doc?: number; path: string; title: string; expires: string; remind: Days; reminded?: number | null; notes: string; error?: string };
/** Make a task's draft, until Save makes it in OnTrack. */
export type TaskDraft = { dialog: "task-new"; title: string; due: string; about: number[]; notes: string; error?: string };
/** Change kind: an arrangement moving to a kind where some of its people and things have no role. */
/** Change kind's draft: the kind an arrangement is changing to, or the name of a new one (`kind` 0), made on confirm. */
export type KindChangeDraft = { dialog: "kind-change"; arrangement: number; kind: number; newKind: string; error?: string };
/** Edit dates' draft: when a thing was in a role, and its share where the role carries shares (a percentage as the number field sends it; null: not known). */
/** Add to role: `role` is the role's place in the kind (1 the first), `who` the thing's id as its choice sends it. */
export type AssignmentNewDraft = { dialog: "assignment-new"; arrangement: number; role: number; who: string; from: string; to: string; share: number | string | null; error?: string };
export type AssignmentDraft = { dialog: "assignment-edit"; arrangement: number; assignment: number; from: string; to: string; share: number | string | null; error?: string };
/**
 * A term's dialogs' draft: Add term (`term-new`), Edit (`term-edit`: corrects the segment `segment`,
 * the one in effect on `at`) and Change from a date (`term-change`: new fields from `from`). `raw`
 * holds its type's fields as the form sends them; `touched` once the person changed one;
 * `filled`: the amount World put in a new schedule's Amount from the loan it repays (minor units),
 * while the person hasn't typed another.
 */
export type TermDraft = { dialog: "term-new" | "term-edit" | "term-change"; arrangement: number; term?: number; type: string; name: string; notes: string; at: string; from: string; segment: number; raw: RawFields; touched: boolean; filled?: number; remind?: Days; error?: string };
/** The kind dialog's draft: a new kind, or the kind `id` being edited, until Save. */
export type KindDraft = { dialog: "kind"; id?: number; name: string; plural: string; color: Hue; icon: string; error?: string };
/** A role in the kind of arrangement dialog: `key` keeps it through renames and moves; `id` is the kind's role it edits (none: new). */
export type RoleDraft = { key: string; id?: number; name: string; participation: Participation; kinds: number[]; color?: Hue; shares: boolean; owns: boolean; /** The part it plays in the kind's meaning, or "". */ part: string };
/** The kind of arrangement dialog's draft: a new kind, or the kind `id` being edited, with its roles, until Save. */
export type ArrangementKindDraft = {
	dialog: "arrangement-kind";
	id?: number;
	name: string;
	verb: string;
	color: Hue;
	icon: string;
	/** What it is understood as: a meaning's key, or "". */
	means: string;
	/** For a kind that exists, once `means` differs from it: whether it always was so, or from `from`. Unanswered until the person says. */
	since: "" | "always" | "from";
	from: string;
	roles: RoleDraft[];
	error?: string;
};
/** Deleting a kind (or kind of arrangement) something is of: where those go. */
export type MoveDraft = { dialog: "kind-delete" | "arrangement-kind-delete"; id: number; to: string; error?: string };
/** Remind me's draft: the reminder's target and kind, on or off, and its days before as typed. */
export type ReminderDraft = { dialog: "reminder"; target: number; for: ReminderFor; title: string; active: boolean; days: number | string | null; error?: string };
export type Draft = ThingDraft | ArrangementDraft | EventDraft | MeasurementDraft | DocumentDraft | TaskDraft | KindChangeDraft | AssignmentDraft | AssignmentNewDraft | TermDraft | KindDraft | ArrangementKindDraft | MoveDraft | ReminderDraft;

/**
 * What the drawers show of occurrences and reminders: each term's recent and next occurrences with
 * their state, the reminders kept, whether OnTrack's tasks can be used (and take link policies),
 * what the last reminder run couldn't do, and, on the person's own screen only, the terms whose
 * hidden number they chose to show there (`revealed`: without it, a screen offers no Show or Copy).
 */
export type CoordinationView = {
	occurrences: Map<number, { o: Occurrence; state: OccurrenceState }[]>;
	reminders: Reminder[];
	tasks: { available: boolean; reason?: string; policies: boolean };
	problem?: string;
	revealed?: ReadonlySet<number>;
};
export const NO_COORDINATION: CoordinationView = { occurrences: new Map(), reminders: [], tasks: { available: false, policies: false } };

/** An occurrence's state in a few words: "Settled · Paid on Dec 5, 2026", "Due in 5 days", "Overdue since Dec 1, 2026 · $500 of $2,000 paid". */
export function occurrenceWords(o: Occurrence, s: OccurrenceState): string {
	const state = s.status.state;
	if (state === "succeeded") return `${o.type === SERVICE ? "Done" : "Settled"}${s.facets.summary ? ` · ${s.facets.summary}` : ""}`;
	if (state === "canceled") return `Canceled${s.status.reason ? ` · ${s.status.reason}` : ""}`;
	if (state === "failed") return `Failed${s.status.reason ? ` · ${s.status.reason}` : ""}`;
	return s.facets.summary ?? "Open";
}
const occurrenceIcon = (s: OccurrenceState, today: string, date: string) =>
	s.status.state === "succeeded" ? "circle-check" : s.status.state === "canceled" ? "circle-slash" : s.status.state === "failed" ? "circle-x" : date < today ? (s.checking ? "circle-dashed" : s.unconfirmed ? "circle-help" : "circle-alert") : "circle-dashed";

/** A date as a typed value, without its year when it's near today: "Dec 28" ("Mon, Dec 28" with `weekday`), else "Mar 3, 2028". */
const nearDate = (date: string, today: string, weekday = false) => typed.date(date, nearStyle(date, today, weekday));

/** A term's icon: its type's, wherever a term shows. */
export const termIcon = (type: string) => termType(type)?.icon ?? "receipt";

/** What a payment past its due date but still on time says: "Due, late after Dec 16". */
const GRACE = "Due, late after";

/** An occurrence's status as a pill, readable at a glance: Settled, Done, Overdue, Due today, Due in 5 days, Upcoming; "Due, late after Dec 16" within its days of grace. */
export function occurrencePill(o: Occurrence, s: OccurrenceState, today: string): Tag {
	const state = s.status.state;
	if (state === "succeeded") return { text: o.type === SERVICE ? "Done" : "Settled", color: "success", icon: "check" };
	if (state === "canceled") return { text: "Canceled", color: "muted" };
	if (state === "failed") return { text: "Failed", color: "danger" };
	const n = daysBetween(today, o.date);
	// Still asking Money (it's starting, or its answer is on its way): not overdue until it says so.
	if (n < 0 && s.checking) return { text: "Checking", color: "muted", tooltip: "Asking Money whether it was paid" };
	// Past its due date and within its days of grace: still on time, whatever Money knows.
	if (inGrace(o, today)) return { text: `${GRACE} ${nearDateWords(o.lateAfter!, today)}`, color: "warning" };
	// Without Money nothing says whether a past one was paid: it's unconfirmed, not overdue.
	if (n < 0 && s.unconfirmed) return { text: "Not confirmed", color: "muted", tooltip: `${s.unconfirmed}, so World can't tell whether it was paid` };
	// Money's books don't have it (it was due before they start, or it was deleted there): nothing says it's unpaid.
	if (n < 0 && s.absent) return { text: "Not in Money", color: "muted", tooltip: "Money's books don't have this payment, so World can't tell whether it was paid" };
	if (n < 0) return { text: "Overdue", color: "danger" };
	if (n === 0) return { text: "Due today", color: "warning" };
	if (n === 1) return { text: "Due tomorrow", color: "warning" };
	if (n <= 7) return { text: `Due in ${n} days`, color: "warning" };
	if (n <= 30) return { text: `Due in ${n} days`, color: "info" };
	return { text: "Upcoming", color: "muted" };
}

/** What an occurrence's line says under its name: when it was due, and what Money or the events said ("Paid on Dec 5, 2026", "$500 of $2,000 paid"). */
function occurrenceLine(o: Occurrence, s: OccurrenceState, today: string): TextValue {
	const state = s.status.state;
	// When it's due with its weekday ("Due Mon, Jan 4"), the year only when it isn't near.
	const due = nearDate(o.date, today, true);
	// Settled or done: when (Money's or the event's words); otherwise when it's due, and how much is paid.
	if (state === "succeeded") return s.facets.summary ?? s.status.reason ?? typed.text`Was due ${due}`;
	const why = state === "open" ? (s.facets.progress && s.facets.progress.value > 0 ? s.facets.progress.text : undefined) : s.status.reason;
	return why ? typed.text`Due ${due} · ${why}` : typed.text`Due ${due}`;
}

/** What a payment's occurrence asks for: its amount, or about how much (a variable schedule's estimate), in its currency. */
function occurrenceAmount(o: Occurrence): TextValue | undefined {
	if (!isPayment(o) || !o.currency) return undefined;
	if (o.amount !== undefined) return typed.money(o.amount, o.currency);
	return o.estimate !== undefined ? typed.text`≈ ${typed.money(o.estimate, o.currency)}` : undefined;
}

/** An occurrence's name on screen: its period as a typed month ("Rent, Jan 2027"), which agents read with its date; any other name as it is. */
function occurrenceName(o: Occurrence | undefined, label: string): TextValue {
	const month = o && `, ${shortMonth(o.date)}`;
	return o && month && label.endsWith(month) ? typed.text`${label.slice(0, -month.length)}, ${typed.date(o.date, "month")}` : label;
}

/** One reminder's line: off, or how long before, then the next deadline and its task ("next: Rent, Feb 2027 → OnTrack #142"). */
function reminderLine(w: World, r: Reminder | undefined, service: boolean, pill: boolean): TextValue {
	// With a pill saying On or Off, an off one's line says what Remind me would do.
	if (!r || !r.active) return pill ? "No reminder" : "Off";
	const next = nextDeadline(w, r);
	const when = reminderWords(r, service);
	if (!next) return when;
	const { deadline, task } = next;
	const today = w.today();
	const made = shiftDate(deadline.due, -r.days, "days");
	const name = occurrenceName(deadline.occurrence, deadline.label);
	if (task?.number || task?.pending) return typed.text`${when} · next: ${name}${task.number ? ` → OnTrack #${task.number}` : " → asking OnTrack…"}`;
	// The day World makes its task, with its weekday ("task on Mon, Dec 28").
	return typed.text`${when} · next: ${name}, task on ${nearDate(made < today ? today : made, today, true)}`;
}

/** Whether a reminder is on, as a pill after its name. */
const reminderPill = (on: boolean): Tag => (on ? { text: "On", color: "success", icon: "bell-ring" } : { text: "Off", color: "muted" });

/** What the Reminders card says about OnTrack: nothing when its tasks take link policies. */
function reminderNotes(c: CoordinationView): Node[] {
	const notes: Node[] = [];
	if (!c.tasks.available) notes.push({ type: "text", text: c.tasks.reason ?? "Reminders become tasks in OnTrack: with OnTrack's tasks allowed, World makes each one when it's due.", tone: "muted" });
	else if (!c.tasks.policies) notes.push({ type: "text", text: "This OnTrack makes reminder tasks without a link to what they're about: settle them yourself. OnTrack with tasks 1.3 settles, cancels and moves them as World says.", tone: "muted" });
	if (c.problem) notes.push({ type: "text", text: c.problem, tone: "danger" });
	return notes;
}

type ReminderItem = { id: string; title: string; date?: string; subtitle: TextValue; on: boolean; /** What it reminds about, shown while a pill says On or Off: a term's type, a deadline. */ icon?: string };

/** A reminder as a list item: its name, On or Off as a pill (with `ui.cell-suffix`), what it does, and its date on the right. */
function reminderItem({ id, title, date, subtitle, on, icon }: ReminderItem, pill: boolean, list: string, today: string) {
	return {
		id,
		title: pill || !date ? title : `${title} (${dateWords(date)})`,
		subtitle,
		// With the pill saying On or Off, the icon says what it reminds about; without pills it is the only sign of on and off.
		icon: pill && icon ? icon : on ? "bell-ring" : "bell-off",
		...(pill && { suffix: reminderPill(on), ...(date && { meta: nearDate(date, today) }) }),
		actions: ui.itemActions(list),
	};
}

/** An arrangement's reminders: one per schedule, deposit (with money due) or interval term, its last day to cancel, its last day to give notice and its end. */
function remindersCard(w: World, a: Arrangement, c: CoordinationView, ctx?: Context): Node[] {
	const pill = !!ctx?.capabilities.has("ui.cell-suffix");
	const mine = (target: number, kind: ReminderFor) => c.reminders.find((r) => r.target === target && r.for === kind);
	const items: ReminderItem[] = [
		...w
			.termsOf(a.id)
			.filter((t) => (OCCURRENCE_TERMS as readonly string[]).includes(t.type) && (t.type !== DEPOSIT || depositOccurrences(w, t, a).length > 0))
			.map((t) => ({ id: `term:${t.id}`, title: t.name, subtitle: reminderLine(w, mine(t.id, "occurrences"), t.type === SERVICE, pill), on: !!mine(t.id, "occurrences")?.active, icon: termIcon(t.type) })),
		...(() => {
			const { cancelBy } = renewalDates(w, a);
			return cancelBy ? [{ id: "cancel-by", title: pill ? "Cancel by" : "Last day to cancel", date: cancelBy, subtitle: reminderLine(w, mine(a.id, "cancel-by"), false, pill), on: !!mine(a.id, "cancel-by")?.active, icon: termIcon("renewal") }] : [];
		})(),
		...(() => {
			const notice = w.noticeBy(a);
			return notice && notice.date >= w.today() ? [{ id: "notice-by", title: pill ? "Give notice by" : "Last day to give notice", date: notice.date, subtitle: reminderLine(w, mine(a.id, "notice-by"), false, pill), on: !!mine(a.id, "notice-by")?.active, icon: termIcon("notice-period") }] : [];
		})(),
		...(a.ends && a.ends >= w.today() ? [{ id: "ends", title: "Ends", date: a.ends, subtitle: reminderLine(w, mine(a.id, "ends"), false, pill), on: !!mine(a.id, "ends")?.active, icon: "calendar-x" }] : []),
	];
	if (!items.length) return [];
	const on = items.filter((i) => i.on).length;
	return [
		{
			type: "card",
			id: "reminders",
			title: "Reminders",
			description: on ? `${on} of ${items.length} on` : "All off",
			children: [...reminderNotes(c), { type: "list", id: "reminders", of: "reminders", items: items.map((i) => reminderItem(i, pill, "reminders", w.today())) }],
		},
	];
}

/** A thing's expiry reminders: one per document with an expiry date. */
function expiryRemindersCard(w: World, t: Thing, c: CoordinationView, ctx?: Context): Node[] {
	const pill = !!ctx?.capabilities.has("ui.cell-suffix");
	const docs = w.documentsOf(t.id).filter((d) => d.expires && d.expires >= w.today());
	if (!docs.length) return [];
	const items = docs.map((d): ReminderItem => {
		const r = c.reminders.find((x) => x.target === d.id && x.for === "expires");
		return { id: `expires:${d.id}`, title: `${d.title} expires`, date: d.expires, subtitle: reminderLine(w, r, false, pill), on: !!r?.active };
	});
	const on = items.filter((i) => i.on).length;
	return [
		{
			type: "card",
			id: "expiry-reminders",
			title: "Reminders",
			description: on ? `${on} of ${items.length} on` : "All off",
			children: [...reminderNotes(c), { type: "list", id: "expiry-reminders", of: "expiry-reminders", items: items.map((i) => reminderItem(i, pill, "expiry-reminders", w.today())) }],
		},
	];
}

/** Remind me: on or off, and how many days before. */
export function reminderDialog(d: ReminderDraft) {
	return ui.dialog("reminder", {
		values: { title: d.title },
		facts: { ...(d.active && { active: true }) },
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("reminder-draft", {
				facts: { ...(d.active && { active: true }) },
				values: { active: d.active, days: typeof d.days === "number" ? d.days : null },
				fields: { days: { placeholder: "5", decimals: 0, min: 0, max: 366, unit: "days", description: d.for === "occurrences" ? "0 makes the task on the day it's due." : "0 makes the task on the day itself." } },
			}),
		],
	});
}

/** What a screen knows of OnTrack's tasks: whether they can be used, why not, and the last answer. */
export type TasksView = { available: boolean; reason?: string; answer?: { tasks: Task[] } | { error: string } };
export const NO_TASKS: TasksView = { available: false };
export const thingDraft = (kind: string): ThingDraft => ({ dialog: "thing-new", name: "", kind, notes: "" });
/** New arrangement starts empty: no kind, nobody in it. */
export const arrangementDraft = (): ArrangementDraft => ({ dialog: "arrangement-new", kind: 0, newKind: "", roles: [], name: "", starts: "", renews: "", ends: "", remind: null, replaces: "", parent: "", notes: "" });
/**
 * New from a kind group's + (`ui.group-add`): the table groups by kind, so its group's key (the
 * first of `groups`) is the kind's id. A kind that's gone starts as New does.
 */
export const thingDraftIn = (w: World, groups: readonly unknown[], fallback: string): ThingDraft => thingDraft(w.kind(Number(groups[0]))?.name ?? fallback);
export const arrangementDraftIn = (w: World, groups: readonly unknown[]): ArrangementDraft => {
	const kind = w.arrangementKind(Number(groups[0]))?.id ?? 0;
	return { ...arrangementDraft(), kind, kindGiven: kind !== 0 };
};

export const eventDraft = (today: string, involved: number[] = []): EventDraft => ({ dialog: "event-new", title: "", date: today, involved, notes: "" });

export const measurementDraft = (thing: number, today: string, last?: { quantity: string; unit: string }): MeasurementDraft => ({ dialog: "measurement-new", thing, quantity: last?.quantity ?? "", value: null, unit: last?.unit ?? "", date: today, notes: "" });
export const documentDraft = (thing: number, d?: Document, shown = "", reminded: number | null = null): DocumentDraft =>
	d ? { dialog: "document-edit", thing, doc: d.id, path: shown, title: d.title, expires: d.expires, remind: reminded, reminded, notes: d.notes } : { dialog: "document-new", thing, path: "", title: "", expires: "", remind: null, notes: "" };

/** How a Remind me before field is drawn: whole days, none when empty. */
const remindField = (before: string) => ({ placeholder: "No reminder", decimals: 0, min: 0, max: 366, unit: "days", description: `Makes a task in OnTrack that many days before ${before}.` });
/** The days as the field holds them: a number in its range; anything else (text an agent sent, a number out of range) is refused on Save. */
const daysOf = (v: Days) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 366 ? v : null);

export const taskDraft = (about: number[], title = "", due = ""): TaskDraft => ({ dialog: "task-new", title, due, about, notes: "" });

/** How many measurements a thing's drawer lists, and how many quantities its figures show. */
export const MEASUREMENTS_SHOWN = 20;
export const STATS_SHOWN = 4;

/** How many events a thing's drawer lists; the rest are on Events. */
export const HAPPENED_SHOWN = 10;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (search: string) => search.toLowerCase().split(/\s+/).filter(Boolean);
const history = (ctx: Context, row: number, created: number): Node[] =>
	ctx.capabilities.has("ui.history") ? [{ type: "card", title: "History", children: [{ type: "history", row: String(row), created }] }] : [];
const errorText = (error?: string): Node[] => (error ? [{ type: "text", text: error, tone: "danger" }] : []);

/** The Icon field's one key: the icons by name, drawn with their icons where the host can (the pill too). */
const iconKeys = (ctx: Context): TagKey[] => [{ key: "icon", label: "Icon", values: ICONS.map((i) => i.label), ...(ctx.capabilities.has("ui.rich-tag-picker") && { catalog: "icons" }) }];
const iconValue = (icon: string) => [{ key: "icon", value: ICONS.find((i) => i.icon === icon)?.label ?? icon }];
/** What every icon field draws: a dropdown showing the icon picked beside its name (`ui.tag-select`; a pill on older hosts), which opens the icons by group. It always holds one. */
const iconField = (ctx: Context) => ({ keys: iconKeys(ctx), required: true, appearance: "select" });
/** The icons' rows in the Icon picker, by name: each icon with its name. */
const iconCatalog = (ctx: Context) => (ctx.capabilities.has("ui.rich-tag-picker") ? { tagCatalogs: { icons: { details: Object.fromEntries(ICONS.map((i) => [i.label, { title: i.label, icon: i.icon, search: i.icon }])) } } } : {});
/** A tags field's value for things. */
const tagsOf = (things: number[]) => things.map((id) => ({ key: String(id) }));

// ── Colors: a thing and an arrangement show their kind's, a role its own ──

/** The color of a thing or an arrangement by id: its kind's. None for an event, or one that's gone. */
function subjectColor(w: World, id: number): Hue | undefined {
	const t = w.thing(id);
	if (t) return w.kindOf(t).color;
	const a = w.arrangement(id);
	return a && w.arrangementKindOf(a).color;
}
/** A list item's color: its dot on the drawer's rail (`ui.list-rail-dot`), else a dot before its title. A dialog has no rail. */
const itemColor = (color: Hue | undefined, ctx?: Context): { railDot?: Segment; dot?: Hue } => (!color ? {} : ctx?.capabilities.has("ui.list-rail-dot") ? { railDot: { color } } : { dot: color });
/** A kind as a pill in its color. */
const kindTag = (k: { name: string; color: Hue }): Tag => ({ text: k.name, color: k.color });
/** A role as a pill in its color, with a share where one is held ("Owner 60%"). */
const roleTag = (kind: { color: Hue }, role: Pick<RoleTemplate, "name" | "participation" | "color">, share = ""): Tag => ({ text: `${role.name}${share}`, color: roleColor(kind, role) });
/** A list item's second line: pills, then text. Items take pills with `ui.list-open`; without, it's all text. */
const taggedLine = (tags: Tag[], text: string, ctx: Context): { tags?: Tag[]; subtitle?: string } =>
	ctx.capabilities.has("ui.list-open") ? { tags, ...(text && { subtitle: text }) } : { subtitle: [...tags.map((t) => t.text), text].filter(Boolean).join(" · ") };
/** The fields that hold who is in each role. */
const PARTY_FIELDS = [...ROLE_SLOTS, ...SHARE_SLOTS];
/** A form with the pills of some of its tags fields in their keys' colors. */
function withKeyColors<F extends { fields: Field[] }>(ids: readonly string[], color: (key: string) => Hue | undefined, form: F): F {
	return {
		...form,
		fields: form.fields.map((f) =>
			f.type === "tags" && ids.includes(f.id)
				? {
						...f,
						keys: f.keys.map((k) => {
							const own = color(k.key);
							return own ? { ...k, color: own } : k;
						}),
					}
				: f,
		),
	};
}
/**
 * The headers of a table grouped by kind, each a pill in its kind's color (`ui.section-pill`): only
 * declared sections take a pill, so the groups the rows are in are declared, in the rows' order.
 */
function kindSections(rows: Row[], kinds: { id: number; color: Hue }[], ctx: Context): { sections?: Section[] } {
	if (!ctx.capabilities.has("ui.section-pill")) return {};
	const colors = new Map(kinds.map((k) => [String(k.id), k.color]));
	const sections = new Map<string, Section>();
	for (const row of rows) {
		const g = Array.isArray(row.group) ? row.group[0] : undefined;
		if (!g || typeof g === "string" || !g.id || sections.has(g.id)) continue;
		const color = colors.get(g.id);
		sections.set(g.id, { id: g.id, label: g.label, ...(g.icon && { icon: g.icon }), ...(g.add === false && { add: false }), ...(color && { pill: { color } }) });
	}
	return { sections: [...sections.values()] };
}

/** Labels of things, arrangements and events by type (`World.subjectLabels`). */
type SubjectLabels = Record<SubjectType, Map<number, string>>;
/** The tags a field over subject types holds for these ids: each under its type, by its label. */
export function subjectTags(ids: number[], labels: SubjectLabels) {
	return ids.flatMap((id) => {
		const type = (Object.keys(labels) as SubjectType[]).find((t) => labels[t].has(id));
		return type ? [{ key: type, value: labels[type].get(id)! }] : [];
	});
}
/**
 * The keys of a field over subject types (Involved: things and arrangements; About: events
 * too): a key per type holding several, by label, drawn from the page's catalogs with
 * `ui.rich-tag-picker`. Those it holds (`held`) are pills in their kinds' colors; the others aren't
 * colored here, as every event's drawer carries these keys and a screen has a limit of values.
 */
export function subjectKeys(w: World, types: SubjectType[], labels: SubjectLabels, held: number[], ctx: Context): TagKey[] {
	const rich = ctx.capabilities.has("ui.rich-tag-picker");
	const colors = (type: SubjectType): Record<string, Hue> =>
		Object.fromEntries(
			held.flatMap((id) => {
				const label = labels[type].get(id);
				const color = subjectColor(w, id);
				return label !== undefined && color ? [[label, color]] : [];
			}),
		);
	return types.map((type) => ({ key: type, label: SUBJECT_TYPES[type], values: [...labels[type].values()], multiple: true, ...(type !== "event" && { colors: colors(type) }), ...(rich && { catalog: `${type}s` }) }));
}
/** The page's catalogs of things, arrangements and events, for the rich picker. */
function subjectCatalogs(w: World, labels: SubjectLabels, ctx: Context): Record<string, TagCatalog> {
	if (!ctx.capabilities.has("ui.rich-tag-picker")) return {};
	const things = Object.fromEntries(
		w.things().flatMap((t) => (!labels.thing.has(t.id) ? [] : [[labels.thing.get(t.id)!, { title: labels.thing.get(t.id)!, icon: w.kindOf(t).icon, tags: [kindTag(w.kindOf(t))], ...(t.archived && { meta: "Archived" }), ...(t.notes && { search: t.notes.slice(0, 200) }) }]])),
	);
	const arrangements = Object.fromEntries(
		w.arrangements().flatMap((a) => (labels.arrangement.has(a.id) ? [[labels.arrangement.get(a.id)!, { title: labels.arrangement.get(a.id)!, icon: w.arrangementKindOf(a).icon, tags: [kindTag(w.arrangementKindOf(a))], ...(w.ended(a) && { meta: "Ended" }) }]] : [])),
	);
	const events = Object.fromEntries(w.events().flatMap((h) => (labels.event.has(h.id) ? [[labels.event.get(h.id)!, { title: h.title, icon: "history", meta: dateWords(h.date) }]] : [])));
	return { things: { details: things }, arrangements: { details: arrangements }, events: { details: events } };
}
/** A page's tag catalogs: the icons' and the subjects'. */
function catalogs(w: World, ctx: Context, labels?: SubjectLabels): { tagCatalogs?: Record<string, TagCatalog> } {
	const icons: Record<string, TagCatalog> = iconCatalog(ctx).tagCatalogs ?? {};
	const subjects: Record<string, TagCatalog> = labels ? subjectCatalogs(w, labels, ctx) : {};
	const all = { ...icons, ...subjects };
	return Object.keys(all).length ? { tagCatalogs: all } : {};
}

// ── People & things ─────────────────────────────────────────────────────

/** Whether a thing matches the search: every word in its name, kind or notes; Me also by "me". */
export function matches(t: Thing, kindName: string, search: string, self = false): boolean {
	const text = `${t.name}\n${kindName}\n${t.notes}${self ? `\n${ME_WORDS.join("\n")}` : ""}`.toLowerCase();
	return words(search).every((w) => text.includes(w));
}

/** The things in an arrangement, whenever: the rest are what the Missing filter shows. */
const arranged = (w: World) => new Set(w.arrangements().flatMap((a) => a.assignments.map((s) => s.thing)));
/** The things a view shows: its search and filters applied. Without the Archive filter, archived ones are left out; Missing keeps those in no arrangement. */
export function visible(w: World, things: Thing[], view: Pick<View, "search" | "filters">): Thing[] {
	const kinds = view.filters.kind ?? [];
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const inOne = (view.filters.missing ?? []).includes("arrangement") ? arranged(w) : undefined;
	const self = w.selfId();
	return things.filter((t) => t.archived === archived && (!kinds.length || kinds.includes(String(t.kind))) && !inOne?.has(t.id) && matches(t, w.kindOf(t).name, view.search, t.id === self));
}
/**
 * What an arrangement doesn't say yet (the Missing filter's options): no terms, a term that what
 * its kind is understood as usually has (a lease's deposit: `meanings.ts`), no date at all, or a
 * role of its kind nobody is in now. One that has ended misses nothing: the past needn't be filled in.
 * `types`: the types of term each arrangement has.
 */
export function arrangementMissing(w: World, a: Arrangement, types: Map<number, Set<string>>): string[] {
	if (w.ended(a)) return [];
	const has = types.get(a.id);
	return [has ? "" : "terms", termsMissing(w.arrangementKindOf(a).means, has ?? []).length ? "usual" : "", a.starts || a.renews || a.ends ? "" : "dates", w.roles(a).some((r) => !w.inRole(a, r.id).length) ? "role" : ""].filter(Boolean);
}
/** The types of term each arrangement has. */
export function termTypesByArrangement(w: World): Map<number, Set<string>> {
	const out = new Map<number, Set<string>>();
	for (const t of w.terms()) out.set(t.arrangement, (out.get(t.arrangement) ?? new Set()).add(t.type));
	return out;
}

/** When a thing was in a role, in words: "Since Mar 3, 2021", "Until …", "Mar 3, 2021 – Feb 1, 2025", or "". */
export function assignmentDates(s: Pick<Assignment, "from" | "to">): string {
	if (s.from && s.to) return `${dateWords(s.from)} – ${dateWords(s.to)}`;
	if (s.from) return `Since ${dateWords(s.from)}`;
	if (s.to) return `Until ${dateWords(s.to)}`;
	return "";
}
/** The same as typed values, for a list's meta: dates ToolBelt writes by the person's region, without the year when near today. */
const assignmentSpan = (s: Pick<Assignment, "from" | "to">, today: string): TextValue =>
	s.from && s.to ? typed.text`${nearDate(s.from, today)} – ${nearDate(s.to, today)}` : s.from ? typed.text`Since ${nearDate(s.from, today)}` : typed.text`Until ${nearDate(s.to, today)}`;
/** The same mid-sentence: "since Mar 3, 2021". */
const assignmentDatesInline = (s: Pick<Assignment, "from" | "to">) => assignmentDates(s).replace(/^(Since|Until) /, (m) => m.toLowerCase());

/** A thing's arrangements, as its drawer lists them: how each reads, its roles in it and its next date. */
function arrangementsCard(w: World, t: Thing, labels: Map<number, string>, ctx: Context): Node[] {
	const mine = w.arrangementsOf(t.id).sort((x, y) => Number(w.ended(x)) - Number(w.ended(y)) || w.title(x, labels).localeCompare(w.title(y, labels)));
	if (!mine.length) return [];
	const today = w.today();
	return [
		{
			type: "card",
			title: "Arrangements",
			children: [
				{
					type: "list",
					id: "arrangements",
					items: mine.map((a) => {
						const kind = w.arrangementKindOf(a);
						const next = w.ended(a) ? typed.text`Ended ${nearDate(a.ends, today)}` : a.renews ? typed.text`Renews ${nearDate(a.renews, today)}` : a.ends ? typed.text`Ends ${nearDate(a.ends, today)}` : undefined;
						// Each role a pill in its color; one it left says when, by name when there are several.
						const held = w.rolesOf(a, t.id);
						const tags = new Map(held.map((r) => [r.role.id, roleTag(kind, r.role, r.role.shares && r.assignment.share !== undefined ? ` ${shareWords(r.assignment.share)}` : "")]));
						const left = held.filter((r) => !r.current).map((r) => (held.length > 1 ? `${r.role.name} ${assignmentDatesInline(r.assignment) || "before"}` : assignmentDates(r.assignment) || "Before"));
						return { id: String(a.id), title: w.title(a, labels), ...taggedLine([...tags.values()], left.join(" · "), ctx), icon: kind.icon, ...itemColor(kind.color, ctx), ...(next && { meta: next }) };
					}),
					...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-arrangement") }),
				},
			],
		},
	];
}

/** What happened to a thing or an arrangement, newest first, with Log an event. */
function happenedCard(w: World, id: number, subjects: SubjectLabels, ctx: Context): Node {
	const all = w.eventsOf(id);
	const shown = all.slice(0, HAPPENED_SHOWN);
	const today = w.today();
	const items = shown.map((h) => {
		const others = w.involvedLabels({ involved: h.involved.filter((x) => x !== id) }, subjects.thing, subjects.arrangement);
		return { id: String(h.id), title: h.title, icon: "history", meta: nearDate(h.date, today), ...(others.length && { subtitle: others.join(", ") }) };
	});
	return {
		type: "card",
		title: "What happened",
		actions: [ui.action("log-event")],
		children: !all.length
			? [{ type: "text", text: "Nothing yet: an oil change, a checkup or a purchase goes here.", tone: "muted" }]
			: [
					{ type: "list", id: "happened", items, ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-event") }) },
					...(all.length > shown.length ? [{ type: "text" as const, text: `${plural(all.length - shown.length, "earlier one")} on Events.`, tone: "muted" as const }] : []),
				],
	};
}

/** A thing's documents: links to files where they are, each with whether it's there and its expiry. */
function documentsCard(w: World, t: Thing, ctx: Context): Node {
	const docs = w.documentsOf(t.id);
	const suffix = ctx.capabilities.has("ui.cell-suffix");
	const today = w.today();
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
							// Its state at a glance: a missing file, expired, or expiring within a month, as a pill after the title.
							const soon = !!d.expires && !w.expired(d) && d.expires <= shiftDate(today, 30, "days");
							const pill: Tag | undefined = !there ? { text: "File missing", color: "danger" } : w.expired(d) ? { text: "Expired", color: "danger" } : soon ? { text: "Expires soon", color: "warning" } : undefined;
							// Below the title, when it expires and the file's name: the title keeps the width.
							const name = fileName(w.shownPath(d));
							const subtitle = w.expired(d) ? typed.text`Expired ${nearDate(d.expires, today)} · ${name}` : d.expires ? typed.text`Expires ${nearDate(d.expires, today)} · ${name}` : name;
							return { id: String(d.id), title: d.title, subtitle, icon: there ? `file:${file}` : "file-x", ...(pill && (suffix ? { suffix: pill } : !there && { meta: "File missing" })), actions: ui.itemActions("documents") };
						}),
					},
				],
	};
}

/** A thing's measurements: the latest of each quantity as figures, then every reading, newest first. */
function measurementsCard(w: World, t: Thing): Node {
	const all = w.measurementsOf(t.id);
	const shown = all.slice(0, MEASUREMENTS_SHOWN);
	const today = w.today();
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
						// What was read and when on the left, the reading itself on the right, where figures line up.
							items: shown.map((m) => ({ id: String(m.id), title: m.quantity, subtitle: m.notes ? typed.text`${nearDate(m.date, today)} · ${m.notes}` : nearDate(m.date, today), meta: reading(m), icon: "ruler", actions: ui.itemActions("measurements") })),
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
		.map((q) => ({ label: q.quantity, value: reading(q.latest), hint: dateWords(q.latest.date) }));

/** A reading as a typed value, in the unit it was recorded in (`fixed`: an odometer in km reads km), its number by the person's region. */
const reading = (m: { value: number; unit: string }): TextValue => (m.unit ? typed.quantity(m.value, m.unit, { decimals: decimalsOf(m.value), fixed: true }) : typed.number(m.value, decimalsOf(m.value)));

/**
 * The tasks in OnTrack about some of World's things, with an action to make one. Nothing when
 * OnTrack's tasks can't be used, unless the person could allow them: then why not.
 */
/** A Tasks card: the open tasks about one of `about`'s subjects, or about a subject `also` accepts (an arrangement's occurrences). */
function tasksCard(view: TasksView, today: string, about: number[], actions: ReturnType<typeof ui.action>[], empty: string, ctx: Context, also?: (subject: string) => boolean): Node[] {
	if (!view.available) return view.reason ? [{ type: "card", title: "Tasks", children: [{ type: "text", text: view.reason, tone: "muted" }] }] : [];
	const ids = new Set(about.map(String));
	const mine = view.answer && "tasks" in view.answer ? view.answer.tasks.filter((t) => t.subjects.some((s) => ids.has(String(s)) || !!also?.(String(s)))) : [];
	const children: Node[] =
		view.answer && "error" in view.answer
			? [{ type: "text", text: view.answer.error, tone: "muted" }]
			: !mine.length
				? [{ type: "text", text: view.answer ? empty : "Asking OnTrack…", tone: "muted" }]
				: [
						{
							type: "list",
							id: "tasks",
							items: mine.map((t) => ({ id: t.id, title: `#${t.number} ${t.title}`, subtitle: t.stateLabel, icon: t.done ? "circle-check" : "circle", ...(t.due && { meta: typed.text`Due ${nearDate(t.due.slice(0, 10), today, true)}` }) })),
							// Clicking one opens it in OnTrack, where the provider says it shows (`tasks` 1.1, `navigate.plugins`).
							...(ctx.capabilities.has("ui.list-open") && ctx.capabilities.has("navigate.plugins") && mine.some((t) => t.screen) && { open: ui.action("open-task") }),
						},
					];
	return [{ type: "card", title: "Tasks", ...(actions.length && { actions }), children }];
}

/**
 * What Money's books say about a subject this year: spent and earned, and the latest lines, which
 * open in Money. Nothing when Money's attributions can't be used, unless the person could allow
 * them: then why not.
 */
function moneyCard(view: MoneyView, today: string, as: As, id: number, ctx: Context, note?: string): Node[] {
	const noted: Node[] = note ? [{ type: "text", text: note, tone: "muted" }] : [];
	if (!view.available) return view.reason || note ? [{ type: "card", title: "Money", children: [...(view.reason ? [{ type: "text" as const, text: view.reason, tone: "muted" as const }] : []), ...noted] }] : [];
	const a = view.about.get(String(id));
	const empty = as === "subject" ? "Nothing in Money for it this year." : "Nothing in Money as part of it this year.";
	const children: Node[] = !a
		? [{ type: "text", text: view.error ?? "Asking Money…", tone: "muted" }]
		: !a.portions
			? [{ type: "text", text: empty, tone: "muted" }]
			: [
					{ type: "stats", items: [{ label: "Spent this year", value: typed.money(a.spent, a.currency) }, { label: "Earned this year", value: typed.money(a.earned, a.currency) }] },
					{
						type: "list",
						id: "money",
						items: a.lines.map((l, i) => ({
							id: `${as}:${i}`,
							title: l.counterparty || l.account,
							subtitle: l.counterparty && l.account ? typed.text`${l.account} · ${nearDate(l.date, today)}` : nearDate(l.date, today),
							icon: l.amount < 0 ? "arrow-up-right" : "arrow-down-left",
							// Money in with a plus, money out with a minus, as a statement reads.
							meta: l.amount > 0 ? typed.text`+${typed.money(l.amount, a.currency)}` : typed.money(l.amount, a.currency),
						})),
						// Clicking one opens its entry in Money (`navigate.plugins`).
						...(ctx.capabilities.has("ui.list-open") && ctx.capabilities.has("navigate.plugins") && { open: ui.action("open-money-line") }),
					},
				];
	return [{ type: "card", title: "Money", children: [...children, ...noted] }];
}

/** How each kind of financial account Money keeps reads, with its icon (Money's own); one World doesn't know is an account. */
const ACCOUNT_KINDS: Record<string, { label: string; icon: string }> = {
	checking: { label: "Checking", icon: "landmark" },
	savings: { label: "Savings", icon: "piggy-bank" },
	credit: { label: "Credit card", icon: "credit-card" },
	cash: { label: "Cash", icon: "wallet" },
	loan: { label: "Loan", icon: "hand-coins" },
};
const accountKind = (a: LinkedAccount) => ACCOUNT_KINDS[a.kind] ?? { label: "Account", icon: "coins" };

/**
 * The balances of the financial accounts linked to an arrangement in Money, which open in Money: one
 * account as figures, several as a list, never added up. Nothing until Money has answered, and nothing for an arrangement no account is linked to; when
 * the person could allow Money's `accounts` but hasn't, the Money card says so (`balancesReason`).
 */
function balancesCard(view: BalancesView, id: number, title: string, ctx: Context): Node[] {
	const accounts = view.available ? view.linked.get(String(id)) : undefined;
	if (!view.available || !accounts?.length) return [];
	const opens = ctx.capabilities.has("navigate.plugins");
	const errors: Node[] = view.error ? [{ type: "text", text: view.error, tone: "muted" }] : [];
	const about = (a: LinkedAccount) => [accountKind(a).label, a.chart, a.archived ? "Archived" : ""].filter(Boolean).join(" · ");
	if (accounts.length === 1) {
		// One account, the usual case: its balance as one figure, the drawer's width to itself (a
		// mortgage's six figures don't fit two to a row), what's cleared under it.
		const a = accounts[0];
		return [
			{
				type: "card",
				id: "balances",
				title: "Balance",
				...(ctx.capabilities.has("ui.card-icon") && { icon: accountKind(a).icon }),
				// The account's name, unless it's the arrangement's own, already the drawer's title.
				...(!sameName(a.name, title) && { description: a.name }),
				// The card's own button opens it in Money (`navigate.plugins`).
				...(opens && { actions: [ui.action("open-money-account")] }),
				children: [
					{
						type: "stats",
						// No label: the card's title, right above, already says "Balance".
						items: [{ label: "", value: typed.money(a.balance, a.currency), hint: `${a.cleared === a.balance ? "All cleared" : `Cleared ${moneyWords(a.cleared, a.currency)}`} · ${about(a)}` }],
					},
					...errors,
				],
			},
		];
	}
	// Several (a loan and its escrow account, an old account and its replacement): each on its own
	// line, never added up, as they may be different things or currencies.
	return [
		{
			type: "card",
			id: "balances",
			title: "Balances",
			...(ctx.capabilities.has("ui.card-icon") && { icon: accountKind(accounts[0]).icon }),
			description: plural(accounts.length, "linked account"),
			children: [
				{
					type: "list",
					id: "balances",
					items: accounts.map((a, i) => ({
						id: String(i),
						title: a.name,
						// What's not cleared yet is the difference; the chart names whose books it's in.
						subtitle: [accountKind(a).label, a.cleared !== a.balance ? `Cleared ${moneyWords(a.cleared, a.currency)}` : "", a.chart, a.archived ? "Archived" : ""].filter(Boolean).join(" · "),
						icon: accountKind(a).icon,
						meta: typed.money(a.balance, a.currency),
					})),
					// Clicking one opens it in Money (`navigate.plugins`).
					...(ctx.capabilities.has("ui.list-open") && opens && { open: ui.action("open-money-account") }),
				},
				...errors,
			],
		},
	];
}

/** Two names that read the same, whatever their case and spacing. */
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLocaleLowerCase() === b.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Why the Money card can't show linked accounts' balances: the person could allow it, but hasn't. */
const balancesReason = (view: BalancesView): string | undefined => (!view.available ? view.reason : undefined);

function thingRow(w: World, t: Thing, subjects: SubjectLabels, ctx: Context, tasks: TasksView, money: MoneyView, c: CoordinationView = NO_COORDINATION): Row {
	const labels = subjects.thing;
	const kind = w.kindOf(t);
	const self = w.isSelf(t);
	const facts = thingFacts(t, self, tasks.available);
	return ui.row("things", {
		id: String(t.id),
		group: [{ id: String(kind.id), label: kind.plural || kind.name, icon: kind.icon }],
		facts,
		cells: {
			name: { text: t.name, icon: kind.icon, dot: kind.color, ...(self && { suffix: { text: "You" } }) },
			kind: kind.name,
			updated: { text: "", at: t.updated },
		},
		pane: [
			ui.form("thing", {
				appearance: "inline",
				facts,
				values: { name: t.name, kind: kind.name, notes: t.notes },
				fields: { name: { heading: true, placeholder: "Name" }, notes: { markdown: true, placeholder: "What to remember about it" } },
			}),
			...tasksCard(tasks, w.today(), [t.id], [ui.action("make-task")], "No open tasks about it.", ctx),
			...moneyCard(money, w.today(), "subject", t.id, ctx),
			...arrangementsCard(w, t, labels, ctx),
			documentsCard(w, t, ctx),
			...expiryRemindersCard(w, t, c, ctx),
			measurementsCard(w, t),
			happenedCard(w, t.id, subjects, ctx),
			...history(ctx, t.id, t.created),
		],
	});
}

function thingDialog(d: ThingDraft) {
	return ui.dialog("thing-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("thing-draft", {
				values: { name: d.name, kind: d.kind, notes: d.notes },
				fields: { name: { placeholder: "Dr. Kim, Blue Civic, Lake house…", autofocus: true }, kind: { placeholder: "Choose or type a kind…" }, notes: { markdown: true } },
			}),
		],
	});
}

export function thingsPage(w: World, view: View, ctx: Context, draft: Draft | undefined, tasks: TasksView = NO_TASKS, money: MoneyView = NO_MONEY, c: CoordinationView = NO_COORDINATION): Node {
	const all = w.things();
	const self = w.selfId();
	const kinds = w.kinds();
	const subjects = w.subjectLabels();
	// By kind in the person's order, Me first among its kind, then by name.
	const kindOrder = new Map(kinds.map((k, i) => [k.id, i]));
	const at = (t: Thing) => kindOrder.get(t.kind) ?? kinds.length;
	const shown = visible(w, all, view).sort((a, b) => at(a) - at(b) || Number(b.id === self) - Number(a.id === self) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
	const archived = (view.filters.archived ?? []).includes(ARCHIVED);
	const filtered = !!view.search.trim() || !!(view.filters.kind ?? []).length || !!(view.filters.missing ?? []).length;
	const inOne = arranged(w);
	const rows = shown.map((t) => thingRow(w, t, subjects, ctx, tasks, money, c));
	const missing = { arrangement: { count: all.filter((t) => t.archived === archived && !inOne.has(t.id)).length } };
	const counts = Object.fromEntries(kinds.map((k) => [String(k.id), { dot: k.color, count: all.filter((t) => t.kind === k.id && t.archived === archived).length }]));
	return {
		type: "page",
		search: { placeholder: "Search people & things" },
		actions: ui.toolbar(THINGS),
		filters: [ui.filter(THINGS, "kind", { options: counts }), ui.filter(THINGS, "archived"), ui.filter(THINGS, "missing", { options: missing })],
		summary: plural(shown.length, archived ? "archived" : "thing", archived ? "archived" : "things"),
		children: [
			{
				type: "table",
				id: "things",
				columns: [
					{ key: "name", title: "Name", grow: true },
					// Rows are grouped by kind: on a narrow screen Kind goes first.
					{ key: "kind", title: "Kind", width: 130, optional: true, priority: 10 },
					{ key: "updated", title: "Updated", width: 120, optional: true, fold: true },
				],
				actions: ui.rowActions("things"),
				// A + on each kind's header: New with that kind (`new-thing-in`).
				...(ctx.capabilities.has("ui.group-add") && { groupAdd: ui.action("new-thing-in") }),
				...kindSections(rows, kinds, ctx),
				rows,
				empty: filtered ? { title: "Nothing matches", description: "Try other words, or clear the filters.", icon: "search" } : { title: "Nothing archived", icon: "archive" },
			},
		],
		...(draft?.dialog === "thing-new" && { dialog: thingDialog(draft) }),
		...(draft?.dialog === "event-new" && { dialog: eventDialog(w, draft, subjects, ctx) }),
		...(draft?.dialog === "measurement-new" && { dialog: measurementDialog(draft) }),
		...((draft?.dialog === "document-new" || draft?.dialog === "document-edit") && { dialog: documentDialog(draft) }),
		...(draft?.dialog === "task-new" && { dialog: taskDialog(w, draft, subjects, ctx) }),
		...(draft?.dialog === "reminder" && { dialog: reminderDialog(draft) }),
		...catalogs(w, ctx, subjects),
	};
}

function taskDialog(w: World, d: TaskDraft, subjects: SubjectLabels, ctx: Context) {
	return ui.dialog("task-new", {
		submit: { label: "Make it" },
		children: [
			...errorText(d.error),
			ui.form("task-draft", {
				values: { title: d.title, due: d.due, about: subjectTags(d.about, subjects), notes: d.notes },
				fields: { title: { placeholder: "Renew the car insurance", autofocus: true }, about: { keys: subjectKeys(w, ["thing", "arrangement", "event"], subjects, d.about, ctx) }, notes: { markdown: true } },
			}),
		],
	});
}

function measurementDialog(d: MeasurementDraft) {
	// The units World suggests follow the person's measurement system (km or mi, kg or lb).
	const units = suggestedUnits();
	return ui.dialog("measurement-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("measurement-draft", {
				values: { quantity: d.quantity, value: typeof d.value === "number" ? d.value : null, unit: d.unit, date: d.date, notes: d.notes },
				// With a quantity to start with, the value has the focus.
				fields: { quantity: { placeholder: "Odometer, Weight…", ...(!d.quantity && { autofocus: true }) }, value: { placeholder: numberWords(84_900), decimals: 6, ...(d.unit && { unit: d.unit }), ...(!!d.quantity && { autofocus: true }) }, unit: { placeholder: `${units.distance}, ${units.weight}…` }, notes: { rows: 2 } },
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
				values: { path: d.path, title: d.title, expires: d.expires, remind: daysOf(d.remind), notes: d.notes },
				fields: { path: { placeholder: "~/Documents/Car insurance policy.pdf", autofocus: d.dialog === "document-new" }, title: { placeholder: d.path.trim() ? fileName(d.path.trim()) : "The file's name" }, remind: remindField("it expires") },
			}),
		],
	});
}

// ── Arrangements ────────────────────────────────────────────────────────

/** The arrangements one can replace or be part of, as choices by how they read (`labels`, read once for a page): every one but itself. */
const linkChoices = (labels: Map<number, string>, but?: number) => [...labels].filter(([id]) => id !== but).map(([id, label]) => ({ value: String(id), label }));

/** Ended arrangements, after the kinds: no + on its header, as nothing new starts ended. */
const ENDED = { id: "ended", label: "Ended", icon: "history", add: false as const };

/**
 * The role slots' labels (each role's name) and their values (who is in it now): a role that
 * carries shares draws its share slot instead, each pill with its share ("Me 60%").
 */
function roleSlots(roles: { name: string; shares: boolean }[], parties: DraftParty[][]) {
	const fields = Object.fromEntries(roles.slice(0, MAX_ROLES).map((r, i) => [r.shares ? SHARE_SLOTS[i] : ROLE_SLOTS[i], { label: r.name }]));
	const values = Object.fromEntries(
		roles.slice(0, MAX_ROLES).map((r, i) => {
			const here = parties[i] ?? [];
			return r.shares ? [SHARE_SLOTS[i], here.map((p) => ({ key: String(p.thing), ...(p.share !== null && { value: shareWords(p.share) }) }))] : [ROLE_SLOTS[i], tagsOf(here.map((p) => p.thing))];
		}),
	);
	return { fields, values };
}
/** Who is in an arrangement's role now, with their shares. */
const partiesNow = (w: World, a: Arrangement, role: { id: number }): DraftParty[] =>
	w.inRole(a, role.id).map((thing) => ({ thing, share: a.assignments.find((s) => s.role === role.id && s.thing === thing && w.current(s))?.share ?? null }));

/**
 * A term's actions in the Terms list. A number or ID adds the person's own: Copy, and, for one they
 * hide, Show or Hide (what's shown stays on this screen).
 */
function termActions(w: World, t: Term, revealed: boolean, person: boolean) {
	const type = termType(t.type);
	const hidden = !!type?.hides?.(t.timeline[w.currentSegment(t)].fields);
	return [...(person && type === IDENTIFIER ? [...(hidden ? [ui.action(revealed ? "hide-term" : "show-term")] : []), ui.action("copy-term")] : []), ui.action("edit-term"), ui.action("change-term"), ui.action("delete-term")];
}

/** An arrangement's terms: each in words, with Add term, and each item's Edit, Change from a date and Delete. */
function termsCard(w: World, a: Arrangement, c: CoordinationView = NO_COORDINATION, ctx?: Context): Node[] {
	const terms = w.termsOf(a.id);
	// Without terms yet, a kind that says what it is names the terms such an arrangement usually has (`meanings.ts`).
	const meant = meaning(w.arrangementKindOf(a).means);
	const usual = meant?.terms.length ? `${nounStart(meant)} usually says ${listWords(meant.terms.map((t) => t.words))}.` : "What it says in numbers and dates: rent, a premium, a rate, an account number.";
	if (!terms.length) return [{ type: "card", id: "terms", title: "Terms", actions: [ui.action("add-term")], children: [{ type: "text", text: usual, tone: "muted" }] }];
	const collapsible = !!ctx?.capabilities.has("ui.collapsible-cards");
	const revealed = (t: Term) => !!c.revealed?.has(t.id);
	return [
		{
			type: "card",
			id: "terms",
			title: "Terms",
			actions: [ui.action("add-term")],
			children: [
				// Each term in a few words (a list's subtitle is one line); "In words" below has them in full.
				{ type: "list", id: "terms", of: "terms", items: terms.map((t) => ({ id: String(t.id), title: t.name, subtitle: w.termBrief(t, revealed(t)), icon: termIcon(t.type), actions: termActions(w, t, revealed(t), !!c.revealed) })) },
				// Without collapsible cards the full readings follow in this card.
				...(collapsible ? [] : termReadings(w, terms, revealed)),
			],
		},
		...(collapsible ? [{ type: "card", id: "term-words", title: "In words", collapsible: true, description: "Each term in full, with what's next", children: termReadings(w, terms, revealed) } satisfies Node] : []),
		...dueCard(w, terms, c, ctx),
	];
}

/**
 * What an arrangement tells Money, for a kind that says what it is: which part each of its roles
 * plays and who is in it, and which of the terms such an arrangement usually has it says and
 * lacks. Written by World from its own registry (`meanings.ts`): it says what World answers, not
 * what Money does with it. Shown only while Money can be used (`shown`), and not once it has ended.
 */
function tellsMoneyCard(w: World, a: Arrangement, labels: Map<number, string>, shown: boolean): Node[] {
	const kind = w.arrangementKindOf(a);
	const meant = meaning(kind.means);
	if (!shown || !meant || w.ended(a)) return [];
	const parts = meant.parts.flatMap((p): Node[] => {
		const role = kind.roles.find((r) => r.part === p.id);
		if (!role) return [];
		const names = w.inRole(a, role.id).map((id) => labels.get(id) ?? "—");
		// An optional part nobody is in says nothing; a needed one says who is missing.
		if (!names.length) return p.needed ? [{ type: "text", text: `${p.label}: nobody yet. Add them to ${role.name}.`, tone: "warning" }] : [];
		return [{ type: "text", text: `${p.label}: ${listWords(names)}` }];
	});
	const types = w.termsOf(a.id).map((t) => t.type);
	const lacking = termsMissing(meant.id, types).map((t) => t.words);
	const says = meant.terms.filter((t) => types.includes(t.type)).map((t) => t.words);
	return [
		{
			type: "card",
			id: "tells-money",
			title: `What this ${meant.label.toLowerCase()} tells Money`,
			...(lacking.length > 0 && { actions: [ui.action("add-term")] }),
			children: [
				{ type: "text", text: `Money reads it as ${meant.noun}, whatever its kind and roles are named.`, tone: "muted" },
				...parts,
				...(says.length ? [{ type: "text", text: `It says ${listWords(says)}.` } satisfies Node] : []),
				...(lacking.length ? [{ type: "text", text: `It doesn't say ${listWords(lacking, "or")} yet.`, tone: "warning" } satisfies Node] : []),
			],
		},
	];
}

/** In Add term: the terms such an arrangement usually has and this one lacks ("A lease usually also says its deposit and how it renews."), or "". */
function usualWords(w: World, a: Arrangement): string {
	const meant = meaning(w.arrangementKindOf(a).means);
	const has = w.termsOf(a.id).map((t) => t.type);
	const lacking = termsMissing(meant?.id, has).map((t) => t.words);
	return meant && lacking.length && !w.ended(a) ? `${nounStart(meant)} usually ${has.length ? "also " : ""}says ${listWords(lacking)}.` : "";
}

/** Each term's reading in full, with what comes next: "Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2026. Next due Jan 1, 2027." */
function termReadings(w: World, terms: Term[], revealed: (t: Term) => boolean = () => false): Node[] {
	return terms.map((t): Node => {
		const next = w.termNext(t);
		const words = w.termWords(t, revealed(t));
		return { type: "text", text: next ? `${words}. ${next}` : words, tone: "muted" };
	});
}

const PILL_SEGMENT: Record<string, Segment> = { success: { color: "green" }, danger: { color: "red" }, warning: { color: "amber" }, info: { color: "blue" }, muted: { hollow: true } };

/**
 * Due dates: each schedule's, deposit's and interval's recent and next occurrences, oldest first, with whether
 * they're paid or done; one opens in Money, or its event. Its header sums them up while it's closed.
 */
function dueCard(w: World, terms: Term[], c: CoordinationView, ctx?: Context): Node[] {
	const today = w.today();
	const occurrences = terms.flatMap((t) => c.occurrences.get(t.id) ?? []).sort((x, y) => x.o.date.localeCompare(y.o.date) || x.o.termName.localeCompare(y.o.termName));
	if (!occurrences.length) return [];
	const suffix = !!ctx?.capabilities.has("ui.cell-suffix");
	const pills = occurrences.map(({ o, state }) => occurrencePill(o, state, today));
	const overdue = pills.filter((p) => p.color === "danger").length;
	// Past due but within its days of grace: due now, not yet late.
	const grace = pills.filter((p) => p.text.startsWith(GRACE)).length;
	const soon = pills.filter((p) => p.color === "warning").length - grace;
	const next = occurrences.find(({ o, state }) => state.status.state === "open" && o.date >= today);
	const words = [overdue ? `${overdue} overdue` : "", grace ? `${grace} due now` : "", soon ? `${soon} due this week` : "", next ? `next ${dateWords(next.o.date)}` : ""].filter(Boolean);
	const services = occurrences.every(({ o }) => o.type === SERVICE);
	const payments = occurrences.every(({ o }) => o.type !== SERVICE);
	return [
		{
			type: "card",
			id: "due",
			title: payments ? "Payments" : services ? "Services" : "Due dates",
			...(ctx?.capabilities.has("ui.card-segments") && { segments: pills.map((p) => PILL_SEGMENT[String(p.color)] ?? {}) }),
			description: words.join(" · ") || (pills.every((p) => p.color === "success") ? "All settled" : `${occurrences.length} recent and next`),
			...(overdue ? { descriptionTone: "danger" as const } : soon || grace ? { descriptionTone: "warning" as const } : {}),
			children: [
				{
					type: "list",
					id: "occurrences",
					// The term's name with its status as a pill (with `ui.cell-suffix`), when it's due below, and what it asks for on the right.
					items: occurrences.map(({ o, state }, i) => {
						const amount = occurrenceAmount(o);
						return {
							id: o.id,
							// A schedule's go by its name (the line below says which); a deposit's two by their own ("Deposit return").
							title: suffix && o.type !== DEPOSIT ? o.termName : o.label,
							...(suffix ? { suffix: pills[i], subtitle: occurrenceLine(o, state, today) } : { subtitle: occurrenceWords(o, state) }),
							// The pill says how it stands, so the icon says what is due: its term's type. Without pills the icon is the status.
							icon: suffix ? termIcon(o.type) : occurrenceIcon(state, today, o.date),
							...(amount && { meta: amount }),
						};
					}),
					...(ctx?.capabilities.has("ui.list-open") && ctx.capabilities.has("navigate.plugins") && { open: ui.action("open-occurrence") }),
				},
			],
		},
	];
}

/** An assignment's role and dates in a line: "Insurer · from Mar 1, 2026", or the role alone. */

function arrangementRow(w: World, a: Arrangement, subjects: SubjectLabels, ctx: Context, tasks: TasksView, money: MoneyView, c: CoordinationView = NO_COORDINATION, balances: BalancesView = NO_BALANCES): Row {
	const labels = subjects.thing;
	const arrangementLabels = subjects.arrangement;
	const others = linkChoices(arrangementLabels, a.id);
	const kind = w.arrangementKindOf(a);
	const roles = kind.roles;
	const facts = arrangementFacts(a, roles, tasks.available);
		const ended = w.ended(a);
		const slots = roleSlots(
			roles,
			roles.map((r) => partiesNow(w, a, r)),
		);
	// Who is or was in each role, current ones first, in role order.
	const roleOrder = new Map(roles.map((r, i) => [r.id, i]));
	const assignments = [...a.assignments].sort((x, y) => Number(w.current(y)) - Number(w.current(x)) || roleOrder.get(x.role)! - roleOrder.get(y.role)! || x.id - y.id);
	const inIt = new Set(a.assignments.map((s) => s.thing));
	const linked = w.linkedTo(a.id);
	const link = (prefix: string, id: number | null) => (id !== null && arrangementLabels.has(id) ? [{ id: String(id), title: arrangementLabels.get(id)!, subtitle: prefix, icon: w.arrangementKindOf(w.arrangement(id)!).icon, ...itemColor(subjectColor(w, id), ctx) }] : []);
	const links = [
		...link("Replaces", a.replaces),
		...linked.replacedBy.flatMap((x) => link("Replaced by", x.id)),
		...link("Part of", a.parent),
		...linked.parts.flatMap((x) => link("Includes", x.id)),
	];
	const past = assignments.filter((s) => !w.current(s)).length;
	const dated = assignments.filter((s) => w.current(s) && (s.from || s.to)).length;
	return ui.row("arrangements", {
		id: String(a.id),
		group: [ended ? ENDED : { id: String(kind.id), label: kind.name, icon: kind.icon }],
		facts,
		cells: {
			title: { text: w.title(a, labels), icon: kind.icon, dot: kind.color, ...(ended && { tone: "muted" as const }) },
			kind: kind.name,
			renews: a.renews ? nearDate(a.renews, w.today()) : null,
			ends: a.ends ? nearDate(a.ends, w.today()) : null,
		},
		pane: [
			// Who is in a role is a pill in its kind's color. Only those: every drawer carries every thing as a key, and a screen has a limit of values.
			withKeyColors(PARTY_FIELDS, (key) => (inIt.has(Number(key)) ? subjectColor(w, Number(key)) : undefined), ui.form("arrangement", {
				appearance: "inline",
				facts,
				values: { name: a.name, kind: kind.name, ...slots.values, starts: a.starts, renews: a.renews, ends: a.ends, replaces: a.replaces === null ? "" : String(a.replaces), partOf: a.parent === null ? "" : String(a.parent), notes: a.notes },
				fields: {
					...slots.fields,
					name: { heading: true, placeholder: w.title({ ...a, name: "" }, labels) },
					replaces: { placeholder: "None", options: others },
					partOf: { placeholder: "None", options: others },
					notes: { markdown: true, placeholder: "Policy number, terms, who to call" },
				},
			})),
			// A bank account's or a card's balance first: what Money's books say it holds or owes now.
			...balancesCard(balances, a.id, a.name, ctx),
			// Its reminder tasks are about its terms' occurrences: they're its tasks too.
			...tasksCard(tasks, w.today(), [a.id], [ui.action("make-task"), ...(facts.dated ? [ui.action("make-renewal-task")] : [])], facts.dated ? "No open tasks about it." : "No open tasks about it. Give it a renewal or end date to make a renewal task.", ctx, (s) => {
				const o = parseOccurrenceId(s);
				return !!o && w.term(o.term)?.arrangement === a.id;
			}),
			...termsCard(w, a, c, ctx),
			...remindersCard(w, a, c, ctx),
			...moneyCard(money, w.today(), "context", a.id, ctx, balancesReason(balances)),
			...tellsMoneyCard(w, a, labels, money.available || balances.available),
			// The role fields say who is in it now; this says since when, and who was before.
			{
				type: "card",
				id: "dates",
				title: "Dates & history",
				actions: [ui.action("add-assignment")],
				...(ctx.capabilities.has("ui.collapsible-cards") && { collapsible: true }),
				description: assignments.length ? [past ? `${past} who left` : "", dated ? `${dated} with dates` : ""].filter(Boolean).join(" · ") || "Everyone since its start" : "Nobody is in it",
				children: [
					{
						type: "list",
						id: "assignments",
						of: "assignments",
						items: assignments.map((s) => {
							const t = w.thing(s.thing);
							const role = roles.find((r) => r.id === s.role);
							const current = w.current(s);
							return {
								id: String(s.id),
								title: labels.get(s.thing) ?? "—",
								...(role ? taggedLine([roleTag(kind, role)], role.shares && s.share !== undefined ? shareWords(s.share) : "", ctx) : { subtitle: "—" }),
								...((s.from || s.to) && { meta: assignmentSpan(s, w.today()) }),
								icon: t ? w.kindOf(t).icon : "user",
								...itemColor(subjectColor(w, s.thing), ctx),
								...(!current && { titleStyle: { color: "muted" as const } }),
								actions: ui.itemActions("assignments"),
							};
						}),
						...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-party") }),
					},
				],
			} satisfies Node,
			...(links.length ? [{ type: "card", title: "Linked arrangements", children: [{ type: "list", id: "linked", items: links, ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-linked") }) }] } satisfies Node] : []),
			happenedCard(w, a.id, subjects, ctx),
			...history(ctx, a.id, a.created),
		],
	});
}

function arrangementDialog(w: World, d: ArrangementDraft, arrangementLabels: Map<number, string>) {
	const links = linkChoices(arrangementLabels);
	const kind = d.kind ? w.arrangementKind(d.kind) : undefined;
	// A kind typed as a new name has a new kind's roles until it's saved; no kind, no roles.
	const roles = kind?.roles ?? (d.newKind ? World.NEW_ROLES : []);
	const slots = roleSlots(roles, d.roles);
	const kindName = kind?.name ?? d.newKind;
	return ui.dialog("arrangement-new", {
		submit: { label: "Save" },
		facts: roleFacts(roles),
		children: [
			...errorText(d.error),
			// Its kind comes first, apart from the rest: the roles below are the kind's.
			ui.form("arrangement-new-kind-draft", { facts: roleFacts(roles), values: { kind: kindName }, fields: { kind: { placeholder: "Choose a kind…", ...(!d.kindGiven && { autofocus: true }) } } }),
			// The protocol has no divider of its own; a Markdown rule draws as one.
			{ type: "markdown", text: "---" },
			withKeyColors(PARTY_FIELDS, (key) => subjectColor(w, Number(key)), ui.form("arrangement-draft", {
				facts: roleFacts(roles),
				values: { name: d.name, ...slots.values, starts: d.starts, renews: d.renews, ends: d.ends, remind: daysOf(d.remind), replaces: d.replaces, partOf: d.parent, notes: d.notes },
				fields: { name: { placeholder: "Optional: Car insurance, policy HM-2231…", ...(d.kindGiven && { autofocus: true }) }, ...slots.fields, remind: remindField("it ends"), replaces: { placeholder: "None", options: links }, partOf: { placeholder: "None", options: links }, notes: { markdown: true, rows: 3 } },
			})),
		],
	});
}

/** Change kind: where each person or thing goes in the new kind, and who has no place there. */
function kindChangeDialog(w: World, d: KindChangeDraft) {
	const a = w.arrangement(d.arrangement);
	const to = d.kind ? w.arrangementKind(d.kind) : undefined;
	const roles = to?.roles ?? World.NEW_ROLES.map((r, i) => ({ ...r, id: -1 - i }));
	const { kept, dropped } = a ? w.kindChange(a, to ? to.id : World.NEW_ROLES) : { kept: [], dropped: [] };
	const name = (id: number) => w.thing(id)?.name ?? "—";
	const roleName = (id: number) => roles.find((r) => r.id === id)?.name ?? "—";
	const kindName = to?.name ?? d.newKind;
	return ui.dialog("kind-change", {
		values: { kind: kindName || "another kind" },
		submit: { label: "Change", tone: "destructive" },
		children: [
			...errorText(d.error),
			...(!to ? [{ type: "text", text: `${kindName} is a new kind of arrangement: changing makes it, with ${listWords(World.NEW_ROLES.map((r) => `a ${r.name}`))} role.`, tone: "muted" } satisfies Node] : []),
			{ type: "text", text: `${kindName || "That kind"} has no place for ${dropped.length === 1 ? "this one" : "these"}: ${dropped.length === 1 ? "it leaves" : "they leave"} the arrangement (its history keeps ${dropped.length === 1 ? "it" : "them"}).` },
			{ type: "list", id: "dropped", items: dropped.map((x) => ({ id: String(x.assignment.id), title: name(x.assignment.thing), subtitle: `${x.role}: ${x.why}`, icon: "user-minus", ...itemColor(subjectColor(w, x.assignment.thing)) })) },
			...(kept.length ? [{ type: "text", text: `Staying: ${listWords(kept.map((s) => `${name(s.thing)} as ${roleName(s.role)}`))}.`, tone: "muted" } satisfies Node] : []),
		],
	});
}

function assignmentDialog(w: World, d: AssignmentDraft) {
	const a = w.arrangement(d.arrangement);
	const s = a?.assignments.find((x) => x.id === d.assignment);
	const who = s ? (w.thing(s.thing)?.name ?? "—") : "—";
	const role = s ? w.roles(a!).find((r) => r.id === s.role) : undefined;
	const facts: Facts = role?.shares ? { shares: true } : {};
	return ui.dialog("assignment-edit", {
		values: { title: role?.shares ? "Edit dates and share" : "Edit dates" },
		facts,
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			{ type: "text", text: `${who}${role ? ` as ${role.name}` : ""}`, tone: "muted" },
			ui.form("assignment-draft", {
				facts,
				values: { from: d.from, to: d.to, ...(role?.shares && { share: typeof d.share === "number" ? d.share : null }) },
				fields: { from: { placeholder: "From its start" }, to: { placeholder: "Still" }, ...(role?.shares && { share: { placeholder: "Not known", decimals: 2, min: 0, max: 100, unit: "%" } }) },
			}),
		],
	});
}

/** Add to role: a role, who or what comes into it, and the days it holds. */
function assignmentNewDialog(w: World, d: AssignmentNewDraft) {
	const a = w.arrangement(d.arrangement);
	const roles = a ? w.roles(a).slice(0, MAX_ROLES) : [];
	const role = roles[d.role - 1];
	// Its kind's roles are the Role field's choices (the declaration takes them from the kind the fact names).
	const facts: Facts = { ...(a && { kind: w.arrangementKindOf(a).name }), ...(role?.shares && { shares: true }) };
	// Those of a kind the role takes.
	const fits = [...w.labels()].filter(([id]) => !role?.kinds.length || role.kinds.includes(w.thing(id)?.kind ?? -1));
	return ui.dialog("assignment-new", {
		facts,
		submit: { label: "Add" },
		children: [
			...errorText(d.error),
			...(a ? [{ type: "text", text: w.title(a), tone: "muted" } satisfies Node] : []),
			ui.form("assignment-new-draft", {
				facts,
				values: { into: String(d.role), who: d.who, from: d.from, to: d.to, ...(role?.shares && { share: typeof d.share === "number" ? d.share : null }) },
				fields: {
					who: { placeholder: "Choose…", autofocus: true, options: fits.map(([id, label]) => ({ value: String(id), label })) },
					from: { placeholder: "From its start" },
					to: { placeholder: "Still" },
					...(role?.shares && { share: { placeholder: "Not known", decimals: 2, min: 0, max: 100, unit: "%" } }),
				},
			}),
		],
	});
}

/** Quick picks for a term's Repeats. */
const REPEAT_PRESETS = [
	{ label: "Weekly", value: { freq: "weekly" as const, interval: 1 } },
	{ label: "Monthly", value: { freq: "monthly" as const, interval: 1 } },
	{ label: "Every 3 months", value: { freq: "monthly" as const, interval: 3 } },
	{ label: "Yearly", value: { freq: "yearly" as const, interval: 1 } },
];

/**
 * What a new schedule that repays a loan would pay each month in principal and interest: when its
 * Repays names a loan, it's a fixed amount due monthly, and the loan with the arrangement's rate on
 * borrowing say (`World.loanPayment`). Add term says so under Amount, and fills it in.
 */
export function draftLoanPayment(w: World, d: TermDraft): { payment: number; currency: string } | undefined {
	const type = termType(d.type);
	const field = type?.fields.find((f) => f.type === "term" && f.of === "loan");
	if (d.dialog !== "term-new" || d.type !== SCHEDULE || !field || d.raw.variable === true) return undefined;
	const loan = termRefs(field, w.termRefs(d.arrangement))[Number(d.raw[field.id]) - 1];
	const rule = typeof d.raw.recurrence === "string" ? parseRecurrence(d.raw.recurrence) : (d.raw.recurrence as { freq?: string; interval?: number } | null | undefined);
	if (!loan || !rule || rule.freq !== "monthly" || rule.interval !== 1) return undefined;
	return w.loanPayment(loan.id);
}

/**
 * A term's dialogs: Add term, Edit and Change from a date. Their head (type, name, the period, notes)
 * then the type's fields, drawn from the registry (terms.ts): role fields list the arrangement's
 * roles by name. The dialog starts with what kind of term it is: a box titled by the type, holding
 * how the term would read as it's filled in, or what the type says until it reads.
 */
function termDialog(w: World, d: TermDraft, ctx: Context) {
	const a = w.arrangement(d.arrangement);
	const term = d.term ? w.term(d.term) : undefined;
	const type = termType(d.type)!;
	const roles = a ? w.termRoles(a) : [];
	const count = Math.min(roles.length, MAX_ROLES);
	const mode = d.dialog === "term-new" ? "new" : d.dialog === "term-edit" ? "edit" : "change";
	// The switches and choices other fields depend on are the dialog's facts: a switch while it's on, a choice by its value.
	// A choice fact always has a value: another type's, which no field of this type depends on, its first.
	const deps = type.fields.filter((f) => type.fields.some((x) => x.when?.field === f.id));
	const choices = Object.fromEntries(TERM_FACT_CHOICES.map((f) => [formId(f), f.options![0].value]));
	// The terms a field can name (a schedule's loan): the arrangement's others of that type, by position.
	const refs = a ? w.termRefs(a.id).filter((t) => t.id !== d.term) : [];
	const named = (f: TermField) => termRefs(f, refs);
	const names = (f: TermField) => Number(d.raw[f.id]) >= 1 && Number(d.raw[f.id]) <= named(f).length;
	// A choice among them says each by name; those that share a name also by what they hold ("Loan ($320,000.00 over 25 years, amortizing)").
	const refLabel = (t: TermRef, all: TermRef[]) => {
		const term = all.some((x) => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase()) ? w.term(t.id) : undefined;
		const brief = term ? w.termBrief(term) : "";
		return brief ? `${t.name} (${brief})` : t.name;
	};
	const counts = Object.fromEntries(TERM_REF_FIELDS.map((f) => [termCountFact(f), String(named(f).length)]));
	const facts = {
		mode,
		termType: type.id,
		// The arrangement's kind: its roles are the role fields' choices.
		...(a && { kind: w.arrangementKindOf(a).name }),
		...choices,
		...counts,
		...Object.fromEntries(deps.flatMap((f) => (f.type === "switch" ? (d.raw[f.id] === true ? [[formId(f), true]] : []) : f.type === "term" ? (names(f) ? [[formId(f), true]] : []) : typeof d.raw[f.id] === "string" && d.raw[f.id] ? [[formId(f), d.raw[f.id]]] : []))),
	};
	// The currency isn't a field of its own: each money field carries it, with its picker beside the amount.
	// A field that names another term shows only while the arrangement has one to name.
	const shown = type.fields.filter((f) => f.type !== "currency" && fieldShown(type, f, d.raw) && (f.type !== "term" || named(f).length > 0));
	const key = (f: TermField) => (f.type === "term" ? termRefFieldId(f, named(f).length) : formId(f));
	const code = typeof d.raw.currency === "string" && d.raw.currency ? d.raw.currency : preferences().currency;
	/** A field's value as its form field takes it: money as `{ minor, currency }` and numbers as numbers (null when empty or not one), the rest as kept. */
	const valueOf = (f: TermField) => {
		const v = d.raw[f.id];
		// One term to name: a switch. Several: their positions ("0" none).
		if (f.type === "term") return named(f).length === 1 ? names(f) : names(f) ? String(v) : "0";
		if (f.type === "money") return v && typeof v === "object" && "minor" in v ? { ...(v as object), currency: code } : null;
		if (f.type === "number" || f.type === "decimal") return typeof v === "number" ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
		if (f.type === "switch") return switchValue(f, v === true);
		return v ?? (f.type === "recurrence" ? null : "");
	};
	const values = Object.fromEntries(shown.map((f) => [key(f), valueOf(f)]));
	/** How a field is drawn, beyond what its declaration says. */
	const drawn = (f: TermField): Partial<Field> & Record<string, unknown> => {
		// A role slot is every type's, declared under a template: its label here is this type's ("Pays", "Lender").
		if (f.type === "role") return { label: f.label };
		// The one term it can name is in its label ("Repays Loan"); several are its choices, by name.
		if (f.type === "term") return named(f).length === 1 ? { label: `${f.label} ${named(f)[0].name}` } : { options: [{ value: "0", label: f.none! }, ...named(f).map((t, i, all) => ({ value: String(i + 1), label: refLabel(t, all) }))] };
		if (f.type === "recurrence") {
			const anchor = f.anchor && d.raw[f.anchor];
			return { presets: REPEAT_PRESETS, ...(typeof anchor === "string" && anchor && { anchor }), placeholder: f.none ?? "Once" };
		}
		// An amount in the term's currency, any other picked beside it; its placeholder an example in the person's way ("2,000").
		if (f.type === "money") return { currency: code, currencies: currencyChoices(code), ...(f.example !== undefined ? { placeholder: numberWords(f.example) } : f.placeholder ? { placeholder: f.placeholder } : {}) };
		// Numbers read by the person's region; a service's Every shows its reading's unit.
		if (f.type === "number" || f.type === "decimal") {
			const unit = f.id === "every" && typeof d.raw.unit === "string" && d.raw.unit ? d.raw.unit : f.unit;
			return { decimals: f.decimals ?? 0, ...(f.min !== undefined && { min: f.min }), ...(f.max !== undefined && { max: f.max }), ...(unit && { unit }), ...(f.placeholder && { placeholder: f.placeholder }) };
		}
		// Two to four short choices side by side: a segmented control (a dropdown on older hosts).
		if (f.segmented || f.segments) return { appearance: "segmented" };
		// A unit World suggests follows the person's measurement system.
		if (f.id === "unit" && type.id === "service-interval") return { placeholder: suggestedUnits().distance };
		return f.placeholder ? { placeholder: f.placeholder } : {};
	};
	// What to know while filling a field in, under it: the type's words for these values, the field's own, and what a loan's payment comes to.
	const hints = type.hints?.(d.raw) ?? {};
	const pay = draftLoanPayment(w, d);
	const hint = (f: TermField) => (f.id === "amount" && pay ? `Principal and interest come to about ${moneyWords(pay.payment, pay.currency)} a month.` : (hints[f.id] ?? f.hint));
	const fields = Object.fromEntries(
		shown.flatMap((f): [string, Partial<Field> & Record<string, unknown>][] => {
			if (f.type === "role" && !count) return [];
			const description = hint(f);
			const props = { ...drawn(f), ...(description && { description }), ...(f.indent && { indent: true }) };
			return Object.keys(props).length ? [[key(f), props]] : [];
		}),
	);
	if (count) for (const f of type.fields.filter((x) => x.type === "role")) if (!values[key(f)]) delete values[key(f)];
	const seg = term?.timeline[d.segment];
	// A new term of a type with due dates or a deadline can be reminded about from the start.
	const reminds = mode === "new" ? termReminder(type.id) : undefined;
	// How the whole term would read, once its fields make sense: with the period corrected, or the
	// change added from its day.
	let reads = "";
	try {
		const fields = parseFields(type, d.raw, roles, refs);
		const day = d.from.slice(0, 10);
		const at = term && mode === "change" && day ? w.segmentOn(term.timeline, day) : -1;
		const timeline =
			term && mode === "edit"
				? term.timeline.map((s, i) => (i === d.segment ? { ...s, fields } : s))
				: term && at >= 0
					? term.timeline[at].from === day
						? term.timeline.map((s, i) => (i === at ? { ...s, fields } : s))
						: [...term.timeline.slice(0, at + 1), { from: day, until: "", fields }, ...term.timeline.slice(at + 1)]
					: [{ from: "", until: "", fields }];
		if (a) reads = w.timelineWords({ type: type.id, arrangement: a.id, timeline });
	} catch {}
	const about =
		mode === "edit" && term && seg
			? term.timeline.length > 1
				? `Correcting the period ${seg.from ? `from ${dateWords(seg.from)}` : "from its start"}${seg.until ? ` until ${dateWords(seg.until)}` : ""} (${d.segment + 1} of ${term.timeline.length}). Period on picks another.`
				: "Correcting it as it has been from its start. A change in the world from a day on is Change from a date."
			: mode === "change" && term
				? `From that day on, ${term.name} has these; before it, it keeps what it had.`
				: mode === "new" && a
					? usualWords(w, a)
					: "";
	return ui.dialog(d.dialog, {
		...(mode !== "new" && { values: { name: term?.name ?? "term" } }),
		facts,
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			// A new term's type comes first: everything below follows from it.
			...(mode === "new" ? [ui.form("term-type", { facts, values: { type: d.type } })] : []),
			// Which type of term this is, apart from the fields: the type's name over how the term reads.
			{ type: "card", id: "term-type", title: type.label, tone: "info", ...(ctx.capabilities.has("ui.card-boxed") && { boxed: true }), children: [reads ? { type: "text", text: `${reads.charAt(0).toUpperCase()}${reads.slice(1)}.` } : { type: "text", text: type.summary, tone: "muted" }] } satisfies Node,
			...(about ? [{ type: "text", text: about, tone: "muted" } satisfies Node] : []),
			ui.form("term-head", {
				facts,
				// A number or ID's name is one of the common ones, or any other: a field of its own.
				values: { ...(mode !== "change" && { [type === IDENTIFIER ? "idName" : "name"]: d.name }), ...(mode === "edit" && { at: d.at }), ...(mode !== "new" && { from: d.from }) },
				fields: {
					...(mode !== "change" && (type === IDENTIFIER ? { idName: { placeholder: type.unnamed ?? type.label, ...(mode === "new" && { autofocus: true }) } } : { name: { placeholder: type.label, ...(mode === "new" && { autofocus: true }) } })),
					...(mode === "edit" && { at: { placeholder: "Today" } }),
					...(mode !== "new" && { from: { placeholder: mode === "edit" ? "From its start" : "Choose a day", ...(mode === "change" && { autofocus: true }) } }),
				},
			}),
			ui.form("term-fields", { facts, values, fields }),
			ui.form("term-notes", {
				facts,
				values: { ...(reminds && { remind: daysOf(d.remind ?? null) }), ...(mode !== "change" && { notes: d.notes }) },
				fields: { ...(reminds && { remind: remindField(reminds === "occurrences" ? "each time it's due" : reminds === "cancel-by" ? "the last day to cancel" : "the last day to give notice") }), ...(mode !== "change" && { notes: { markdown: true, rows: 2, placeholder: "Anything else it says" } }) },
			}),
			...(count < rolesNeeded(type) ? [{ type: "text", text: `${type.label} names ${rolesNeeded(type) === 1 ? "one" : "two"} of the arrangement's roles: its kind has ${count === 1 ? "one" : "none"}. Add roles to its kind in Settings.`, tone: "warning" } satisfies Node] : []),
		],
	});
}

/** Whether an arrangement matches the search: every word in how it reads, its kind, its people and things or its notes. */
const arrangementMatches = (w: World, a: Arrangement, labels: Map<number, string>, search: string) => {
	const who = a.assignments.map((s) => labels.get(s.thing) ?? "").join("\n");
	const text = `${w.title(a, labels)}\n${w.title({ ...a, name: "" }, labels)}\n${w.arrangementKindOf(a).name}\n${w.roles(a).map((r) => r.name).join("\n")}\n${who}\n${a.notes}`.toLowerCase();
	return words(search).every((x) => text.includes(x));
};

export function arrangementsPage(w: World, view: View, ctx: Context, draft: Draft | undefined, tasks: TasksView = NO_TASKS, money: MoneyView = NO_MONEY, c: CoordinationView = NO_COORDINATION, balances: BalancesView = NO_BALANCES): Node {
	const subjects = w.subjectLabels();
	const labels = subjects.thing;
	const all = w.arrangements();
	const kinds = w.arrangementKinds();
	const order = new Map(kinds.map((k, i) => [k.id, i]));
	const at = (a: Arrangement) => order.get(a.kind) ?? kinds.length;
	const chosen = view.filters.kind ?? [];
	// Missing: those that lack any of what is chosen.
	const lacking = view.filters.missing ?? [];
	const lacks = new Map(all.map((a) => [a.id, arrangementMissing(w, a, termTypesByArrangement(w))]));
	const shown = all
		.filter((a) => (!chosen.length || chosen.includes(String(a.kind))) && (!lacking.length || lacks.get(a.id)!.some((m) => lacking.includes(m))) && arrangementMatches(w, a, labels, view.search))
		.sort((x, y) => Number(w.ended(x)) - Number(w.ended(y)) || at(x) - at(y) || w.title(x, labels).localeCompare(w.title(y, labels)) || x.id - y.id);
	const counts = Object.fromEntries(kinds.map((k) => [String(k.id), { dot: k.color, count: all.filter((a) => a.kind === k.id).length }]));
	const filtered = !!view.search.trim() || !!chosen.length || !!lacking.length;
	const rows = shown.map((a) => arrangementRow(w, a, subjects, ctx, tasks, money, c, balances));
	const missing = Object.fromEntries(ARRANGEMENT_MISSING.map((m) => [m.value, { count: all.filter((a) => lacks.get(a.id)!.includes(m.value)).length }]));
	return {
		type: "page",
		search: { placeholder: "Search arrangements" },
		actions: ui.toolbar(ARRANGEMENTS),
		filters: [ui.filter(ARRANGEMENTS, "kind", { options: counts }), ui.filter(ARRANGEMENTS, "missing", { options: missing })],
		summary: plural(shown.length, "arrangement"),
		children: [
			{
				type: "table",
				id: "arrangements",
				columns: [
					{ key: "title", title: "Arrangement", grow: true },
					// Rows are grouped by kind: on a narrow screen Kind goes first, before the dates.
					{ key: "kind", title: "Kind", width: 120, optional: true, priority: 10 },
					// On a phone the dates join the row's second line: "Renews Mar 1".
					{ key: "renews", title: "Renews", width: 120, optional: true, fold: true },
					{ key: "ends", title: "Ends", width: 120, optional: true, fold: true },
				],
				actions: ui.rowActions("arrangements"),
				// A + on each kind's header: New arrangement of that kind (`new-arrangement-in`).
				...(ctx.capabilities.has("ui.group-add") && { groupAdd: ui.action("new-arrangement-in") }),
				...kindSections(rows, kinds, ctx),
				rows,
				empty: filtered
					? { title: "Nothing matches", description: "Try other words, or clear the filter.", icon: "search" }
					: { title: "No arrangements yet", description: "Who insures, owns, employs or cares for what: your car insurance, your doctor, your lease.", icon: "link" },
			},
		],
		...(draft?.dialog === "arrangement-new" && { dialog: arrangementDialog(w, draft, subjects.arrangement) }),
		...(draft?.dialog === "kind-change" && { dialog: kindChangeDialog(w, draft) }),
		...(draft?.dialog === "assignment-edit" && { dialog: assignmentDialog(w, draft) }),
		...(draft?.dialog === "assignment-new" && { dialog: assignmentNewDialog(w, draft) }),
		...((draft?.dialog === "term-new" || draft?.dialog === "term-edit" || draft?.dialog === "term-change") && { dialog: termDialog(w, draft, ctx) }),
		...(draft?.dialog === "event-new" && { dialog: eventDialog(w, draft, subjects, ctx) }),
		...(draft?.dialog === "task-new" && { dialog: taskDialog(w, draft, subjects, ctx) }),
		...(draft?.dialog === "reminder" && { dialog: reminderDialog(draft) }),
		...catalogs(w, ctx, subjects),
	};
}

// ── Events ──────────────────────────────────────────────────────────

function eventDialog(w: World, d: EventDraft, subjects: SubjectLabels, ctx: Context) {
	return ui.dialog("event-new", {
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("event-draft", {
				values: { title: d.title, date: d.date, involved: subjectTags(d.involved, subjects), notes: d.notes },
				fields: { title: { placeholder: "Oil change, checkup, bought…", autofocus: true }, involved: { keys: subjectKeys(w, ["thing", "arrangement"], subjects, d.involved, ctx) }, notes: { markdown: true } },
			}),
		],
	});
}

function eventRow(w: World, h: Event, subjects: SubjectLabels, ctx: Context, tasks: TasksView, money: MoneyView): Row {
	const facts: Facts = tasks.available ? { tasks: true } : {};
	const involved = h.involved.flatMap((id): { id: string; title: string; kind: Kind | ArrangementKind }[] => {
		const t = w.thing(id);
		if (t) return [{ id: String(id), title: subjects.thing.get(id)!, kind: w.kindOf(t) }];
		const a = w.arrangement(id);
		if (a) return [{ id: String(id), title: subjects.arrangement.get(id)!, kind: w.arrangementKindOf(a) }];
		return [];
	});
	return ui.row("events", {
		id: String(h.id),
		group: [{ id: h.date.slice(0, 7), label: monthWords(h.date), icon: "calendar" }],
		facts,
		cells: {
			title: { text: h.title, icon: "history" },
			// Each one's kind follows the names, as its icon in its color.
			involved: involved.length ? { text: involved.map((i) => i.title).join(", "), marks: involved.map((i) => ({ icon: i.kind.icon, color: i.kind.color, tooltip: `${i.title} · ${i.kind.name}` })) } : null,
			// Its month's group says the year: the day with its weekday ("Mon, Dec 28").
			date: typed.date(h.date, "weekday"),
		},
		pane: [
			ui.form("event", {
				appearance: "inline",
				values: { title: h.title, date: h.date, involved: subjectTags(h.involved, subjects), notes: h.notes },
				fields: { title: { heading: true, placeholder: "What happened" }, involved: { keys: subjectKeys(w, ["thing", "arrangement"], subjects, h.involved, ctx) }, notes: { markdown: true, placeholder: "Mileage, cost, who did it, what to remember" } },
			}),
			...tasksCard(tasks, w.today(), [h.id], [ui.action("make-task")], "No open tasks about it.", ctx),
			...moneyCard(money, w.today(), "context", h.id, ctx),
			...(involved.length ? [{ type: "card", title: "Involved", children: [{ type: "list", id: "involved", items: involved.map(({ kind, ...i }) => ({ ...i, ...taggedLine([kindTag(kind)], "", ctx), icon: kind.icon, ...itemColor(kind.color, ctx) })), ...(ctx.capabilities.has("ui.list-open") && { open: ui.action("open-involved") }) }] } satisfies Node] : []),
			...history(ctx, h.id, h.created),
		],
	});
}

/** Whether an event matches the search: every word in what happened, who and what it involved, or its notes. */
const eventMatches = (w: World, h: Event, subjects: SubjectLabels, search: string) => {
	const text = `${h.title}\n${w.involvedLabels(h, subjects.thing, subjects.arrangement).join("\n")}\n${h.notes}`.toLowerCase();
	return words(search).every((x) => text.includes(x));
};

export function eventsPage(w: World, view: View, ctx: Context, draft: Draft | undefined, tasks: TasksView = NO_TASKS, money: MoneyView = NO_MONEY): Node {
	const subjects = w.subjectLabels();
	const shown = w.events().filter((h) => eventMatches(w, h, subjects, view.search));
	return {
		type: "page",
		search: { placeholder: "Search events" },
		actions: ui.toolbar(EVENTS),
		summary: plural(shown.length, "event"),
		children: [
			{
				type: "table",
				id: "events",
				columns: [
					{ key: "title", title: "What happened", grow: true },
					// When before Involved: on a phone both join the row's second line, the short date first.
					{ key: "date", title: "When", width: 120, fold: true },
					{ key: "involved", title: "Involved", width: 220, optional: true, fold: true },
				],
				actions: ui.rowActions("events"),
				rows: shown.map((h) => eventRow(w, h, subjects, ctx, tasks, money)),
				empty: view.search.trim()
					? { title: "Nothing matches", description: "Try other words.", icon: "search" }
					: { title: "Nothing has happened yet", description: "What happened and when: an oil change, a vaccination, a purchase.", icon: "history" },
			},
		],
		...(draft?.dialog === "event-new" && { dialog: eventDialog(w, draft, subjects, ctx) }),
		...(draft?.dialog === "task-new" && { dialog: taskDialog(w, draft, subjects, ctx) }),
		...catalogs(w, ctx, subjects),
	};
}

// ── Settings: the kinds of people and things, and of arrangement ────────

/** A kind's row: its name with its icon and color, its group, the roles that take only some kinds and take it, and how many things are of it. */
function kindRow(w: World, k: Kind, facts: ReturnType<typeof kindFacts>, count: number): Row {
	const roles = w.arrangementKinds().flatMap((a) => {
		const only = a.roles.filter((r) => r.kinds.includes(k.id)).map((r) => r.name);
		return only.length ? [`${a.name}: ${listWords(only)}`] : [];
	});
	return ui.row("kinds", {
		id: String(k.id),
		facts,
		cells: {
			name: { text: k.name, icon: k.icon, dot: k.color },
			group: k.plural || k.name,
			roles: roles.length ? { text: roles.join(" · ") } : { text: "—", tone: "muted" },
			count,
		},
	});
}

/** Where an arrangement kind's arrangements would go: those of its people and things with no place in `to`. */
function moveLosses(w: World, from: number, to: number) {
	return w.arrangementsOfKind(from).flatMap((a) => w.kindChange(a, to).dropped.map((d) => ({ a, ...d })));
}

function moveDialog(w: World, d: MoveDraft) {
	const things = d.dialog === "kind-delete";
	const name = things ? w.kind(d.id)?.name : w.arrangementKind(d.id)?.name;
	const count = things ? w.thingsOfKind(d.id).length : w.arrangementsOfKind(d.id).length;
	const to = Number(d.to);
	const losses = !things && to && w.arrangementKind(to) ? moveLosses(w, d.id, to) : [];
	const labels = w.labels();
	return ui.dialog(d.dialog, {
		values: { name: name ?? "kind" },
		submit: { label: "Delete", tone: "destructive" },
		children: [
			...errorText(d.error),
			{
				type: "text",
				text: things
					? `${plural(count, "thing is", "things are")} ${name}: choose the kind ${count === 1 ? "it moves" : "they move"} to.`
					: `${plural(count, "arrangement is", "arrangements are")} ${name}: choose the kind ${count === 1 ? "it moves" : "they move"} to. Each person or thing goes to the role of the same name there.`,
				tone: "muted",
			},
			ui.form(things ? "move-draft" : "move-arrangement-draft", { values: { to: d.to }, fields: { to: { placeholder: "Choose another kind…" } } }),
			...(losses.length
				? [
						{ type: "text", text: `${w.arrangementKind(to)!.name} has no place for ${losses.length === 1 ? "this one: it leaves its arrangement" : `these ${losses.length}: they leave their arrangements`}.`, tone: "warning" } satisfies Node,
						{ type: "list", id: "losses", items: losses.map((x) => ({ id: `${x.a.id}-${x.assignment.id}`, title: labels.get(x.assignment.thing) ?? "—", subtitle: `${x.role} in ${w.title(x.a, labels)}`, icon: "user-minus", ...itemColor(subjectColor(w, x.assignment.thing)) })) } satisfies Node,
					]
				: []),
		],
	});
}

/** How a kind of arrangement reads: "Insurer insures Insured", "Partners are partners" for one role, or its name and roles without a verb. */
const readsAs = (k: { name: string; verb: string; roles: { name: string }[] }) =>
	k.roles.length >= 2 && k.verb ? `${k.roles[0].name} ${k.verb} ${k.roles[1].name}` : k.roles.length === 1 && k.verb && k.roles[0].name.trim() ? `${pluralName(k.roles[0].name.trim())} ${k.verb}` : k.roles.length ? `${k.name}: ${listWords(k.roles.map((r) => r.name))}` : k.name;

/** A role's part, whether it's a party or the subject, what it takes and its shares, in words: "The lender · Party · takes any kind · holds shares, owning the subject". */
const roleWords = (w: World, r: RoleInput, means?: string) =>
	`${meaningPart(means, r.part) ? `${meaningPart(means, r.part)!.label} · ` : ""}${r.participation === "subject" ? "Subject, what it's about" : "Party"} · takes ${r.kinds.length ? listWords(r.kinds.map((x) => w.kind(x)?.name.toLowerCase() ?? "—"), "or") : "any kind"}${r.shares ? ` · holds shares${r.owns ? ", owning the subject" : ""}` : ""}`;

/** A kind of arrangement's row: its name, how it reads, its roles (with what they take) and how many arrangements are of it. */
function arrangementKindRow(w: World, k: ArrangementKind, facts: ReturnType<typeof kindFacts>, count: number): Row {
	return ui.row("arrangement-kinds", {
		id: String(k.id),
		facts,
		cells: {
			name: { text: k.name, icon: k.icon, dot: k.color },
			reads: readsAs(k),
			// Each role a pill in its color (picked in the dialog); hovering one says its place and what it takes.
			roles: { text: "", tags: k.roles.map((r) => ({ text: r.name, color: roleColor(k, r), tooltip: roleWords(w, r, k.means) })) },
			means: meaning(k.means)?.label ?? { text: NO_MEANING, tone: "muted" },
			count,
		},
	});
}

/** The kind dialog: New kind, or Edit, with its name, group, color and icon. */
function kindDialog(w: World, d: KindDraft, ctx: Context) {
	return ui.dialog("kind", {
		values: { title: d.id ? `Edit ${w.kind(d.id)?.name ?? "kind"}` : "New kind" },
		submit: { label: "Save" },
		children: [
			...errorText(d.error),
			ui.form("kind-draft", {
				values: { name: d.name, plural: d.plural, color: d.color, icon: iconValue(d.icon) },
				fields: { name: { placeholder: "Boat, Bank account, School…", autofocus: true }, plural: { placeholder: d.name || "Boats" }, icon: iconField(ctx) },
			}),
		],
	});
}

/** What the columns of a kind of arrangement's roles mean, on their heads. */
const ROLE_HEAD = {
	role: "What this place in the arrangement is called. The order is how it reads: between the first two. Drag a role by its grip to move it. Renaming a role renames it on every arrangement of this kind.",
	part: (noun: string) => `The part this role plays in ${noun}, so that other plugins know who is who whatever you call the role. Each part is played by one role. ${NO_MEANING}: a role of your own, which nothing else reads.`,
	place: "Party: one of the parties, like an insurer or a tenant. Subject: what the arrangement is about, like the car insured or the home leased. A role that plays a part is what its part is: a dash.",
	takes: "The kinds of people and things that can be put in this role. With none chosen, it takes any kind.",
	shares: "On: everyone in this role holds a percentage, like two owners at 60% and 40%. Together they hold at most 100%.",
	owns: "On: those percentages are ownership of the subject. At 60% and 40%, two owners own that much of the car. It needs Shares and a participant: a dash means this role can't own.",
	count: (kind: string) => `How many people and things are in this role today, across all your ${kind} arrangements. Removing the role takes them out of those arrangements; Save asks first.`,
};

/**
 * The kind of arrangement dialog: New kind of arrangement, or Edit. It starts with the kind as it
 * shows elsewhere (its color, icon and name) over how it reads; then its name, verb and icon;
 * then its roles: renamed, added, removed and dragged in place, each with its color, its place,
 * the kinds it takes, whether it holds shares and owns the subject, and how many are in it. Who
 * would leave with a removed role shows as it changes, and Save asks first.
 *
 * On a host with `ui.options-columns` the roles are a grid, a row each, with what each column
 * means on its head; with `ui.card-color` the kind's color is the dot of the first box; with
 * `ui.form-row` the name, verb and icon share a line. Older hosts draw the color's swatches and
 * each role's fields as rows of their own.
 */
function arrangementKindDialog(w: World, d: ArrangementKindDraft, ctx: Context) {
	const kind = d.id ? w.arrangementKind(d.id) : undefined;
	const losses = kind ? w.roleLosses(kind.id, d.roles) : [];
	const counts = new Map(kind ? kind.roles.map((r) => [r.id, w.templateUses(kind.id, r.id).filter((u) => w.current(u.assignment)).length]) : []);
	const meant = meaning(d.means);
	/** The part a role plays, when the kind's meaning has it. */
	const partOf = (r: RoleDraft) => meant?.parts.find((p) => p.id === r.part);
	// A kind that exists and whose meaning the draft changes: when it holds from is asked.
	const changed = !!kind && (kind.means ?? "") !== d.means;
	const facts = {
		...roleFacts(d.roles),
		...Object.fromEntries(d.roles.slice(0, ROLE_SLOTS.length).flatMap((r, i) => [...(r.participation === "subject" ? [[`subject${i + 1}`, true]] : []), ...(partOf(r) ? [[`played${i + 1}`, true]] : [])])),
		loses: losses.length > 0,
		...(meant && { meant: true, means: meant.id }),
		...(changed && { changed: true, ...(d.since === "from" && { sinceFrom: true }) }),
	};
	const labels = w.labels();
	const names = [...new Set(losses.map((l) => labels.get(l.assignment.thing) ?? "—"))];
	const people = names.length;
	const who = listWords(names.slice(0, 4));
	const arrangements = new Set(losses.map((l) => l.arrangement.id)).size;
	const gone = [...new Set(losses.map((l) => l.role))];
	const grid = ctx.capabilities.has("ui.options-columns");
	const dot = ctx.capabilities.has("ui.card-color");
	/** A role whose shares can be ownership: it holds shares and isn't the subject. */
	const canOwn = (r: RoleDraft) => r.shares && r.participation !== "subject";
	const slots = Object.fromEntries(
		d.roles.slice(0, ROLE_SLOTS.length).flatMap((r, i) => [
			...(meant ? [[`part${i + 1}`, partOf(r)?.id ?? NONE]] : []),
			...(partOf(r) ? [] : [[`place${i + 1}`, r.participation]]),
			[`takes${i + 1}`, tagsOf(r.kinds)],
			[`shares${i + 1}`, r.shares],
			...(canOwn(r) ? [[`owns${i + 1}`, r.owns]] : []),
		]),
	);
	// A role's choices are its kind's meaning's parts: picking one another role plays moves it here.
	const partOptions = [{ value: NONE, label: NO_MEANING }, ...(meant?.parts ?? []).map((p) => ({ value: p.id, label: p.label }))];
	const slotFields = Object.fromEntries(
		d.roles.slice(0, ROLE_SLOTS.length).flatMap((r, i) => [
			...(meant ? [[`part${i + 1}`, { label: grid ? `What ${r.name} is` : `In ${meant.noun}, ${r.name} is`, options: partOptions }]] : []),
			[`place${i + 1}`, { label: grid ? `${r.name}: party or subject` : `${r.name}: party or subject`, appearance: "segmented" }],
			[`takes${i + 1}`, { label: `${r.name} takes`, placeholder: "Any kind" }],
			[`shares${i + 1}`, { label: `${r.name} holds shares`, description: "Each one in it holds a percentage" }],
			...(canOwn(r) ? [[`owns${i + 1}`, { label: `${r.name} owns the subject`, description: "Its shares are ownership", indent: true }]] : []),
		]),
	);
	// Nothing to read yet without a name, unless a verb already joins two roles.
	const reads = d.name.trim() || (d.verb.trim() && (d.roles.length >= 2 || (d.roles.length === 1 && d.roles[0].name.trim()))) ? readsAs(d) : "";
	const sentence: Node = reads ? { type: "text", text: `${reads}.` } : { type: "text", text: "With a verb in Reads as, it reads between its first two roles: Insurer insures Insured. With one role, as what those in it are: Partners are partners.", tone: "muted" };
	const boxed = ctx.capabilities.has("ui.card-boxed") && { boxed: true };
	// What the meaning is, then what its roles still have to say (as Save would refuse it).
	let unmet = "";
	try {
		checkMeaning(d.means || undefined, d.roles);
	} catch (e) {
		unmet = e instanceof Error ? e.message : "";
	}
	const was = meaning(kind?.means);
	const used = kind ? w.arrangementsOfKind(kind.id).length : 0;
	const understood: Node[] = [
		...(meant ? [{ type: "text", text: `${nounStart(meant)}: ${meant.summary.charAt(0).toLowerCase()}${meant.summary.slice(1)} Other plugins can rely on it, whatever you name the kind and its roles.`, tone: "muted" } satisfies Node] : []),
		...(meant && unmet ? [{ type: "text", text: unmet, tone: "warning" } satisfies Node] : []),
		...(changed && was && used ? [{ type: "text", text: `${plural(used, `${kind!.name.toLowerCase()} arrangement`)} ${used === 1 ? "is" : "are"} no longer understood as ${was.noun}${meant ? `, but as ${meant.noun}` : ""}.`, tone: "warning" } satisfies Node] : []),
	];
	return ui.dialog("arrangement-kind", {
		values: { title: kind ? `Edit ${kind.name}` : "New kind of arrangement" },
		facts,
		// The roles' grid needs the room.
		...(grid && { wide: true }),
		submit: { label: "Save", ...(losses.length && { confirm: `${who}${people > 4 ? " and others" : ""} ${people === 1 ? "leaves" : "leave"} ${plural(arrangements, `${kind!.name.toLowerCase()} arrangement`)}: ${listWords(gone)} ${gone.length === 1 ? "is" : "are"} removed. Save anyway?` }) },
		children: [
			...errorText(d.error),
			dot
				? // The kind as it shows everywhere else: its color (the dot, which picks it), its icon and its name, over how it reads.
					({ type: "card", id: "kind-reads", title: d.name.trim() || "New kind", icon: d.icon, color: { form: "arrangement-kind-draft", field: "color" }, ...boxed, children: [sentence] } satisfies Node)
				: // How an arrangement of this kind reads, first and apart from the fields, as a term's dialog says its type.
					({ type: "card", id: "kind-reads", title: "How it reads", tone: "info", ...boxed, children: [sentence] } satisfies Node),
			ui.form("arrangement-kind-draft", {
				values: { name: d.name, verb: d.verb, color: d.color, icon: iconValue(d.icon), means: d.means || NONE },
				fields: { name: { placeholder: "Guardianship, Tutoring…", autofocus: true }, verb: { placeholder: "insures, owns, rents to…" }, icon: iconField(ctx) },
				// Hosts without `ui.form-row` get the fields as rows (the SDK takes it out).
				appearance: "row",
			}),
			...understood,
			withKeyColors(ROLE_SLOTS.map((_, i) => `takes${i + 1}`), (key) => w.kind(Number(key))?.color, ui.form("arrangement-kind-roles", {
				facts,
				values: {
					// A changed meaning: since when, before the roles and their parts.
					...(changed && { since: d.since, ...(d.since === "from" && { from: d.from }) }),
					roles: d.roles.map((r, i) => ({
						key: r.key,
						text: r.name,
						color: roleColor(d, r),
						...(kind && { count: r.id !== undefined ? (counts.get(r.id) ?? 0) : 0 }),
						// Its fields in its row of the grid, and why it has no Owns switch.
						...(grid &&
							i < ROLE_SLOTS.length && {
								cells: { ...(meant && { part: `part${i + 1}` }), ...(!partOf(r) && { place: `place${i + 1}` }), takes: `takes${i + 1}`, shares: `shares${i + 1}`, ...(canOwn(r) && { owns: `owns${i + 1}` }) },
								...((!canOwn(r) || partOf(r)) && {
									blank: {
										...(!canOwn(r) && { owns: r.participation === "subject" ? "The subject is what's owned" : "Needs Shares first" }),
										// Its part decides it: said in the dash's tooltip.
										...(partOf(r) && { place: `${r.participation === "subject" ? "Subject" : "Party"}: ${partWords(partOf(r)!)} always is` }),
									},
								}),
							}),
					})),
					...slots,
				},
				fields: {
					roles: grid
						? {
								colors: true,
								reorder: true,
								placeholder: "Add role",
								description: `Every ${d.name.trim().toLowerCase() || "such"} arrangement has these roles. Hover or tap a column's name for what it means.`,
								textColumn: { label: "Role", tooltip: ROLE_HEAD.role },
								columns: [
									...(meant ? [{ id: "part", label: `In ${meant.noun}, this is`, tooltip: ROLE_HEAD.part(meant.noun) }] : []),
									{ id: "place", label: "Party or Subject", tooltip: ROLE_HEAD.place },
									{ id: "takes", label: "Takes", tooltip: ROLE_HEAD.takes },
									{ id: "shares", label: "Shares", tooltip: ROLE_HEAD.shares, align: "center" },
									{ id: "owns", label: "Owns", tooltip: ROLE_HEAD.owns, align: "center" },
								],
								...(kind && { countColumn: { label: "In it", tooltip: ROLE_HEAD.count(kind.name.toLowerCase()) } }),
							}
						: { colors: true, reorder: true, placeholder: "Add role", description: `Every ${d.name.trim().toLowerCase() || "such"} arrangement has these, in this order: it reads between the first two.${kind ? " Renaming one renames it on all of them; the number is who is in it now." : ""}` },
					...slotFields,
					...(changed && { since: { label: meant ? `Since when is it ${meant.noun}?` : `Since when is it no longer ${was?.noun ?? "that"}?`, appearance: "segmented" } }),
				},
			})),
			...(losses.length
				? [
						{ type: "text", text: `Removing ${listWords([...new Set(losses.map((l) => l.role))])} takes ${plural(losses.length, "person or thing", "people and things")} out of ${plural(new Set(losses.map((l) => l.arrangement.id)).size, `${kind!.name.toLowerCase()} arrangement`)}, now or before:`, tone: "warning" } satisfies Node,
						{ type: "list", id: "losses", items: losses.map((l) => ({ id: `${l.arrangement.id}-${l.assignment.id}`, title: labels.get(l.assignment.thing) ?? "—", subtitle: `${l.role} in ${w.title(l.arrangement, labels)}`, icon: "user-minus", ...itemColor(subjectColor(w, l.assignment.thing)) })) } satisfies Node,
					]
				: []),
		],
	});
}

export function settingsPage(w: World, ctx: Context, draft: Draft | undefined): Node {
	const kinds = w.kinds();
	const things = w.things();
	const arrangementKinds = w.arrangementKinds();
	const arrangements = w.arrangements();
	return {
		type: "page",
		summary: `${plural(kinds.length, "kind")} · ${plural(arrangementKinds.length, "kind")} of arrangement`,
		...catalogs(w, ctx),
		children: [
			{
				type: "card",
				id: "kinds",
				title: "Kinds of people & things",
				description: "What each person, thing or place is, with a color and an icon, in the order People & things groups them.",
				actions: [ui.action("new-kind")],
				children: [
					{
						type: "table",
						id: "kinds",
						columns: [
							{ key: "name", title: "Kind", grow: true, minWidth: 160 },
							// On a phone the group joins the row's second line; the roles, long and optional, go.
							{ key: "group", title: "Group", width: 120, optional: true, fold: true },
							{ key: "roles", title: "Only for roles", width: 320, optional: true },
							{ key: "count", title: "Things", align: "right", width: 70, fold: true },
						],
						actions: ui.rowActions("kinds"),
						rows: kinds.map((k, i) => {
							const count = things.filter((t) => t.kind === k.id).length;
							return kindRow(w, k, kindFacts(count > 0, i === 0, i === kinds.length - 1), count);
						}),
						empty: { title: "No kinds", icon: "shapes" },
					},
				],
			},
			{
				type: "card",
				id: "arrangement-kinds",
				title: "Kinds of arrangement",
				description: "How each reads, its roles, which every arrangement of it has, and what it is understood as: what other plugins can rely on, whatever you name it.",
				actions: [ui.action("new-arrangement-kind")],
				children: [
					{
						type: "table",
						id: "arrangement-kinds",
						columns: [
							{ key: "name", title: "Kind", grow: true, minWidth: 160 },
							// Short of room how it reads (its roles in words) goes first, to the row's second line; on a phone the pills and the count go too.
							{ key: "reads", title: "Reads as", width: 220, optional: true, priority: 10, fold: true },
							{ key: "roles", title: "Roles", width: 220, optional: true },
							{ key: "means", title: "Understood as", width: 150, optional: true },
							{ key: "count", title: "Arrangements", align: "right", width: 110, optional: true },
						],
						actions: ui.rowActions("arrangement-kinds"),
						rows: arrangementKinds.map((k, i) => {
							const count = arrangements.filter((a) => a.kind === k.id).length;
							return arrangementKindRow(w, k, kindFacts(count > 0, i === 0, i === arrangementKinds.length - 1), count);
						}),
						empty: { title: "No kinds of arrangement", icon: "link" },
					},
				],
			},
		],
		...(draft?.dialog === "kind" && { dialog: kindDialog(w, draft, ctx) }),
		...(draft?.dialog === "arrangement-kind" && { dialog: arrangementKindDialog(w, draft, ctx) }),
		...((draft?.dialog === "kind-delete" || draft?.dialog === "arrangement-kind-delete") && { dialog: moveDialog(w, draft) }),
	};
}

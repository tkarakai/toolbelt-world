// "Remind me when…": World coordinates the reminder tasks for everything that comes from an
// arrangement's terms (docs/architecture.md, "Reminders"). The person switches a reminder on once for
// a commitment schedule (each due date), a service interval (each due point), an arrangement's last
// day to cancel or its end, or a document's expiry; World then makes one task in OnTrack per
// occurrence or deadline, `days` before it's due, about the occurrence, the arrangement or the thing,
// with a link policy (`tasks` 1.3) so OnTrack settles, cancels and moves it as World's facets say.
// Each task made is kept on the reminder, so none is made twice, across restarts too. Turning a
// reminder off stops future tasks and leaves the ones made alone.
import { ServiceCallError, type Context, type LinkPolicy } from "@toolbelt/sdk";
import { documentDateId, renewalDates } from "./facets";
import { dateWords, type World } from "./model";
import { moneyKey, OCCURRENCE_TERMS, SCHEDULE, termOccurrences, type Occurrence } from "./occurrences";
import type { PaidView } from "./obligations";
import { Invalid, type Current } from "./store";
import { shiftDate } from "./terms";
import { Tasks } from "./services";

export const REMINDER = "reminder";
/** What a reminder is for: each occurrence of a term, an arrangement's last day to cancel or end, a document's expiry. */
export const REMINDER_FOR = ["occurrences", "cancel-by", "ends", "expires"] as const;
export type ReminderFor = (typeof REMINDER_FOR)[number];
/** The days before a reminder's task comes, by default: 5 before a payment, 30 before an expiry, the day itself otherwise. */
export const DEFAULT_DAYS: Record<ReminderFor, number> = { occurrences: 5, "cancel-by": 14, ends: 30, expires: 30 };
export const MAX_DAYS = 366;
/** A deadline World was off for still gets its task this many days after it passed. */
export const GRACE_DAYS = 7;
/** The tasks a reminder keeps, newest last: older ones are long settled. */
export const KEPT_TASKS = 400;
/** How often World looks for reminders coming due while it runs (and at each day's start). */
export const REMINDER_CHECK_MS = 60 * 60 * 1000;

/**
 * A task World made, or is making (`pending`: asked, answer not yet kept), for one deadline (`key`:
 * the occurrence id, or `cancel-by:<date>`, `ends:<date>`, `doc-<id>:<date>`).
 */
export type ReminderTask = { key: string; due: string; title: string; asked: number; pending?: boolean; task?: string; number?: number; policy?: boolean };
/**
 * A reminder: on what (`target`: the term for occurrences, the arrangement for cancel-by and ends,
 * the document for expires), how many `days` before, whether it's on (`active`), since when
 * (`since`: deadlines before the day it was last turned on get no task) and the tasks made.
 */
export type ReminderState = { target: number; for: ReminderFor; days: number; active: boolean; since: string; tasks: ReminderTask[] };
export type Reminder = Current<ReminderState>;

/** One deadline a reminder makes a task for. */
export type Deadline = { key: string; due: string; title: string; about: string; date: string; label: string; notes: string; occurrence?: Occurrence };

export function reminders(w: World): Reminder[] {
	return w.store.all<ReminderState>(REMINDER);
}
export function reminderOf(w: World, target: number, kind: ReminderFor): Reminder | undefined {
	return reminders(w).find((r) => r.target === target && r.for === kind);
}

/** What a reminder can be on, checked: a schedule or interval term, an arrangement with that date, a document with an expiry. */
function checkTarget(w: World, target: number, kind: ReminderFor) {
	if (kind === "occurrences") {
		const t = w.term(target);
		if (!t || !(OCCURRENCE_TERMS as readonly string[]).includes(t.type)) throw new Invalid("Reminders are for a commitment schedule's due dates and a service interval's due points.");
	} else if (kind === "expires") {
		if (!w.store.get(DOCUMENT_TYPE, target)) throw new Invalid("That document is no longer here.");
	} else if (!w.arrangement(target)) throw new Invalid("That arrangement is no longer here.");
}
const DOCUMENT_TYPE = "document";

/** Turns a reminder on (with its days before) or off: one record per target and kind, a revision per change. */
export function setReminder(w: World, target: number, kind: ReminderFor, active: boolean, days: number): Reminder {
	if (!Number.isInteger(days) || days < 0 || days > MAX_DAYS) throw new Invalid(`Days before: a whole number from 0 to ${MAX_DAYS}.`);
	const had = reminderOf(w, target, kind);
	if (!had) {
		if (!active) throw new Invalid("There's no reminder to turn off.");
		checkTarget(w, target, kind);
		return w.store.add<ReminderState>(REMINDER, { target, for: kind, days, active, since: w.today(), tasks: [] }, w.now());
	}
	if (active) checkTarget(w, target, kind);
	const since = active && !had.active ? w.today() : had.since;
	return w.store.change<ReminderState>(REMINDER, had.id, { days, active, since }, w.now())!.after;
}

/** How a reminder reads: "5 days before each due date", "When due", "30 days before it expires". */
export function reminderWords(r: Pick<ReminderState, "for" | "days">, service = false): string {
	const n = r.days;
	const before = n === 0 ? "" : `${n} ${n === 1 ? "day" : "days"} before`;
	switch (r.for) {
		case "occurrences":
			return service ? (n ? `${before} each due point` : "When due") : n ? `${before} each due date` : "On each due date";
		case "cancel-by":
			return n ? `${before} the last day to cancel` : "On the last day to cancel";
		case "ends":
			return n ? `${before} it ends` : "On the day it ends";
		case "expires":
			return n ? `${before} it expires` : "On the day it expires";
	}
}

/**
 * The link policy a reminder's task gets: cancel when its record goes, due on its date, and, for an
 * occurrence (date `due`), settle with its outcome. Arrangements and things have no status facet,
 * so their tasks' policies name no outcomes (OnTrack shows those as "Follow it").
 */
export const policyFor = (date: string): LinkPolicy => ({ ...(date === "due" && { outcomes: ["succeeded", "failed", "canceled"] }), cancelWhen: ["archived", "deleted", "ended"], due: { date, daysBefore: 0 }, mirror: true });

/** A reminder's deadlines due from `from` to `to` (inclusive), soonest first. A target that's gone has none. */
export function deadlines(w: World, r: ReminderState, from: string, to: string): Deadline[] {
	const inRange = (d: string) => d >= from && d <= to;
	if (r.for === "occurrences") {
		const t = w.term(r.target);
		const a = t && w.arrangement(t.arrangement);
		if (!t || !a) return [];
		const title = w.title(a);
		const self = w.selfId();
		return termOccurrences(w, t, from, to, false).map((o) => {
			// "Pay Rent, Jan 2027" when Me pays it, "Rent, Jan 2027 paid?" when Me is paid, else its name.
			let name = o.label;
			if (o.type === SCHEDULE) {
				const seg = t.timeline.find((s) => (s.from === "" || s.from <= o.date) && (s.until === "" || o.date < s.until))?.fields;
				const holds = (role: unknown) => typeof role === "number" && a.assignments.some((s) => s.role === role && s.thing === self && (s.from === "" || s.from <= o.date) && (s.to === "" || s.to >= o.date));
				name = holds(seg?.debtor) ? `Pay ${o.label}` : holds(seg?.creditor) ? `Check ${o.label} is paid` : o.label;
			}
			return { key: o.id, due: o.date, title: name, about: o.id, date: "due", label: o.label, notes: `From World: ${o.label}, due ${dateWords(o.date)} (${title}).`, occurrence: o };
		});
	}
	if (r.for === "expires") {
		const d = w.documents().find((x) => x.id === r.target);
		if (!d || !d.expires || !inRange(d.expires)) return [];
		const thing = w.thing(d.thing);
		return [{ key: `doc-${d.id}:${d.expires}`, due: d.expires, title: `Renew ${d.title}`, about: String(d.thing), date: documentDateId(d), label: `${d.title} expires`, notes: `From World: ${d.title}${thing ? ` (${thing.name})` : ""} expires ${dateWords(d.expires)}.` }];
	}
	const a = w.arrangement(r.target);
	if (!a) return [];
	const title = w.title(a);
	if (r.for === "ends") return a.ends && inRange(a.ends) ? [{ key: `ends:${a.ends}`, due: a.ends, title: `${title} ends`, about: String(a.id), date: "ends", label: "Ends", notes: `From World: ${title} ends ${dateWords(a.ends)}.` }] : [];
	const { cancelBy } = renewalDates(w, a);
	return cancelBy && inRange(cancelBy) ? [{ key: `cancel-by:${cancelBy}`, due: cancelBy, title: `Cancel ${title} or let it renew`, about: String(a.id), date: "cancel-by", label: "Last day to cancel", notes: `From World: the last day to cancel ${title} before it renews is ${dateWords(cancelBy)}.` }] : [];
}

/** The next deadline of a reminder from today (within a year and a half), with the task made for it, if any: for the drawer. */
export function nextDeadline(w: World, r: Reminder): { deadline: Deadline; task?: ReminderTask } | undefined {
	const today = w.today();
	const list = deadlines(w, r, today, shiftDate(today, 550, "days")).filter((d) => !d.occurrence?.done);
	const d = list[0];
	return d && { deadline: d, task: r.tasks.find((t) => t.key === d.key) };
}

/** What the coordinator needs: the World, whether occurrences are paid (Money), and the clock. */
export type ReminderDeps = { world: () => World; paid: (ctx: Context, keys: string[]) => Promise<PaidView>; now: () => number };

/**
 * Makes the tasks reminders are due to make, one run at a time: a run asked for while one is under
 * way runs again after it. Each task is first kept as pending, then made, then kept with its id: a
 * pending one found after a restart is looked for among OnTrack's tasks about its subject before it
 * is made again, so a task is never made twice.
 */
export class ReminderRunner {
	private running: Promise<void> | undefined;
	private again = false;
	/** What the last run couldn't do, for the drawer (OnTrack's refusal). */
	problem: string | undefined;

	constructor(private readonly deps: ReminderDeps) {}

	/** Runs now, or once more after the run under way. */
	run(ctx: Context): Promise<void> {
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = (async () => {
			do {
				this.again = false;
				try {
					await this.once(ctx);
				} catch (e) {
					this.problem = e instanceof Error ? e.message : String(e);
				}
			} while (this.again);
		})().finally(() => (this.running = undefined));
		return this.running;
	}

	/** The tasks every active reminder is due to make now. */
	private async once(ctx: Context) {
		if (!Tasks.status(ctx).available) return;
		const w = this.deps.world();
		const today = w.today();
		let problem: string | undefined;
		let asked = false;
		for (const r0 of reminders(w)) {
			if (!r0.active) continue;
			const due = deadlines(w, r0, shiftDate(today, -GRACE_DAYS, "days"), shiftDate(today, r0.days, "days")).filter((d) => d.due >= r0.since && !d.occurrence?.done);
			if (!due.length) continue;
			// A schedule's occurrence already paid, or canceled, needs no reminder.
			const keys = due.flatMap((d) => (d.occurrence?.type === SCHEDULE ? [moneyKey(d.occurrence.term, d.occurrence.date)] : []));
			const money = keys.length ? await this.deps.paid(ctx, keys) : undefined;
			for (const d of due) {
				const r = w.store.get<ReminderState>(REMINDER, r0.id);
				if (!r || !r.active) break;
				const had = r.tasks.find((t) => t.key === d.key);
				if (had && !had.pending) continue;
				if (d.occurrence?.type === SCHEDULE && money?.available) {
					const p = money.paid.get(moneyKey(d.occurrence.term, d.occurrence.date));
					if (p && p.status.state !== "open") continue;
				}
				problem = (await this.make(ctx, r, d, had)) ?? problem;
				asked = true;
			}
		}
		// The drawers show each reminder's next task and what couldn't be done.
		if (asked || problem !== this.problem) ctx.invalidate();
		this.problem = problem;
	}

	/** Makes one deadline's task, keeping it pending first; a pending one is looked for in OnTrack before it's made again. */
	private async make(ctx: Context, r: Reminder, d: Deadline, pending: ReminderTask | undefined): Promise<string | undefined> {
		const w = this.deps.world();
		const keep = (task: ReminderTask | undefined) => {
			const now = w.store.get<ReminderState>(REMINDER, r.id);
			if (!now) return;
			const others = now.tasks.filter((t) => t.key !== d.key);
			w.store.change<ReminderState>(REMINDER, r.id, { tasks: [...others, ...(task ? [task] : [])].slice(-KEPT_TASKS) }, this.deps.now());
		};
		if (pending) {
			// Asked before, answer not kept (World stopped, or OnTrack didn't answer in time): OnTrack may have made it.
			try {
				const found = (await new Tasks(this.deps.now, () => {}).about(ctx, d.about)).find((t) => t.title === pending.title);
				if (found) {
					const { pending: _, ...made } = pending;
					keep({ ...made, task: found.id, number: found.number });
					return undefined;
				}
			} catch {
				return "OnTrack couldn't say whether a reminder's task was made: World asks again later."; // Never twice.
			}
		}
		const policy = Tasks.policies(ctx);
		const entry: ReminderTask = { key: d.key, due: d.due, title: d.title, asked: this.deps.now(), pending: true, policy };
		keep(entry);
		try {
			const subject = policy ? { id: d.about, policy: policyFor(d.date) } : d.about;
			const res = await ctx.services.call<{ id?: unknown; number?: unknown }>("tasks", "create", { title: d.title, subjects: [subject], due: d.due, notes: d.notes });
			keep({ key: d.key, due: d.due, title: d.title, asked: entry.asked, policy, task: typeof res?.id === "string" ? res.id : String(res?.number ?? ""), ...(typeof res?.number === "number" && { number: res.number }) });
		} catch (e) {
			const code = e instanceof ServiceCallError ? e.code : "failed";
			// No answer: it may have been made, so it stays pending and is looked for next run. Refused: try again later.
			if (code !== "timeout") keep(undefined);
			return code === "invalid" && e instanceof Error ? `OnTrack didn't make “${d.title}”: ${e.message}` : `OnTrack didn't make “${d.title}” (${code}).`;
		}
		return undefined;
	}
}

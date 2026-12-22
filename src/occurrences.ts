// Occurrences: one per due point of a commitment-schedule, deposit or service-interval term
// (docs/architecture.md, "Occurrences"). A commitment schedule's are its repeat rule's dates in each
// segment, within the arrangement's start and end; a deposit's are its payment on its due date and,
// for a refundable one with a return window, its return after the arrangement ends; a service
// interval's follow World's events: each event about the arrangement or its subject whose title
// contains what's due opens the next due point, which the next such event completes (the first
// counts from the term's Count from date). Pure reads of a World: nothing here is kept.
import { formatMonth, nextOccurrence, occurrences as ruleDates, type Recurrence } from "@toolbelt/sdk";
import { realDate } from "./format";
import { dateWords, type Arrangement, type Event, type Term, type World } from "./model";
import { shiftDate } from "./terms";

export const SCHEDULE = "commitment-schedule";
export const SERVICE = "service-interval";
export const DEPOSIT = "deposit";
/** The types of term whose due points are occurrences. */
export const OCCURRENCE_TERMS = [SCHEDULE, SERVICE, DEPOSIT] as const;
/** The types of term a reminder can be set with, as the term is added. */
export const REMINDED_TERMS = [...OCCURRENCE_TERMS, "renewal", "notice-period"] as const;
/**
 * What a new term's reminder is for: a schedule's, a deposit's or a service interval's own
 * occurrences; a renewal's last day to cancel and a notice period's last day to give notice, which
 * are its arrangement's.
 */
export function termReminder(type: string): "occurrences" | "cancel-by" | "notice-by" | undefined {
	return (OCCURRENCE_TERMS as readonly string[]).includes(type) ? "occurrences" : type === "renewal" ? "cancel-by" : type === "notice-period" ? "notice-by" : undefined;
}
export type OccurrenceTerm = (typeof OCCURRENCE_TERMS)[number];
/** How far back and ahead `subjects.list` answers occurrences, in days from today. */
export const OCCURRENCE_PAST_DAYS = 60;
export const OCCURRENCE_AHEAD_DAYS = 90;

/**
 * An occurrence's id, as `subjects` answers it: `o<termId>-<YYYYMMDD>`. It maps one to one to Money's
 * schedule occurrence key `world:<termId>:<YYYY-MM-DD>` (`moneyKey`, `fromMoneyKey`).
 */
export const occurrenceId = (term: number, date: string) => `o${term}-${date.replace(/-/g, "")}`;
const ID = /^o(\d{1,18})-(\d{4})(\d{2})(\d{2})$/;
/** An occurrence id's term and date, or undefined when it isn't one. */
export function parseOccurrenceId(id: string): { term: number; date: string } | undefined {
	const m = ID.exec(id);
	const date = m && `${m[2]}-${m[3]}-${m[4]}`;
	return m && date && realDate(date) ? { term: Number(m[1]), date } : undefined;
}
/** Money's key for a payment's occurrence, a commitment schedule's or a deposit's (Money's `occurrenceKey`). */
export const moneyKey = (term: number, date: string) => `world:${term}:${date}`;
/** The occurrence id for one of Money's keys, or undefined when it isn't one. */
export function fromMoneyKey(key: string): string | undefined {
	const m = /^world:(\d{1,18}):(\d{4}-\d{2}-\d{2})$/.exec(key);
	return m && realDate(m[2]) ? occurrenceId(Number(m[1]), m[2]) : undefined;
}

/**
 * One due point. `done`: for a service interval, the event that completed it (the next matching
 * one); payments (a commitment schedule's, a deposit's) learn whether they're paid from Money.
 * A payment says which role pays which (`pays`, `receives`: role ids), how much when its term
 * says (`amount` in minor units of `currency`; a variable schedule's estimate is `estimate`),
 * whether it's paid by itself (`autopay`), and, when its term gives days of grace, the last day
 * it's still on time (`lateAfter`).
 */
export type Occurrence = {
	id: string;
	term: number;
	type: OccurrenceTerm;
	arrangement: number;
	date: string;
	label: string;
	termName: string;
	done?: { event: number; date: string };
	pays?: number;
	receives?: number;
	amount?: number;
	estimate?: number;
	currency?: string;
	autopay?: boolean;
	lateAfter?: string;
};
/** Whether an occurrence is money due (Money says whether it's paid), not a service. */
export const isPayment = (o: Pick<Occurrence, "type">) => o.type !== SERVICE;

/** "Jan 2027": part of an occurrence's name, the same in every region (the SDK's `formatMonth`), as Money names it too. */
export const shortMonth = (date: string) => formatMonth({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) });

/** A commitment schedule's occurrence as Money names it: "Rent, Jan 2027" (the day for weekly and daily, the name alone for once). */
export function scheduleLabel(name: string, recurrence: Recurrence | null, date: string): string {
	if (!recurrence) return name;
	return `${name}, ${recurrence.freq === "monthly" || recurrence.freq === "yearly" ? shortMonth(date) : dateWords(date)}`;
}

/** A service interval's due point: "Car service 2027" for a yearly or longer repeat, else "Car service, Aug 2027". */
export function serviceLabel(what: string, recurrence: Recurrence, date: string): string {
	const yearly = recurrence.freq === "yearly" || (recurrence.freq === "monthly" && recurrence.interval >= 12);
	return yearly ? `${what} ${date.slice(0, 4)}` : `${what}, ${shortMonth(date)}`;
}

const isRule = (v: unknown): v is Recurrence => !!v && typeof v === "object" && typeof (v as Recurrence).freq === "string";
const later = (x: string, y: string) => (y > x ? y : x);
const sooner = (x: string, y: string) => (!x ? y : !y ? x : y < x ? y : x);

/** A commitment schedule's due dates in [lo, hi] (both inclusive), each from the segment that holds it, within the arrangement's start and end. */
export function scheduleDates(t: Term, a: Arrangement, lo: string, hi: string): string[] {
	const out: string[] = [];
	for (const s of t.timeline) {
		const due = typeof s.fields.due === "string" ? s.fields.due : "";
		if (!due) continue;
		const rule = s.fields.recurrence;
		const from = [lo, s.from, a.starts].reduce(later, "");
		const until = [hi, s.until ? shiftDate(s.until, -1, "days") : "", a.ends].reduce(sooner, "");
		if (from > until) continue;
		if (!isRule(rule)) {
			if (due >= from && due <= until) out.push(due);
			continue;
		}
		const after = from > due ? shiftDate(from, -1, "days") : undefined;
		for (const d of ruleDates(rule, due, { ...(after && { after }), limit: 1000 })) {
			if (d > until) break;
			if (d >= from) out.push(d);
		}
	}
	return [...new Set(out)].sort();
}

/** The events that count for a service interval: about the arrangement or its subject, their title containing what's due; oldest first, one a day. */
export function serviceEvents(w: World, a: Arrangement, what: string): Event[] {
	const words = what.trim().toLowerCase();
	if (!words) return [];
	const subject = w.subjectThings(a);
	const seen = new Set<string>();
	return w
		.events()
		.filter((h) => h.title.toLowerCase().includes(words) && h.involved.some((id) => id === a.id || subject.includes(id)))
		.reverse()
		.filter((h) => !seen.has(h.date) && (seen.add(h.date), true));
}

/**
 * A service interval's due points: after each matching event, the repeat's next date from it (from
 * the segment holding that day, else the one in effect today). Each but the last is done by the next
 * event. Before the first event, the term's Count from date opens one the same way, which that
 * event completes. Without a repeat (a reading alone), or with neither an event nor a Count from
 * date, there are none.
 */
export function serviceOccurrences(w: World, t: Term, a: Arrangement): Occurrence[] {
	const now = t.timeline[w.currentSegment(t)]?.fields ?? {};
	const events = serviceEvents(w, a, String(now.what ?? ""));
	const out: Occurrence[] = [];
	const from = typeof now.from === "string" && realDate(now.from) ? now.from : "";
	if (from && isRule(now.recurrence) && !(events[0] && events[0].date <= from)) {
		const date = nextOccurrence(now.recurrence, from, from);
		const first = events[0];
		if (date) out.push({ id: occurrenceId(t.id, date), term: t.id, type: SERVICE, arrangement: a.id, date, label: serviceLabel(String(now.what), now.recurrence, date), termName: t.name, ...(first && { done: { event: first.id, date: first.date } }) });
	}
	events.forEach((h, i) => {
		const at = w.segmentOn(t.timeline, h.date);
		const f = t.timeline[at >= 0 ? at : w.currentSegment(t)].fields;
		if (!isRule(f.recurrence)) return;
		const date = nextOccurrence(f.recurrence, h.date, h.date);
		if (!date) return;
		const next = events[i + 1];
		out.push({ id: occurrenceId(t.id, date), term: t.id, type: SERVICE, arrangement: a.id, date, label: serviceLabel(String(f.what), f.recurrence, date), termName: t.name, ...(next && { done: { event: next.id, date: next.date } }) });
	});
	// Two events close together can open the same day: the later one counts.
	return [...new Map(out.map((o) => [o.id, o])).values()];
}

function scheduleOccurrence(t: Term, a: Arrangement, date: string): Occurrence {
	const at = t.timeline.findIndex((s) => (s.from === "" || s.from <= date) && (s.until === "" || date < s.until));
	const f = t.timeline[Math.max(0, at)].fields;
	const role = (v: unknown) => (typeof v === "number" ? v : undefined);
	return {
		id: occurrenceId(t.id, date),
		term: t.id,
		type: SCHEDULE,
		arrangement: a.id,
		date,
		label: scheduleLabel(t.name, isRule(f.recurrence) ? f.recurrence : null, date),
		termName: t.name,
		pays: role(f.debtor),
		receives: role(f.creditor),
		...(typeof f.amount === "number" && !f.variable && { amount: f.amount }),
		...(typeof f.estimate === "number" && f.variable === true && { estimate: f.estimate }),
		currency: String(f.currency ?? ""),
		...(f.autopay === true && { autopay: true }),
		// With days of grace, it's on time through that many days after it's due.
		...(typeof f.graceDays === "number" && f.graceDays > 0 && { lateAfter: shiftDate(date, f.graceDays, "days") }),
	};
}

/** What a deposit's occurrences are named: its payment by the term's name ("Deposit"), its return "Deposit return". */
export const depositReturnName = (name: string) => `${name} return`;

/**
 * A deposit's money, from the segment in effect today: its payment on its due date (who paid it
 * pays who holds it) and, for a refundable one with a return window on an arrangement with an end,
 * its return that many days after the end (the holder pays it back). Neither is cut to the
 * arrangement's dates: a deposit is due before a lease starts and comes back after it ends.
 */
export function depositOccurrences(w: World, t: Term, a: Arrangement): Occurrence[] {
	const f = t.timeline[w.currentSegment(t)]?.fields;
	if (!f || typeof f.amount !== "number" || typeof f.holder !== "number" || typeof f.payer !== "number") return [];
	const one = (date: string, label: string, pays: number, receives: number): Occurrence => ({ id: occurrenceId(t.id, date), term: t.id, type: DEPOSIT, arrangement: a.id, date, label, termName: t.name, pays, receives, amount: f.amount as number, currency: String(f.currency ?? "") });
	const paid = typeof f.due === "string" && realDate(f.due) ? f.due : "";
	const back = f.refundable === true && typeof f.returnDays === "number" && a.ends ? shiftDate(a.ends, f.returnDays, "days") : "";
	return [...(paid ? [one(paid, t.name, f.payer, f.holder)] : []), ...(back && back !== paid ? [one(back, depositReturnName(t.name), f.holder, f.payer)] : [])];
}

/** A term's occurrences due in [lo, hi]; with `open`, a service interval's open due point too, whenever it is. */
export function termOccurrences(w: World, t: Term, lo: string, hi: string, open = false): Occurrence[] {
	const a = w.arrangement(t.arrangement);
	if (!a) return [];
	if (t.type === SCHEDULE) return scheduleDates(t, a, lo, hi).map((d) => scheduleOccurrence(t, a, d));
	if (t.type === SERVICE) return serviceOccurrences(w, t, a).filter((o) => (o.date >= lo && o.date <= hi) || (open && !o.done));
	if (t.type === DEPOSIT) return depositOccurrences(w, t, a).filter((o) => o.date >= lo && o.date <= hi);
	return [];
}

/** Every occurrence `subjects.list` answers: due from `OCCURRENCE_PAST_DAYS` ago to `OCCURRENCE_AHEAD_DAYS` ahead, and each service interval's open one. */
export function occurrencesNow(w: World, terms = w.terms()): Occurrence[] {
	const today = w.today();
	const lo = shiftDate(today, -OCCURRENCE_PAST_DAYS, "days");
	const hi = shiftDate(today, OCCURRENCE_AHEAD_DAYS, "days");
	return terms.flatMap((t) => termOccurrences(w, t, lo, hi, true)).sort((x, y) => x.date.localeCompare(y.date) || x.term - y.term);
}

/** The occurrence an id names, when its term still has a due point on that day; else undefined (deleted or never). */
export function occurrenceOf(w: World, id: string): Occurrence | undefined {
	const p = parseOccurrenceId(id);
	const t = p && w.term(p.term);
	if (!p || !t) return undefined;
	const a = w.arrangement(t.arrangement);
	if (!a) return undefined;
	if (t.type === SCHEDULE) return scheduleDates(t, a, p.date, p.date).length ? scheduleOccurrence(t, a, p.date) : undefined;
	if (t.type === SERVICE) return serviceOccurrences(w, t, a).find((o) => o.id === id);
	if (t.type === DEPOSIT) return depositOccurrences(w, t, a).find((o) => o.id === id);
	return undefined;
}

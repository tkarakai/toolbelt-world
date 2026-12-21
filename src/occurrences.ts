// Occurrences: one per due point of a commitment-schedule or service-interval term (docs/architecture.md,
// "Occurrences"). A commitment schedule's are its repeat rule's dates in each segment, within the
// arrangement's start and end; a service interval's follow World's events: each event about the
// arrangement or its subject whose title contains what's due opens the next due point, which the next
// such event completes. Pure reads of a World: nothing here is kept.
import { nextOccurrence, occurrences as ruleDates, type Recurrence } from "@toolbelt/sdk";
import { dateWords, type Arrangement, type Event, type Term, type World } from "./model";
import { shiftDate } from "./terms";

export const SCHEDULE = "commitment-schedule";
export const SERVICE = "service-interval";
/** The types of term whose due points are occurrences. */
export const OCCURRENCE_TERMS = [SCHEDULE, SERVICE] as const;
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
/** Whether a YYYY-MM-DD date is one the calendar has (not Feb 30). */
const realDate = (date: string) => {
	const d = new Date(`${date}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
};
/** Money's key for a commitment schedule's occurrence (Money's `occurrenceKey`). */
export const moneyKey = (term: number, date: string) => `world:${term}:${date}`;
/** The occurrence id for one of Money's keys, or undefined when it isn't one. */
export function fromMoneyKey(key: string): string | undefined {
	const m = /^world:(\d{1,18}):(\d{4}-\d{2}-\d{2})$/.exec(key);
	return m && realDate(m[2]) ? occurrenceId(Number(m[1]), m[2]) : undefined;
}

/**
 * One due point. `done`: for a service interval, the event that completed it (the next matching
 * one); commitment schedules learn whether they're paid from Money.
 */
export type Occurrence = { id: string; term: number; type: OccurrenceTerm; arrangement: number; date: string; label: string; termName: string; done?: { event: number; date: string } };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Jan 2027": part of an occurrence's name, the same in every region, as Money names it too. */
const shortMonth = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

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
 * event. Without a repeat (a reading alone) or without an event, there are none.
 */
export function serviceOccurrences(w: World, t: Term, a: Arrangement): Occurrence[] {
	const events = serviceEvents(w, a, String(t.timeline[w.currentSegment(t)]?.fields.what ?? ""));
	const out: Occurrence[] = [];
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
	return { id: occurrenceId(t.id, date), term: t.id, type: SCHEDULE, arrangement: a.id, date, label: scheduleLabel(t.name, isRule(f.recurrence) ? f.recurrence : null, date), termName: t.name };
}

/** A term's occurrences due in [lo, hi]; with `open`, a service interval's open due point too, whenever it is. */
export function termOccurrences(w: World, t: Term, lo: string, hi: string, open = false): Occurrence[] {
	const a = w.arrangement(t.arrangement);
	if (!a) return [];
	if (t.type === SCHEDULE) return scheduleDates(t, a, lo, hi).map((d) => scheduleOccurrence(t, a, d));
	if (t.type === SERVICE) return serviceOccurrences(w, t, a).filter((o) => (o.date >= lo && o.date <= hi) || (open && !o.done));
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
	return undefined;
}

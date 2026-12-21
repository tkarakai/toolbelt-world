// Record facets (the SDK's `RecordFacets`, docs/plugins.md "Record facets" in ToolBelt) on the
// subjects World answers: a thing's existence and its documents' expiry dates; an arrangement's
// existence, phase and dates (starts, the next renewal, the last day to cancel, ends); an event's
// existence and a summary; an occurrence's status, due date, progress and summary. Computed from
// the state now, every time: facets are the level, never a history.
import { FACET_LIMITS, type RecordDate, type RecordFacets, type RecordStatusFacet } from "@toolbelt/sdk";
import { moneyWords } from "./money";
import { dateWords, type Arrangement, type Document, type Event, type Thing, type World } from "./model";
import type { Occurrence } from "./occurrences";
import { NO_PAID, type PaidView } from "./obligations";
import { shiftDate } from "./terms";

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
const DAY = 86_400_000;
/** Whole days from `from` to `to` (local dates). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** A document's expiry date's facet id. */
export const documentDateId = (d: Pick<Document, "id">) => `doc-${d.id}-expires`;

/**
 * An arrangement's next renewal and last day to cancel, from its Renews date and its renewal term
 * (the one in effect today), as the term's "Next renewal …" says them: Renews rolled on by whole
 * renewal periods while it renews automatically, and the notice before it.
 */
export function renewalDates(w: World, a: Arrangement): { renews?: string; cancelBy?: string } {
	if (!a.renews) return {};
	const today = w.today();
	const term = w.termsOf(a.id).find((t) => t.type === "renewal");
	const f = term ? term.timeline[w.currentSegment(term)].fields : undefined;
	let next = a.renews;
	const step = f?.auto && typeof f.months === "number" ? f.months : 0;
	for (let k = 1; step && next < today && k <= 1200; k++) next = shiftDate(a.renews, k * step, "months");
	if (!f?.auto || typeof f.notice !== "number" || !f.noticeUnit) return { renews: next };
	return { renews: next, cancelBy: shiftDate(next, -f.notice, String(f.noticeUnit) as "days") };
}

/** A thing: archived or active, and each document's expiry (`doc-<id>-expires`). */
export function thingFacets(t: Thing, documents: Document[]): RecordFacets {
	const dates: RecordDate[] = documents
		.filter((d) => d.expires)
		.sort((x, y) => x.expires.localeCompare(y.expires) || x.id - y.id)
		.slice(0, FACET_LIMITS.dates)
		.map((d) => ({ id: documentDateId(d), label: cut(`${d.title} expires`, FACET_LIMITS.label), date: d.expires, kind: "expires" }));
	return { existence: t.archived ? "archived" : "active", ...(dates.length && { dates }) };
}

/** An arrangement: active (arrangements aren't archived; ended is its phase), its phase by its start and end, and its dates. */
export function arrangementFacets(w: World, a: Arrangement): RecordFacets {
	const today = w.today();
	const state = a.ends && a.ends < today ? "ended" : a.starts && a.starts > today ? "upcoming" : "active";
	const both = a.starts && a.ends && a.ends < a.starts ? {} : { ...(a.starts && { starts: a.starts }), ...(a.ends && { ends: a.ends }) };
	const { renews, cancelBy } = renewalDates(w, a);
	const dates: RecordDate[] = [
		...(a.starts ? [{ id: "starts", label: "Starts", date: a.starts, kind: "starts" as const }] : []),
		...(renews ? [{ id: "renews", label: "Renews", date: renews, kind: "renews" as const }] : []),
		...(cancelBy ? [{ id: "cancel-by", label: "Last day to cancel", date: cancelBy, kind: "cancel-by" as const }] : []),
		...(a.ends ? [{ id: "ends", label: "Ends", date: a.ends, kind: "ends" as const }] : []),
	];
	return { existence: "active", phase: { state, ...both }, ...(dates.length && { dates }) };
}

/** An event: active, and what it says in a line. */
export function eventFacets(h: Event): RecordFacets {
	return { existence: "active", summary: cut(`Happened on ${dateWords(h.date)}`, FACET_LIMITS.summary) };
}

/** When an open occurrence is due, in words: "Due today", "Due in 5 days", "Due Mar 1, 2027", "Overdue since Dec 1, 2026". */
export function dueWords(date: string, today: string): string {
	const n = daysBetween(today, date);
	if (n === 0) return "Due today";
	if (n === 1) return "Due tomorrow";
	if (n > 1 && n <= 30) return `Due in ${n} days`;
	if (n > 30) return `Due ${dateWords(date)}`;
	return `Overdue since ${dateWords(date)}`;
}

/**
 * What World says about an occurrence: its facets, and for its own screens its status (`status`: open
 * when nothing knows), where Money shows its payment (`paid`), and, while nothing says whether a
 * schedule's occurrence is paid, why (`unconfirmed`: Money can't be asked, so a past one isn't called
 * overdue) or that World is still asking (`checking`: Money is starting or its answer is on its way).
 */
export type OccurrenceState = { facets: RecordFacets; status: RecordStatusFacet; paid?: { select: string; screen: string }; unconfirmed?: string; checking?: boolean };

/**
 * An occurrence's facets. A commitment schedule's status is Money's (`paid`, the key's answer, its
 * last known one while Money can't be asked now); Money keeping nothing for the key leaves it open.
 * With no answer at all, the status is left out, never guessed: a consumer's link policy then keeps
 * what it did (a task settled stays settled while Money starts), and the summary says why when it's
 * more than a moment. A service interval succeeds once the next matching event is logged.
 */
export function occurrenceFacets(o: Occurrence, today: string, money: PaidView | undefined, key?: string): OccurrenceState {
	const dates: RecordDate[] = [{ id: "due", label: "Due", date: o.date, kind: "due" }];
	const due = dueWords(o.date, today);
	if (o.type === "service-interval") {
		const status: RecordStatusFacet = o.done ? { state: "succeeded", reason: `Logged on ${dateWords(o.done.date)}`, since: o.done.date } : { state: "open" };
		return { status, facets: { existence: "active", status, dates, summary: o.done ? status.reason! : due } };
	}
	const view = money ?? NO_PAID;
	const p = key ? view.paid.get(key) : undefined;
	if (!p && key && view.absent.has(key)) {
		const status: RecordStatusFacet = { state: "open", reason: "Not in Money's books" };
		return { status, facets: { existence: "active", status, dates, summary: cut(`${due} · ${status.reason}`, FACET_LIMITS.summary) } };
	}
	if (!p) {
		// Unknown: Money is starting, its answer is on its way, or it can't be asked (why, then).
		const why = view.available ? view.error : view.waiting ? undefined : view.reason;
		return { status: { state: "open" }, ...(why ? { unconfirmed: why } : { checking: true }), facets: { existence: "active", dates, summary: cut(why ? `${due} · ${why}` : due, FACET_LIMITS.summary) } };
	}
	const status: RecordStatusFacet = { ...p.status, ...(p.status.reason && { reason: cut(p.status.reason, FACET_LIMITS.reason) }) };
	const progress =
		p.amount !== null && p.amount > 0 && p.outstanding !== null
			? (() => {
					const paid = Math.max(0, p.amount - p.outstanding);
					return { value: paid, target: p.amount, unit: p.currency, text: cut(`${moneyWords(paid, p.currency, p.decimals)} of ${moneyWords(p.amount, p.currency, p.decimals)} paid`, FACET_LIMITS.text) };
				})()
			: undefined;
	const summary = status.state === "open" ? (progress && progress.value > 0 ? `${due} · ${progress.text}` : due) : (status.reason ?? (status.state === "succeeded" ? "Paid" : "Canceled"));
	return { status, paid: { select: p.select, screen: p.screen }, facets: { existence: "active", status, dates, ...(progress && { progress }), summary: cut(summary, FACET_LIMITS.summary) } };
}


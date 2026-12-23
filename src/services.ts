// World's services. It provides `subjects` (the people, things and places, and since 1.1 the
// arrangements and events, for other plugins to say what something is about, and to record
// what happened) and uses `tasks` (OnTrack's tasks about
// them). Both contracts are public and versioned: README "For plugin authors" and
// docs/architecture.md "Services".
import { InvalidInput, ServiceCallError, type Context, type LinkPolicy, type RecordFacets, type ServiceDefinition } from "@toolbelt/sdk";
import { ARRANGEMENTS, EVENTS, SUBJECT_TYPES, THINGS } from "./declared";
import { arrangementFacets, eventFacets, occurrenceFacets, thingFacets } from "./facets";
import { DATES, type Arrangement, type Document, type Event, type Thing, type World } from "./model";
import { DEPOSIT, depositOccurrences, isPayment, moneyKey, occurrenceOf, occurrencesNow, parseOccurrenceId, type Occurrence } from "./occurrences";
import { NO_PAID, type PaidView } from "./obligations";
import { termType } from "./terms";
import { Invalid, stable } from "./store";
import { matches } from "./ui";

/** The API World provides `subjects` at. */
export const SUBJECTS_API = "1.10.0";
export const SUBJECTS_LIMIT = 500;
/** The types a subject can be (1.1; `occurrence` 1.7); 1.0 callers only ever see things. */
export const TYPES = ["thing", "arrangement", "event", "occurrence"] as const;
export type ServiceType = (typeof TYPES)[number];
/** An occurrence's `typeLabel` and `kindLabel`'s fallback. */
export const OCCURRENCE_LABEL = "Occurrence";
/**
 * The type `event` went by before 1.6: callers written for 1.1–1.5 still ask for it in `list`'s
 * `types`, and it means `event`. Answers say `event`. Accepted throughout `subjects` 1.x (docs/architecture.md).
 */
export const OLD_EVENT_TYPE = "happening";

/**
 * A subject as `subjects` answers it. A thing: `kind` is its kind's id in World, `kindLabel` its
 * name. An arrangement (1.1): its kind of arrangement's, and `archived` once it has ended. An
 * event (1.1): `kind` "", `kindLabel` "Event" and its `date`. `screen` (1.2): the World screen
 * that shows it, where `id` selects it (`ctx.navigate(screen, { plugin: "world", select: id })`).
 */
export type Subject = {
	id: string;
	type: ServiceType;
	typeLabel: string;
	name: string;
	label: string;
	kind: string;
	kindLabel: string;
	icon: string;
	archived: boolean;
	self: boolean;
	date?: string;
	screen: string;
	/** 1.7: the row `screen` selects, when it isn't `id` (an occurrence's arrangement). */
	select?: string;
	/** 1.7: an occurrence's arrangement and term, as ids. */
	arrangement?: string;
	term?: string;
	/** 1.7: the SDK's record facets. */
	facets?: RecordFacets;
};
/** What's coming up about a subject: an arrangement's renewal or end, a document's expiry. */
export type SubjectDate = { what: string; date: string };

/**
 * A thing in a role (1.4): from `from` to `to`, local dates, both days included ("" for the
 * arrangement's start, and for still), with its share in basis points (0–10000) when its role
 * carries shares and the share is recorded, else null.
 */
export type AssignmentDetail = { id: string; thing: string; thingLabel: string; from: string; to: string; share: number | null };
/**
 * A role of an arrangement (1.4): its kind's, by id, with its flags and everyone who is or was in
 * it. `part` (1.9): the part it plays in what the arrangement's kind is understood as (`means`),
 * a key of `meanings.ts` ("lender"), or null.
 */
export type RoleDetail = { id: string; name: string; participation: "participant" | "subject"; shares: boolean; owns: boolean; part: string | null; things: string[]; assignments: AssignmentDetail[] };
/** A role a term names (1.4): its id, its name now, and the things in it today. */
export type RoleRef = { role: string; roleLabel: string; things: string[] };
/**
 * A term (1.4; 1.5 adds types beyond `commitment-schedule`): its type (consumers ignore types they
 * don't know; each type's fields are in docs/architecture.md), name, notes, how it reads, and
 * its complete timeline: segments in order, each from `from` ("" for the first: from its start)
 * until `until` (the first day it no longer holds; "" for the last), with its type's fields. A
 * field that names a role is a `RoleRef`, or null for a role field with none (a notice by either party);
 * one that names another term of the arrangement (1.8: a schedule's `repays`) is a `TermRef`, or null.
 * A number or ID the person hides (1.8) answers its mask, never its value. A deposit (1.8) also
 * answers its money as `flows`: its payment and its return, each with the occurrence's date.
 */
export type TermDetail = { id: string; type: string; typeLabel: string; name: string; notes: string; reads: string; timeline: { from: string; until: string; fields: Record<string, unknown> }[]; flows?: Flow[] };
/** Another term of the arrangement, as a term's field names it (1.8): its id and its name now. */
export type TermRef = { term: string; name: string };
/** Money a deposit moves (1.8): on `date`, `from` one role `to` another, `amount` minor units of `currency`, named as its occurrence is ("Deposit", "Deposit return"). */
export type Flow = { date: string; from: RoleRef | null; to: RoleRef | null; amount: number; currency: string; name: string };
/** An arrangement with its roles, shares and terms (1.4, `arrangements`). */
export type ArrangementDetail = { id: string; name: string; label: string; kind: string; kindLabel: string; /** 1.9: what its kind is understood as, a key of `meanings.ts` ("loan"), or null; and the day that holds from, "" when it always did. */ means: string | null; meansFrom: string; starts: string; renews: string; ends: string; ended: boolean; screen: string; roles: RoleDetail[]; terms: TermDetail[]; facets: RecordFacets };

const object = (params: unknown): Record<string, unknown> => {
	if (params !== undefined && (typeof params !== "object" || params === null || Array.isArray(params))) throw new InvalidInput("Params must be an object.");
	return (params ?? {}) as Record<string, unknown>;
};
const isSubjectId = (x: unknown): x is string => typeof x === "string" && (/^\d+$/.test(x) || parseOccurrenceId(x) !== undefined);
/** Subject ids as given: World's record ids (digits) and occurrence ids (`o<term>-<YYYYMMDD>`). */
const subjectIds = (v: unknown, field: string): string[] => {
	if (!Array.isArray(v) || v.length > SUBJECTS_LIMIT || !v.every(isSubjectId)) throw new InvalidInput(`${field} must be a list of at most ${SUBJECTS_LIMIT} subject ids.`);
	return v as string[];
};
const ids = (v: unknown, field: string): number[] => {
	if (!Array.isArray(v) || v.length > SUBJECTS_LIMIT || !v.every((x) => typeof x === "string" && /^\d+$/.test(x))) throw new InvalidInput(`${field} must be a list of at most ${SUBJECTS_LIMIT} subject ids.`);
	return v.map(Number);
};
const text = (v: unknown, field: string, required = false): string => {
	if (v === undefined && !required) return "";
	if (typeof v !== "string") throw new InvalidInput(`${field} must be text.`);
	return v;
};
const types = (v: unknown): ServiceType[] => {
	if (v === undefined) return ["thing"];
	if (!Array.isArray(v) || !v.length || !v.every((x) => (TYPES as readonly string[]).includes(x) || x === OLD_EVENT_TYPE)) throw new InvalidInput(`types must be a list of ${TYPES.join(", ")}.`);
	return TYPES.filter((t) => v.includes(t) || (t === "event" && v.includes(OLD_EVENT_TYPE)));
};

/** How a subject reads, over a World: the builders `list`, `get` and change signals share. */
function subjectsOf(world: World) {
	const thingSubject = (t: Thing, labels: Map<number, string>, documents: Document[]): Subject => ({
		id: String(t.id),
		type: "thing",
		typeLabel: SUBJECT_TYPES.thing,
		name: t.name,
		label: labels.get(t.id) ?? t.name,
		kind: String(t.kind),
		kindLabel: world.kindOf(t).name,
		icon: world.kindOf(t).icon,
		archived: t.archived,
		self: world.isSelf(t),
		screen: THINGS,
		facets: thingFacets(t, documents),
	});
	const arrangementSubject = (a: Arrangement, labels: Map<number, string>, arrangements: Map<number, string>): Subject => ({
		id: String(a.id),
		type: "arrangement",
		typeLabel: SUBJECT_TYPES.arrangement,
		name: world.title(a, labels),
		label: arrangements.get(a.id) ?? world.title(a, labels),
		kind: String(a.kind),
		kindLabel: world.arrangementKindOf(a).name,
		icon: world.arrangementKindOf(a).icon,
		archived: world.ended(a),
		self: false,
		screen: ARRANGEMENTS,
		facets: arrangementFacets(world, a),
	});
	const eventSubject = (h: Event, events: Map<number, string>): Subject => ({
		id: String(h.id),
		type: "event",
		typeLabel: SUBJECT_TYPES.event,
		name: h.title,
		label: events.get(h.id) ?? h.title,
		kind: "",
		kindLabel: "Event",
		icon: "history",
		archived: false,
		self: false,
		date: h.date,
		screen: EVENTS,
		facets: eventFacets(h),
	});
	/** An occurrence (1.7): named "Rent, Jan 2027", labeled with its arrangement, shown on its arrangement's row. */
	const occurrenceSubject = (o: Occurrence, facets: RecordFacets, arrangements: Map<number, string>): Subject => {
		const where = arrangements.get(o.arrangement) ?? "";
		return {
			id: o.id,
			type: "occurrence",
			typeLabel: OCCURRENCE_LABEL,
			name: o.label,
			label: where ? `${o.label} (${where})` : o.label,
			kind: o.type,
			kindLabel: isPayment(o) ? "Payment due" : "Service due",
			icon: termType(o.type)?.icon ?? "receipt",
			archived: false,
			self: false,
			date: o.date,
			screen: ARRANGEMENTS,
			select: String(o.arrangement),
			arrangement: String(o.arrangement),
			term: String(o.term),
			facets,
		};
	};
	/** What's coming up, soonest first: renewals, last days to give notice and ends of the arrangements, expiries of the documents. */
	const dates = (arrangements: Arrangement[], documents: { title: string; expires: string }[], labels: Map<number, string>): SubjectDate[] => {
		const today = world.today();
		const out: SubjectDate[] = [];
		for (const a of arrangements) {
			const title = world.title(a, labels);
			for (const d of DATES) if (d !== "starts" && a[d] && a[d] >= today) out.push({ what: `${title} ${d === "renews" ? "renews" : "ends"}`, date: a[d] });
			const notice = world.noticeBy(a);
			if (notice && notice.date >= today) out.push({ what: `Give notice on ${title}`, date: notice.date });
		}
		for (const d of documents) if (d.expires && d.expires >= today) out.push({ what: `${d.title} expires`, date: d.expires });
				return out.sort((x, y) => x.date.localeCompare(y.date) || x.what.localeCompare(y.what));
			};
			/** An arrangement with its roles, their shares and its terms (`arrangements`); `types` keeps only those terms. */
			const arrangementDetail = (a: Arrangement, labels: Map<number, string>, arrangements: Map<number, string>, types?: string[]): ArrangementDetail => {
				const kind = world.arrangementKindOf(a);
				const roles: RoleDetail[] = kind.roles.map((r) => ({
					id: String(r.id),
					name: r.name,
					participation: r.participation,
					shares: r.shares,
					owns: r.owns,
					part: (kind.means && r.part) || null,
					things: world.inRole(a, r.id).map(String),
					assignments: a.assignments
						.filter((s) => s.role === r.id)
						.map((s) => ({ id: String(s.id), thing: String(s.thing), thingLabel: labels.get(s.thing) ?? "", from: s.from, to: s.to, share: r.shares && s.share !== undefined ? s.share : null })),
				}));
				const terms = world.termsOf(a.id).flatMap((t): TermDetail[] => {
					const type = termType(t.type);
					if (!type || (types && !types.includes(t.type))) return [];
					const roleFields = new Set(type.fields.filter((f) => f.type === "role").map((f) => f.id));
					const termFields = new Set(type.fields.filter((f) => f.type === "term").map((f) => f.id));
					const ref = (id: unknown): RoleRef | null => {
						const r = kind.roles.find((x) => x.id === id);
						return r ? { role: String(r.id), roleLabel: r.name, things: world.inRole(a, r.id).map(String) } : null;
					};
					const named = (id: unknown): TermRef | null => {
						const other = typeof id === "number" ? world.term(id) : undefined;
						return other ? { term: String(other.id), name: other.name } : null;
					};
					// What a type answers isn't always what it keeps: a hidden number's value stays in World.
					const answered = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(type.answer ? type.answer(fields) : fields).map(([k, v]) => [k, roleFields.has(k) ? ref(v) : termFields.has(k) ? named(v) : v]));
					const flows = t.type === DEPOSIT ? depositOccurrences(world, t, a).map((o): Flow => ({ date: o.date, from: ref(o.pays), to: ref(o.receives), amount: o.amount ?? 0, currency: o.currency ?? "", name: o.label })) : undefined;
					return [
						{
							id: String(t.id),
							type: t.type,
							typeLabel: type.label,
							name: t.name,
							notes: t.notes,
							reads: world.timelineWords(t),
							timeline: t.timeline.map((s) => ({ from: s.from, until: s.until, fields: answered(s.fields) })),
							...(flows && { flows }),
						},
					];
				});
				return {
					id: String(a.id),
					name: world.title(a, labels),
					label: arrangements.get(a.id) ?? world.title(a, labels),
					kind: String(a.kind),
					kindLabel: kind.name,
					means: kind.means ?? null,
					meansFrom: world.meansFrom(kind.id),
					starts: a.starts,
					renews: a.renews,
					ends: a.ends,
					ended: world.ended(a),
					screen: ARRANGEMENTS,
					roles,
					terms,
					facets: arrangementFacets(world, a),
				};
			};
			return { thingSubject, arrangementSubject, eventSubject, occurrenceSubject, dates, arrangementDetail };
		}

/**
 * Every subject as `get` answers it, with the words `list` searches, by id, as text: comparing two
 * of these says which subjects a change altered, including those it altered indirectly (a thing
 * renamed renames the arrangements it's in, a document's expiry is in its thing's dates).
 */
export function subjectAnswers(world: World): Map<string, string> {
	const { thingSubject, arrangementSubject, eventSubject, dates, arrangementDetail } = subjectsOf(world);
	const { thing: labels, arrangement: arrangementLabels, event: eventLabels } = world.subjectLabels();
	const arrangements = world.arrangements();
	const documents = world.documents();
	const out = new Map<string, string>();
	for (const t of world.things()) {
		const theirs = arrangements.filter((a) => a.assignments.some((s) => s.thing === t.id));
		const docs = documents.filter((d) => d.thing === t.id);
		out.set(String(t.id), stable({ ...thingSubject(t, labels, docs), dates: dates(theirs, docs, labels), notes: t.notes }));
	}
	// An arrangement's answer includes `arrangements`' (1.4): its roles, shares and terms.
	for (const a of arrangements) out.set(String(a.id), stable({ ...arrangementSubject(a, labels, arrangementLabels), dates: dates([a], [], labels), notes: a.notes, parties: a.assignments.map((x) => labels.get(x.thing) ?? ""), detail: arrangementDetail(a, labels, arrangementLabels) }));
	for (const h of world.events()) out.set(String(h.id), stable({ ...eventSubject(h, eventLabels), notes: h.notes }));
	// Occurrences (1.7), as World alone answers them: whether Money says they're paid is Money's to signal.
	// What a payment asks for and who pays it are its arrangement's answer (its terms), not its own.
	for (const o of occurrencesNow(world)) out.set(o.id, stable({ id: o.id, term: o.term, type: o.type, arrangement: o.arrangement, date: o.date, label: o.label, termName: o.termName, done: o.done, lateAfter: o.lateAfter }));
	return out;
}

/** The ids of the subjects whose answers differ between two `subjectAnswers`: changed, added or deleted. */
export function changedSubjects(before: Map<string, string>, after: Map<string, string>): string[] {
	const ids = new Set([...before.keys(), ...after.keys()]);
	return [...ids].filter((id) => before.get(id) !== after.get(id));
}

/** What `subjects` needs of Money: whether payments' occurrences are paid, by Money's keys. */
export type PaidSource = (ctx: Context, keys: string[]) => Promise<PaidView>;

/** The facets of some occurrences: payments ask Money for theirs, at once. */
export async function occurrenceStates(world: World, list: Occurrence[], ctx: Context, paid?: PaidSource) {
	const keys = list.filter(isPayment).map((o) => moneyKey(o.term, o.date));
	const money = keys.length && paid ? await paid(ctx, keys) : undefined;
	const today = world.today();
	return new Map(list.map((o) => [o.id, occurrenceFacets(o, today, isPayment(o) ? (money ?? NO_PAID) : undefined, moneyKey(o.term, o.date))]));
}

/** The subjects service, over the running plugin's World; `paid` asks Money whether schedule occurrences are paid. */
export function subjectsService(w: () => World, paid?: PaidSource): ServiceDefinition {
	/** Records an event, as New event does; `skipEvents` leaves events out of its subjects (`recordHappening`). */
	function recordEvent(params: unknown, ctx: Context, skipEvents: boolean) {
		const p = object(params);
		try {
			// An occurrence (1.7) stands for its arrangement: what happened happened to it.
			const given = [...new Set(subjectIds(p.subjects ?? [], "subjects").flatMap((id) => (/^\d+$/.test(id) ? [Number(id)] : (occurrenceOf(w(), id)?.arrangement ?? []))))];
			const subjects = given.filter((id) => !skipEvents || !w().event(id));
			if (given.length && !subjects.length) throw new InvalidInput("It's about events only: what happened is recorded about people, things and arrangements.");
			const h = w().addEvent({ title: text(p.title, "title", true), ...(p.date !== undefined && { date: text(p.date, "date") }), involved: subjects, notes: text(p.notes, "notes") });
			ctx.invalidate();
			return { id: String(h.id) };
		} catch (e) {
			if (e instanceof Invalid) throw new InvalidInput(e.message);
			throw e;
		}
	}
	return {
		methods: {
			async list(params, _call, ctx) {
				const p = object(params);
				const query = text(p.query, "query");
				const limit = p.limit === undefined ? 200 : p.limit;
				if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > SUBJECTS_LIMIT) throw new InvalidInput(`limit must be a whole number from 1 to ${SUBJECTS_LIMIT}.`);
				if (p.archived !== undefined && typeof p.archived !== "boolean") throw new InvalidInput("archived must be true or false.");
				const wanted = types(p.types);
				const world = w();
				const { thingSubject, arrangementSubject, eventSubject, occurrenceSubject } = subjectsOf(world);
				const { thing: labels, arrangement: arrangementLabels, event: eventLabels } = world.subjectLabels();
				const documents = world.documents();
				const found: Subject[] = [];
				if (wanted.includes("thing")) {
					const self = world.selfId();
					const order = new Map(world.kinds().map((k, i) => [k.id, i]));
					const at = (t: Thing) => order.get(t.kind) ?? order.size;
					const things = world
						.things()
						.filter((t) => (p.archived || !t.archived) && matches(t, world.kindOf(t).name, query, t.id === self))
						.sort((a, b) => at(a) - at(b) || Number(b.id === self) - Number(a.id === self) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
					found.push(...things.map((t) => thingSubject(t, labels, documents.filter((d) => d.thing === t.id))));
				}
				if (wanted.includes("arrangement")) {
					const order = new Map(world.arrangementKinds().map((k, i) => [k.id, i]));
					const at = (a: Arrangement) => order.get(a.kind) ?? order.size;
					const all = world
						.arrangements()
						.filter((a) => (p.archived || !world.ended(a)) && hasWords(`${arrangementLabels.get(a.id)}\n${world.arrangementKindOf(a).name}\n${a.assignments.map((x) => labels.get(x.thing) ?? "").join("\n")}\n${a.notes}`, query))
						.sort((x, y) => at(x) - at(y) || (arrangementLabels.get(x.id) ?? "").localeCompare(arrangementLabels.get(y.id) ?? "") || x.id - y.id);
					found.push(...all.map((a) => arrangementSubject(a, labels, arrangementLabels)));
				}
				if (wanted.includes("event")) {
					const all = world.events().filter((h) => hasWords(`${h.title}\n${h.notes}`, query));
					found.push(...all.map((h) => eventSubject(h, eventLabels)));
				}
				if (wanted.includes("occurrence")) {
					const all = occurrencesNow(world).filter((o) => hasWords(`${o.label}\n${arrangementLabels.get(o.arrangement) ?? ""}`, query));
					const shown = all.slice(0, Math.max(0, limit - found.length));
					const states = await occurrenceStates(world, shown, ctx, paid);
					found.push(...shown.map((o) => occurrenceSubject(o, states.get(o.id)!.facets, arrangementLabels)), ...all.slice(shown.length).map((o) => occurrenceSubject(o, {}, arrangementLabels)));
				}
				return { subjects: found.slice(0, limit), total: found.length };
			},
			async get(params, _call, ctx) {
				const p = object(params);
				const world = w();
				const { thingSubject, arrangementSubject, eventSubject, occurrenceSubject, dates } = subjectsOf(world);
				const { thing: labels, arrangement: arrangementLabels, event: eventLabels } = world.subjectLabels();
				const asked = subjectIds(p.ids, "ids");
				// Occurrences (1.7): only those still due on their day; a deleted or unknown one is left out.
				const occurrences = asked.flatMap((id) => (/^\d+$/.test(id) ? [] : (occurrenceOf(world, id) ?? [])));
				const states = await occurrenceStates(world, occurrences, ctx, paid);
				return {
					subjects: asked.flatMap((given): (Subject & { dates: SubjectDate[] })[] => {
						if (!/^\d+$/.test(given)) {
							const o = occurrences.find((x) => x.id === given);
							return o ? [{ ...occurrenceSubject(o, states.get(o.id)!.facets, arrangementLabels), dates: [] }] : [];
						}
						const id = Number(given);
						const t = world.thing(id);
						if (t) return [{ ...thingSubject(t, labels, world.documentsOf(t.id)), dates: dates(world.arrangementsOf(t.id), world.documentsOf(t.id), labels) }];
						const a = world.arrangement(id);
						if (a) return [{ ...arrangementSubject(a, labels, arrangementLabels), dates: dates([a], [], labels) }];
						const h = world.event(id);
						if (h) return [{ ...eventSubject(h, eventLabels), dates: [] }];
						return [];
					}),
				};
			},
			// 1.4: arrangements with their roles, the shares in them and their terms.
			arrangements(params) {
				const p = object(params);
				if (p.termTypes !== undefined && (!Array.isArray(p.termTypes) || p.termTypes.length > 50 || !p.termTypes.every((x) => typeof x === "string"))) throw new InvalidInput("termTypes must be a list of term type ids.");
				const wanted = p.termTypes as string[] | undefined;
				const world = w();
				const { arrangementDetail } = subjectsOf(world);
				const { thing: labels, arrangement: arrangementLabels } = world.subjectLabels();
				const order = new Map(world.arrangementKinds().map((k, i) => [k.id, i]));
				const at = (a: Arrangement) => order.get(a.kind) ?? order.size;
				const chosen =
					p.ids === undefined
						? world.arrangements().sort((x, y) => at(x) - at(y) || (arrangementLabels.get(x.id) ?? "").localeCompare(arrangementLabels.get(y.id) ?? "") || x.id - y.id)
						: ids(p.ids, "ids").flatMap((id) => world.arrangement(id) ?? []);
				const details = chosen.map((a) => arrangementDetail(a, labels, arrangementLabels, wanted));
				return { arrangements: wanted ? details.filter((d) => d.terms.length) : details };
			},
			recordEvent: (params, _call, ctx) => recordEvent(params, ctx, false),
			// `recordEvent` before 1.6, kept for callers written for 1.0–1.5 (OnTrack 0.46 and older):
			// they left out the subjects they knew as happenings, and now see those as `event`, so
			// events among `subjects` are left out here rather than refused.
			recordHappening: (params, _call, ctx) => recordEvent(params, ctx, true),
		},
		// World keeps nothing for a caller: an event one recorded is the person's, like any other.
		forget: () => {},
	};
}

/** Whether every word of `query` is in `text`, ignoring case. */
const hasWords = (text: string, query: string) => {
	const lower = text.toLowerCase();
	return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => lower.includes(w));
};

// ── OnTrack's tasks ─────────────────────────────────────────────────────

/**
 * A task about World's subjects, as `tasks` answers it. `screen` (1.1): the provider's screen that
 * shows it, where `id` selects it; older providers leave it out, and their tasks aren't links.
 */
export type Task = { id: string; number: number; title: string; state: string; stateLabel: string; done: boolean; due: string; subjects: string[]; screen?: string };

/** How long a render waits for the tasks before drawing without them (it draws again when they come). */
export const TASKS_WAIT_MS = 1500;
/** How long an answer is fresh: renders within it don't ask again. */
export const TASKS_FRESH_MS = 2000;
/** How often World asks again while one of its screens is in view, from a provider that doesn't say when its tasks change. */
export const TASKS_POLL_MS = 30_000;
/** The `tasks` API from which OnTrack says when its tasks change (capability `services.changes`). */
export const TASKS_SIGNALS_API = "1.2";
/** The `tasks` API from which `create` takes a link policy per subject (`{ id, policy }`). */
export const TASKS_POLICY_API = "1.3";

/**
 * The open tasks about World's people and things, asked of the `tasks` provider when a screen
 * draws and kept a moment, so a burst of renders asks once. Never in the way: a slow answer draws
 * when it comes, a failed one says why.
 */
export class Tasks {
	private answer: { at: number; tasks: Task[] } | { at: number; error: string } | undefined;
	private asking: Promise<void> | undefined;
	/** The provider said its tasks changed while an answer was on its way: that answer may predate it. */
	private again = false;

	constructor(
		private readonly now: () => number,
		private readonly invalidate: () => void,
	) {}

	/** Whether World can use `tasks` now; the reason to show when it can't but could. */
	static status(ctx: Context): { available: true } | { available: false; reason?: string } {
		if (!ctx.capabilities.has("services")) return { available: false };
		const s = ctx.services.state("tasks");
		if (s.state === "available") return { available: true };
		return { available: false, ...(s.state === "unauthorized" && { reason: s.reason }) };
	}

	/**
	 * Whether the provider says when its tasks change, so World needn't ask on a timer: this ToolBelt
	 * passes change signals (`services.changes`) and the provider serves `tasks` 1.2 or later.
	 */
	static signals(ctx: Context): boolean {
		if (!ctx.capabilities.has("services") || !ctx.capabilities.has("services.changes")) return false;
		const s = ctx.services.state("tasks");
		return s.state === "available" && atLeast(s.provider.api, TASKS_SIGNALS_API);
	}

	/** Whether the provider takes a link policy per subject (`tasks` 1.3): without it, World's reminder tasks go without one. */
	static policies(ctx: Context): boolean {
		if (!ctx.capabilities.has("services")) return false;
		const s = ctx.services.state("tasks");
		return s.state === "available" && atLeast(s.provider.api, TASKS_POLICY_API);
	}

	/** The tasks about one subject, settled and archived ones too: how World finds a task it may have made before a restart. */
	async about(ctx: Context, subject: string): Promise<Task[]> {
		const r = await ctx.services.call<{ tasks?: unknown }>("tasks", "about", { subjects: [subject], open: false });
		return Array.isArray(r?.tasks) ? r.tasks.filter(isTask) : [];
	}

	/** A task from the last answer, by its id, to open it where its provider shows it. */
	task(id: string): Task | undefined {
		return this.answer && "tasks" in this.answer ? this.answer.tasks.find((t) => t.id === id) : undefined;
	}

	/** Forget the last answer (the provider changed, or World just made a task). */
	stale() {
		this.answer = undefined;
	}

	/**
	 * Asks again now and draws again if the answer differs from the last one: for when a screen
	 * comes into view, when the provider says its tasks changed (`changed`), and on a timer while a
	 * screen stays in view from a provider that doesn't. A change while an answer is on its way asks
	 * once more after it, as that answer may predate the change.
	 */
	async check(ctx: Context, changed = false): Promise<void> {
		if (!Tasks.status(ctx).available) return;
		if (this.asking) {
			if (changed) this.again = true;
			return;
		}
		const before = JSON.stringify(this.answer && ("tasks" in this.answer ? this.answer.tasks : this.answer.error));
		await this.start(ctx);
		const after = JSON.stringify(this.answer && ("tasks" in this.answer ? this.answer.tasks : this.answer.error));
		if (after !== before) this.invalidate();
	}

	/** The tasks to draw: asks when the last answer isn't fresh, waiting at most `TASKS_WAIT_MS`. */
	async current(ctx: Context): Promise<{ tasks: Task[] } | { error: string } | undefined> {
		if (!Tasks.status(ctx).available) return undefined;
		if (!this.answer || this.now() - this.answer.at > TASKS_FRESH_MS) {
			const before = this.answer;
			const asked = this.start(ctx).then(() => true);
			const waited = await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), TASKS_WAIT_MS))]);
			// Too slow: draw what there was, and again when the answer comes.
			if (!waited) {
				void asked.then(() => this.invalidate());
				return before && ("tasks" in before ? { tasks: before.tasks } : { error: before.error });
			}
		}
		const a = this.answer;
		return a && ("tasks" in a ? { tasks: a.tasks } : { error: a.error });
	}

	/** The answer on its way, or a new ask; asks again while the provider said its tasks changed meanwhile. */
	private start(ctx: Context): Promise<void> {
		this.asking ??= (async () => {
			do {
				this.again = false;
				await this.ask(ctx);
			} while (this.again);
		})().finally(() => (this.asking = undefined));
		return this.asking;
	}

	private async ask(ctx: Context) {
		try {
			const r = await ctx.services.call<{ tasks?: unknown }>("tasks", "about", { open: true });
			// A `screen` that isn't text is left out: that task just isn't a link.
			this.answer = { at: this.now(), tasks: Array.isArray(r?.tasks) ? r.tasks.filter(isTask).map(({ screen, ...t }) => ({ ...t, ...(typeof screen === "string" && screen && { screen }) })) : [] };
		} catch (e) {
			const code = e instanceof ServiceCallError ? e.code : "failed";
			this.answer = { at: this.now(), error: code === "timeout" || code === "busy" ? "OnTrack didn't answer in time." : `OnTrack couldn't list its tasks (${code}).` };
		}
	}

	/**
	 * Makes a task in OnTrack about some of World's subjects. `policies` (`tasks` 1.3) gives a subject
	 * a link policy: it goes as `{ id, policy }`, the others as plain ids.
	 */
	async create(ctx: Context, task: { title: string; subjects: (number | string)[]; due: string; notes: string; policies?: Map<string, LinkPolicy> }): Promise<{ id: string; number: number; title: string }> {
		try {
			const subjects = task.subjects.map(String).map((id) => (task.policies?.has(id) ? { id, policy: task.policies.get(id)! } : id));
			const r = await ctx.services.call<{ id?: unknown; number?: unknown }>("tasks", "create", { title: task.title, subjects, ...(task.due && { due: task.due }), ...(task.notes && { notes: task.notes }) });
			this.stale();
			return { id: typeof r?.id === "string" ? r.id : String(r?.number ?? ""), number: typeof r?.number === "number" ? r.number : 0, title: task.title };
		} catch (e) {
			if (!(e instanceof ServiceCallError)) throw e;
			const why = e.code === "invalid" ? e.message : e.code === "unauthorized" ? "World isn't allowed to use OnTrack's tasks: allow it in Settings → Plugins → Services." : e.code === "unavailable" ? "OnTrack isn't running." : `OnTrack didn't make it (${e.code}).`;
			throw new InvalidInput(why);
		}
	}
}

/** Whether a version (`1.2.0`) is at least `min` (`1.2`), by major and minor. */
const atLeast = (version: string, min: string) => {
	const [a = 0, b = 0] = version.split(".").map(Number);
	const [x = 0, y = 0] = min.split(".").map(Number);
	return a > x || (a === x && b >= y);
};

const isTask = (t: unknown): t is Task => {
	const x = t as Task;
	return !!x && typeof x.id === "string" && typeof x.number === "number" && typeof x.title === "string" && typeof x.stateLabel === "string" && typeof x.due === "string" && Array.isArray(x.subjects);
};

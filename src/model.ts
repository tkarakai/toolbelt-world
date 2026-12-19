// What World keeps, over the store's records: things (with Me, the person, always there),
// arrangements between them and happenings (what happened, to whom). Checks throw `Invalid` with words for the person.
import { Invalid, type Current, type Store } from "./store";

// ── things ──────────────────────────────────────────────────────────────

/** What a thing can be, in the order the screen groups them. */
export const KINDS = [
	{ value: "person", label: "Person", group: "People", icon: "user" },
	{ value: "organization", label: "Organization", group: "Organizations", icon: "building-2" },
	{ value: "home", label: "Home", group: "Homes", icon: "house" },
	{ value: "vehicle", label: "Vehicle", group: "Vehicles", icon: "car" },
	{ value: "pet", label: "Pet", group: "Pets", icon: "paw-print" },
	{ value: "device", label: "Device", group: "Devices", icon: "smartphone" },
	{ value: "place", label: "Place", group: "Places", icon: "map-pin" },
	{ value: "other", label: "Other", group: "Other", icon: "shapes" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];
export const isKind = (v: unknown): v is Kind => KINDS.some((k) => k.value === v);
export const kindOf = (v: Kind) => KINDS.find((k) => k.value === v)!;

export const LIMITS = { name: 200, notes: 100_000 };

export type ThingState = { name: string; kind: Kind; notes: string; archived: boolean };
export type Thing = Current<ThingState>;
export const THING = "thing";

/** The name Me starts with; the person can rename it. */
export const ME = "Me";

const tidyName = (name: string, what = "A name") => {
	const n = name.replace(/\s+/g, " ").trim();
	if (!n) throw new Invalid(`${what} can't be empty.`);
	if (n.length > LIMITS.name) throw new Invalid(`${what} can be at most ${LIMITS.name} characters.`);
	return n;
};
const checkNotes = (notes: string) => {
	if (notes.length > LIMITS.notes) throw new Invalid(`Notes can be at most ${LIMITS.notes} characters.`);
	return notes;
};

/** Checks and tidies a thing's fields. */
export function checkThing(fields: Partial<ThingState>): Partial<ThingState> {
	const out = { ...fields };
	if (out.name !== undefined) out.name = tidyName(out.name);
	if (out.kind !== undefined && !isKind(out.kind)) throw new Invalid(`There's no kind "${out.kind}".`);
	if (out.notes !== undefined) checkNotes(out.notes);
	return out;
}

// ── arrangements ────────────────────────────────────────────────────────

/**
 * The kinds of arrangement: a continuing relationship between two things, each in a role. `says`
 * is how it reads, `{a}` and `{b}` the two parties.
 */
export const ARRANGEMENT_TYPES = [
	{ value: "ownership", label: "Ownership", a: "Owner", b: "Owned", says: "{a} owns {b}", icon: "key-round" },
	{ value: "insurance", label: "Insurance", a: "Insurer", b: "Insured", says: "{a} insures {b}", icon: "shield" },
	{ value: "care", label: "Care", a: "Provider", b: "Patient", says: "{a} cares for {b}", icon: "stethoscope" },
	{ value: "service", label: "Service", a: "Provider", b: "Client", says: "{a} services {b}", icon: "wrench" },
	{ value: "employment", label: "Employment", a: "Employer", b: "Employee", says: "{a} employs {b}", icon: "briefcase" },
	{ value: "lease", label: "Lease", a: "Landlord", b: "Tenant", says: "{a} rents to {b}", icon: "door-open" },
	{ value: "membership", label: "Membership", a: "Organization", b: "Member", says: "{b} is a member of {a}", icon: "id-card" },
	{ value: "subscription", label: "Subscription", a: "Provider", b: "Subscriber", says: "{b} subscribes to {a}", icon: "repeat" },
	{ value: "warranty", label: "Warranty", a: "Provider", b: "Covered", says: "{a}'s warranty covers {b}", icon: "badge-check" },
	{ value: "loan", label: "Loan", a: "Lender", b: "Borrower", says: "{a} lends to {b}", icon: "landmark" },
	{ value: "other", label: "Other", a: "Party", b: "Party", says: "{a} and {b}", icon: "link" },
] as const;
export type ArrangementType = (typeof ARRANGEMENT_TYPES)[number]["value"];
export const isArrangementType = (v: unknown): v is ArrangementType => ARRANGEMENT_TYPES.some((t) => t.value === v);
export const arrangementTypeOf = (v: ArrangementType) => ARRANGEMENT_TYPES.find((t) => t.value === v)!;

/** Two parties (thing ids; null when a party was deleted), a name of its own, its dates and notes. */
export type ArrangementState = { type: ArrangementType; a: number | null; b: number | null; name: string; starts: string; renews: string; ends: string; notes: string };
export type Arrangement = Current<ArrangementState>;
export const ARRANGEMENT = "arrangement";
export const DATES = ["starts", "renews", "ends"] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A local date (`YYYY-MM-DD`) or "", as date fields send them. */
export function checkDate(v: string, label: string): string {
	if (v === "") return v;
	const date = v.slice(0, 10);
	const at = new Date(`${date}T00:00:00`).getTime();
	if (!DATE.test(date) || Number.isNaN(at) || localDate(at) !== date) throw new Invalid(`${label} isn't a date: "${v}".`);
	return date;
}

/** A local date for an epoch time. */
export const localDate = (at: number) => {
	const d = new Date(at);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Words for a local date: "Mar 3, 2027". */
export const dateWords = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// ── happenings ──────────────────────────────────────────────────────────

/** Something that happened, on a day, to the things it involved: a past fact, never a plan. */
export type HappeningState = { title: string; date: string; things: number[]; notes: string };
export type Happening = Current<HappeningState>;
export const HAPPENING = "happening";
/** The most things one happening involves. */
export const MAX_INVOLVED = 50;

/** "December 2026" for a local date. */
export const monthWords = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

// ── the world ───────────────────────────────────────────────────────────

/** World's data and its rules, over a store. */
export class World {
	constructor(
		readonly store: Store,
		readonly now: () => number = Date.now,
	) {}

	/** Me, the person: made when the data has none, kept by id in `meta`. */
	selfId(): number {
		const id = Number(this.store.meta("self"));
		if (id && this.store.get(THING, id)) return id;
		return this.store.transaction(() => {
			const me = this.store.add<ThingState>(THING, { name: ME, kind: "person", notes: "", archived: false }, this.now());
			this.store.setMeta("self", String(me.id));
			return me.id;
		});
	}

	things(): Thing[] {
		return this.store.all<ThingState>(THING);
	}

	thing(id: number): Thing | undefined {
		return this.store.get<ThingState>(THING, id);
	}

	isSelf(t: Pick<Thing, "id">) {
		return t.id === this.selfId();
	}

	/** Each thing's name as choices show it, unique: its name, or with its kind, or with its id too. */
	labels(things = this.things()): Map<number, string> {
		const count = (f: (t: Thing) => string) => things.reduce((m, t) => m.set(f(t), (m.get(f(t)) ?? 0) + 1), new Map<string, number>());
		const byName = count((t) => t.name.toLowerCase());
		const withKind = (t: Thing) => `${t.name} (${kindOf(t.kind).label})`;
		const byKind = count((t) => withKind(t).toLowerCase());
		return new Map(things.map((t) => [t.id, byName.get(t.name.toLowerCase())! === 1 ? t.name : byKind.get(withKind(t).toLowerCase())! === 1 ? withKind(t) : `${t.name} (${kindOf(t.kind).label} ${t.id})`]));
	}

	addThing(fields: Pick<ThingState, "name" | "kind"> & Partial<ThingState>): Thing {
		const f = checkThing({ notes: "", archived: false, ...fields }) as ThingState;
		return this.store.add<ThingState>(THING, f, this.now());
	}

	changeThing(id: number, patch: Partial<ThingState>) {
		const f = checkThing(patch);
		if (f.archived && id === this.selfId()) throw new Invalid("Me can't be archived.");
		return this.store.change<ThingState>(THING, id, f, this.now());
	}

	/** Deletes a thing for good; arrangements and happenings it was part of lose it (a revision each). Returns them too. */
	deleteThing(id: number): { thing: Thing; arrangements: Arrangement[]; happenings: Happening[] } | undefined {
		if (id === this.selfId()) throw new Invalid("Me can't be deleted.");
		return this.store.transaction(() => {
			const thing = this.store.delete<ThingState>(THING, id);
			if (!thing) return undefined;
			const touched: Arrangement[] = [];
			for (const a of this.arrangementsOf(id)) {
				const patch: Partial<ArrangementState> = { ...(a.a === id && { a: null }), ...(a.b === id && { b: null }) };
				touched.push(this.store.change<ArrangementState>(ARRANGEMENT, a.id, patch, this.now())!.after);
			}
			const happenings = this.happeningsOf(id).map((h) => this.store.change<HappeningState>(HAPPENING, h.id, { things: h.things.filter((t) => t !== id) }, this.now())!.after);
			return { thing, arrangements: touched, happenings };
		});
	}

	// ── arrangements ──

	arrangements(): Arrangement[] {
		return this.store.all<ArrangementState>(ARRANGEMENT);
	}

	arrangement(id: number): Arrangement | undefined {
		return this.store.get<ArrangementState>(ARRANGEMENT, id);
	}

	arrangementsOf(thing: number): Arrangement[] {
		return this.arrangements().filter((a) => a.a === thing || a.b === thing);
	}

	private checkArrangement(fields: Partial<ArrangementState>): Partial<ArrangementState> {
		const out = { ...fields };
		if (out.type !== undefined && !isArrangementType(out.type)) throw new Invalid(`There's no kind of arrangement "${out.type}".`);
		for (const party of ["a", "b"] as const) {
			const id = out[party];
			if (id !== undefined && id !== null && !this.thing(id)) throw new Invalid("That person or thing is no longer in World.");
		}
		if (out.name !== undefined) {
			out.name = out.name.replace(/\s+/g, " ").trim();
			if (out.name.length > LIMITS.name) throw new Invalid(`A name can be at most ${LIMITS.name} characters.`);
		}
		for (const d of DATES) if (out[d] !== undefined) out[d] = checkDate(out[d]!, { starts: "Starts", renews: "Renews", ends: "Ends" }[d]);
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	addArrangement(fields: Pick<ArrangementState, "type"> & Partial<ArrangementState>): Arrangement {
		const f = this.checkArrangement({ a: null, b: null, name: "", starts: "", renews: "", ends: "", notes: "", ...fields }) as ArrangementState;
		if (f.a === null || f.b === null) throw new Invalid(`Choose its ${arrangementTypeOf(f.type).a} and its ${arrangementTypeOf(f.type).b}.`);
		if (f.a === f.b) throw new Invalid("An arrangement is between two different people or things.");
		return this.store.add<ArrangementState>(ARRANGEMENT, f, this.now());
	}

	changeArrangement(id: number, patch: Partial<ArrangementState>) {
		const f = this.checkArrangement(patch);
		const now = this.arrangement(id);
		if (now && (f.a ?? now.a) !== null && (f.a ?? now.a) === (f.b ?? now.b)) throw new Invalid("An arrangement is between two different people or things.");
		return this.store.change<ArrangementState>(ARRANGEMENT, id, f, this.now());
	}

	deleteArrangement(id: number) {
		return this.store.delete<ArrangementState>(ARRANGEMENT, id);
	}

	// ── happenings ──

	/** Every happening, newest first. */
	happenings(): Happening[] {
		return this.store.all<HappeningState>(HAPPENING).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
	}

	happening(id: number): Happening | undefined {
		return this.store.get<HappeningState>(HAPPENING, id);
	}

	/** The happenings a thing was part of, newest first. */
	happeningsOf(thing: number): Happening[] {
		return this.happenings().filter((h) => h.things.includes(thing));
	}

	private checkHappening(fields: Partial<HappeningState>): Partial<HappeningState> {
		const out = { ...fields };
		if (out.title !== undefined) out.title = tidyName(out.title, "What happened");
		if (out.date !== undefined) {
			out.date = checkDate(out.date, "When");
			if (!out.date) throw new Invalid("Say when it happened.");
			if (out.date > localDate(this.now())) throw new Invalid("A happening is something that happened: its date can't be after today. Something to do later is a task in OnTrack.");
		}
		if (out.things !== undefined) {
			out.things = [...new Set(out.things)];
			if (out.things.length > MAX_INVOLVED) throw new Invalid(`A happening involves at most ${MAX_INVOLVED} people or things.`);
			if (out.things.some((id) => !this.thing(id))) throw new Invalid("That person or thing is no longer in World.");
		}
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	/** Adds a happening; its first revision holds from the day it happened. */
	addHappening(fields: Pick<HappeningState, "title"> & Partial<HappeningState>): Happening {
		const f = this.checkHappening({ date: localDate(this.now()), things: [], notes: "", ...fields }) as HappeningState;
		return this.store.add<HappeningState>(HAPPENING, f, this.now(), f.date);
	}

	/** Changes a happening: a correction, true from when it's recorded. */
	changeHappening(id: number, patch: Partial<HappeningState>) {
		return this.store.change<HappeningState>(HAPPENING, id, this.checkHappening(patch), this.now());
	}

	deleteHappening(id: number) {
		return this.store.delete<HappeningState>(HAPPENING, id);
	}

	/** Who and what a happening involved, by label, in the order given. */
	involved(h: Pick<HappeningState, "things">, labels = this.labels()): string[] {
		return h.things.flatMap((id) => (labels.has(id) ? [labels.get(id)!] : []));
	}

	/** How an arrangement reads: its own name, or its kind's sentence with the parties' names. */
	title(a: ArrangementState, labels = this.labels()): string {
		if (a.name) return a.name;
		const party = (id: number | null) => (id === null ? "—" : (labels.get(id) ?? "—"));
		return arrangementTypeOf(a.type).says.replace("{a}", party(a.a)).replace("{b}", party(a.b));
	}

	/** Whether it has ended: its end date is before today. */
	ended(a: Pick<ArrangementState, "ends">): boolean {
		return !!a.ends && a.ends < localDate(this.now());
	}
}

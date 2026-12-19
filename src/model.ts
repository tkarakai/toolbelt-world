// What World keeps, over the store's records: things (with Me, the person, always there),
// arrangements between them, happenings (what happened, to whom), and a thing's measurements and
// documents (links to the person's files, never copies). Checks throw `Invalid` with words for the person.
import { homedir } from "node:os";
import { join } from "node:path";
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

// ── measurements ────────────────────────────────────────────────────────

/** A reading of something about a thing on a day: its odometer, its weight. */
export type MeasurementState = { thing: number; quantity: string; value: number; unit: string; date: string; notes: string };
export type Measurement = Current<MeasurementState>;
export const MEASUREMENT = "measurement";
export const MEASURE_LIMITS = { quantity: 80, unit: 20, notes: 2000 };

/** A number as people write it: "84,900", "1 250.5", "-3". */
export function parseNumber(v: unknown, label = "A value"): number {
	if (typeof v === "number" && Number.isFinite(v)) return v;
	const text = String(v ?? "").replace(/[\s,_]/g, "");
	const n = Number(text);
	if (!text || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(text) || !Number.isFinite(n)) throw new Invalid(`${label} must be a number: "${String(v ?? "")}".`);
	return n;
}

/** A value with its unit: "84,900 km". */
export const measured = (m: Pick<MeasurementState, "value" | "unit">) => `${m.value.toLocaleString("en-US", { maximumFractionDigits: 6 })}${m.unit ? ` ${m.unit}` : ""}`;

// ── documents ───────────────────────────────────────────────────────────

/** A link to one of the person's files: World never copies, moves or changes it. */
export type DocumentState = { thing: number; title: string; path: string; expires: string; notes: string };
export type Document = Current<DocumentState>;
export const DOCUMENT = "document";
export const PATH_LIMIT = 1024;

/** A path as written ("~/Documents/policy.pdf") made absolute; refused unless it is. */
export function checkPath(v: string): string {
	const p = v.trim().replace(/^file:\/\//, "");
	const full = p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
	if (!full) throw new Invalid("Give the file's path.");
	if (!full.startsWith("/")) throw new Invalid(`Give the file's full path (as Finder's Copy as Pathname gives it): "${v}".`);
	if (full.length > PATH_LIMIT) throw new Invalid(`A path can be at most ${PATH_LIMIT} characters.`);
	return full;
}

/**
 * A path inside World's own data folder (the sandbox's sample files), kept relative to it: the
 * folder moves (ToolBelt prepares data in a transaction folder), so its absolute path can't be kept.
 * The person's own files are always absolute.
 */
export const IN_DATA = "world-data:";

/** A path shown with ~ for the home folder. */
export const shortPath = (p: string) => (p === homedir() || p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);
/** A file's name from its path. */
export const fileName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

// ── the world ───────────────────────────────────────────────────────────

/** World's data and its rules, over a store. */
export class World {
	constructor(
		readonly store: Store,
		readonly now: () => number = Date.now,
		/** World's data folder now, for paths kept relative to it (`IN_DATA`). */
		readonly dataRoot: () => string = () => "",
	) {}

	/** Where a document's file is now. */
	filePath(d: Pick<DocumentState, "path">): string {
		return d.path.startsWith(IN_DATA) ? join(this.dataRoot(), d.path.slice(IN_DATA.length)) : d.path;
	}

	/** A document's path as the person reads it: with ~, or "World data/…" for World's own files. */
	shownPath(d: Pick<DocumentState, "path">): string {
		return d.path.startsWith(IN_DATA) ? `World data/${d.path.slice(IN_DATA.length)}` : shortPath(d.path);
	}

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

	/**
	 * Deletes a thing for good with its measurements and document links (never the files);
	 * arrangements and happenings it was part of lose it (a revision each). Returns those too.
	 */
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
			for (const m of this.measurementsOf(id)) this.store.delete(MEASUREMENT, m.id);
			for (const d of this.documentsOf(id)) this.store.delete(DOCUMENT, d.id);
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

	// ── measurements ──

	/** A thing's measurements, newest first. */
	measurementsOf(thing: number): Measurement[] {
		return this.store
			.all<MeasurementState>(MEASUREMENT)
			.filter((m) => m.thing === thing)
			.sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
	}

	measurement(id: number): Measurement | undefined {
		return this.store.get<MeasurementState>(MEASUREMENT, id);
	}

	/** A thing's quantities, the most recently measured first, each with its readings oldest first. */
	quantities(thing: number): { quantity: string; latest: Measurement; readings: Measurement[] }[] {
		const by = new Map<string, Measurement[]>();
		for (const m of this.measurementsOf(thing)) {
			const k = m.quantity.toLowerCase();
			by.set(k, [...(by.get(k) ?? []), m]);
		}
		return [...by.values()].map((ms) => ({ quantity: ms[0].quantity, latest: ms[0], readings: [...ms].reverse() }));
	}

	/**
	 * Adds a measurement. A quantity the thing already has keeps its spelling, and without a unit
	 * takes the one it had last.
	 */
	addMeasurement(fields: { thing: number; quantity: string; value: unknown; unit?: string; date?: string; notes?: string }): Measurement {
		if (!this.thing(fields.thing)) throw new Invalid("That person or thing is no longer in World.");
		const quantity = tidyName(fields.quantity, "What was measured");
		if (quantity.length > MEASURE_LIMITS.quantity) throw new Invalid(`What was measured can be at most ${MEASURE_LIMITS.quantity} characters.`);
		const before = this.quantities(fields.thing).find((q) => q.quantity.toLowerCase() === quantity.toLowerCase());
		const unit = (fields.unit ?? "").trim() || before?.latest.unit || "";
		if (unit.length > MEASURE_LIMITS.unit) throw new Invalid(`A unit can be at most ${MEASURE_LIMITS.unit} characters.`);
		const date = checkDate(fields.date || localDate(this.now()), "When");
		if (date > localDate(this.now())) throw new Invalid("A measurement is a reading taken: its date can't be after today.");
		const notes = fields.notes ?? "";
		if (notes.length > MEASURE_LIMITS.notes) throw new Invalid(`Notes can be at most ${MEASURE_LIMITS.notes} characters.`);
		const state: MeasurementState = { thing: fields.thing, quantity: before?.quantity ?? quantity, value: parseNumber(fields.value), unit, date, notes };
		return this.store.add<MeasurementState>(MEASUREMENT, state, this.now(), date);
	}

	deleteMeasurement(id: number) {
		return this.store.delete<MeasurementState>(MEASUREMENT, id);
	}

	// ── documents ──

	/** A thing's documents, by title. */
	documentsOf(thing: number): Document[] {
		return this.store
			.all<DocumentState>(DOCUMENT)
			.filter((d) => d.thing === thing)
			.sort((x, y) => x.title.localeCompare(y.title, undefined, { sensitivity: "base" }) || x.id - y.id);
	}

	document(id: number): Document | undefined {
		return this.store.get<DocumentState>(DOCUMENT, id);
	}

	/** Adds a link to a file; its title is the file's name unless given. The file needn't exist yet. */
	addDocument(fields: { thing: number; path: string; title?: string; expires?: string; notes?: string }, options: { inData?: boolean } = {}): Document {
		if (!this.thing(fields.thing)) throw new Invalid("That person or thing is no longer in World.");
		// Only World itself adds a file of its own data folder (the sandbox's samples), by its relative path.
		const path = options.inData ? IN_DATA + fields.path : checkPath(fields.path);
		const title = tidyName(fields.title?.trim() || fileName(path), "A title");
		const expires = checkDate(fields.expires ?? "", "Expires");
		const notes = checkNotes(fields.notes ?? "");
		return this.store.add<DocumentState>(DOCUMENT, { thing: fields.thing, title, path, expires, notes }, this.now());
	}

	changeDocument(id: number, patch: Partial<Omit<DocumentState, "thing">>) {
		const f: Partial<DocumentState> = { ...patch };
		if (f.path !== undefined) f.path = checkPath(f.path);
		if (f.title !== undefined) f.title = tidyName(f.title, "A title");
		if (f.expires !== undefined) f.expires = checkDate(f.expires, "Expires");
		if (f.notes !== undefined) checkNotes(f.notes);
		return this.store.change<DocumentState>(DOCUMENT, id, f, this.now());
	}

	deleteDocument(id: number) {
		return this.store.delete<DocumentState>(DOCUMENT, id);
	}

	/** Whether a document has expired: its expiry date is before today. */
	expired(d: Pick<DocumentState, "expires">): boolean {
		return !!d.expires && d.expires < localDate(this.now());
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

// What World keeps, over the store's records: things (with Me, the person, always there),
// arrangements between them, events (what happened, to whom), and a thing's measurements and
// documents (links to the person's files, never copies). Checks throw `Invalid` with words for the person.
import { homedir } from "node:os";
import { join } from "node:path";
import { HUES, type Hue } from "@toolbelt/sdk";
import { Invalid, stable, type Current, type Store } from "./store";
import { dateWords, localDate, quantityWords, readNumber, realDate, shareWords } from "./format";
import { checkMeaning } from "./meanings";
import { loanMonths, loanPayment, noticeDay, rolesNamed, shiftDate, termType, type NextContext, type ReadContext, type TermFields, type TermRef, type TermRole } from "./terms";

// ── kinds ───────────────────────────────────────────────────────────────

/** Icons a kind can show (Lucide names), in the order the picker lists them. */
export const ICONS: { icon: string; label: string }[] = [
	["user", "Person"], ["users", "People"], ["baby", "Baby"], ["heart", "Heart"], ["building-2", "Building"], ["building", "Office"], ["landmark", "Bank"], ["store", "Shop"], ["school", "School"], ["hospital", "Hospital"],
	["briefcase", "Work"], ["house", "House"], ["warehouse", "Storage"], ["tent", "Tent"], ["car", "Car"], ["bike", "Bike"], ["bus", "Bus"], ["truck", "Truck"], ["sailboat", "Boat"], ["plane", "Plane"],
	["paw-print", "Pet"], ["dog", "Dog"], ["cat", "Cat"], ["bird", "Bird"], ["fish", "Fish"], ["smartphone", "Phone"], ["laptop", "Laptop"], ["monitor", "Monitor"], ["tablet", "Tablet"], ["watch", "Watch"],
	["tv", "TV"], ["camera", "Camera"], ["headphones", "Headphones"], ["printer", "Printer"], ["router", "Router"], ["map-pin", "Place"], ["map", "Map"], ["mountain", "Mountain"], ["trees", "Trees"], ["globe", "Globe"],
	["key-round", "Key"], ["shield", "Shield"], ["stethoscope", "Care"], ["wrench", "Service"], ["door-open", "Door"], ["id-card", "Card"], ["repeat", "Repeat"], ["badge-check", "Badge"], ["credit-card", "Credit card"], ["wallet", "Wallet"],
	["piggy-bank", "Savings"], ["receipt", "Receipt"], ["file-text", "Document"], ["book", "Book"], ["graduation-cap", "Education"], ["dumbbell", "Fitness"], ["music", "Music"], ["gift", "Gift"], ["package", "Package"], ["gem", "Jewelry"],
	["sofa", "Furniture"], ["plug", "Appliance"], ["zap", "Electricity"], ["flame", "Gas"], ["droplet", "Water"], ["sun", "Sun"], ["link", "Link"], ["handshake", "Agreement"], ["scale", "Legal"], ["phone", "Phone line"],
	["mail", "Mail"], ["calendar", "Calendar"], ["shapes", "Shapes"],
].map(([icon, label]) => ({ icon, label }));
export const isIcon = (v: unknown): v is string => ICONS.some((i) => i.icon === v);
export const isHue = (v: unknown): v is Hue => (HUES as readonly string[]).includes(v as string);

/** What a thing is (Person, Vehicle…): the person's own list, in their order, with a color and an icon. */
export type KindState = { name: string; plural: string; color: Hue; icon: string; order: number };
export type Kind = Current<KindState>;
export const KIND = "kind";

/** The kinds a new World starts with; the person renames, recolors, reorders or deletes them. */
export const DEFAULT_KINDS: Omit<KindState, "order">[] = [
	{ name: "Person", plural: "People", color: "blue", icon: "user" },
	{ name: "Organization", plural: "Organizations", color: "violet", icon: "building-2" },
	{ name: "Home", plural: "Homes", color: "amber", icon: "house" },
	{ name: "Vehicle", plural: "Vehicles", color: "sky", icon: "car" },
	{ name: "Pet", plural: "Pets", color: "orange", icon: "paw-print" },
	{ name: "Device", plural: "Devices", color: "slate", icon: "smartphone" },
	{ name: "Place", plural: "Places", color: "green", icon: "map-pin" },
];

/** A party's place in an arrangement: one of its parties (an insurer), or what it's about (the car insured). */
export type Participation = "participant" | "subject";
export const PARTICIPATIONS: { value: Participation; label: string }[] = [
	{ value: "participant", label: "Party" },
	{ value: "subject", label: "Subject" },
];
export const isParticipation = (v: unknown): v is Participation => v === "participant" || v === "subject";

/**
 * A role of a kind of arrangement: its name, its place, and the kinds of thing it takes (any when
 * empty). Its arrangements name it by `id`, so a change here shows in every one of them. With
 * `shares`, its assignments carry a share (basis points); with `owns` (which needs `shares`, and a
 * participant), those shares are ownership of the arrangement's subject things. `part` is the part
 * it plays in what its kind is understood as (`meanings.ts`: a loan's lender), when it plays one.
 * Meaning never comes from a role's name: only from these.
 */
export type RoleTemplate = { id: number; name: string; participation: Participation; kinds: number[]; color?: Hue; shares: boolean; owns: boolean; part?: string };
/** A role's color: its own, else its kind's (a subject's slate), until the person picks one. */
export const roleColor = (kind: { color: Hue }, role: { participation: Participation; color?: Hue }): Hue => role.color ?? (role.participation === "subject" ? "slate" : kind.color);
/** A role as callers give it: `shares` and `owns` are off unless given, and it plays no part unless given. */
export type RoleInput = Omit<RoleTemplate, "id" | "shares" | "owns"> & { shares?: boolean; owns?: boolean };
/** A role as an editor sends it: with the id of one the kind has, or none for a new one. */
export type RoleEdit = RoleInput & { id?: number };

/**
 * A kind of arrangement (Insurance, Lease): its roles, which every arrangement of it has,
 * `verb`, how it reads ("insures": its first role's things insure its second's), and `means`,
 * what it is understood as (a meaning's key, `meanings.ts`), when the person said so.
 */
export type ArrangementKindState = { name: string; verb: string; color: Hue; icon: string; order: number; roles: RoleTemplate[]; means?: string };
export type ArrangementKind = Current<ArrangementKindState>;
export const ARRANGEMENT_KIND = "arrangement-kind";
/** The most roles an arrangement or a kind has. */
export const MAX_ROLES = 6;

type DefaultRole = { name: string; participation: Participation; kinds?: string[]; shares?: boolean; owns?: boolean; part?: string };
/**
 * The kinds of arrangement a new World starts with, their roles' kinds by name, and what each is
 * understood as. Only a new World gets `means` and `part`: the upgrade steps that add these kinds
 * to older data leave them for the person to say.
 */
export const DEFAULT_ARRANGEMENT_KINDS: { name: string; verb: string; color: Hue; icon: string; means?: string; roles: DefaultRole[] }[] = [
	{ name: "Ownership", verb: "owns", color: "amber", icon: "key-round", means: "ownership", roles: [{ name: "Owner", participation: "participant", part: "owner", shares: true, owns: true }, { name: "Owned", participation: "subject", part: "owned" }] },
	{ name: "Insurance", verb: "insures", color: "blue", icon: "shield", means: "insurance", roles: [{ name: "Insurer", participation: "participant", part: "insurer", kinds: ["Organization"] }, { name: "Insured", participation: "subject", part: "insured" }, { name: "Policyholder", participation: "participant", part: "policyholder", kinds: ["Person", "Organization"] }] },
	{ name: "Care", verb: "cares for", color: "rose", icon: "stethoscope", roles: [{ name: "Provider", participation: "participant" }, { name: "Patient", participation: "participant" }] },
	{ name: "Service", verb: "services", color: "slate", icon: "wrench", roles: [{ name: "Provider", participation: "participant" }, { name: "Serviced", participation: "subject" }] },
	{ name: "Employment", verb: "employs", color: "indigo", icon: "briefcase", means: "employment", roles: [{ name: "Employer", participation: "participant", part: "employer" }, { name: "Employee", participation: "participant", part: "employee", kinds: ["Person"] }] },
	{ name: "Lease", verb: "rents to", color: "teal", icon: "door-open", means: "lease", roles: [{ name: "Landlord", participation: "participant", part: "lessor" }, { name: "Tenant", participation: "participant", part: "lessee" }, { name: "Leased", participation: "subject", part: "leased" }] },
	{ name: "Membership", verb: "is a member of", color: "purple", icon: "id-card", roles: [{ name: "Member", participation: "participant" }, { name: "Organization", participation: "participant", kinds: ["Organization"] }] },
	{ name: "Subscription", verb: "subscribes to", color: "cyan", icon: "repeat", roles: [{ name: "Subscriber", participation: "participant" }, { name: "Provider", participation: "participant" }] },
	{ name: "Warranty", verb: "covers", color: "emerald", icon: "badge-check", roles: [{ name: "Warrantor", participation: "participant" }, { name: "Covered", participation: "subject" }] },
	{ name: "Loan", verb: "lends to", color: "red", icon: "landmark", means: "loan", roles: [{ name: "Lender", participation: "participant", part: "lender" }, { name: "Borrower", participation: "participant", part: "borrower" }, { name: "Servicer", participation: "participant", part: "servicer", kinds: ["Organization"] }, { name: "Secured by", participation: "subject", part: "security" }] },
	{ name: "Bank account", verb: "holds an account for", color: "lime", icon: "wallet", means: "account", roles: [{ name: "Bank", participation: "participant", part: "institution", kinds: ["Organization"] }, { name: "Account holder", participation: "participant", part: "holder", kinds: ["Person", "Organization"] }] },
	{ name: "Credit card", verb: "issues a card to", color: "pink", icon: "credit-card", means: "credit-line", roles: [{ name: "Issuer", participation: "participant", part: "grantor", kinds: ["Organization"] }, { name: "Cardholder", participation: "participant", part: "holder", kinds: ["Person", "Organization"] }] },
	// Family: who people are to each other, assembled from two kinds (a grandparent is a parent's parent). Partners share one role (`title`).
	{ name: "Partnership", verb: "are partners", color: "fuchsia", icon: "heart", means: "partnership", roles: [{ name: "Partner", participation: "participant", part: "partner", kinds: ["Person"] }] },
	{ name: "Parenthood", verb: "is a parent of", color: "orange", icon: "baby", means: "parenthood", roles: [{ name: "Parent", participation: "participant", part: "parent", kinds: ["Person"] }, { name: "Child", participation: "participant", part: "child", kinds: ["Person"] }] },
];

// ── things ──────────────────────────────────────────────────────────────

export const LIMITS = { name: 200, notes: 100_000, verb: 60 };

/** A person, thing or place; `kind` is a kind's id. */
export type ThingState = { name: string; kind: number; notes: string; archived: boolean };
export type Thing = Current<ThingState>;
export const THING = "thing";

/** The name Me starts with; the person can rename it. */
export const ME = "Me";
/** Words that find Me whatever its name. */
export const ME_WORDS = ["me", "you", "myself"];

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

// ── arrangements ────────────────────────────────────────────────────────

/** An arrangement's role: its kind's (`RoleTemplate`), which it names by id and never copies. */
export type Role = RoleTemplate;
/**
 * A thing in a role of the arrangement's kind (`role`, the role's id), from `from` to `to` (local
 * dates, both days included; "" for the arrangement's own start, or for still), and the day World
 * learned of it (`added`).
 */
export type Assignment = { id: number; role: number; thing: number; from: string; to: string; added: string; share?: number };

export { dateWords, localDate, monthWords, shareWords } from "./format";

/** A whole: shares are basis points, 10000 the whole of a role. */
export const WHOLE = 10_000;
/** A share as people write it ("60", "60%", "33.33 %", "33,33" where the region writes it so) or as a number field sends it (60), in basis points; "" is null (not recorded). */
export function parseShare(v: unknown): number | null {
	if (typeof v === "number") {
		const bp = Math.round(v * 100);
		if (!Number.isFinite(v) || v < 0 || Math.abs(v * 100 - bp) > 1e-6) throw new Invalid(`A share is a percentage from 0 to 100, with at most two decimals: ${v}.`);
		if (bp > WHOLE) throw new Invalid(`A share is at most 100%: ${v}.`);
		return bp;
	}
	const text = String(v ?? "").replace(/[\s\u00a0%]/g, "").replace(",", ".");
	if (!text) return null;
	if (!/^\d+(\.\d{0,2})?$/.test(text)) throw new Invalid(`A share is a percentage from 0 to 100, with at most two decimals: "${String(v)}".`);
	const [whole, part = ""] = text.split(".");
	const bp = Number(whole) * 100 + Number(part.padEnd(2, "0"));
	if (bp > WHOLE) throw new Invalid(`A share is at most 100%: "${String(v)}".`);
	return bp;
}
/** A thing to put in a role: by id, or with its share and dates. */
export type Party = number | { thing: number; share?: number | null; from?: string; to?: string };

/**
 * A continuing relationship between people and things: its kind (whose roles it has), who or what
 * is in each role, its dates, and the arrangement it replaces or is part of.
 */
export type ArrangementState = {
	kind: number;
	name: string;
	starts: string;
	renews: string;
	ends: string;
	notes: string;
	replaces: number | null;
	parent: number | null;
	assignments: Assignment[];
};
export type Arrangement = Current<ArrangementState>;
export const ARRANGEMENT = "arrangement";
export const DATES = ["starts", "renews", "ends"] as const;
/** The most things in one arrangement, past ones too. */
export const MAX_ASSIGNMENTS = 200;

// ── terms ───────────────────────────────────────────────────────────────

/**
 * One stretch of a term's timeline: from `from` (a local date; "" for the first, from its start)
 * until `until`, the first day it no longer holds ("" for the last: it holds while its arrangement
 * does), with its type's fields.
 */
export type Segment = { from: string; until: string; fields: TermFields };
/**
 * A typed term of an arrangement (LifeOR2 §5.4): its type (terms.ts), name and notes, and a
 * complete, non-overlapping timeline. A change in the world (rent rising from Mar 1) is a revision
 * whose timeline adds a segment; a correction is a revision that rewrites one: earlier revisions
 * still say what World knew when.
 */
export type TermState = { arrangement: number; type: string; name: string; notes: string; timeline: Segment[] };
export type Term = Current<TermState>;
export const TERM = "term";
export const MAX_TERMS = 50;
export const MAX_SEGMENTS = 100;

/** A local date (`YYYY-MM-DD`) or "", as date fields send them. */
export function checkDate(v: string, label: string): string {
	if (v === "") return v;
	const date = v.slice(0, 10);
	if (!realDate(date)) throw new Invalid(`${label} isn't a date: "${v}".`);
	return date;
}

/** "A, B and C" (or "or"). */
/** A verb for several: "owns" → "own", "cares for" → "care for", "is a member of" → "are members of". */
export function pluralVerb(verb: string): string {
	const [first, ...rest] = verb.split(" ");
	const irregular: Record<string, string> = { is: "are", has: "have", does: "do", was: "were" };
	let word = irregular[first.toLowerCase()];
	if (!word) {
		if (/(ss|sh|ch|x|z|o)es$/i.test(first)) word = first.slice(0, -2);
		else if (/[^aeiou]ies$/i.test(first)) word = `${first.slice(0, -3)}y`;
		else if (/[^s]s$/i.test(first)) word = first.slice(0, -1);
		else word = first;
	}
	if (word === "are" && rest[0] === "a" && rest.length > 1) return ["are", `${rest[1]}s`, ...rest.slice(2)].join(" ");
	return [word, ...rest].join(" ");
}
/** A verb for "I": "owns" → "own", "is a member of" → "am a member of", "was" stays. */
export function selfVerb(verb: string): string {
	const [first, ...rest] = verb.split(" ");
	const word = { is: "am", was: "was" }[first.toLowerCase()] ?? pluralVerb(first);
	return [word, ...rest].join(" ");
}
/** A role's name for several: "Partner" → "Partners", "Party" → "Parties", "Witness" → "Witnesses". */
export function pluralName(name: string): string {
	const irregular: Record<string, string> = { child: "children", person: "people" };
	const known = irregular[name.toLowerCase()];
	if (known) return /^[A-Z]/.test(name) ? known[0].toUpperCase() + known.slice(1) : known;
	if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
	return /(s|sh|ch|x|z)$/i.test(name) ? `${name}es` : `${name}s`;
}

export const listWords = (items: string[], and = "and") => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Words for a local date: "Mar 3, 2027". */
/** The three kinds of record other plugins and fields can name. */
export type SubjectType = "thing" | "arrangement" | "event";


// ── events ──────────────────────────────────────────────────────────

/** Something that happened, on a day, to the things it involved: a past fact, never a plan. */
/** `involved`: the ids of the things and arrangements it involved (ids are unique across types). */
export type EventState = { title: string; date: string; involved: number[]; notes: string };
export type Event = Current<EventState>;
export const EVENT = "event";
/** The most things one event involves. */
export const MAX_INVOLVED = 50;


// ── measurements ────────────────────────────────────────────────────────

/** A reading of something about a thing on a day: its odometer, its weight. */
export type MeasurementState = { thing: number; quantity: string; value: number; unit: string; date: string; notes: string };
export type Measurement = Current<MeasurementState>;
export const MEASUREMENT = "measurement";
export const MEASURE_LIMITS = { quantity: 80, unit: 20, notes: 2000 };

/** A number as a number field sends it or as people write it in their region: "84,900", "1 250,5", "-3". */
export function parseNumber(v: unknown, label = "A value"): number {
	const n = readNumber(v, label);
	if (n === null) throw new Invalid(`${label} must be a number.`);
	return n;
}

/** A value with its unit as the person reads it: "84,900 km" (in their measurement system where ToolBelt converts the unit). */
export const measured = (m: Pick<MeasurementState, "value" | "unit">) => quantityWords(m.value, m.unit);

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

/**
 * The role of another kind that one of a kind's roles becomes: with `same` (both kinds understood
 * as the same thing) the one playing the same part, else the one of the same name, without case.
 */
function roleFor<R extends Pick<RoleTemplate, "name" | "part">>(old: Pick<RoleTemplate, "name" | "part">, to: R[], same: boolean): R | undefined {
	return (same && old.part ? to.find((r) => r.part === old.part) : undefined) ?? to.find((r) => r.name.toLowerCase() === old.name.toLowerCase());
}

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

	/** Today in the person's time zone, as a local date (the SDK's `localToday` for World's clock). */
	today(): string {
		return localDate(this.now());
	}

	// ── kinds ──

	/** Kinds and arrangement kinds a new World starts with, once (`meta.seeded`). */
	seed() {
		if (this.store.meta("seeded")) return;
		this.store.transaction(() => {
			const kinds = new Map<string, number>();
			DEFAULT_KINDS.forEach((k, i) => kinds.set(k.name, this.store.add<KindState>(KIND, { ...k, order: i + 1 }, this.now()).id));
			DEFAULT_ARRANGEMENT_KINDS.forEach((k, i) =>
				this.store.add<ArrangementKindState>(ARRANGEMENT_KIND, { ...k, order: i + 1, roles: k.roles.map((r, j) => ({ id: j + 1, name: r.name, participation: r.participation, kinds: (r.kinds ?? []).map((n) => kinds.get(n)!), shares: r.shares ?? false, owns: r.owns ?? false, ...(r.part && { part: r.part }) })) }, this.now()),
			);
			this.store.setMeta("seeded", "1");
		});
	}

	/** The kinds, in the person's order. */
	kinds(): Kind[] {
		this.seed();
		return this.store.all<KindState>(KIND).sort((a, b) => a.order - b.order || a.id - b.id);
	}

	kind(id: number): Kind | undefined {
		return this.store.get<KindState>(KIND, id);
	}

	/** A kind by its name, ignoring case. */
	kindNamed(name: string): Kind | undefined {
		const n = name.replace(/\s+/g, " ").trim().toLowerCase();
		return this.kinds().find((k) => k.name.toLowerCase() === n);
	}

	/** A thing's kind; a stand-in when it's gone (never, as deleting a kind moves its things). */
	kindOf(t: Pick<ThingState, "kind">): Kind {
		return this.kind(t.kind) ?? { id: t.kind, name: "Unknown", plural: "Unknown", color: "stone", icon: "shapes", order: Number.MAX_SAFE_INTEGER, created: 0, updated: 0 };
	}

	/** The hue fewest kinds of a type use, for a new one. */
	private freeHue(used: Hue[]): Hue {
		return [...HUES].sort((a, b) => used.filter((h) => h === a).length - used.filter((h) => h === b).length)[0];
	}

	private checkKindFields<S extends { name: string; color: Hue; icon: string }>(type: string, id: number | null, f: Partial<S>, what: string): Partial<S> {
		const out = { ...f };
		if (out.name !== undefined) {
			out.name = tidyName(out.name, `A ${what}'s name`);
			const clash = this.store.all<{ name: string }>(type).find((k) => k.id !== id && k.name.toLowerCase() === out.name!.toLowerCase());
			if (clash) throw new Invalid(`There's a ${what} named ${clash.name} already.`);
		}
		if (out.color !== undefined && !isHue(out.color)) throw new Invalid(`"${out.color}" isn't a color.`);
		if (out.icon !== undefined && !isIcon(out.icon)) throw new Invalid(`"${out.icon}" isn't one of the icons.`);
		return out;
	}

	addKind(fields: Pick<KindState, "name"> & Partial<KindState>): Kind {
		const kinds = this.kinds();
		const f = this.checkKindFields<KindState>(KIND, null, { plural: "", icon: "shapes", color: this.freeHue(kinds.map((k) => k.color)), ...fields }, "kind");
		if (f.plural !== undefined) f.plural = f.plural.replace(/\s+/g, " ").trim().slice(0, LIMITS.name);
		return this.store.add<KindState>(KIND, { ...(f as KindState), order: Math.max(0, ...kinds.map((k) => k.order)) + 1 }, this.now());
	}

	changeKind(id: number, patch: Partial<Omit<KindState, "order">>) {
		const f = this.checkKindFields<KindState>(KIND, id, patch, "kind");
		if (f.plural !== undefined) f.plural = f.plural.replace(/\s+/g, " ").trim().slice(0, LIMITS.name);
		return this.store.change<KindState>(KIND, id, f, this.now());
	}

	/** The things of a kind. */
	thingsOfKind(kind: number): Thing[] {
		return this.things().filter((t) => t.kind === kind);
	}

	/**
	 * Deletes a kind; its things move to `moveTo` first (a revision each), which is needed when it
	 * has any. The last kind stays. Roles that took it take the kind its things moved to instead.
	 * Returns the things moved.
	 */
	deleteKind(id: number, moveTo?: number): { kind: Kind; moved: Thing[] } | undefined {
		const kind = this.kind(id);
		if (!kind) return undefined;
		if (this.kinds().length === 1) throw new Invalid("World needs at least one kind.");
		const things = this.thingsOfKind(id);
		if (things.length && (moveTo === undefined || moveTo === id || !this.kind(moveTo))) throw new Invalid(`Choose the kind its ${things.length === 1 ? "thing moves" : `${things.length} things move`} to.`);
		return this.store.transaction(() => {
			const moved = things.map((t) => this.store.change<ThingState>(THING, t.id, { kind: moveTo! }, this.now())!.after);
			// A role that took it takes the kind its things moved to instead, so they still fit.
			const instead = (kinds: number[]) => [...new Set(kinds.flatMap((x) => (x !== id ? [x] : moveTo !== undefined ? [moveTo] : [])))];
			for (const k of this.arrangementKinds()) {
				if (k.roles.some((r) => r.kinds.includes(id))) this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, k.id, { roles: k.roles.map((r) => ({ ...r, kinds: instead(r.kinds) })) }, this.now());
			}
			this.store.delete(KIND, id);
			return { kind, moved };
		});
	}

	/** Moves a kind or an arrangement kind before another (`before`), or to the end (null). */
	reorder(type: typeof KIND | typeof ARRANGEMENT_KIND, id: number, before: number | null) {
		const list = type === KIND ? this.kinds() : this.arrangementKinds();
		const moving = list.find((k) => k.id === id);
		if (!moving) throw new Invalid("That kind is no longer here.");
		const rest = list.filter((k) => k.id !== id);
		const at = before === null ? rest.length : rest.findIndex((k) => k.id === before);
		if (at < 0) throw new Invalid("That kind is no longer here.");
		rest.splice(at, 0, moving);
		this.store.transaction(() => rest.forEach((k, i) => k.order !== i + 1 && this.store.change<{ order: number }>(type, k.id, { order: i + 1 }, this.now())));
	}

	// ── arrangement kinds ──

	arrangementKinds(): ArrangementKind[] {
		this.seed();
		return this.store.all<ArrangementKindState>(ARRANGEMENT_KIND).sort((a, b) => a.order - b.order || a.id - b.id);
	}

	arrangementKind(id: number): ArrangementKind | undefined {
		return this.store.get<ArrangementKindState>(ARRANGEMENT_KIND, id);
	}

	arrangementKindNamed(name: string): ArrangementKind | undefined {
		const n = name.replace(/\s+/g, " ").trim().toLowerCase();
		return this.arrangementKinds().find((k) => k.name.toLowerCase() === n);
	}

	/** An arrangement's kind; a stand-in when it's gone (never, as deleting a kind moves its arrangements). */
	arrangementKindOf(a: Pick<ArrangementState, "kind">): ArrangementKind {
		return this.arrangementKind(a.kind) ?? { id: a.kind, name: "Unknown", verb: "", color: "stone", icon: "link", order: Number.MAX_SAFE_INTEGER, roles: [], created: 0, updated: 0 };
	}

	/** Every term's role references on these arrangements, for a check before roles go. */
	private termsNaming(arrangements: Arrangement[], roleIds: Set<number>): { term: Term; arrangement: Arrangement; role: number }[] {
		return arrangements.flatMap((a) =>
			this.termsOf(a.id).flatMap((t) => {
				const type = termType(t.type);
				if (!type) return [];
				const named = new Set(t.timeline.flatMap((s) => rolesNamed(type, s.fields)));
				return [...named].filter((r) => roleIds.has(r)).map((role) => ({ term: t, arrangement: a, role }));
			}),
		);
	}

	private checkVerb(verb: string) {
		const v = verb.replace(/\s+/g, " ").trim();
		if (v.length > LIMITS.verb) throw new Invalid(`A verb can be at most ${LIMITS.verb} characters.`);
		return v;
	}

	/** Checks roles' names, kinds and shares: names unique, at most `MAX_ROLES`; owning needs shares, and a participant. */
	private checkRoles<R extends RoleInput>(roles: R[]): (R & { shares: boolean; owns: boolean })[] {
		if (roles.length > MAX_ROLES) throw new Invalid(`An arrangement has at most ${MAX_ROLES} roles.`);
		const out = roles.map((r) => ({ ...r, name: tidyName(r.name, "A role's name"), kinds: [...new Set(r.kinds)], shares: r.shares === true, owns: r.owns === true }));
		for (const r of out) {
			if (!isParticipation(r.participation)) throw new Invalid(`"${r.participation}" isn't participant or subject.`);
			if (r.kinds.some((k) => !this.kind(k))) throw new Invalid("That kind is no longer here.");
			if (r.color !== undefined && !isHue(r.color)) throw new Invalid(`"${r.color}" isn't a color.`);
			if (r.owns && !r.shares) throw new Invalid(`${r.name} owns the subject, so its people and things hold shares: turn Shares on too.`);
			if (r.owns && r.participation !== "participant") throw new Invalid(`${r.name} is the subject: only a participant role owns the subject.`);
		}
		const names = out.map((r) => r.name.toLowerCase());
		const twice = names.find((n, i) => names.indexOf(n) !== i);
		if (twice) throw new Invalid(`There's a role named ${out.find((r) => r.name.toLowerCase() === twice)!.name} already.`);
		return out;
	}

	/** A new kind of arrangement's roles until the person names its own: someone, and what it's about. */
	static readonly NEW_ROLES: Omit<RoleTemplate, "id">[] = [
		{ name: "Party", participation: "participant", kinds: [], shares: false, owns: false },
		{ name: "Subject", participation: "subject", kinds: [], shares: false, owns: false },
	];

	addArrangementKind(fields: Pick<ArrangementKindState, "name"> & Partial<Omit<ArrangementKindState, "roles">> & { roles?: RoleInput[] }): ArrangementKind {
		const kinds = this.arrangementKinds();
		const { roles = World.NEW_ROLES, means, ...rest } = fields;
		const f = this.checkKindFields<ArrangementKindState>(ARRANGEMENT_KIND, null, { verb: "", icon: "link", color: this.freeHue(kinds.map((k) => k.color)), ...rest }, "kind of arrangement");
		f.verb = this.checkVerb(f.verb ?? "");
		const checked = checkMeaning(means || undefined, this.checkRoles(roles)).map((r, i) => ({ ...r, id: i + 1 }));
		return this.store.add<ArrangementKindState>(ARRANGEMENT_KIND, { ...(f as ArrangementKindState), roles: checked, order: Math.max(0, ...kinds.map((k) => k.order)) + 1, ...(means && { means }) }, this.now());
	}

	/** Changes a kind of arrangement's name, verb, color or icon. What it is understood as changes with its roles (`setRoles`). */
	changeArrangementKind(id: number, patch: Partial<Omit<ArrangementKindState, "order" | "roles" | "means">>) {
		const f = this.checkKindFields<ArrangementKindState>(ARRANGEMENT_KIND, id, patch, "kind of arrangement");
		if (f.verb !== undefined) f.verb = this.checkVerb(f.verb);
		return this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, id, f, this.now());
	}

	/** Adds a role to a kind of arrangement: every arrangement of it has it, with nobody in it yet. */
	addTemplate(kindId: number, role: RoleInput) {
		const k = this.arrangementKind(kindId);
		if (!k) throw new Invalid("That kind of arrangement is no longer here.");
		const roles = checkMeaning(k.means, this.checkRoles([...k.roles, { ...role, id: Math.max(0, ...k.roles.map((r) => r.id)) + 1 }]));
		return this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, kindId, { roles }, this.now());
	}

	/**
	 * Renames a kind's role, changes its place or the kinds it takes: every arrangement of the kind
	 * reads it so. Refused when someone already in it on one of them isn't of a kind it would take.
	 */
	changeTemplate(kindId: number, roleId: number, patch: Partial<Omit<RoleTemplate, "id">>) {
		const k = this.arrangementKind(kindId);
		if (!k || !k.roles.some((r) => r.id === roleId)) throw new Invalid("That role is no longer here.");
		const roles = checkMeaning(k.means, this.checkRoles(k.roles.map((r) => (r.id === roleId ? { ...r, ...patch } : r))));
		const role = roles.find((r) => r.id === roleId)!;
		if (role.shares) for (const a of this.arrangementsOfKind(kindId)) this.checkShares(roles, a.assignments);
		if (patch.kinds && role.kinds.length) {
			const misfit = this.templateUses(kindId, roleId).find((u) => !role.kinds.includes(this.thing(u.assignment.thing)?.kind ?? -1));
			if (misfit) {
				const t = this.thing(misfit.assignment.thing)!;
				throw new Invalid(`${t.name} is ${role.name} in "${this.title(misfit.arrangement)}" and is ${this.kindOf(t).name.toLowerCase()}: ${role.name} has to take ${this.kindOf(t).name.toLowerCase()} too, or take ${t.name} out first.`);
			}
		}
		return this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, kindId, { roles }, this.now());
	}

	/**
	 * What saving a kind's roles as `roles` would take away: everyone, now or before, in a role the
	 * list leaves out, on each arrangement of the kind.
	 */
	roleLosses(kindId: number, roles: RoleEdit[]): { arrangement: Arrangement; assignment: Assignment; role: string }[] {
		const k = this.arrangementKind(kindId);
		if (!k) return [];
		const kept = new Set(roles.map((r) => r.id).filter((id) => id !== undefined));
		return k.roles.filter((r) => !kept.has(r.id)).flatMap((r) => this.templateUses(kindId, r.id).map((u) => ({ ...u, role: r.name })));
	}

	/**
	 * Sets a kind of arrangement's roles, in order, as its editor sends them: one with an `id` the
	 * kind has is that role (renamed, its place or kinds changed), one without is new, and a role
	 * left out is removed with everyone in it (`roleLosses` says who first). Every arrangement of
	 * the kind has them at once. Refused when someone in a role wouldn't fit the kinds it takes.
	 *
	 * `meant` also sets what the kind is understood as (`means`: a meaning's key, or none), in the
	 * same revision as the parts its roles play. `from` says when that became so: a date for a change
	 * in the world (the revision's `valid_from`), or none for a correction, as it always was.
	 */
	setRoles(kindId: number, edits: RoleEdit[], meant?: { means: string | undefined; from?: string }): { kind: ArrangementKind; touched: Arrangement[] } {
		const k = this.arrangementKind(kindId);
		if (!k) throw new Invalid("That kind of arrangement is no longer here.");
		if (!edits.length) throw new Invalid("A kind of arrangement has at least one role.");
		let next = Math.max(0, ...k.roles.map((r) => r.id));
		const means = meant ? meant.means || undefined : k.means;
		const from = meant?.from && means !== k.means ? checkDate(meant.from, "From") : "";
		const checked = this.checkRoles(edits.map(({ id, ...r }) => ({ ...r, id: id !== undefined && k.roles.some((x) => x.id === id) ? id : ++next })));
		for (const role of checked) {
			if (!role.kinds.length) continue;
			const misfit = this.templateUses(kindId, role.id).find((u) => !role.kinds.includes(this.thing(u.assignment.thing)?.kind ?? -1));
			if (misfit) {
				const t = this.thing(misfit.assignment.thing)!;
				throw new Invalid(`${t.name} is ${role.name} in "${this.title(misfit.arrangement)}" and is ${this.kindOf(t).name.toLowerCase()}: ${role.name} has to take ${this.kindOf(t).name.toLowerCase()} too, or take ${t.name} out first.`);
			}
		}
		const ids = new Set(checked.map((r) => r.id));
		const mine = this.arrangementsOfKind(kindId);
		for (const a of mine) this.checkShares(checked, a.assignments);
		const named = this.termsNaming(mine, new Set(k.roles.filter((r) => !ids.has(r.id)).map((r) => r.id)));
		if (named.length) throw new Invalid(this.namedWords(named, k.roles));
		// Last, so what a removed role takes with it is said before what the meaning still needs.
		const roles = checkMeaning(means, checked);
		return this.store.transaction(() => {
			const touched = this.arrangementsOfKind(kindId)
				.filter((a) => a.assignments.some((s) => !ids.has(s.role)))
				.map((a) => this.store.change<ArrangementState>(ARRANGEMENT, a.id, { assignments: a.assignments.filter((s) => ids.has(s.role)) }, this.now())!.after);
			const changed = this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, kindId, { roles, means }, this.now(), from || null);
			return { kind: changed?.after ?? this.arrangementKind(kindId)!, touched };
		});
	}

	/**
	 * The kind of arrangement dialog's Save: its fields, its roles and, with `meant`, what it is
	 * understood as (`setRoles`), together or not at all.
	 */
	saveArrangementKind(id: number, patch: Partial<Omit<ArrangementKindState, "order" | "roles" | "means">>, roles: RoleEdit[], meant?: { means: string | undefined; from?: string }) {
		return this.store.transaction(() => {
			this.changeArrangementKind(id, patch);
			return this.setRoles(id, roles, meant);
		});
	}

	/**
	 * The day a kind's meaning holds from: the date the person gave when they said it changed in the
	 * world, or "" when it always was so (a new kind's, a correction, or no meaning said to have
	 * ended on a day). It is that of the oldest revision since the meaning last changed.
	 */
	meansFrom(kindId: number): string {
		const revs = this.store.revisions<ArrangementKindState>(kindId);
		if (!revs.length) return "";
		const now = revs.at(-1)!.state.means;
		let at = revs.length - 1;
		while (at > 0 && revs[at - 1].state.means === now) at--;
		return at === 0 ? "" : (revs[at].validFrom ?? "");
	}

	/** Who or what is or was in a kind's role, on each arrangement of the kind. */
	templateUses(kindId: number, roleId: number): { arrangement: Arrangement; assignment: Assignment }[] {
		return this.arrangementsOfKind(kindId).flatMap((a) => a.assignments.filter((s) => s.role === roleId).map((assignment) => ({ arrangement: a, assignment })));
	}

	/**
	 * Removes a role from a kind of arrangement, and with it everyone in it on the kind's
	 * arrangements, now and before (a revision each; their history keeps them). The person is
	 * asked first (`templateUses` says what goes).
	 */
	removeTemplate(kindId: number, roleId: number): { kind: ArrangementKind; touched: Arrangement[] } {
		const k = this.arrangementKind(kindId);
		if (!k || !k.roles.some((r) => r.id === roleId)) throw new Invalid("That role is no longer here.");
		const named = this.termsNaming(this.arrangementsOfKind(kindId), new Set([roleId]));
		if (named.length) throw new Invalid(this.namedWords(named, k.roles));
		const roles = checkMeaning(k.means, k.roles.filter((r) => r.id !== roleId));
		return this.store.transaction(() => {
			const touched = this.arrangementsOfKind(kindId)
				.filter((a) => a.assignments.some((s) => s.role === roleId))
				.map((a) => this.store.change<ArrangementState>(ARRANGEMENT, a.id, { assignments: a.assignments.filter((s) => s.role !== roleId) }, this.now())!.after);
			const kind = this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, kindId, { roles }, this.now())!.after;
			return { kind, touched };
		});
	}

	/** Why roles can't go: the terms that name them. */
	private namedWords(named: { term: Term; arrangement: Arrangement; role: number }[], roles: Role[]): string {
		const first = named[0];
		const role = roles.find((r) => r.id === first.role)?.name ?? "that role";
		const more = named.length > 1 ? ` (and ${plural(named.length - 1, "other term")})` : "";
		return `${first.term.name} on "${this.title(first.arrangement)}" names ${role}${more}: change or delete that term first.`;
	}

	/** Moves a role of a kind before another (`before`), or to the end (null). */
	moveTemplate(kindId: number, roleId: number, before: number | null) {
		const k = this.arrangementKind(kindId);
		const moving = k?.roles.find((r) => r.id === roleId);
		if (!k || !moving) throw new Invalid("That role is no longer here.");
		const rest = k.roles.filter((r) => r.id !== roleId);
		const at = before === null ? rest.length : rest.findIndex((r) => r.id === before);
		if (at < 0) throw new Invalid("That role is no longer here.");
		rest.splice(at, 0, moving);
		return this.store.change<ArrangementKindState>(ARRANGEMENT_KIND, kindId, { roles: rest }, this.now());
	}

	/** The arrangements of a kind. */
	arrangementsOfKind(kind: number): Arrangement[] {
		return this.arrangements().filter((a) => a.kind === kind);
	}

	/**
	 * Deletes a kind of arrangement; its arrangements move to `moveTo` first, each person or thing
	 * to the role of the same name there (`kindChange`); those with none leave them. The last kind stays.
	 */
	deleteArrangementKind(id: number, moveTo?: number): { kind: ArrangementKind; moved: Arrangement[] } | undefined {
		const kind = this.arrangementKind(id);
		if (!kind) return undefined;
		if (this.arrangementKinds().length === 1) throw new Invalid("World needs at least one kind of arrangement.");
		const mine = this.arrangementsOfKind(id);
		if (mine.length && (moveTo === undefined || moveTo === id || !this.arrangementKind(moveTo))) throw new Invalid(`Choose the kind its ${mine.length === 1 ? "arrangement moves" : `${mine.length} arrangements move`} to.`);
		const remaps = mine.map((a) => this.termRemap(a, moveTo!));
		for (const a of mine) this.checkShares(this.arrangementKind(moveTo!)!.roles, this.kindChange(a, moveTo!).kept);
		return this.store.transaction(() => {
			const moved = mine.map((a) => this.store.change<ArrangementState>(ARRANGEMENT, a.id, { kind: moveTo!, assignments: this.kindChange(a, moveTo!).kept }, this.now())!.after);
			for (const r of remaps) r();
			this.store.delete(ARRANGEMENT_KIND, id);
			return { kind, moved };
		});
	}

	// ── things ──

	/** Me, the person: made when the data has none, kept by id in `meta`. */
	selfId(): number {
		const id = Number(this.store.meta("self"));
		if (id && this.store.get(THING, id)) return id;
		const person = this.kindNamed("Person") ?? this.kinds()[0];
		return this.store.transaction(() => {
			const me = this.store.add<ThingState>(THING, { name: ME, kind: person.id, notes: "", archived: false }, this.now());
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
		const kinds = new Map(this.kinds().map((k) => [k.id, k.name]));
		const kindName = (t: Thing) => kinds.get(t.kind) ?? "Unknown";
		const count = (f: (t: Thing) => string) => things.reduce((m, t) => m.set(f(t), (m.get(f(t)) ?? 0) + 1), new Map<string, number>());
		const byName = count((t) => t.name.toLowerCase());
		const withKind = (t: Thing) => `${t.name} (${kindName(t)})`;
		const byKind = count((t) => withKind(t).toLowerCase());
		return new Map(things.map((t) => [t.id, byName.get(t.name.toLowerCase())! === 1 ? t.name : byKind.get(withKind(t).toLowerCase())! === 1 ? withKind(t) : `${t.name} (${kindName(t)} ${t.id})`]));
	}

	/** Checks and tidies a thing's fields. */
	checkThing(fields: Partial<ThingState>): Partial<ThingState> {
		const out = { ...fields };
		if (out.name !== undefined) out.name = tidyName(out.name);
		if (out.kind !== undefined && !this.kind(out.kind)) throw new Invalid("That kind is no longer here.");
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	addThing(fields: Pick<ThingState, "name" | "kind"> & Partial<ThingState>): Thing {
		const f = this.checkThing({ notes: "", archived: false, ...fields }) as ThingState;
		return this.store.add<ThingState>(THING, f, this.now());
	}

	changeThing(id: number, patch: Partial<ThingState>) {
		const f = this.checkThing(patch);
		if (f.archived && id === this.selfId()) throw new Invalid("Me can't be archived.");
		// Its new kind has to fit every role it is or was in.
		if (f.kind !== undefined) {
			const t = this.thing(id);
			for (const a of t && f.kind !== t.kind ? this.arrangementsOf(id) : [])
				for (const { role } of this.rolesOf(a, id))
					if (role.kinds.length && !role.kinds.includes(f.kind)) {
						const names = role.kinds.map((k) => this.kind(k)?.name.toLowerCase()).filter(Boolean) as string[];
						throw new Invalid(`${t!.name} is ${role.name} in "${this.title(a)}", which takes ${listWords(names, "or")}: take it out there first, or let ${role.name} take ${this.kind(f.kind)!.name.toLowerCase()} in Settings.`);
					}
		}
		return this.store.change<ThingState>(THING, id, f, this.now());
	}

	/**
	 * Deletes a thing for good with its measurements and document links (never the files);
	 * arrangements and events it was part of lose it (a revision each). Returns those too.
	 */
	deleteThing(id: number): { thing: Thing; arrangements: Arrangement[]; events: Event[] } | undefined {
		if (id === this.selfId()) throw new Invalid("Me can't be deleted.");
		return this.store.transaction(() => {
			const thing = this.store.delete<ThingState>(THING, id);
			if (!thing) return undefined;
			const touched = this.arrangementsOf(id).map((a) => this.store.change<ArrangementState>(ARRANGEMENT, a.id, { assignments: a.assignments.filter((s) => s.thing !== id) }, this.now())!.after);
			for (const m of this.measurementsOf(id)) this.store.delete(MEASUREMENT, m.id);
			for (const d of this.documentsOf(id)) this.store.delete(DOCUMENT, d.id);
			const events = this.uninvolve(id);
			return { thing, arrangements: touched, events };
		});
	}

	// ── arrangements ──

	arrangements(): Arrangement[] {
		return this.store.all<ArrangementState>(ARRANGEMENT);
	}

	arrangement(id: number): Arrangement | undefined {
		return this.store.get<ArrangementState>(ARRANGEMENT, id);
	}

	/** The arrangements a thing is or was in. */
	arrangementsOf(thing: number): Arrangement[] {
		return this.arrangements().filter((a) => a.assignments.some((s) => s.thing === thing));
	}

	/** Whether an assignment holds today or later: not ended (its last day isn't before today). */
	current(s: Pick<Assignment, "to">): boolean {
		return !s.to || s.to >= this.today();
	}

	/** The things in a role, the current ones unless `all`, in the order they were added. */
	inRole(a: Pick<ArrangementState, "assignments">, role: number, all = false): number[] {
		return [...new Set(a.assignments.filter((s) => s.role === role && (all || this.current(s))).map((s) => s.thing))];
	}

	/** An arrangement's roles: its kind's, in their order. */
	roles(a: Pick<ArrangementState, "kind">): Role[] {
		return this.arrangementKindOf(a).roles;
	}

	/** The roles a thing holds in an arrangement, current ones first. */
	rolesOf(a: Pick<ArrangementState, "kind" | "assignments">, thing: number): { role: Role; assignment: Assignment; current: boolean }[] {
		const roles = this.roles(a);
		return a.assignments
			.filter((s) => s.thing === thing)
			.flatMap((s) => {
				const role = roles.find((r) => r.id === s.role);
				return role ? [{ role, assignment: s, current: this.current(s) }] : [];
			})
			.sort((x, y) => Number(y.current) - Number(x.current));
	}

	/** Who and what an arrangement is about now: its current things, every role, in role order. */
	parties(a: Pick<ArrangementState, "kind" | "assignments">): number[] {
		return [...new Set(this.roles(a).flatMap((r) => this.inRole(a, r.id)))];
	}

	/** Whether two kinds of arrangement are understood as the same thing, so their roles match by the parts they play. */
	private sameMeaning(a: number, b: number): boolean {
		const means = this.arrangementKind(a)?.means;
		return means !== undefined && means === this.arrangementKind(b)?.means;
	}

	/**
	 * What moving an arrangement to another kind does to who is in it: each person or thing goes to
	 * the new kind's role that plays the same part, when both kinds are understood as the same
	 * thing, else to its role of the same name (`kept`, with that role's id), unless it has none or
	 * that role doesn't take its kind (`dropped`).
	 */
	kindChange(a: Pick<ArrangementState, "kind" | "assignments">, kind: number | Omit<RoleTemplate, "id">[]): { kept: Assignment[]; dropped: { assignment: Assignment; role: string; why: string }[] } {
		const from = this.roles(a);
		// A kind not made yet (its roles alone) gives its roles ids -1, -2…
		const to = typeof kind === "number" ? (this.arrangementKind(kind)?.roles ?? []) : kind.map((r, i) => ({ ...r, id: -1 - i }));
		const same = typeof kind === "number" && this.sameMeaning(a.kind, kind);
		const kept: Assignment[] = [];
		const dropped: { assignment: Assignment; role: string; why: string }[] = [];
		for (const s of a.assignments) {
			const old = from.find((r) => r.id === s.role);
			const role = old && roleFor(old, to, same);
			const t = this.thing(s.thing);
			if (!old || !role) dropped.push({ assignment: s, role: old?.name ?? "—", why: `no ${old?.name ?? "such"} role` });
			else if (role.kinds.length && !role.kinds.includes(t?.kind ?? -1)) dropped.push({ assignment: s, role: old.name, why: `${role.name} doesn't take ${t ? this.kindOf(t).name.toLowerCase() : "it"}` });
			else kept.push({ ...s, role: role.id });
		}
		return { kept, dropped };
	}

	/**
	 * Moves an arrangement to another kind, each person or thing to the role of the same name there.
	 * Those with no such role leave it only with `drop` (the person agreed); otherwise it's refused
	 * naming them.
	 */
	setArrangementKind(id: number, kind: number, drop = false) {
		const a = this.arrangement(id);
		if (!a) throw new Invalid("That arrangement is no longer here.");
		const k = this.arrangementKind(kind);
		if (!k) throw new Invalid("That kind of arrangement is no longer here.");
		if (kind === a.kind) return undefined;
		const { kept, dropped } = this.kindChange(a, kind);
		if (dropped.length && !drop) throw new Invalid(`${listWords(dropped.map((d) => `${this.thing(d.assignment.thing)?.name ?? "—"} (${d.role})`))} ${dropped.length === 1 ? "has" : "have"} no place in ${k.name}.`);
		this.checkShares(k.roles, kept);
		const remap = this.termRemap(a, kind);
		return this.store.transaction(() => {
			const changed = this.store.change<ArrangementState>(ARRANGEMENT, id, { kind, assignments: kept }, this.now());
			remap();
			return changed;
		});
	}

	/**
	 * What moving an arrangement to another kind does to its terms: each role a term names becomes
	 * the new kind's role of the same name. Refused, naming the term, when the new kind has none;
	 * otherwise returns the change to make (a revision of each term whose roles' ids change).
	 */
	private termRemap(a: Arrangement, kind: number): () => void {
		const from = this.roles(a);
		const to = this.arrangementKind(kind)?.roles ?? [];
		const same = this.sameMeaning(a.kind, kind);
		const plans = this.termsOf(a.id).flatMap((t) => {
			const type = termType(t.type);
			if (!type) return [];
			const map = (id: number) => {
				const old = from.find((r) => r.id === id);
				const next = old && roleFor(old, to, same);
				if (!next) throw new Invalid(`${t.name} names ${old?.name ?? "a role"}, which ${this.arrangementKind(kind)?.name ?? "that kind"} has no place for: change or delete that term first.`);
				return next.id;
			};
			const roleFields = type.fields.filter((f) => f.type === "role").map((f) => f.id);
			const timeline = t.timeline.map((s) => ({ ...s, fields: { ...s.fields, ...Object.fromEntries(roleFields.filter((f) => typeof s.fields[f] === "number").map((f) => [f, map(s.fields[f] as number)])) } }));
			return [{ id: t.id, timeline }];
		});
		return () => {
			for (const p of plans) this.store.change<TermState>(TERM, p.id, { timeline: p.timeline }, this.now());
		};
	}

	/**
	 * Checks the shares in each sharing role: whole numbers of basis points, 0 to 10000, and over any
	 * stretch of days the shares of the assignments that overlap add up to at most the whole. An
	 * unrecorded remainder is fine. Shares in a role that doesn't take them are kept, not counted.
	 */
	checkShares(roles: Role[], assignments: Assignment[]) {
		for (const s of assignments) if (s.share !== undefined && (!Number.isInteger(s.share) || s.share < 0 || s.share > WHOLE)) throw new Invalid("A share is from 0% to 100%.");
		for (const role of roles.filter((r) => r.shares)) {
			const held = assignments.filter((s) => s.role === role.id && s.share !== undefined);
			// The most at once is at one of their first days ("" is the arrangement's start).
			for (const at of new Set(held.map((s) => s.from))) {
				const total = held.filter((t) => t.from <= at && (t.to === "" || t.to >= at)).reduce((n, t) => n + t.share!, 0);
				if (total > WHOLE) throw new Invalid(`Shares in ${role.name} add up to ${shareWords(total)}${at ? ` from ${dateWords(at)}` : ""}: at most 100% at a time.`);
			}
		}
	}

	/** Checks a thing can take a role: it exists, and is of a kind the role takes. */
	private checkFits(role: Role, thing: number) {
		const t = this.thing(thing);
		if (!t) throw new Invalid("That person or thing is no longer in World.");
		if (role.kinds.length && !role.kinds.includes(t.kind)) {
			const names = role.kinds.map((k) => this.kind(k)?.name).filter(Boolean) as string[];
			throw new Invalid(`${role.name} takes ${names.length ? listWords(names, "or").toLowerCase() : "other kinds"}: ${t.name} is ${this.kindOf(t).name.toLowerCase()}.`);
		}
	}

	private checkArrangement(id: number | null, fields: Partial<ArrangementState>): Partial<ArrangementState> {
		const out = { ...fields };
		if (out.kind !== undefined && !this.arrangementKind(out.kind)) throw new Invalid("That kind of arrangement is no longer here.");
		if (out.name !== undefined) {
			out.name = out.name.replace(/\s+/g, " ").trim();
			if (out.name.length > LIMITS.name) throw new Invalid(`A name can be at most ${LIMITS.name} characters.`);
		}
		for (const d of DATES) if (out[d] !== undefined) out[d] = checkDate(out[d]!, { starts: "Starts", renews: "Renews", ends: "Ends" }[d]);
		if (out.notes !== undefined) checkNotes(out.notes);
		for (const link of ["replaces", "parent"] as const) {
			const to = out[link];
			if (to === undefined || to === null) continue;
			if (to === id) throw new Invalid(link === "replaces" ? "An arrangement can't replace itself." : "An arrangement can't be part of itself.");
			if (!this.arrangement(to)) throw new Invalid("That arrangement is no longer here.");
			// No loops: following the links from it never comes back here.
			const seen = new Set<number>();
			for (let at: number | null = to; at !== null; at = this.arrangement(at)?.[link] ?? null) {
				if (at === id) throw new Invalid(link === "replaces" ? "That arrangement already replaces this one (or one it replaces)." : "That arrangement is already part of this one.");
				if (seen.has(at)) break;
				seen.add(at);
			}
		}
		if (out.assignments !== undefined) {
			if (out.assignments.length > MAX_ASSIGNMENTS) throw new Invalid(`An arrangement holds at most ${MAX_ASSIGNMENTS} people and things.`);
			for (const s of out.assignments) {
				s.from = checkDate(s.from, "From");
				s.to = checkDate(s.to, "Until");
				if (s.from && s.to && s.to < s.from) throw new Invalid("Until can't be before From.");
			}
		}
		return out;
	}

	/**
	 * Adds an arrangement of a kind, which has the kind's roles: `parties` puts things in them by
	 * the role's position (0 for the first), from its start.
	 */
	addArrangement(fields: Pick<ArrangementState, "kind"> & Partial<Omit<ArrangementState, "assignments">> & { parties?: Party[][] }): Arrangement {
		const { parties = [], ...rest } = fields;
		const kind = this.arrangementKind(fields.kind);
		if (!kind) throw new Invalid("Choose its kind.");
		const roles = kind.roles;
		const assignments: Assignment[] = [];
		parties.forEach((things, i) => {
			const role = roles[i];
			if (!role && things.length) throw new Invalid(`${kind.name} has ${plural(roles.length, "role")}.`);
			const seen = new Set<number>();
			for (const p of things) {
				const party = typeof p === "number" ? { thing: p } : p;
				// The same thing twice only with dates: a share that changed.
				if (seen.has(party.thing) && !party.from && !party.to) continue;
				seen.add(party.thing);
				this.checkFits(role, party.thing);
				const share = role.shares && typeof party.share === "number" ? { share: party.share } : {};
				assignments.push({ id: assignments.length + 1, role: role.id, thing: party.thing, from: party.from ?? "", to: party.to ?? "", added: this.today(), ...share });
			}
		});
		if (!assignments.length) throw new Invalid(roles.length ? `Choose who or what is in it: its ${listWords(roles.slice(0, 2).map((r) => r.name), "or")}.` : "Choose who or what is in it.");
		const f = this.checkArrangement(null, { name: "", starts: "", renews: "", ends: "", notes: "", replaces: null, parent: null, ...rest, assignments }) as ArrangementState;
		this.checkShares(roles, f.assignments);
		return this.store.add<ArrangementState>(ARRANGEMENT, f, this.now());
	}

	/** Changes an arrangement's own fields; its kind changes with `setArrangementKind`, which moves who is in it. */
	changeArrangement(id: number, patch: Partial<Omit<ArrangementState, "kind" | "assignments">>) {
		return this.store.change<ArrangementState>(ARRANGEMENT, id, this.checkArrangement(id, patch), this.now());
	}

	/**
	 * Sets who or what is in a role now, as a role's pills do. A thing added comes in today (from
	 * the start, while the arrangement is new today). A thing taken out ends yesterday, or is deleted
	 * when World learned of it today or it hadn't started yet: a correction, not a change in the world.
	 */
	setRole(id: number, roleId: number, parties: (number | { thing: number; share?: number | null })[]) {
		const a = this.arrangement(id);
		if (!a) throw new Invalid("That arrangement is no longer here.");
		const role = this.roles(a).find((r) => r.id === roleId);
		if (!role) throw new Invalid("That role is no longer here.");
		const today = this.today();
		const yesterday = shiftDate(today, -1, "days");
		// A share given: a number, or null for none recorded; left out (a plain role's pill), it stays.
		const shares = new Map(parties.map((p) => (typeof p === "number" ? [p, undefined] : [p.thing, role.shares ? p.share : undefined])));
		const things = [...shares.keys()];
		const now = this.inRole(a, roleId);
		/** Changed today, or not started yet: a correction, made in place, rather than a change in the world. */
		const correcting = (s: Assignment) => s.added === today || (!!s.from && s.from > yesterday);
		let next = [...a.assignments];
		for (const thing of now.filter((t) => !shares.has(t))) {
			next = next.flatMap((s) => {
				if (s.role !== roleId || s.thing !== thing || !this.current(s)) return [s];
				if (correcting(s)) return [];
				return [{ ...s, to: yesterday }];
			});
		}
		let nextId = Math.max(0, ...a.assignments.map((s) => s.id)) + 1;
		// A share changed: a share recorded for the first time, or taken off, is a correction; one
		// changed from another ends the old assignment yesterday and starts one with it today.
		for (const thing of things.filter((t) => now.includes(t) && shares.get(t) !== undefined)) {
			const share = shares.get(thing);
			next = next.flatMap((s) => {
				if (s.role !== roleId || s.thing !== thing || !this.current(s) || (s.share ?? null) === share) return [s];
				const { share: _old, ...rest } = s;
				const withShare = share === null || share === undefined ? rest : { ...rest, share };
				if (s.share === undefined || share === null || correcting(s)) return [withShare];
				return [{ ...s, to: yesterday }, { ...withShare, id: nextId++, from: today, added: today }];
			});
		}
		const fresh = localDate(a.created) === today;
		for (const thing of things.filter((t) => !now.includes(t))) {
			this.checkFits(role, thing);
			const share = shares.get(thing);
			next.push({ id: nextId++, role: roleId, thing, from: fresh ? "" : today, to: "", added: today, ...(typeof share === "number" && { share }) });
		}
		const checked = this.checkArrangement(id, { assignments: next });
		this.checkShares(this.roles(a), checked.assignments!);
		return this.store.change<ArrangementState>(ARRANGEMENT, id, checked, this.now());
	}

	/**
	 * Puts a thing in a role with the days it holds, as Add to role does: someone who joined or left
	 * on a known day, or was in it before. `from` empty is from the arrangement's start, `to` empty
	 * still. The same thing can't be in the same role twice on a day.
	 */
	addAssignment(id: number, roleId: number, thing: number, more: { from?: string; to?: string; share?: number | null } = {}) {
		const a = this.arrangement(id);
		if (!a) throw new Invalid("That arrangement is no longer here.");
		const role = this.roles(a).find((r) => r.id === roleId);
		if (!role) throw new Invalid("That role is no longer here.");
		this.checkFits(role, thing);
		const from = checkDate(more.from ?? "", "From");
		const to = checkDate(more.to ?? "", "Until");
		const meets = (s: Assignment) => (!s.to || !from || s.to >= from) && (!to || !s.from || s.from <= to);
		if (a.assignments.some((s) => s.role === roleId && s.thing === thing && meets(s))) throw new Invalid(`${this.thing(thing)!.name} is ${role.name} on those days already: Edit dates changes when.`);
		const next: Assignment = { id: Math.max(0, ...a.assignments.map((s) => s.id)) + 1, role: roleId, thing, from, to, added: this.today(), ...(role.shares && typeof more.share === "number" && { share: more.share }) };
		const checked = this.checkArrangement(id, { assignments: [...a.assignments, next] });
		this.checkShares(this.roles(a), checked.assignments!);
		return this.store.change<ArrangementState>(ARRANGEMENT, id, checked, this.now());
	}

	/** Corrects when a thing was in a role (`from`, `to`) and its share (null: none recorded). */
	changeAssignment(id: number, assignment: number, patch: Partial<Pick<Assignment, "from" | "to">> & { share?: number | null }) {
		const a = this.arrangement(id);
		if (!a || !a.assignments.some((s) => s.id === assignment)) throw new Invalid("That's no longer in the arrangement.");
		const assignments = a.assignments.map((s) => {
			if (s.id !== assignment) return s;
			const { share, ...dates } = patch;
			const { share: _old, ...rest } = { ...s, ...dates };
			return share === undefined ? { ...s, ...dates } : share === null ? rest : { ...rest, share };
		});
		const checked = this.checkArrangement(id, { assignments });
		this.checkShares(this.roles(a), checked.assignments!);
		return this.store.change<ArrangementState>(ARRANGEMENT, id, checked, this.now());
	}

	/** Deletes an assignment for good: it was a mistake (ending it keeps it, with its dates). */
	deleteAssignment(id: number, assignment: number) {
		const a = this.arrangement(id);
		if (!a || !a.assignments.some((s) => s.id === assignment)) throw new Invalid("That's no longer in the arrangement.");
		return this.store.change<ArrangementState>(ARRANGEMENT, id, { assignments: a.assignments.filter((s) => s.id !== assignment) }, this.now());
	}

	/** Deletes an arrangement; those that replaced it or were part of it stop saying so (a revision each). */
	deleteArrangement(id: number): { arrangement: Arrangement; touched: Arrangement[]; events: Event[] } | undefined {
		return this.store.transaction(() => {
			const arrangement = this.store.delete<ArrangementState>(ARRANGEMENT, id);
			if (!arrangement) return undefined;
			for (const t of this.termsOf(id)) this.store.delete(TERM, t.id);
			const events = this.uninvolve(id);
			const touched = this.arrangements()
				.filter((a) => a.replaces === id || a.parent === id)
				.map((a) => this.store.change<ArrangementState>(ARRANGEMENT, a.id, { ...(a.replaces === id && { replaces: null }), ...(a.parent === id && { parent: null }) }, this.now())!.after);
			return { arrangement, touched, events };
		});
	}

	/** The arrangements that replace this one, and those that are part of it. */
	linkedTo(id: number): { replacedBy: Arrangement[]; parts: Arrangement[] } {
		const all = this.arrangements();
		return { replacedBy: all.filter((a) => a.replaces === id), parts: all.filter((a) => a.parent === id) };
	}

	/** Each arrangement's title as choices show it, unique: its title, or with its id too. */
	arrangementLabels(all = this.arrangements(), labels = this.labels()): Map<number, string> {
		const titles = new Map(all.map((a) => [a.id, this.title(a, labels)]));
		const count = new Map<string, number>();
		for (const t of titles.values()) count.set(t.toLowerCase(), (count.get(t.toLowerCase()) ?? 0) + 1);
		return new Map([...titles].map(([id, t]) => [id, count.get(t.toLowerCase())! === 1 ? t : `${t} (${id})`]));
	}

	// ── terms ──

	/**
	 * A term with every field its type has: a segment kept before a field was added reads with what
	 * its type says such a segment has (`TermType.added`), so nothing downstream meets an older shape.
	 */
	private whole(t: Term): Term {
		const added = termType(t.type)?.added;
		return added ? { ...t, timeline: t.timeline.map((s) => ({ ...s, fields: { ...added, ...s.fields } })) } : t;
	}

	/** Every term, oldest first. */
	terms(): Term[] {
		return this.store.all<TermState>(TERM).map((t) => this.whole(t));
	}

	term(id: number): Term | undefined {
		const t = this.store.get<TermState>(TERM, id);
		return t && this.whole(t);
	}

	/** An arrangement's terms, in the order they were added. */
	termsOf(arrangement: number): Term[] {
		return this.terms().filter((t) => t.arrangement === arrangement);
	}

	/** The terms a term of an arrangement can name (a schedule's loan): the arrangement's, in the order they were added. */
	termRefs(arrangement: number): TermRef[] {
		return this.termsOf(arrangement).map((t) => ({ id: t.id, type: t.type, name: t.name }));
	}

	/** The roles a term of an arrangement can name: its kind's, by id. */
	termRoles(a: Pick<ArrangementState, "kind">): TermRole[] {
		return this.roles(a).map((r) => ({ id: r.id, name: r.name, ...(r.part && { part: r.part }) }));
	}

	/** The segment of a timeline that holds on a date (its index), or -1 before the first starts. */
	segmentOn(timeline: Segment[], date: string): number {
		return timeline.findIndex((s) => (s.from === "" || s.from <= date) && (s.until === "" || date < s.until));
	}

	/** The segment that holds today; the first while it hasn't started. */
	currentSegment(t: Pick<TermState, "timeline">): number {
		return Math.max(0, this.segmentOn(t.timeline, this.today()));
	}

	/**
	 * Checks a timeline for an arrangement: each segment's fields by its type, each change's date
	 * after the one before; neighbors with the same fields merge, and each segment holds until the
	 * next starts (the last: "").
	 */
	private checkTimeline(a: Arrangement, typeId: string, timeline: { from: string; fields: TermFields }[]): Segment[] {
		const type = termType(typeId);
		if (!type) throw new Invalid(`"${typeId}" isn't a kind of term World knows.`);
		if (!timeline.length) throw new Invalid("A term holds from some day on.");
		if (timeline.length > MAX_SEGMENTS) throw new Invalid(`A term changes at most ${MAX_SEGMENTS - 1} times.`);
		const roles = this.termRoles(a);
		const refs = this.termRefs(a.id);
		const out = timeline.map((s, i) => {
			const from = checkDate(s.from, "From");
			if (i > 0 && !from) throw new Invalid("A change holds from a day: say which.");
			return { from, until: "", fields: type.check(s.fields, roles, refs) };
		});
		for (let i = 1; i < out.length; i++)
			if (out[i].from <= out[i - 1].from) throw new Invalid(`A change from ${dateWords(out[i].from)} comes after the one before it${out[i - 1].from ? `, from ${dateWords(out[i - 1].from)}` : ""}.`);
		return this.joined(out);
	}

	/** Segments in order, neighbors with the same fields as one, each holding until the next starts. */
	private joined(segments: Segment[]): Segment[] {
		const merged: Segment[] = [];
		for (const s of segments) if (!merged.length || stable(merged.at(-1)!.fields) !== stable(s.fields)) merged.push({ ...s });
		merged.forEach((s, i) => (s.until = merged[i + 1]?.from ?? ""));
		return merged;
	}

	private termOf(id: number): { t: Term; a: Arrangement } {
		const t = this.term(id);
		const a = t && this.arrangement(t.arrangement);
		if (!t || !a) throw new Invalid("That term is no longer here.");
		return { t, a };
	}

	/** Adds a term to an arrangement: one segment, from `from` ("" for from its start). Its name is its type's unless given. */
	addTerm(f: { arrangement: number; type: string; name?: string; notes?: string; fields: TermFields; from?: string }): Term {
		const a = this.arrangement(f.arrangement);
		if (!a) throw new Invalid("That arrangement is no longer here.");
		const type = termType(f.type);
		if (!type) throw new Invalid(`"${f.type}" isn't a kind of term World knows.`);
		if (this.termsOf(a.id).length >= MAX_TERMS) throw new Invalid(`An arrangement has at most ${MAX_TERMS} terms.`);
		const name = tidyName(f.name?.trim() || type.unnamed || type.label, "A term's name");
		const timeline = this.checkTimeline(a, f.type, [{ from: f.from ?? "", fields: f.fields }]);
		return this.store.add<TermState>(TERM, { arrangement: a.id, type: f.type, name, notes: checkNotes(f.notes ?? ""), timeline }, this.now(), timeline[0].from || null);
	}

	/** Changes a term's name or notes. */
	changeTerm(id: number, patch: { name?: string; notes?: string }) {
		this.termOf(id);
		const f: Partial<TermState> = {};
		if (patch.name !== undefined) f.name = tidyName(patch.name, "A term's name");
		if (patch.notes !== undefined) f.notes = checkNotes(patch.notes);
		return this.store.change<TermState>(TERM, id, f, this.now());
	}

	/** Corrects one segment: its fields, and the day it starts (the first's can be "", from the start). */
	correctSegment(id: number, index: number, patch: { from?: string; fields?: TermFields }) {
		const { t, a } = this.termOf(id);
		if (!t.timeline[index]) throw new Invalid("That period of the term is no longer there.");
		const timeline = t.timeline.map((s, i) => (i === index ? { from: patch.from ?? s.from, fields: patch.fields ?? s.fields } : s));
		return this.store.change<TermState>(TERM, id, { timeline: this.checkTimeline(a, t.type, timeline) }, this.now());
	}

	/**
	 * A change in the world: from `from` on, the term has these fields, until the change after it if
	 * there is one. Its revision holds from that day.
	 */
	changeTermFrom(id: number, from: string, fields: TermFields) {
		const { t, a } = this.termOf(id);
		const day = checkDate(from, "From");
		if (!day) throw new Invalid("Say from when it changes.");
		const at = this.segmentOn(t.timeline, day);
		if (at < 0) throw new Invalid(`${t.name} holds from ${dateWords(t.timeline[0].from)}: correct it with Edit instead.`);
		const timeline = t.timeline[at].from === day ? t.timeline.map((s, i) => (i === at ? { ...s, fields } : s)) : [...t.timeline.slice(0, at + 1), { from: day, until: "", fields }, ...t.timeline.slice(at + 1)];
		return this.store.change<TermState>(TERM, id, { timeline: this.checkTimeline(a, t.type, timeline) }, this.now(), day);
	}

	/**
	 * Deletes a term. A term that named it (a schedule repaying a deleted loan) no longer does, in
	 * every segment, and loses what only showed with it (the escrow): a revision of that term.
	 */
	deleteTerm(id: number) {
		return this.store.transaction(() => {
			const gone = this.term(id);
			for (const t of gone ? this.termsOf(gone.arrangement) : []) {
				const type = termType(t.type);
				const naming = (type?.fields ?? []).filter((f) => f.type === "term");
				if (t.id === id || !t.timeline.some((s) => naming.some((f) => s.fields[f.id] === id))) continue;
				const timeline = t.timeline.map((s) => {
					const fields = { ...s.fields };
					for (const f of naming) {
						if (fields[f.id] !== id) continue;
						fields[f.id] = null;
						for (const d of type!.fields) if (d.when?.field === f.id && d.when.is === true) fields[d.id] = d.type === "switch" ? false : d.type === "text" || d.type === "date" || d.type === "choice" ? "" : null;
					}
					return { ...s, fields };
				});
				this.store.change<TermState>(TERM, t.id, { timeline: this.joined(timeline) }, this.now());
			}
			return this.store.delete<TermState>(TERM, id);
		});
	}

	/** What reading a term of an arrangement needs. `reveal`: a number the person hides is written in full (their own screen, once they chose Show). */
	private readContext(a: Arrangement | undefined, reveal = false): ReadContext {
		return { roles: a ? this.termRoles(a) : [], count: (role) => (a ? this.inRole(a, role).length : 0), term: (id) => this.term(id)?.name, reveal };
	}

	/** How a term's timeline reads: "Tenants pay Landlord €2,000 monthly from Jan 1, 2027; €2,100 from Mar 1, 2027". */
	timelineWords(t: Pick<TermState, "type" | "timeline" | "arrangement">, reveal = false): string {
		const type = termType(t.type);
		if (!type) return "";
		const ctx = this.readContext(this.arrangement(t.arrangement), reveal);
		return t.timeline.map((s, i) => (i === 0 ? type.reads(s.fields, ctx) : `${type.reads(s.fields, ctx, t.timeline[i - 1].fields)} from ${dateWords(s.from)}`)).join("; ");
	}

	/** The segment in effect today in a few words ("€2,000 monthly"), for a list's line. */
	termBrief(t: Pick<TermState, "type" | "timeline">, reveal = false): string {
		const type = termType(t.type);
		return type ? type.brief(t.timeline[this.currentSegment(t)].fields, reveal) : "";
	}

	/**
	 * What a loan term's principal and interest come to each month (`loanPayment`), from its fields
	 * and the arrangement's interest rate on borrowing, both as in effect today; undefined when they
	 * don't say (no such rate, a balloon loan).
	 */
	loanPayment(id: number): { payment: number; currency: string } | undefined {
		const loan = this.term(id);
		if (!loan || loan.type !== "loan") return undefined;
		const f = loan.timeline[this.currentSegment(loan)].fields;
		const rate = this.termsOf(loan.arrangement)
			.filter((t) => t.type === "interest-rate")
			.map((t) => t.timeline[this.currentSegment(t)].fields)
			.find((r) => r.on === "borrowing");
		const months = loanMonths(f);
		if (!rate || months === null || typeof f.principal !== "number") return undefined;
		const payment = loanPayment({ principal: f.principal, months, rate: String(rate.rate), repayment: String(f.repayment) });
		return payment === null ? undefined : { payment, currency: String(f.currency) };
	}

	/** Whether a term holds something the person hides, in any segment: what's written about it is sensitive. */
	termHides(t: Pick<TermState, "type" | "timeline">): boolean {
		const type = termType(t.type);
		return !!type?.hides && t.timeline.some((s) => type.hides!(s.fields));
	}

	/**
	 * An arrangement's next renewal and last day to cancel, from its Renews date and its renewal term
	 * (the one in effect today), as the term's "Next renewal …" says them: Renews rolled on by whole
	 * renewal periods while it renews automatically, and the notice before it.
	 */
	renewalDates(a: Arrangement): { renews?: string; cancelBy?: string } {
		if (!a.renews) return {};
		const today = this.today();
		const term = this.termsOf(a.id).find((t) => t.type === "renewal");
		const f = term ? term.timeline[this.currentSegment(term)].fields : undefined;
		let next = a.renews;
		const step = f?.auto && typeof f.months === "number" ? f.months : 0;
		for (let k = 1; step && next < today && k <= 1200; k++) next = shiftDate(a.renews, k * step, "months");
		if (!f?.auto || typeof f.notice !== "number" || !f.noticeUnit) return { renews: next };
		return { renews: next, cancelBy: shiftDate(next, -f.notice, String(f.noticeUnit) as "days") };
	}

	/**
	 * The last day to give notice on an arrangement, from its notice period terms (`noticeDay`): the
	 * soonest still ahead, else the newest one passed. A notice the person must give themselves
	 * (given by either party, or by a role Me is in) comes before one that's another party's to give.
	 */
	noticeBy(a: Arrangement): { date: string; term: Term } | undefined {
		const today = this.today();
		const { renews, cancelBy } = this.renewalDates(a);
		const self = this.selfId();
		const days = this.termsOf(a.id)
			.filter((t) => t.type === "notice-period")
			.flatMap((term) => {
				const f = term.timeline[this.currentSegment(term)].fields;
				const date = noticeDay(f, { today, ends: a.ends, nextRenewal: renews, cancelBy });
				return date ? [{ date, term, mine: f.by === null || (typeof f.by === "number" && this.inRole(a, f.by).includes(self)) }] : [];
			});
		const pool = days.some((d) => d.mine) ? days.filter((d) => d.mine) : days;
		const ahead = pool.filter((d) => d.date >= today).sort((x, y) => x.date.localeCompare(y.date) || x.term.id - y.term.id);
		const passed = pool.filter((d) => d.date < today).sort((x, y) => y.date.localeCompare(x.date) || x.term.id - y.term.id);
		const found = ahead[0] ?? passed[0];
		return found && { date: found.date, term: found.term };
	}

	/**
	 * What a term's segment in effect today says next, from World's records ("Next renewal Dec 31,
	 * 2027; last day to cancel Nov 1, 2027"); "" when its type says nothing. Not part of its words,
	 * which hold only what the term says.
	 */
	termNext(t: Pick<TermState, "type" | "timeline" | "arrangement">): string {
		const type = termType(t.type);
		const a = this.arrangement(t.arrangement);
		if (!type?.next || !a) return "";
		const subject = this.subjectThings(a);
		const { renews, cancelBy } = this.renewalDates(a);
		const ctx: NextContext = {
			...this.readContext(a),
			today: this.today(),
			renews: a.renews,
			ends: a.ends,
			nextRenewal: renews,
			cancelBy,
			lastEvent: (what) => {
				const words = what.trim().toLowerCase();
				if (!words) return undefined;
				return this.events().find((h) => h.title.toLowerCase().includes(words) && h.involved.some((id) => id === a.id || subject.includes(id)))?.date;
			},
			reading: (quantity, on) => {
				const q = quantity.trim().toLowerCase();
				const m = subject
					.flatMap((thing) => this.measurementsOf(thing))
					.filter((x) => x.quantity.toLowerCase() === q && (!on || x.date <= on))
					.sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id)[0];
				return m && { value: m.value, unit: m.unit, date: m.date };
			},
		};
		return type.next(t.timeline[this.currentSegment(t)].fields, ctx);
	}

	/** What an arrangement is about: the things in its subject roles now, else everyone in it now. */
	subjectThings(a: Arrangement): number[] {
		const roles = this.roles(a);
		const subjects = roles.filter((r) => r.participation === "subject");
		return [...new Set((subjects.length ? subjects : roles).flatMap((r) => this.inRole(a, r.id)))];
	}

	/** A term in words, with its name: "Rent: Tenants pay Landlord €2,000 monthly from Jan 1, 2027". */
	termWords(t: Pick<TermState, "type" | "timeline" | "arrangement" | "name">, reveal = false): string {
		return `${t.name}: ${this.timelineWords(t, reveal)}`;
	}

	// ── events ──

	/** Every event, newest first. */
	events(): Event[] {
		return this.store.all<EventState>(EVENT).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
	}

	event(id: number): Event | undefined {
		return this.store.get<EventState>(EVENT, id);
	}

	/** The events a thing or an arrangement was part of, newest first. */
	eventsOf(id: number): Event[] {
		return this.events().filter((h) => h.involved.includes(id));
	}

	/** Takes a thing or an arrangement out of its events (a revision each); returns them. */
	private uninvolve(id: number): Event[] {
		return this.eventsOf(id).map((h) => this.store.change<EventState>(EVENT, h.id, { involved: h.involved.filter((t) => t !== id) }, this.now())!.after);
	}

	private checkEvent(fields: Partial<EventState>): Partial<EventState> {
		const out = { ...fields };
		if (out.title !== undefined) out.title = tidyName(out.title, "What happened");
		if (out.date !== undefined) {
			out.date = checkDate(out.date, "When");
			if (!out.date) throw new Invalid("Say when it happened.");
			if (out.date > this.today()) throw new Invalid("An event is something that happened: its date can't be after today. Something to do later is a task in OnTrack.");
		}
		if (out.involved !== undefined) {
			out.involved = [...new Set(out.involved)];
			if (out.involved.length > MAX_INVOLVED) throw new Invalid(`An event involves at most ${MAX_INVOLVED} people, things and arrangements.`);
			if (out.involved.some((id) => !this.thing(id) && !this.arrangement(id))) throw new Invalid("That person, thing or arrangement is no longer in World.");
		}
		if (out.notes !== undefined) checkNotes(out.notes);
		return out;
	}

	/** Adds an event; its first revision holds from the day it happened. */
	addEvent(fields: Pick<EventState, "title"> & Partial<EventState>): Event {
		const f = this.checkEvent({ date: this.today(), involved: [], notes: "", ...fields }) as EventState;
		return this.store.add<EventState>(EVENT, f, this.now(), f.date);
	}

	/** Changes an event: a correction, true from when it's recorded. */
	changeEvent(id: number, patch: Partial<EventState>) {
		return this.store.change<EventState>(EVENT, id, this.checkEvent(patch), this.now());
	}

	deleteEvent(id: number) {
		return this.store.delete<EventState>(EVENT, id);
	}

	/** Who and what an event involved, by label, in the order given: things, then arrangements. */
	involvedLabels(h: Pick<EventState, "involved">, labels = this.labels(), arrangements = this.arrangementLabels(undefined, labels)): string[] {
		return h.involved.flatMap((id) => (labels.has(id) ? [labels.get(id)!] : arrangements.has(id) ? [arrangements.get(id)!] : []));
	}

	/** Each event's label as choices show it, unique: what happened and its date, or with its id too. */
	eventLabels(all = this.events()): Map<number, string> {
		const titles = new Map(all.map((h) => [h.id, `${h.title}, ${dateWords(h.date)}`]));
		const count = new Map<string, number>();
		for (const t of titles.values()) count.set(t.toLowerCase(), (count.get(t.toLowerCase()) ?? 0) + 1);
		return new Map([...titles].map(([id, t]) => [id, count.get(t.toLowerCase())! === 1 ? t : `${t} (${id})`]));
	}

	/** Every thing's, arrangement's and event's label, by type. */
	subjectLabels(): Record<SubjectType, Map<number, string>> {
		const thing = this.labels();
		return { thing, arrangement: this.arrangementLabels(undefined, thing), event: this.eventLabels() };
	}

	/** What a record is, of the three a task or an event can name; undefined when it's none. */
	typeOf(id: number): SubjectType | undefined {
		return this.thing(id) ? "thing" : this.arrangement(id) ? "arrangement" : this.event(id) ? "event" : undefined;
	}

	/** An event's things and its arrangements, apart. */
	involvedOf(h: Pick<EventState, "involved">): { things: number[]; arrangements: number[] } {
		return { things: h.involved.filter((id) => this.thing(id)), arrangements: h.involved.filter((id) => this.arrangement(id)) };
	}

	// ── measurements ──

	/** A thing's measurements, newest first. */
	measurementsOf(thing: number): Measurement[] {
		return this.store
			.all<MeasurementState>(MEASUREMENT)
			.filter((m) => m.thing === thing)
			.sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
	}

	/** Every quantity World has a reading of, by its first spelling, in name order: a service interval's choices. */
	quantityNames(): string[] {
		const seen = new Map<string, string>();
		for (const m of this.store.all<MeasurementState>(MEASUREMENT).sort((x, y) => x.id - y.id)) if (!seen.has(m.quantity.toLowerCase())) seen.set(m.quantity.toLowerCase(), m.quantity);
		return [...seen.values()].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }));
	}

	/** The unit a quantity was last read in, on any thing (km), or "". */
	quantityUnit(quantity: string): string {
		const q = quantity.trim().toLowerCase();
		return this.store.all<MeasurementState>(MEASUREMENT).filter((m) => m.quantity.toLowerCase() === q).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id)[0]?.unit ?? "";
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
		const date = checkDate(fields.date || this.today(), "When");
		if (date > this.today()) throw new Invalid("A measurement is a reading taken: its date can't be after today.");
		const notes = fields.notes ?? "";
		if (notes.length > MEASURE_LIMITS.notes) throw new Invalid(`Notes can be at most ${MEASURE_LIMITS.notes} characters.`);
		const state: MeasurementState = { thing: fields.thing, quantity: before?.quantity ?? quantity, value: parseNumber(fields.value), unit, date, notes };
		return this.store.add<MeasurementState>(MEASUREMENT, state, this.now(), date);
	}

	deleteMeasurement(id: number) {
		return this.store.delete<MeasurementState>(MEASUREMENT, id);
	}

	// ── documents ──

	/** Every document, oldest first. */
	documents(): Document[] {
		return this.store.all<DocumentState>(DOCUMENT);
	}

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
		return !!d.expires && d.expires < this.today();
	}

	/**
	 * How an arrangement reads: its own name, or its first role's things, its kind's verb and its
	 * second role's ("Harbor Mutual insures Blue hatchback"), or its kind with its parties. A kind
	 * with one role reads as what the two or more in it are together ("Sam and I are partners"):
	 * its verb is written for several, and isn't changed.
	 */
	title(a: Pick<ArrangementState, "name" | "kind" | "assignments">, labels = this.labels()): string {
		if (a.name) return a.name;
		const kind = this.arrangementKindOf(a);
		// Me, while it keeps that name, reads as English does, and last: "Sam and I own", "care for Sam and me".
		const self = this.selfId();
		const plain = labels.get(self) === "Me";
		const ids = (role?: Role) => (role ? this.inRole(a, role.id) : []);
		const [first, second] = [ids(kind.roles[0]), ids(kind.roles[1])];
		const me = plain && first.includes(self);
		const subject = [...first.filter((id) => !me || id !== self).map((id) => labels.get(id) ?? "—"), ...(me ? ["I"] : [])];
		if (kind.verb && kind.roles.length === 1 && first.length > 1) return `${listWords(subject)} ${kind.verb}`;
		if (kind.verb && first.length && second.length) {
			const mine = plain && second.includes(self);
			const object = [...second.filter((id) => !mine || id !== self).map((id) => labels.get(id) ?? "—"), ...(mine ? ["me"] : [])];
			return `${listWords(subject)} ${first.length > 1 ? pluralVerb(kind.verb) : me ? selfVerb(kind.verb) : kind.verb} ${listWords(object)}`;
		}
		const all = this.parties(a).map((id) => labels.get(id) ?? "—");
		return all.length ? `${kind.name}: ${listWords(all)}` : kind.name;
	}

	/** Whether it has ended: its end date is before today. */
	ended(a: Pick<ArrangementState, "ends">): boolean {
		return !!a.ends && a.ends < this.today();
	}
}

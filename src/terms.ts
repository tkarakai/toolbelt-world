// Term types: what the typed terms of an arrangement can be (LifeOR2's terms, redesign spec §5.4),
// declared here in code. Only declared types exist, because other plugins act on them (Money reads
// a commitment schedule to expect and settle payments); consumers ignore type ids they don't know.
// World draws every type from this registry alone: its fields (declared.ts makes them form fields),
// how raw form values become a segment's fields and back, the checks across fields, and how a
// timeline reads. A new type is a new entry: its fields' ids are new form fields, its id a new
// value of the dialogs' `termType` fact; the data schema doesn't change, as a term keeps its type's
// fields as they are. Candidates, not built: a notice period, an interest rate, a coverage limit or
// deductible, a renewal rule, a service interval (a yearly vet check-up: a recurring obligation
// that isn't money).
import { describeRecurrence, parseRecurrence, recurrenceProblem, type Recurrence } from "@toolbelt/sdk";
import { Invalid } from "./store";

/** A supported currency (ISO 4217): its code, its name and its minor units' scale (2: cents). */
export type Currency = { code: string; label: string; scale: number };
export const CURRENCIES: Currency[] = [
	["EUR", "Euro", 2], ["USD", "US dollar", 2], ["GBP", "British pound", 2], ["CHF", "Swiss franc", 2], ["CAD", "Canadian dollar", 2],
	["AUD", "Australian dollar", 2], ["NZD", "New Zealand dollar", 2], ["JPY", "Japanese yen", 0], ["CNY", "Chinese yuan", 2], ["HKD", "Hong Kong dollar", 2],
	["SGD", "Singapore dollar", 2], ["SEK", "Swedish krona", 2], ["NOK", "Norwegian krone", 2], ["DKK", "Danish krone", 2], ["ISK", "Icelandic króna", 0],
	["PLN", "Polish złoty", 2], ["CZK", "Czech koruna", 2], ["HUF", "Hungarian forint", 2], ["RON", "Romanian leu", 2], ["TRY", "Turkish lira", 2],
	["ILS", "Israeli shekel", 2], ["INR", "Indian rupee", 2], ["KRW", "South Korean won", 0], ["MXN", "Mexican peso", 2], ["BRL", "Brazilian real", 2],
	["ZAR", "South African rand", 2], ["KWD", "Kuwaiti dinar", 3], ["BHD", "Bahraini dinar", 3],
].map(([code, label, scale]) => ({ code: code as string, label: label as string, scale: scale as number }));
export const currency = (code: string) => CURRENCIES.find((c) => c.code === code);
/** The currency a new term starts with when World has none yet. */
export const DEFAULT_CURRENCY = "EUR";

/**
 * An amount as people write it ("2,000", "2 000.50", "€84") in a currency's minor units (cents),
 * exactly: no floating point, no more decimals than the currency has. Empty is null.
 */
export function parseMoney(v: unknown, code: string, label = "An amount"): number | null {
	const c = currency(code);
	if (!c) throw new Invalid(`"${code}" isn't one of the currencies World knows.`);
	if (typeof v === "number") v = String(v);
	// A currency's sign or code before or after it is fine ("€84", "84 EUR").
	const raw = String(v ?? "").replace(/[\s,_'’]/g, "");
	const text = raw.replace(/^(\p{Sc}|[A-Za-z]{3})(?=[\d.])|(?<=[\d.])(\p{Sc}|[A-Za-z]{3})$/gu, "");
	if (!text) return null;
	const m = /^(\d*)(?:\.(\d*))?$/.exec(text);
	if (!m || (!m[1] && !m[2])) throw new Invalid(`${label} must be a positive number: "${String(v)}".`);
	const decimals = m[2] ?? "";
	if (decimals.length > c.scale) throw new Invalid(c.scale ? `${label} has at most ${c.scale} decimals in ${c.code}.` : `${label} is a whole number in ${c.code}.`);
	const minor = Number(`${m[1] || "0"}${decimals.padEnd(c.scale, "0")}`);
	if (!Number.isSafeInteger(minor)) throw new Invalid(`${label} is too large.`);
	return minor;
}

/** Minor units as the amount field shows them to edit: "2000", "2000.50". */
export function moneyText(minor: number, code: string): string {
	const scale = currency(code)?.scale ?? 2;
	if (!scale) return String(minor);
	const whole = Math.trunc(minor / 10 ** scale);
	const part = minor % 10 ** scale;
	return part ? `${whole}.${String(part).padStart(scale, "0")}` : String(whole);
}

/** Minor units in words: "€2,000", "€84.50", "¥1,200". */
export function moneyWords(minor: number, code: string): string {
	const scale = currency(code)?.scale ?? 2;
	const whole = minor % 10 ** scale === 0;
	const value = minor / 10 ** scale;
	try {
		return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: whole ? 0 : scale, maximumFractionDigits: scale }).format(value);
	} catch {
		return `${value.toFixed(whole ? 0 : scale)} ${code}`;
	}
}

/** A role a term can name, as the arrangement's kind has it now. */
export type TermRole = { id: number; name: string };

/** A field of a term type: one form field (role fields one per role count, `declared.ts`). */
export type TermField = {
	/** The form field's id: unique across every type (a role field adds the role count to it). */
	id: string;
	label: string;
	type: "role" | "money" | "currency" | "switch" | "recurrence" | "date" | "text";
	describe: string;
	/** `money`: the id of the currency field it counts in. */
	currency?: string;
	/** Shown only while this switch field has this value. */
	when?: { field: string; is: boolean };
	placeholder?: string;
	/** It must have a value. */
	required?: boolean;
	/** `recurrence`: the label of none. */
	none?: string;
};

/** A segment's fields, as a term keeps them: role fields hold role ids. */
export type TermFields = Record<string, unknown>;
/** A dialog's values, as its fields send them: a role by its position ("1" its kind's first role). */
export type RawFields = Record<string, unknown>;

/** What reading a term needs: its arrangement's roles and how many things are in each now. */
export type ReadContext = { roles: TermRole[]; count: (role: number) => number };

export type TermType = {
	/** Stable: other plugins act on it. */
	id: string;
	label: string;
	/** For agents and the docs. */
	describe: string;
	fields: TermField[];
	/** The values a new term of the type starts with, on an arrangement with these roles. */
	initial: (roles: TermRole[], currency: string, due: string) => RawFields;
	/** The checks across fields, on parsed fields; returns them tidied. Throws `Invalid`. */
	check: (fields: TermFields, roles: TermRole[]) => TermFields;
	/** How one segment reads: whole, or (given the one before) only what changed. */
	reads: (fields: TermFields, ctx: ReadContext, before?: TermFields) => string;
	/** One segment in a few words, for a list's one line: "€2,000 monthly". */
	brief: (fields: TermFields) => string;
};

/** A role's name for several things in it: "Tenant" → "Tenants". */
export function pluralNoun(name: string): string {
	if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
	if (/(s|sh|ch|x|z)$/i.test(name)) return `${name}es`;
	return `${name}s`;
}

const recurrenceWords = (r: Recurrence | null) => (r ? describeRecurrence(r).replace(/^./, (c) => c.toLowerCase()) : "once");
const shortDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * A commitment schedule (LifeOR2 §12.1): money its debtor role pays its creditor role, a fixed
 * amount or a variable one (with an optional estimate), once or on a repeat rule counted from its
 * first due date. Roles go by id, so whoever is in the role on an occurrence's date owes or is owed it.
 */
export const COMMITMENT_SCHEDULE: TermType = {
	id: "commitment-schedule",
	label: "Commitment schedule",
	describe: "Money one role pays another: a fixed amount or a variable one, once or on a repeat, from its first due date. Rent, a premium, a salary, a loan payment.",
	fields: [
		{ id: "debtor", label: "Pays", type: "role", required: true, describe: "The role that pays (the debtor): whoever is in it on a due date owes that payment." },
		{ id: "creditor", label: "Receives", type: "role", required: true, describe: "The role that receives it (the creditor); another role than Pays." },
		{ id: "variable", label: "Variable amount", type: "switch", describe: "On when the amount changes each time (a utility bill); Estimate then says about how much." },
		{ id: "amount", label: "Amount", type: "money", currency: "currency", when: { field: "variable", is: false }, required: true, placeholder: "2,000", describe: "How much each time, as a number in the currency (2,000 or 84.50)." },
		{ id: "estimate", label: "Estimate", type: "money", currency: "currency", when: { field: "variable", is: true }, placeholder: "Optional", describe: "About how much each time, if known; empty when not." },
		{ id: "currency", label: "Currency", type: "currency", required: true, describe: "Its currency, by ISO code (EUR, USD)." },
		{ id: "recurrence", label: "Repeats", type: "recurrence", none: "Once", describe: "How often it's due, counted from the first due date; Once when it's due a single time." },
		{ id: "due", label: "First due", type: "date", required: true, describe: "The first day it's due: a repeat counts from it." },
	],
	initial: (roles, code, due) => {
		// Most kinds name the one paid first and the one paying second (Landlord, Tenant; Lender, Borrower).
		const at = (i: number) => (roles[i] ? String(i + 1) : "");
		return { debtor: at(1), creditor: at(0), variable: false, amount: "", estimate: "", currency: code, recurrence: { freq: "monthly", interval: 1 }, due };
	},
	check: (f, roles) => {
		const role = (id: unknown, label: string) => {
			const r = roles.find((x) => x.id === id);
			if (!r) throw new Invalid(`Choose the role that ${label}.`);
			return r.id;
		};
		const debtor = role(f.debtor, "pays");
		const creditor = role(f.creditor, "receives");
		if (debtor === creditor) throw new Invalid("Pays and Receives are different roles.");
		const variable = f.variable === true;
		const positive = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
		if (!currency(String(f.currency))) throw new Invalid("Choose its currency.");
		if (!variable && !positive(f.amount)) throw new Invalid("Give the amount, or mark it variable.");
		if (variable && f.estimate !== null && f.estimate !== undefined && !positive(f.estimate)) throw new Invalid("An estimate is more than zero.");
		if (typeof f.due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(f.due) || !sameDay(f.due)) throw new Invalid("Say when it's first due.");
		const rule = f.recurrence ?? null;
		const problem = rule === null ? undefined : recurrenceProblem(rule);
		if (problem) throw new Invalid(`Repeats: ${problem}.`);
		return {
			debtor,
			creditor,
			variable,
			amount: variable ? null : f.amount,
			estimate: variable ? (f.estimate ?? null) : null,
			currency: f.currency,
			recurrence: f.recurrence ?? null,
			due: f.due,
		};
	},
	reads: (f, ctx, before) => {
		const money = f.variable ? `a variable amount${typeof f.estimate === "number" ? ` (about ${moneyWords(f.estimate, String(f.currency))})` : ""}` : moneyWords(Number(f.amount), String(f.currency));
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		const name = (id: unknown) => {
			const r = ctx.roles.find((x) => x.id === id);
			return r ? (ctx.count(r.id) > 1 ? pluralNoun(r.name) : r.name) : "a removed role";
		};
		const many = typeof f.debtor === "number" && ctx.count(f.debtor) > 1;
		const parties = `${name(f.debtor)} ${many ? "pay" : "pays"} ${name(f.creditor)}`;
		if (!before) return `${parties} ${money} ${repeats} ${f.recurrence ? "from" : "on"} ${shortDate(String(f.due))}`;
		// A later segment reads as what changed ("€2,100"); its date follows it.
		const sameParties = before.debtor === f.debtor && before.creditor === f.creditor;
		const sameRule = JSON.stringify(before.recurrence ?? null) === JSON.stringify(f.recurrence ?? null);
		return [sameParties ? "" : parties, money, sameRule ? "" : repeats].filter(Boolean).join(" ");
	},
	brief: (f) => {
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		if (!f.variable) return `${moneyWords(Number(f.amount), String(f.currency))} ${repeats}`;
		return typeof f.estimate === "number" ? `About ${moneyWords(f.estimate, String(f.currency))} ${repeats}` : `Variable, ${repeats}`;
	},
};

/** The term types, in the order Add term offers them. */
export const TERM_TYPES: TermType[] = [COMMITMENT_SCHEDULE];
export const termType = (id: string) => TERM_TYPES.find((t) => t.id === id);

// Field ids are form field ids: one id per field across every type.
{
	const ids = TERM_TYPES.flatMap((t) => t.fields.map((f) => f.id));
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice) throw new Error(`term field ${twice} is declared twice`);
}

/** A role field's form field id for an arrangement with `count` roles: its options are those roles. */
export const roleFieldId = (field: string, count: number) => `${field}${count}`;

/** Parses a type's raw form values into a segment's fields, field by field, then its checks across them. */
export function parseFields(type: TermType, raw: RawFields, roles: TermRole[]): TermFields {
	const out: TermFields = {};
	const shown = (f: TermField) => !f.when || (raw[f.when.field] === true) === f.when.is;
	for (const f of type.fields) {
		const v = raw[f.id];
		if (f.type === "role") {
			const at = Number(v);
			out[f.id] = Number.isInteger(at) && at >= 1 ? (roles[at - 1]?.id ?? null) : null;
		} else if (f.type === "switch") out[f.id] = v === true;
		else if (f.type === "currency") out[f.id] = typeof v === "string" ? v.trim().toUpperCase() : "";
		else if (f.type === "recurrence") {
			if (v === null || v === undefined || v === "") out[f.id] = null;
			else {
				const rule = typeof v === "string" ? parseRecurrence(v) : v;
				const problem = rule === null ? "not a repeat World can read" : recurrenceProblem(rule);
				if (problem) throw new Invalid(`${f.label}: ${problem}.`);
				out[f.id] = rule;
			}
		} else if (f.type === "date") {
			const text = typeof v === "string" ? v.slice(0, 10) : "";
			if (text && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !sameDay(text))) throw new Invalid(`${f.label} isn't a date: "${String(v)}".`);
			out[f.id] = text;
		} else if (f.type === "text") out[f.id] = String(v ?? "").trim();
	}
	// Money counts in its currency, parsed after it; a field hidden by its switch holds nothing.
	for (const f of type.fields) {
		if (f.type !== "money") continue;
		out[f.id] = shown(f) ? parseMoney(raw[f.id], String(out[f.currency!] ?? ""), f.label) : null;
	}
	return type.check(out, roles);
}

/** Whether a `YYYY-MM-DD` is a day that exists (not Feb 30). */
function sameDay(date: string): boolean {
	const d = new Date(`${date}T00:00:00`);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` === date;
}

/** A segment's fields as its form fields show them: a role by its position, money as text. */
export function formatFields(type: TermType, fields: TermFields, roles: TermRole[]): RawFields {
	const out: RawFields = {};
	for (const f of type.fields) {
		const v = fields[f.id];
		if (f.type === "role") {
			const at = roles.findIndex((r) => r.id === v);
			out[f.id] = at >= 0 ? String(at + 1) : "";
		} else if (f.type === "money") out[f.id] = typeof v === "number" ? moneyText(v, String(fields[f.currency!] ?? "")) : "";
		else if (f.type === "switch") out[f.id] = v === true;
		else if (f.type === "recurrence") out[f.id] = v ?? null;
		else out[f.id] = typeof v === "string" ? v : "";
	}
	return out;
}

/** The role ids a segment's fields name. */
export const rolesNamed = (type: TermType, fields: TermFields): number[] => type.fields.filter((f) => f.type === "role").flatMap((f) => (typeof fields[f.id] === "number" ? [fields[f.id] as number] : []));

// Term types: what the typed terms of an arrangement can be (LifeOR2's terms, redesign spec §5.4),
// declared here in code. Only declared types exist, because other plugins act on them (Money reads
// a commitment schedule to expect and settle payments); consumers ignore type ids they don't know.
// World draws every type from this registry alone: its fields (declared.ts makes them form fields),
// how raw form values become a segment's fields and back, the checks across fields, how a
// timeline reads and what it says next (a renewal's next date, a service's next due point). A new
// type is a new entry: its fields' form ids are new form fields, its id a new value of the dialogs'
// `termType` fact; the data schema doesn't change, as a term keeps its type's fields as they are.
// Candidates, not built: a premium with what it covers, price indexation (how a schedule's amount
// moves with an index), paid leave, pension and benefits beside pay, a coverage's valuation basis.
import { describeRecurrence, nextOccurrence, parseRecurrence, recurrenceProblem, type Recurrence } from "@toolbelt/sdk";
import { dateWords, knownCurrency, moneyWords, numberWords, readAmount, realDate } from "./format";
import { Invalid } from "./store";

/** A role a term can name, as the arrangement's kind has it now, with the part it plays in what the kind is understood as (`meanings.ts`), when it plays one. */
export type TermRole = { id: number; name: string; part?: string };
/** One of a `choice` field's values, and its label. */
export type Choice = { value: string; label: string };

/** Another term of the same arrangement, as a term can name it (a schedule's loan). */
export type TermRef = { id: number; type: string; name: string };

/** A field of a term type: one form field (role fields one per role count, `declared.ts`). */
export type TermField = {
	/**
	 * The key the segment's fields keep it by, as `subjects.arrangements` answers it. Unique in its
	 * type, but for alternatives: fields that keep the same key and show for different values of the
	 * same choice (an interest rate's Quoted as, whose options depend on Interest on), each with a
	 * form id of its own, since a select's options are its declared set.
	 */
	id: string;
	/**
	 * The form field's id when it isn't `id`: form ids are unique across every type (a role field
	 * adds the role count to it). A form lays its fields out in their declared order, so a field
	 * shared by two types would show where the first declared it.
	 */
	form?: string;
	label: string;
	/**
	 * `role` a role's id (`none`: also no role, null); `money` minor units of its `currency` field;
	 * `currency` an ISO code; `switch` a boolean; `recurrence` the SDK's `Recurrence` or null;
	 * `date` `YYYY-MM-DD` or ""; `text` text; `number` a whole number or null; `decimal` exact
	 * decimal text ("6.25") or null; `choice` one of `options`' values, or ""; `quantity` the name
	 * of a quantity measured on the arrangement's things ("Odometer"), or ""; `term` the id of
	 * another term of the arrangement, of the type `of`, or null.
	 */
	type: "role" | "money" | "currency" | "switch" | "recurrence" | "date" | "text" | "number" | "decimal" | "choice" | "quantity" | "term";
	describe: string;
	/** `term`: the type of term it names ("loan"). Its form fields are a switch while the arrangement has one such term, a choice of them by position while it has several (`declared.ts`). */
	of?: string;
	/** Shown under the field in the dialogs: what to know while filling it in. */
	hint?: string;
	/** Drawn under the field before it, as part of it (a renewal's Months or Years under its number). */
	indent?: boolean;
	/** A field of the form only: it isn't kept. Its type's `fromForm` and `toForm` say what it means (a renewal's months or years). */
	virtual?: boolean;
	/** `text`: kept exactly as typed apart from trimming (a number or an ID), and its most characters (200 unless given). */
	exact?: boolean;
	length?: number;
	/** `money`: the id of the currency field it counts in. A money field carries its currency: the form has no field for the currency. */
	currency?: string;
	/** `number` and `decimal`: the digits after the mark (0 when left out for `number`), the bounds, and a unit shown beside it ("%", "days"). */
	decimals?: number;
	min?: number;
	max?: number;
	unit?: string;
	/** Shown only while this switch, choice or term field of the type has this value (a term field: whether it names one). */
	when?: { field: string; is: boolean | string };
	placeholder?: string;
	/** `money`: an example amount, in whole units, shown in the person's way as the placeholder ("2,000"). */
	example?: number;
	/** It must have a value (while shown). */
	required?: boolean;
	/** `recurrence`: the label of none. `role`: the label of no particular role (stored as null). */
	none?: string;
	/** `choice`: its values, in order. */
	options?: Choice[];
	/** `choice` of two to four short options: drawn as a segmented control (`ui.segmented-field`), a dropdown on older hosts. */
	segmented?: boolean;
	/**
	 * `switch`: drawn as a segmented control of these two options instead of a switch, off first
	 * ("Fixed", "Variable"). The term keeps the boolean; the form field sends an option's value.
	 */
	segments?: [Choice, Choice];
	/** `recurrence`: the date field its repeats count from, for the picker's preview. */
	anchor?: string;
};

/** A field's form field id. */
export const formId = (f: TermField) => f.form ?? f.id;
/**
 * The form ids the role fields of the types that say who pays whom share (a commitment schedule,
 * an interest rate): `pays` and `receives`, two declared fields for both, their choices the roles
 * of the arrangement's kind. Every other role field has a form id of its own that says what the
 * role does (`grantedBy`, `depositHeldBy`): an assistant that fills fields named by their place
 * (a first role, a second) puts the cardholder where the issuer goes.
 */
export const PAYS = "pays";
export const RECEIVES = "receives";
export const ROLE_SLOTS = [PAYS, RECEIVES];

/** A segment's fields, as a term keeps them: role fields hold role ids. */
export type TermFields = Record<string, unknown>;
/** A dialog's values, by field id, as its fields send them: a role by its position ("1" its kind's first role). */
export type RawFields = Record<string, unknown>;

/**
 * What reading a term needs: its arrangement's roles, how many things are in each now, the name of
 * another of its terms, and whether a number the person hides may be written in full (`reveal`:
 * only on the person's own screen, once they chose Show).
 */
export type ReadContext = { roles: TermRole[]; count: (role: number) => number; term?: (id: number) => string | undefined; reveal?: boolean };
/** What saying what's next needs: today, the arrangement's renewal date, and what World recorded about its things. */
export type NextContext = ReadContext & {
	today: string;
	/** The arrangement's Renews date, or "". */
	renews: string;
	/** The arrangement's Ends date, or "". */
	ends: string;
	/** Its next renewal (Renews rolled on as its renewal term says), and the last day to cancel that term gives, when it has them. */
	nextRenewal?: string;
	cancelBy?: string;
	/** The day of the newest event about the arrangement or its subject whose title contains `what` (any case). */
	lastEvent: (what: string) => string | undefined;
	/** The newest reading of a quantity of the arrangement's subject, on or before `on` when given. */
	reading: (quantity: string, on?: string) => { value: number; unit: string; date: string } | undefined;
};

export type TermType = {
	/** Stable: other plugins act on it. */
	id: string;
	label: string;
	/** Its Lucide icon, wherever a term of the type shows: the Terms list, its payments and reminders, its dialogs. One per type, told apart at a glance. */
	icon: string;
	/** What the type says, in one line: its dialogs show it under the type's name until the term reads. */
	summary: string;
	/** For agents and the docs. */
	describe: string;
	/** What a term of the type is named when no name is given, when not its label (a number or ID: "Account number"). */
	unnamed?: string;
	fields: TermField[];
	/** The values a new term of the type starts with, on an arrangement with these roles; `has` says whether it already has a term of a type. */
	initial: (roles: TermRole[], currency: string, due: string, has?: (type: string) => boolean) => RawFields;
	/**
	 * The checks across fields, on parsed fields; returns them tidied. Throws `Invalid`. `terms`: the
	 * arrangement's other terms, when the caller has them, for a field that names one.
	 */
	check: (fields: TermFields, roles: TermRole[], terms?: TermRef[]) => TermFields;
	/** How one segment reads: whole, or (given the one before) only what changed. */
	reads: (fields: TermFields, ctx: ReadContext, before?: TermFields) => string;
	/** One segment in a few words, for a list's one line: "€2,000 monthly". `reveal`: as `ReadContext`'s. */
	brief: (fields: TermFields, reveal?: boolean) => string;
	/**
	 * What a segment kept before a field was added reads as: the fields later versions added, each
	 * with the value an older segment has (an interest rate without `on` is on borrowing). World
	 * fills them in as it reads a term, so every segment has its type's fields.
	 */
	added?: TermFields;
	/**
	 * Add term only: the form's values after the person changed `changed`, when other fields follow
	 * it (an interest rate's Quoted as and Compounds start again when Interest on changes).
	 */
	follow?: (raw: RawFields, changed: string, roles: TermRole[]) => RawFields;
	/** What to say under some fields, by field id, given the form's values (who Pays is, on savings or borrowing). */
	hints?: (raw: RawFields) => Record<string, string>;
	/** A segment's form values from what the form sends, and back: for a type with `virtual` fields. */
	fromForm?: (raw: RawFields) => RawFields;
	toForm?: (raw: RawFields) => RawFields;
	/** A segment's fields as `subjects` answers them, when not as kept (a hidden number's value never leaves World). */
	answer?: (fields: TermFields) => TermFields;
	/** Whether a segment holds something the person hides: its history records are `sensitive`. */
	hides?: (fields: TermFields) => boolean;
	/** What the segment in effect today says next, derived from World's records ("Next renewal …"); "" when nothing. */
	next?: (fields: TermFields, ctx: NextContext) => string;
};

/** A role's name for several things in it: "Tenant" → "Tenants". */
export function pluralNoun(name: string): string {
	if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
	if (/(s|sh|ch|x|z)$/i.test(name)) return `${name}es`;
	return `${name}s`;
}

// ── shared pieces ──

const recurrenceWords = (r: Recurrence | null) => (r ? describeRecurrence(r).replace(/^./, (c) => c.toLowerCase()) : "once");
/** A date in a reading, by the person's region: "Jan 1, 2026", "1 Jan 2026". */
export const shortDate = (date: string) => dateWords(date);
const isDay = (v: unknown): v is string => typeof v === "string" && realDate(v);
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const plainNumber = (n: number) => numberWords(n);
const money = (f: TermFields, field = "amount") => moneyWords(Number(f[field]), String(f.currency));

/** A role by its id, checked against the arrangement's; null only when the field allows none. */
function role(roles: TermRole[], v: unknown, what: string, none = false): number | null {
	if (none && (v === null || v === undefined)) return null;
	const r = roles.find((x) => x.id === v);
	if (!r) throw new Invalid(`Choose the role that ${what}.`);
	return r.id;
}
/** Two roles that must differ. */
function two(roles: TermRole[], a: unknown, b: unknown, words: [string, string], labels: [string, string]): [number, number] {
	const x = role(roles, a, words[0])!;
	const y = role(roles, b, words[1])!;
	if (x === y) throw new Invalid(`${labels[0]} and ${labels[1]} are different roles.`);
	return [x, y];
}
function oneOf(v: unknown, options: Choice[], label: string): string {
	if (typeof v !== "string" || !options.some((o) => o.value === v)) throw new Invalid(`Choose ${label}: ${options.map((o) => o.label).join(", ")}.`);
	return v;
}
function text(v: unknown, label: string, max = 200): string {
	const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
	if (t.length > max) throw new Invalid(`${label} has at most ${max} characters.`);
	return t;
}
function checkCurrency(v: unknown): string {
	const code = knownCurrency(v);
	if (!code) throw new Invalid("Choose its currency.");
	return code;
}
/** An amount that may be left out: more than zero, or null. */
function amountOrNull(v: unknown, label: string): number | null {
	if (v === null || v === undefined) return null;
	if (!positive(v)) throw new Invalid(`${label} is more than zero.`);
	return v;
}
/** A whole number from `min` to `max` that may be left out, or null. */
function numberOrNull(v: unknown, min: number, max: number, words: string): number | null {
	if (v === null || v === undefined) return null;
	if (!(count(v) && v >= min && v <= max)) throw new Invalid(words);
	return v;
}
/** "1st", "22nd", "25th". */
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
function checkRule(v: unknown, label: string): Recurrence | null {
	const rule = v ?? null;
	const problem = rule === null ? undefined : recurrenceProblem(rule);
	if (problem) throw new Invalid(`${label}: ${problem}.`);
	return rule as Recurrence | null;
}

/** A role's name as the reading uses it: plural while several things are in it. */
function roleWords(ctx: ReadContext, id: unknown): string {
	const r = ctx.roles.find((x) => x.id === id);
	return r ? (ctx.count(r.id) > 1 ? pluralNoun(r.name) : r.name) : "a removed role";
}
/** "Tenants pay", "Landlord holds": a role and a verb that agrees with it. */
function says(ctx: ReadContext, id: unknown, one: string, many: string): string {
	return `${roleWords(ctx, id)} ${typeof id === "number" && ctx.count(id) > 1 ? many : one}`;
}

/** Days, weeks or months. */
const UNITS: Choice[] = [
	{ value: "days", label: "Days" },
	{ value: "weeks", label: "Weeks" },
	{ value: "months", label: "Months" },
];
/** "60 days", "1 month". */
const lengthWords = (n: number, unit: string) => `${plainNumber(n)} ${n === 1 ? unit.replace(/s$/, "") : unit}`;
/** "60 days' notice", "1 month's notice". */
const noticeWords = (n: number, unit: string) => `${lengthWords(n, unit)}${n === 1 ? "'s" : "'"} notice`;
/** "25 years" for whole years of months, else "18 months". */
const monthsWords = (n: number) => (n % 12 === 0 ? lengthWords(n / 12, "years") : lengthWords(n, "months"));

/** A local date moved by days or months (a month from Jan 31 is Feb 28 or 29). */
export function shiftDate(date: string, n: number, unit: "days" | "weeks" | "months"): string {
	const [y, m, d] = date.split("-").map(Number);
	if (unit !== "months") {
		const t = new Date(Date.UTC(y, m - 1, d + n * (unit === "weeks" ? 7 : 1)));
		return t.toISOString().slice(0, 10);
	}
	const months = y * 12 + (m - 1) + n;
	const ny = Math.floor(months / 12);
	const nm = months - ny * 12;
	const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
	return `${String(ny).padStart(4, "0")}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** The currency of a type that counts money: stored as `currency` in each; the form's money field carries it (its picker beside the amount). */
const currencyField = (form?: string): TermField => ({ id: "currency", ...(form && { form }), label: "Currency", type: "currency", required: true, describe: "Its currency, by ISO code (EUR, USD): the amount fields carry it." });
/** How the money fields describe what they take. */
// The map already says how an amount is written ("1234.50 USD"): only what a missing code means is World's to say.
const AMOUNT_WORDS = "with its currency (without a code, the term's own)";

/** Most kinds name the one paid first and the one paying second (Landlord, Tenant; Lender, Borrower): the positions of a new term's roles. */
const at = (roles: TermRole[], i: number) => (roles[i] ? String(i + 1) : "");
/** The position of the first role that plays one of these parts, "" when none does. */
const playing = (roles: TermRole[], parts: string[]) => {
	const i = roles.findIndex((r) => !!r.part && parts.includes(r.part));
	return i >= 0 ? String(i + 1) : "";
};
/**
 * The positions a new term's two roles start at. Where the kind says what it is, each is the role
 * that plays one of its parts (a schedule's payer is a loan's borrower, whatever the role is named
 * and wherever it stands); where it doesn't, or no role plays them, the usual place (`first`,
 * `second`). Never the same role twice: the one found by its part stays, the other takes the first
 * role left.
 */
function pair(roles: TermRole[], a: string[], b: string[], first: number, second: number): [string, string] {
	const x = playing(roles, a);
	const y = playing(roles, b);
	const other = (taken: string, usual: number) => (at(roles, usual) && at(roles, usual) !== taken ? at(roles, usual) : (roles.map((_, i) => String(i + 1)).find((p) => p !== taken) ?? ""));
	if (x && y) return [x, y];
	if (x) return [x, other(x, second)];
	if (y) return [other(y, first), y];
	return [at(roles, first), at(roles, second)];
}
/** The parts whose roles pay what an arrangement costs, and those they pay it to. */
const PAYERS = ["borrower", "holder", "lessee", "policyholder", "employer"];
const PAID = ["lender", "grantor", "institution", "lessor", "insurer", "employee"];

// ── commitment schedule ──

/** "late after 15 days (late fee: $75)", "late from the day after it's due", "late fee: 5% of the payment", or "". */
function lateWords(f: TermFields): string {
	const fee = typeof f.lateFee === "string" && f.lateFee ? f.lateFee : "";
	if (typeof f.graceDays !== "number") return fee ? `late fee: ${fee}` : "";
	return `${f.graceDays === 0 ? "late from the day after it's due" : `late after ${lengthWords(f.graceDays, "days")}`}${fee ? ` (late fee: ${fee})` : ""}`;
}
/** What a schedule says beyond who pays whom how much: the loan it repays (with its escrow), that it's paid by itself, when it's late. */
function scheduleExtras(f: TermFields, ctx: ReadContext): [string, string, string] {
	const repays = typeof f.repays === "number" ? `repaying ${ctx.term?.(f.repays) ?? "a loan"}${typeof f.escrow === "number" ? ` (${money(f, "escrow")} of it escrow)` : ""}` : "";
	return [repays, f.autopay === true ? "paid automatically" : "", lateWords(f)];
}
/** What a later segment says when one of those is gone. */
const EXTRAS_GONE = ["no longer repaying a loan", "not paid automatically", "no late terms"];

/**
 * A commitment schedule (LifeOR2 §12.1): money its debtor role pays its creditor role, a fixed
 * amount or a variable one (with an optional estimate), once or on a repeat rule counted from its
 * first due date. Roles go by id, so whoever is in the role on an occurrence's date owes or is owed it.
 * It may repay one of the arrangement's loans (a mortgage's payment, part of it escrow), be paid by
 * itself, and say when a payment is late and what that costs.
 */
export const COMMITMENT_SCHEDULE: TermType = {
	id: "commitment-schedule",
	label: "Commitment schedule",
	icon: "calendar-clock",
	summary: "Who pays whom, how much and how often.",
	describe: "Money one role pays another, once or on a repeat: rent, a premium, a salary, a loan or card payment. Fixed or variable, from its first due date; it can repay the arrangement's loan.",
	fields: [
		{ id: "debtor", form: PAYS, label: "Pays", type: "role", required: true, describe: "The role that pays (the debtor): whoever is in it on a due date owes that payment." },
		{ id: "creditor", form: RECEIVES, label: "Receives", type: "role", required: true, describe: "The role that receives it (the creditor); another role than Pays. A mortgage's payment goes to its servicer." },
		{ id: "repays", label: "Repays", type: "term", of: "loan", none: "No loan", describe: "The arrangement's loan term this schedule repays (a mortgage's payment), when the arrangement has one. A mortgage's payment goes to its servicer: Receives is that role." },
		{
			id: "variable",
			label: "Fixed or variable",
			type: "switch",
			segments: [
				{ value: "fixed", label: "Fixed" },
				{ value: "variable", label: "Variable" },
			],
			describe: "fixed: the same amount each time (Amount says how much); variable: it changes each time (a utility bill, a card's payment), and Estimate says about how much.",
		},
		{ id: "amount", label: "Amount", type: "money", currency: "currency", when: { field: "variable", is: false }, required: true, example: 2000, describe: `How much each time, ${AMOUNT_WORDS}. For a schedule that repays a loan: principal, interest and escrow together.` },
		{ id: "estimate", label: "Estimate", type: "money", currency: "currency", when: { field: "variable", is: true }, placeholder: "Optional", describe: `About how much each time, if known, ${AMOUNT_WORDS}; empty when not.` },
		{ id: "escrow", label: "Escrow included", type: "money", currency: "currency", when: { field: "repays", is: true }, placeholder: "Optional", hint: "The part of each payment kept for taxes and insurance.", describe: `The part of each payment that goes to escrow (taxes and insurance), ${AMOUNT_WORDS}; less than the amount, and only for a schedule that repays a loan. Empty when none.` },
		currencyField(),
		{ id: "recurrence", label: "Repeats", type: "recurrence", none: "Once", anchor: "due", describe: "How often it's due, counted from the first due date; Once when it's due a single time." },
		{ id: "due", label: "First due", type: "date", required: true, describe: "The first day it's due: a repeat counts from it." },
		{ id: "autopay", label: "Paid automatically", type: "switch", hint: "Its reminder asks you to check it was paid.", describe: "On when it's paid by itself (autopay, a direct debit): its reminder asks to check it was paid instead of to pay it." },
		{ id: "graceDays", label: "Late after", type: "number", min: 0, max: 90, unit: "days", placeholder: "Optional", describe: "How many days after a due date a payment is still on time (15: late from the day after the 15th day; 0: late the day after it's due); empty when the contract doesn't say." },
		{ id: "lateFee", label: "Late fee", type: "text", placeholder: "$75, or 5% of the payment", describe: "What a late payment costs, in the contract's words ($75, or 5% of the payment); optional." },
	],
	initial: (roles, code, due) => {
		const [debtor, creditor] = pair(roles, PAYERS, PAID, 1, 0);
		return { debtor, creditor, repays: "0", variable: false, amount: null, estimate: null, escrow: null, currency: code, recurrence: { freq: "monthly", interval: 1 }, due, autopay: false, graceDays: null, lateFee: "" };
	},
	added: { repays: null, escrow: null, autopay: false, graceDays: null, lateFee: "" },
	check: (f, roles, terms) => {
		const [debtor, creditor] = two(roles, f.debtor, f.creditor, ["pays", "receives"], ["Pays", "Receives"]);
		const variable = f.variable === true;
		const code = checkCurrency(f.currency);
		if (!variable && !positive(f.amount)) throw new Invalid("Give the amount, or mark it variable.");
		if (variable && f.estimate !== null && f.estimate !== undefined && !positive(f.estimate)) throw new Invalid("An estimate is more than zero.");
		if (!isDay(f.due)) throw new Invalid("Say when it's first due.");
		const recurrence = checkRule(f.recurrence, "Repeats");
		const repays = f.repays === null || f.repays === undefined ? null : f.repays;
		if (repays !== null && (typeof repays !== "number" || (terms && !terms.some((t) => t.id === repays && t.type === "loan")))) throw new Invalid("Repays names one of the arrangement's loan terms.");
		const escrow = repays === null ? null : amountOrNull(f.escrow, "Escrow");
		const whole = variable ? f.estimate : f.amount;
		if (escrow !== null && typeof whole === "number" && escrow >= whole) throw new Invalid("Escrow is part of each payment: less than the amount.");
		const graceDays = numberOrNull(f.graceDays, 0, 90, "A payment is late from 0 to 90 days after it's due.");
		return { debtor, creditor, variable, amount: variable ? null : f.amount, estimate: variable ? (f.estimate ?? null) : null, currency: code, recurrence, due: f.due, repays, escrow, autopay: f.autopay === true, graceDays, lateFee: text(f.lateFee, "Late fee") };
	},
	reads: (f, ctx, before) => {
		const amount = f.variable ? `a variable amount${typeof f.estimate === "number" ? ` (about ${money(f, "estimate")})` : ""}` : money(f);
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		const parties = `${says(ctx, f.debtor, "pays", "pay")} ${roleWords(ctx, f.creditor)}`;
		const extras = scheduleExtras(f, ctx);
		if (!before) return [`${parties} ${amount} ${repeats} ${f.recurrence ? "from" : "on"} ${shortDate(String(f.due))}`, ...extras.filter(Boolean)].join(", ");
		// A later segment reads as what changed ("€2,100"); its date follows it.
		const sameParties = before.debtor === f.debtor && before.creditor === f.creditor;
		const sameRule = JSON.stringify(before.recurrence ?? null) === JSON.stringify(f.recurrence ?? null);
		const was = scheduleExtras(before, ctx);
		const changed = extras.flatMap((e, i) => (e === was[i] ? [] : [e || EXTRAS_GONE[i]]));
		return [[sameParties ? "" : parties, amount, sameRule ? "" : repeats].filter(Boolean).join(" "), ...changed].join(", ");
	},
	brief: (f) => {
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		if (!f.variable) return `${money(f)} ${repeats}`;
		return typeof f.estimate === "number" ? `About ${money(f, "estimate")} ${repeats}` : `Variable, ${repeats}`;
	},
};

// ── interest rate ──

const RATE_ON: Choice[] = [
	{ value: "savings", label: "Savings" },
	{ value: "borrowing", label: "Borrowing" },
];
const RATE_TYPES: Choice[] = [
	{ value: "fixed", label: "Fixed" },
	{ value: "variable", label: "Variable" },
];
/** How a rate is quoted: what's earned is an APY, what's charged an APR; either can be nominal. */
const QUOTED_SAVINGS: Choice[] = [
	{ value: "apy", label: "APY" },
	{ value: "nominal", label: "Nominal" },
];
const QUOTED_BORROWING: Choice[] = [
	{ value: "apr", label: "APR" },
	{ value: "nominal", label: "Nominal" },
];
const COMPOUNDING: Choice[] = [
	{ value: "daily", label: "Daily" },
	{ value: "monthly", label: "Monthly" },
	{ value: "quarterly", label: "Quarterly" },
	{ value: "annual", label: "Annually" },
	{ value: "none", label: "Simple" },
];
/** "6.25% fixed APR", "4% variable APY", "5.1% variable nominal (12-month SOFR + 2.25%)". */
const rateWords = (f: TermFields) => `${numberWords(Number(f.rate), (String(f.rate).split(".")[1] ?? "").length)}% ${f.rateType} ${f.quoted === "apr" ? "APR" : f.quoted === "apy" ? "APY" : "nominal"}${f.rateType === "variable" && f.index ? ` (${f.index})` : ""}`;
/** "on balances from $10,000.00", "on balances up to $250,000.00", or "". */
function tierWords(f: TermFields): string {
	const from = typeof f.balanceFrom === "number" ? money(f, "balanceFrom") : "";
	const to = typeof f.balanceTo === "number" ? money(f, "balanceTo") : "";
	return from && to ? `on balances from ${from} to ${to}` : from ? `on balances from ${from}` : to ? `on balances up to ${to}` : "";
}
const compoundWords = (f: TermFields) => (f.compounding === "none" ? "simple interest" : `compounded ${f.compounding === "annual" ? "annually" : f.compounding}`);
/** What kind of rate a segment is: one kept before `on` existed is on borrowing. */
const rateOn = (f: TermFields | RawFields) => (f.on === "savings" ? "savings" : "borrowing");

/**
 * Who pays and who receives a new rate. On borrowing the borrower or the card's holder pays the
 * lender or grantor; on savings the institution pays the account's holder. Without parts, most
 * kinds name the one paid first: on savings that role (the bank) pays, on borrowing it receives.
 */
const rateRoles = (roles: TermRole[], borrows: boolean) => (borrows ? pair(roles, ["borrower", "holder"], ["lender", "grantor", "institution"], 1, 0) : pair(roles, ["institution", "grantor", "lender"], ["holder", "borrower"], 0, 1));

/**
 * An interest rate (LifeOR2 §3.3: a rate is exact decimal text): what one role pays another on a
 * balance. `on` says which kind it is and shapes its dialog: interest earned on savings (quoted
 * as an APY, compounded daily to start with, for some balances only when the account pays in
 * tiers) or charged on borrowing (an APR, compounded monthly).
 */
export const INTEREST_RATE: TermType = {
	id: "interest-rate",
	label: "Interest rate",
	icon: "percent",
	summary: "Who pays whom interest, and at what rate.",
	describe: "The yearly rate one role pays another on a balance: earned on savings (an account) or charged on borrowing (a loan, a card). Fixed or variable, quoted as APY, APR or nominal.",
	fields: [
		{ id: "on", form: "rateOn", label: "Interest on", type: "choice", options: RATE_ON, segmented: true, required: true, describe: "savings: interest earned on a balance (a checking or savings account), which the bank pays the account holder; borrowing: interest charged on a loan or a card, which the borrower pays the lender. Set it first: Quoted as, Compounds and the balance fields follow it." },
		{ id: "debtor", form: PAYS, label: "Pays", type: "role", required: true, describe: "The role that pays the interest: the bank on savings, the borrower on borrowing." },
		{ id: "creditor", form: RECEIVES, label: "Receives", type: "role", required: true, describe: "The role that receives it (the account holder on savings, the lender on borrowing); another role than Pays." },
		{ id: "rate", label: "Rate", type: "decimal", required: true, decimals: 4, min: -1000, max: 1000, unit: "%", describe: "The yearly rate in percent, exactly as written: 6.25 or 4.125 (at most four decimals), without the % sign." },
		{ id: "rateType", label: "Fixed or variable", type: "choice", options: RATE_TYPES, segmented: true, required: true, describe: "fixed: it stays until a change is recorded; variable: it follows an index." },
		{ id: "index", form: "rateIndex", label: "Index and margin", type: "text", when: { field: "rateType", is: "variable" }, placeholder: "12-month SOFR + 2.25%", describe: "What a variable rate follows, in the contract's words (12-month SOFR + 2.25%); optional." },
		{ id: "quoted", form: "quotedSavings", label: "Quoted as", type: "choice", options: QUOTED_SAVINGS, segmented: true, when: { field: "on", is: "savings" }, required: true, describe: "On savings. apy: the annual percentage yield, compounding included; nominal: the rate before compounding." },
		{ id: "quoted", label: "Quoted as", type: "choice", options: QUOTED_BORROWING, segmented: true, when: { field: "on", is: "borrowing" }, required: true, describe: "On borrowing. apr: the annual percentage rate, fees included; nominal: the rate before compounding and fees." },
		{ id: "compounding", label: "Compounds", type: "choice", options: COMPOUNDING, required: true, describe: "How often interest is added to the balance: daily, monthly, quarterly, annual, or none (simple interest: it isn't)." },
		{ id: "balanceFrom", form: "rateBalanceFrom", label: "On balances from", type: "money", currency: "currency", when: { field: "on", is: "savings" }, placeholder: "Optional", describe: `On savings paid in tiers: the balance from which this rate is paid, ${AMOUNT_WORDS}; empty when it's paid on any balance.` },
		{ id: "balanceTo", form: "rateBalanceTo", label: "Up to", type: "money", currency: "currency", when: { field: "on", is: "savings" }, placeholder: "Optional", describe: `On savings paid in tiers: the balance up to which this rate is paid, ${AMOUNT_WORDS}; empty when there's no upper limit.` },
		currencyField("rateCurrency"),
	],
	// A loan or a credit line borrows, by what its kind is understood as or by its terms; any other (an account) most likely earns.
	initial: (roles, code, _due, has) => {
		const borrows = playing(roles, ["institution"]) ? false : !!playing(roles, ["lender", "grantor"]) || !!has?.("loan") || !!has?.("credit-line");
		const [debtor, creditor] = rateRoles(roles, borrows);
		return borrows
			? { on: "borrowing", debtor, creditor, rate: null, rateType: "fixed", index: "", quoted: "apr", compounding: "monthly", balanceFrom: null, balanceTo: null, currency: code }
			: { on: "savings", debtor, creditor, rate: null, rateType: "fixed", index: "", quoted: "apy", compounding: "daily", balanceFrom: null, balanceTo: null, currency: code };
	},
	added: { on: "borrowing", balanceFrom: null, balanceTo: null, currency: "" },
	// Values written before Interest on existed (an agent's, a script's) are on borrowing, as kept terms are.
	fromForm: (raw) => (raw.on === undefined || raw.on === null || raw.on === "" ? { ...raw, on: "borrowing" } : raw),
	follow: (raw, changed, roles) => {
		if (changed !== "on") return raw;
		const [debtor, creditor] = rateRoles(roles, raw.on !== "savings");
		return raw.on === "savings" ? { ...raw, debtor, creditor, quoted: "apy", compounding: "daily" } : { ...raw, debtor, creditor, quoted: "apr", compounding: "monthly", balanceFrom: null, balanceTo: null };
	},
	hints: (raw) => (rateOn(raw) === "savings" ? { debtor: "The bank, which pays the interest.", creditor: "The account holder, who earns it." } : { debtor: "The borrower or cardholder, who is charged it.", creditor: "The lender or the card's issuer." }),
	check: (f, roles) => {
		const on = f.on === undefined || f.on === null || f.on === "" ? "borrowing" : oneOf(f.on, RATE_ON, "what the interest is on");
		const [debtor, creditor] = two(roles, f.debtor, f.creditor, ["pays the interest", "receives it"], ["Pays", "Receives"]);
		if (typeof f.rate !== "string" || !f.rate) throw new Invalid("Give the rate, in percent.");
		if (parseDecimal(f.rate, "The rate") !== f.rate) throw new Invalid(`The rate is decimal text such as 6.25: "${f.rate}".`);
		if (Math.abs(Number(f.rate)) > 1000) throw new Invalid("A rate is at most 1000%.");
		const rateType = oneOf(f.rateType, RATE_TYPES, "fixed or variable");
		const quoted = oneOf(f.quoted, on === "savings" ? QUOTED_SAVINGS : QUOTED_BORROWING, `how it's quoted on ${on}`);
		const balanceFrom = on === "savings" ? amountOrNull(f.balanceFrom, "A balance") : null;
		const balanceTo = on === "savings" ? amountOrNull(f.balanceTo, "A balance") : null;
		if (balanceFrom !== null && balanceTo !== null && balanceTo <= balanceFrom) throw new Invalid("Up to is more than On balances from.");
		// Only the balances count in a currency: a rate paid on any balance keeps none.
		const currency = balanceFrom !== null || balanceTo !== null ? checkCurrency(f.currency) : "";
		return { debtor, creditor, on, rate: f.rate, rateType, index: rateType === "variable" ? text(f.index, "Index and margin") : "", quoted, compounding: oneOf(f.compounding, COMPOUNDING, "how it compounds"), currency, balanceFrom, balanceTo };
	},
	reads: (f, ctx, before) => {
		const parties = `${says(ctx, f.debtor, "pays", "pay")} ${roleWords(ctx, f.creditor)}`;
		const tier = tierWords(f);
		if (!before) return `${parties} ${rateWords(f)}${tier ? ` ${tier}` : ""}, ${compoundWords(f)}`;
		const sameParties = before.debtor === f.debtor && before.creditor === f.creditor;
		const tierChange = tier === tierWords(before) ? "" : ` ${tier || "on any balance"}`;
		return [`${sameParties ? "" : `${parties} `}${rateWords(f)}${tierChange}`, before.compounding === f.compounding ? "" : compoundWords(f)].filter(Boolean).join(", ");
	},
	brief: (f) => rateWords(f),
};

// ── loan ──

const TERM_BY: Choice[] = [
	{ value: "months", label: "In months" },
	{ value: "maturity", label: "Until a date" },
];
const REPAYMENTS: Choice[] = [
	{ value: "amortizing", label: "Amortizing" },
	{ value: "interest-only", label: "Interest only" },
	{ value: "balloon", label: "Balloon" },
];
const repaymentWords = (f: TermFields) => (f.repayment === "interest-only" ? "interest only" : f.repayment === "balloon" ? `with a balloon payment${typeof f.balloon === "number" ? ` of ${money(f, "balloon")}` : ""}` : "amortizing");
/** "over 25 years (until Sep 1, 2043)", "until Sep 1, 2043". */
const loanTermWords = (f: TermFields) => (f.termBy === "months" ? `over ${monthsWords(Number(f.months))} (until ${shortDate(shiftDate(String(f.disbursed), Number(f.months), "months"))})` : `until ${shortDate(String(f.maturity))}`);

/**
 * A loan: the principal a lender pays out to a borrower, for how long, and how it's repaid. Its
 * payments are a commitment schedule (which says it repays this loan), its rate an interest rate.
 */
export const LOAN: TermType = {
	id: "loan",
	label: "Loan",
	icon: "hand-coins",
	summary: "What a lender paid out, for how long and how it's repaid.",
	describe: "Money a lender pays out to a borrower: its principal, the day it was paid out, its term and how it's repaid. Its payments are a commitment schedule whose Repays names it; its rate is an interest rate.",
	fields: [
		{ id: "lender", label: "Lender", type: "role", required: true, describe: "The role that lends the money." },
		{ id: "borrower", label: "Borrower", type: "role", required: true, describe: "The role that borrows it; another role than Lender." },
		{ id: "principal", label: "Principal", type: "money", currency: "currency", required: true, example: 300000, describe: `How much was lent, ${AMOUNT_WORDS}.` },
		currencyField("loanCurrency"),
		{ id: "disbursed", label: "Paid out", type: "date", required: true, describe: "The day the money was paid out (disbursed)." },
		{ id: "termBy", form: "loanTermBy", label: "Term", type: "choice", options: TERM_BY, segmented: true, required: true, describe: "months: its term is a number of months from the day it was paid out (Months); maturity: it runs until a date (Matures)." },
		{ id: "months", form: "loanMonths", label: "Months", type: "number", when: { field: "termBy", is: "months" }, required: true, min: 1, max: 1200, unit: "months", placeholder: "300", describe: "Its term in months from the day it was paid out (300 for 25 years)." },
		{ id: "maturity", label: "Matures", type: "date", when: { field: "termBy", is: "maturity" }, required: true, describe: "The day it's due in full (its maturity date)." },
		{ id: "repayment", label: "Repayment", type: "choice", options: REPAYMENTS, segmented: true, required: true, describe: "amortizing: each payment repays principal and interest; interest-only: the payments are interest, the principal is due at the end; balloon: smaller payments, then a large last one (Balloon amount)." },
		{ id: "balloon", form: "loanBalloon", label: "Balloon amount", type: "money", currency: "currency", when: { field: "repayment", is: "balloon" }, placeholder: "Optional", describe: `The large last payment of a balloon loan, ${AMOUNT_WORDS}; empty when not known.` },
	],
	initial: (roles, code, due) => ({ lender: pair(roles, ["lender"], ["borrower"], 0, 1)[0], borrower: pair(roles, ["lender"], ["borrower"], 0, 1)[1], principal: null, currency: code, disbursed: due, termBy: "months", months: null, maturity: "", repayment: "amortizing", balloon: null }),
	added: { balloon: null },
	check: (f, roles) => {
		const [lender, borrower] = two(roles, f.lender, f.borrower, ["lends", "borrows"], ["Lender", "Borrower"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.principal)) throw new Invalid("Give the principal: how much was lent.");
		if (!isDay(f.disbursed)) throw new Invalid("Say when it was paid out.");
		const termBy = oneOf(f.termBy, TERM_BY, "its term: in months or until a date");
		if (termBy === "months" && !(positive(f.months) && f.months <= 1200)) throw new Invalid("Give its term in months, from 1 to 1200.");
		if (termBy === "maturity" && !isDay(f.maturity)) throw new Invalid("Say when it matures.");
		if (termBy === "maturity" && String(f.maturity) <= f.disbursed) throw new Invalid("It matures after the day it was paid out.");
		const repayment = oneOf(f.repayment, REPAYMENTS, "how it's repaid");
		const balloon = repayment === "balloon" ? amountOrNull(f.balloon, "A balloon amount") : null;
		return { lender, borrower, principal: f.principal, currency: code, disbursed: f.disbursed, termBy, months: termBy === "months" ? f.months : null, maturity: termBy === "maturity" ? f.maturity : "", repayment, balloon };
	},
	reads: (f, ctx, before) => {
		const parties = `${says(ctx, f.lender, "lends", "lend")} ${roleWords(ctx, f.borrower)}`;
		const whole = `${money(f, "principal")} on ${shortDate(String(f.disbursed))} ${loanTermWords(f)}, ${repaymentWords(f)}`;
		if (before && before.lender === f.lender && before.borrower === f.borrower) return whole;
		return `${parties} ${whole}`;
	},
	brief: (f) => `${money(f, "principal")} ${f.termBy === "months" ? `over ${monthsWords(Number(f.months))}` : `until ${shortDate(String(f.maturity))}`}, ${repaymentWords(f)}`,
};

/** A rate in percent as exact decimal text, in ten-thousandths of a percent ("6.25" → 62500); null when it isn't one. */
function rateUnits(rate: unknown): bigint | null {
	const m = typeof rate === "string" ? /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(rate) : null;
	return m ? BigInt(`${m[1]}${m[2]}${(m[3] ?? "").padEnd(4, "0")}`) : null;
}
/** a / b, to the nearest whole (halves up), for positive numbers. */
const nearest = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);

/**
 * What a loan's principal and interest come to each month, in minor units, by exact integer
 * arithmetic (rounded to the minor unit once, at the end). `rate` is the yearly rate in percent as
 * exact text ("6.25"); the monthly rate r is a twelfth of it. Amortizing: P·r / (1 − (1 + r)^−n),
 * or P / n without interest; interest only: P·r. Null for a balloon loan (its payments aren't the
 * loan's to tell) and for anything it can't count.
 */
export function loanPayment(loan: { principal: number; months: number; rate: string; repayment: string }): number | null {
	const units = rateUnits(loan.rate);
	if (units === null || units < 0n || !positive(loan.principal) || !positive(loan.months) || loan.months > 1200) return null;
	const principal = BigInt(loan.principal);
	// r = units / (10⁴ · 100 · 12).
	const whole = 12_000_000n;
	let payment: bigint;
	if (loan.repayment === "interest-only") payment = nearest(principal * units, whole);
	else if (loan.repayment !== "amortizing") return null;
	else if (units === 0n) payment = nearest(principal, BigInt(loan.months));
	else {
		// P·r·(1 + r)ⁿ / ((1 + r)ⁿ − 1), with r = units / whole, over a common denominator.
		const grown = (whole + units) ** BigInt(loan.months);
		payment = nearest(principal * units * grown, whole * (grown - whole ** BigInt(loan.months)));
	}
	return payment <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(payment) : null;
}

/** A loan's term in whole months: as given, or from the day it was paid out to its maturity. */
export function loanMonths(f: TermFields): number | null {
	if (f.termBy === "months") return positive(f.months) ? f.months : null;
	if (!isDay(f.disbursed) || !isDay(f.maturity)) return null;
	const [y1, m1, d1] = f.disbursed.split("-").map(Number);
	const [y2, m2, d2] = f.maturity.split("-").map(Number);
	const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
	return months >= 1 ? months : null;
}

// ── credit line ──

/** "statement closes on the 25th", "payment due on the 20th", "minimum payment: 2% of the balance". */
const creditWords = (f: TermFields) => [typeof f.statementDay === "number" ? `statement closes on the ${ordinal(f.statementDay)}` : "", typeof f.dueDay === "number" ? `payment due on the ${ordinal(f.dueDay)}` : "", f.minimum ? `minimum payment: ${f.minimum}` : ""].filter(Boolean).join(", ");
const limitWords = (f: TermFields) => `a ${money(f, "limit")} credit line${typeof f.cashLimit === "number" ? ` (${money(f, "cashLimit")} for cash advances)` : ""}`;

/**
 * A credit line: how much one role lets another borrow, again and again, and how it's billed (a
 * credit card, an overdraft, a home equity line). It has no payments of its own: what's paid each
 * month is a variable commitment schedule, and what it costs an interest rate.
 */
export const CREDIT_LINE: TermType = {
	id: "credit-line",
	label: "Credit line",
	icon: "credit-card",
	summary: "A limit to borrow up to. Its payments are a variable commitment schedule of their own.",
	describe: "How much one role lets another borrow again and again (a card, an overdraft): its limits and statement days. Its payments are a variable commitment schedule, each rate an interest rate.",
	fields: [
		{ id: "grantor", form: "grantedBy", label: "Granted by", type: "role", required: true, describe: "The role that grants the credit (a card's issuer, a bank)." },
		{ id: "holder", form: "creditHeldBy", label: "Held by", type: "role", required: true, describe: "The role that may borrow up to the limit (a cardholder); another role than Granted by." },
		{ id: "limit", form: "creditLimit", label: "Limit", type: "money", currency: "currency", required: true, example: 10000, describe: `How much can be borrowed at most, ${AMOUNT_WORDS}.` },
		{ id: "cashLimit", label: "Cash advance limit", type: "money", currency: "currency", placeholder: "Optional", describe: `How much of it can be taken as cash, ${AMOUNT_WORDS}; empty when not stated.` },
		currencyField("creditCurrency"),
		{ id: "statementDay", label: "Statement closes on day", type: "number", min: 1, max: 31, placeholder: "25", describe: "The day of the month its statement closes (1 to 31; 29 to 31 mean the last day in a shorter month); empty when not known." },
		{ id: "dueDay", form: "creditDueDay", label: "Payment due on day", type: "number", min: 1, max: 31, placeholder: "20", hint: "Day 29, 30 or 31 is the last day of a shorter month.", describe: "The day of the month its payment is due (1 to 31; 29 to 31 mean the last day in a shorter month); empty when not known." },
		{ id: "minimum", form: "minimumPayment", label: "Minimum payment", type: "text", placeholder: "2% of the balance, at least $25", describe: "The least that must be paid each month, in the contract's words (2% of the balance, at least $25); optional." },
	],
	initial: (roles, code) => ({ grantor: pair(roles, ["grantor", "lender"], ["holder", "borrower"], 0, 1)[0], holder: pair(roles, ["grantor", "lender"], ["holder", "borrower"], 0, 1)[1], limit: null, cashLimit: null, currency: code, statementDay: null, dueDay: null, minimum: "" }),
	check: (f, roles) => {
		const [grantor, holder] = two(roles, f.grantor, f.holder, ["grants the credit", "holds it"], ["Granted by", "Held by"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.limit)) throw new Invalid("Give the limit: how much can be borrowed.");
		const cashLimit = amountOrNull(f.cashLimit, "A cash advance limit");
		if (cashLimit !== null && cashLimit > f.limit) throw new Invalid("The cash advance limit is at most the limit.");
		const day = "A day of the month is from 1 to 31.";
		return { grantor, holder, limit: f.limit, cashLimit, currency: code, statementDay: numberOrNull(f.statementDay, 1, 31, day), dueDay: numberOrNull(f.dueDay, 1, 31, day), minimum: text(f.minimum, "Minimum payment") };
	},
	reads: (f, ctx, before) => {
		const terms = [limitWords(f), creditWords(f)].filter(Boolean).join("; ");
		if (before && before.grantor === f.grantor && before.holder === f.holder) return terms;
		return `${says(ctx, f.grantor, "grants", "grant")} ${roleWords(ctx, f.holder)} ${terms}`;
	},
	brief: (f) => `${money(f, "limit")} limit`,
};

// ── deposit ──

/**
 * A deposit: money one role holds from another (a lease's security deposit), refundable or not.
 * It's paid on its due date, and a refundable one comes back so many days after the arrangement
 * ends: both are occurrences (`occurrences.ts`).
 */
export const DEPOSIT: TermType = {
	id: "deposit",
	label: "Deposit",
	icon: "lock-keyhole",
	summary: "Money one side holds from the other as security.",
	describe: "Money one role holds from another as security (a lease's deposit): its amount, whether it's refundable and how soon after the end it's returned. World lists its payment and its return.",
	fields: [
		{ id: "holder", form: "depositHeldBy", label: "Held by", type: "role", required: true, describe: "The role that holds the deposit (a landlord)." },
		{ id: "payer", form: "depositPaidBy", label: "Paid by", type: "role", required: true, describe: "The role that paid it (a tenant); another role than Held by." },
		{ id: "amount", form: "depositAmount", label: "Amount", type: "money", currency: "currency", required: true, example: 4000, describe: `How much, ${AMOUNT_WORDS}.` },
		currencyField("depositCurrency"),
		{ id: "refundable", label: "Refundable", type: "switch", describe: "On when it's paid back at the end (less any agreed deductions)." },
		{ id: "returnDays", form: "depositReturnDays", label: "Returned within", type: "number", min: 0, max: 365, unit: "days", when: { field: "refundable", is: true }, placeholder: "Optional", indent: true, hint: "Counted from the day the arrangement ends.", describe: "For a refundable deposit: within how many days of the arrangement's Ends date it's paid back (30); empty when not stated. With an Ends date, World lists its return as a payment." },
		{ id: "due", form: "depositDue", label: "Due", type: "date", describe: "The day it's due, if it has one." },
	],
	initial: (roles, code, due) => ({ holder: pair(roles, ["lessor"], ["lessee"], 0, 1)[0], payer: pair(roles, ["lessor"], ["lessee"], 0, 1)[1], amount: null, currency: code, refundable: true, returnDays: null, due }),
	added: { returnDays: null },
	check: (f, roles) => {
		const [holder, payer] = two(roles, f.holder, f.payer, ["holds it", "paid it"], ["Held by", "Paid by"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.amount)) throw new Invalid("Give the deposit's amount.");
		if (f.due !== "" && f.due !== undefined && f.due !== null && !isDay(f.due)) throw new Invalid("Due isn't a date.");
		const refundable = f.refundable === true;
		const returnDays = refundable ? numberOrNull(f.returnDays, 0, 365, "A deposit is returned within 0 to 365 days.") : null;
		return { holder, payer, amount: f.amount, currency: code, refundable, returnDays, due: isDay(f.due) ? f.due : "" };
	},
	reads: (f, ctx, before) => {
		const deposit = `a ${f.refundable ? "refundable" : "non-refundable"} ${money(f)} deposit`;
		const due = f.due ? `, due ${shortDate(String(f.due))}` : "";
		const back = typeof f.returnDays === "number" ? `, returned ${f.returnDays === 0 ? "the day it ends" : `within ${lengthWords(f.returnDays, "days")} of its end`}` : "";
		if (before && before.holder === f.holder && before.payer === f.payer) return `${deposit}${due}${back}`;
		return `${says(ctx, f.holder, "holds", "hold")} ${deposit} from ${roleWords(ctx, f.payer)}${due}${back}`;
	},
	brief: (f) => `${money(f)}, ${f.refundable ? "refundable" : "non-refundable"}`,
};

// ── billing rate ──

const PER: Choice[] = [
	{ value: "hour", label: "Hour" },
	{ value: "day", label: "Day" },
	{ value: "week", label: "Week" },
	{ value: "month", label: "Month" },
	{ value: "year", label: "Year" },
	{ value: "fixed", label: "Fixed fee" },
];
const perWords = (f: TermFields) => (f.per === "fixed" ? `${money(f)} as a fixed fee` : `${money(f)} ${f.per === "hour" ? "an" : "a"} ${f.per}`);
const netWords = (net: unknown) => (typeof net !== "number" ? "" : net === 0 ? "due on receipt" : `net ${net}`);
const cadenceWords = (r: unknown) => `invoiced ${r ? recurrenceWords(r as Recurrence) : "on completion"}`;

/** A billing rate: what one role bills another per unit of work, how often it invoices, and when an invoice is due. */
export const BILLING_RATE: TermType = {
	id: "billing-rate",
	label: "Billing rate",
	icon: "receipt-text",
	summary: "What one side bills the other, how often and when it's due.",
	describe: "What one role bills another for work (a service agreement; a job's salary is Pay): an amount per hour, day, week, month or year, or a fixed fee; how often it invoices and the days to pay (net 30).",
	fields: [
		{ id: "creditor", form: "bills", label: "Bills", type: "role", required: true, describe: "The role that does the work and bills for it." },
		{ id: "debtor", form: "billed", label: "Billed", type: "role", required: true, describe: "The role that's billed and pays; another role than Bills." },
		{ id: "amount", form: "billingAmount", label: "Rate", type: "money", currency: "currency", required: true, example: 120, describe: `How much per unit, or the whole fixed fee, ${AMOUNT_WORDS}.` },
		currencyField("billingCurrency"),
		{ id: "per", label: "Per", type: "choice", options: PER, required: true, describe: "What the rate is for: hour, day, week, month, year, or fixed (one fee for the whole work)." },
		{ id: "cadence", label: "Invoiced", type: "recurrence", none: "On completion", describe: "How often it invoices (monthly, every 2 weeks); On completion (none) when it invoices once the work is done." },
		{ id: "net", label: "Payment due", type: "number", min: 0, max: 365, unit: "days", placeholder: "30", describe: "How many days after an invoice payment is due (30 for net 30; 0 on receipt); empty when not agreed." },
	],
	initial: (roles, code) => ({ creditor: pair(roles, ["employee"], ["employer"], 0, 1)[0], debtor: pair(roles, ["employee"], ["employer"], 0, 1)[1], amount: null, currency: code, per: "hour", cadence: { freq: "monthly", interval: 1 }, net: 30 }),
	check: (f, roles) => {
		const [creditor, debtor] = two(roles, f.creditor, f.debtor, ["bills", "is billed"], ["Bills", "Billed"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.amount)) throw new Invalid("Give the rate.");
		if (f.net !== null && f.net !== undefined && !(count(f.net) && f.net <= 365)) throw new Invalid("Payment is due from 0 to 365 days after an invoice.");
		return { creditor, debtor, amount: f.amount, currency: code, per: oneOf(f.per, PER, "what the rate is per"), cadence: checkRule(f.cadence, "Invoiced"), net: f.net ?? null };
	},
	reads: (f, ctx, before) => {
		const terms = [perWords(f), cadenceWords(f.cadence), netWords(f.net)].filter(Boolean).join(", ");
		if (before && before.creditor === f.creditor && before.debtor === f.debtor) return terms;
		return `${says(ctx, f.creditor, "bills", "bill")} ${roleWords(ctx, f.debtor)} ${terms}`;
	},
	brief: (f) => [perWords(f), netWords(f.net)].filter(Boolean).join(", "),
};

// ── pay ──

const PAY_PER: Choice[] = [
	{ value: "year", label: "Year" },
	{ value: "month", label: "Month" },
	{ value: "week", label: "Week" },
	{ value: "day", label: "Day" },
	{ value: "hour", label: "Hour" },
];
const PAY_QUOTED: Choice[] = [
	{ value: "gross", label: "Gross" },
	{ value: "net", label: "Net" },
];
/** "$96,000.00 a year gross", "$45.00 an hour net". */
const payWords = (f: TermFields) => `${money(f)} ${f.per === "hour" ? "an" : "a"} ${f.per} ${f.quoted}`;
/** "for 40 hours a week", "for 37.5 hours a week", or "". */
const hoursWords = (f: TermFields) => (typeof f.hours === "string" && f.hours ? `for ${numberWords(Number(f.hours), (f.hours.split(".")[1] ?? "").length)} ${f.hours === "1" ? "hour" : "hours"} a week` : "");
/** What pay says after who pays whom: the amount, how often it's paid, the hours, and what comes with it. */
const payTerms = (f: TermFields) => `${[payWords(f), f.paid ? `paid ${recurrenceWords(f.paid as Recurrence)}` : "", hoursWords(f)].filter(Boolean).join(", ")}${f.extras ? `; also ${f.extras}` : ""}`;

/**
 * Pay: what one role pays another for their work as the contract states it (a salary, a wage), not
 * what arrives: an amount per year, month, week, day or hour, before tax (gross) or after (net),
 * for so many hours a week. It has no occurrences: the paycheck that arrives is a commitment
 * schedule of its own, and nothing links the two.
 */
export const PAY: TermType = {
	id: "pay",
	label: "Pay",
	icon: "wallet",
	summary: "What a job pays, as the contract says it. The paycheck is a commitment schedule of its own.",
	describe: "What a job pays, as the contract states it (a salary, a wage): an amount per year, month, week, day or hour, gross or net, and the hours a week. Each paycheck is a commitment schedule of its own.",
	fields: [
		{ id: "payer", form: "payPaidBy", label: "Paid by", type: "role", required: true, describe: "The role that pays (the employer)." },
		{ id: "payee", form: "payPaidTo", label: "Paid to", type: "role", required: true, describe: "The role that is paid for their work (the employee); another role than Paid by." },
		{ id: "amount", form: "payAmount", label: "Amount", type: "money", currency: "currency", required: true, example: 96000, describe: `How much per unit of Per, ${AMOUNT_WORDS}: 96000 with Per year, 45 with Per hour.` },
		currencyField("payCurrency"),
		{ id: "per", form: "payPer", label: "Per", type: "choice", options: PAY_PER, required: true, describe: "What the amount is for: year (a salary), month, week, day or hour (a wage)." },
		{ id: "quoted", form: "payQuoted", label: "Quoted as", type: "choice", options: PAY_QUOTED, segmented: true, required: true, hint: "Gross is before tax and deductions; net is what's paid out.", describe: "gross: the amount before tax and deductions, as contracts state it; net: what is paid out after them." },
		{ id: "hours", form: "payHours", label: "Hours a week", type: "decimal", decimals: 2, min: 0, max: 168, unit: "hours", placeholder: "40", describe: "The hours a week it's for (40, or 37.5); empty when the contract doesn't say." },
		{ id: "paid", form: "payPaid", label: "Paid", type: "recurrence", none: "Not stated", describe: "How often it's paid out (monthly, every 2 weeks); none when not stated. It makes no payments: add each paycheck's commitment schedule for those." },
		{ id: "extras", form: "payExtras", label: "Also", type: "text", placeholder: "13th month, bonus up to 10%", describe: "What comes with it, in the contract's words (a 13th month, a yearly bonus up to 10%); optional." },
	],
	initial: (roles, code) => ({ payer: pair(roles, ["employer"], ["employee"], 0, 1)[0], payee: pair(roles, ["employer"], ["employee"], 0, 1)[1], amount: null, currency: code, per: "year", quoted: "gross", hours: null, paid: { freq: "monthly", interval: 1 }, extras: "" }),
	check: (f, roles) => {
		const [payer, payee] = two(roles, f.payer, f.payee, ["pays", "is paid"], ["Paid by", "Paid to"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.amount)) throw new Invalid("Give the amount it pays.");
		const hours = f.hours === null || f.hours === undefined || f.hours === "" ? null : f.hours;
		if (hours !== null) {
			if (typeof hours !== "string" || parseDecimal(hours, "Hours a week") !== hours) throw new Invalid(`Hours a week is decimal text such as 40 or 37.5: "${String(hours)}".`);
			if ((hours.split(".")[1] ?? "").length > 2) throw new Invalid("Hours a week has at most two decimals.");
			if (!(Number(hours) > 0 && Number(hours) <= 168)) throw new Invalid("Hours a week is more than 0 and at most 168.");
		}
		return { payer, payee, amount: f.amount, currency: code, per: oneOf(f.per, PAY_PER, "what the amount is per"), quoted: oneOf(f.quoted, PAY_QUOTED, "gross or net"), hours, paid: checkRule(f.paid, "Paid"), extras: text(f.extras, "Also") };
	},
	reads: (f, ctx, before) => (before && before.payer === f.payer && before.payee === f.payee ? payTerms(f) : `${says(ctx, f.payer, "pays", "pay")} ${roleWords(ctx, f.payee)} ${payTerms(f)}`),
	brief: (f) => payWords(f),
};

// ── coverage ──

const LIMIT_PER: Choice[] = [
	{ value: "claim", label: "Per claim" },
	{ value: "year", label: "Per year" },
	{ value: "total", label: "In total" },
];
const DEDUCTIBLE_PER: Choice[] = [
	{ value: "claim", label: "Per claim" },
	{ value: "year", label: "Per year" },
];
/** "up to $50,000.00 per claim", "up to $1,000,000.00 in total", "without a limit". */
const coverLimitWords = (f: TermFields) => (typeof f.limit === "number" ? `up to ${money(f, "limit")} ${f.limitPer === "year" ? "per year" : f.limitPer === "total" ? "in total" : "per claim"}` : "without a limit");
/** "$500.00 deductible" (per claim), "$1,000.00 deductible per year", or "". */
const deductibleWords = (f: TermFields) => (typeof f.deductible === "number" ? `${money(f, "deductible")} deductible${f.deductiblePer === "year" ? " per year" : ""}` : "");
const coverageWords = (f: TermFields) => [coverLimitWords(f), deductibleWords(f)].filter(Boolean).join(", ");

/**
 * A coverage: one thing a policy covers, which the term's name says (Collision, Liability, Dental),
 * up to a limit (or without one) and after a deductible (or none). A policy has one coverage term
 * for each thing it covers; who insures whom is the arrangement's roles, so it names none.
 */
export const COVERAGE: TermType = {
	id: "coverage",
	label: "Coverage",
	icon: "shield-check",
	summary: "One thing a policy covers: up to how much, and after what deductible. Name it by what it covers.",
	describe: "One thing a policy covers, named by it (Collision, Liability): its limit per claim, per year or in total, or none; its deductible and conditions. One coverage term for each thing covered.",
	fields: [
		{ id: "limit", form: "coverageLimit", label: "Limit", type: "money", currency: "currency", placeholder: "No limit", describe: `The most it pays, ${AMOUNT_WORDS}; empty when it has no limit.` },
		{ id: "limitPer", form: "coverageLimitPer", label: "Limit applies", type: "choice", options: LIMIT_PER, segmented: true, required: true, indent: true, describe: "What the limit is for: claim (each claim), year (all claims in a policy year) or total (over the policy's life). Only with a limit." },
		{ id: "deductible", form: "coverageDeductible", label: "Deductible", type: "money", currency: "currency", placeholder: "None", describe: `What the insured pays before it does (the deductible, an excess), ${AMOUNT_WORDS}; empty when none.` },
		{ id: "deductiblePer", form: "coverageDeductiblePer", label: "Deductible applies", type: "choice", options: DEDUCTIBLE_PER, segmented: true, required: true, indent: true, describe: "What the deductible is for: claim (each claim) or year (once a policy year). Only with a deductible." },
		currencyField("coverageCurrency"),
		{ id: "conditions", form: "coverageConditions", label: "Conditions", type: "text", placeholder: "Named drivers only; glass excluded", describe: "What it depends on or leaves out, in the policy's words (named drivers only; glass excluded); optional." },
	],
	initial: (_roles, code) => ({ limit: null, limitPer: "claim", deductible: null, deductiblePer: "claim", currency: code, conditions: "" }),
	// A coverage without a limit or a deductible keeps no word for what it applies to: the form starts each per claim.
	toForm: (raw) => ({ ...raw, limitPer: raw.limitPer || "claim", deductiblePer: raw.deductiblePer || "claim" }),
	check: (f) => {
		const limit = amountOrNull(f.limit, "A limit");
		const deductible = amountOrNull(f.deductible, "A deductible");
		// Only the amounts count in a currency: a coverage without either keeps none.
		const currency = limit !== null || deductible !== null ? checkCurrency(f.currency) : "";
		return {
			limit,
			limitPer: limit === null ? "" : oneOf(f.limitPer, LIMIT_PER, "what the limit applies to"),
			deductible,
			deductiblePer: deductible === null ? "" : oneOf(f.deductiblePer, DEDUCTIBLE_PER, "what the deductible applies to"),
			currency,
			conditions: text(f.conditions, "Conditions", 500),
		};
	},
	reads: (f) => `covers ${coverageWords(f)}${f.conditions ? ` (${f.conditions})` : ""}`,
	brief: (f) => coverageWords(f).replace(/^./, (c) => c.toUpperCase()),
};

// ── notice period ──

const PURPOSES: Choice[] = [
	{ value: "termination", label: "Ending it" },
	{ value: "non-renewal", label: "Not renewing it" },
	// Its id is from when it was a rent change only: it stays, as terms keep it.
	{ value: "rent-change", label: "A price change" },
];
const purposeWords = (v: unknown) => (v === "non-renewal" ? "not to renew" : v === "rent-change" ? "before the price changes" : "to end it");

/**
 * The last day to give a notice: for ending it, the arrangement's Ends date less the notice, while
 * that end is ahead; for not renewing it, the next renewal less the notice, unless the renewal
 * term already gives a last day to cancel. Notice given on that day still counts. "" when it has none.
 */
export function noticeDay(f: TermFields, ctx: { today: string; ends: string; nextRenewal?: string; cancelBy?: string }): string {
	if (!positive(f.length) || !UNITS.some((u) => u.value === f.unit)) return "";
	const before = (date: string) => shiftDate(date, -Number(f.length), String(f.unit) as "days");
	if (f.purpose === "termination") return ctx.ends && ctx.ends >= ctx.today ? before(ctx.ends) : "";
	if (f.purpose === "non-renewal") return ctx.nextRenewal && ctx.nextRenewal >= ctx.today && !ctx.cancelBy ? before(ctx.nextRenewal) : "";
	return "";
}

/** A notice period: how long before something (ending it, not renewing it, a price change) a role, or either party, must say so, and how. */
export const NOTICE_PERIOD: TermType = {
	id: "notice-period",
	label: "Notice period",
	icon: "hourglass",
	summary: "How much notice must be given, by whom, for what and how.",
	describe: "How much notice must be given, by whom, for what (ending it, not renewing it, a price change) and how (in writing). World works out the last day to give it from its Ends or Renews date.",
	fields: [
		{ id: "length", form: "noticeLength", label: "Notice", type: "number", required: true, min: 1, max: 1000, placeholder: "60", describe: "How long, as a whole number of In's units (60)." },
		{ id: "unit", form: "noticeUnit", label: "In", type: "choice", options: UNITS, segmented: true, required: true, indent: true, describe: "days, weeks or months." },
		{ id: "by", form: "noticeBy", label: "Given by", type: "role", none: "Either party", describe: 'The role that must give it, or "0" for either party.' },
		{ id: "purpose", form: "noticePurpose", label: "For", type: "choice", options: PURPOSES, required: true, describe: "termination: to end it; non-renewal: not to renew it; rent-change: before a price changes (the rent, a premium, a fee)." },
		{ id: "how", form: "noticeHow", label: "How", type: "text", placeholder: "in writing, by certified mail", describe: "How it must be given, in the contract's words (in writing, by certified mail); optional." },
	],
	initial: () => ({ length: null, unit: "days", by: "0", purpose: "termination", how: "" }),
	added: { how: "" },
	check: (f, roles) => {
		if (!(positive(f.length) && f.length <= 1000)) throw new Invalid("Give the notice's length, from 1 to 1000.");
		return { length: f.length, unit: oneOf(f.unit, UNITS, "days, weeks or months"), by: role(roles, f.by, "must give notice", true), purpose: oneOf(f.purpose, PURPOSES, "what it's for"), how: text(f.how, "How") };
	},
	reads: (f, ctx) => `${lengthWords(Number(f.length), String(f.unit))}, by ${f.by === null ? "either party" : roleWords(ctx, f.by)}, ${purposeWords(f.purpose)}${f.how ? ` (${f.how})` : ""}`,
	brief: (f) => `${lengthWords(Number(f.length), String(f.unit))}, ${f.by === null ? "either party" : "one party"}`,
	next: (f, ctx) => {
		const day = noticeDay(f, ctx);
		if (!day) return "";
		return day < ctx.today ? `The last day to give notice was ${shortDate(day)}.` : `Give notice by ${shortDate(day)}.`;
	},
};

// ── renewal ──

/**
 * A renewal rule. The arrangement's own Renews date is its anchor, never copied here: the next
 * renewal is Renews, or, when it renews automatically and Renews has passed, Renews plus as many
 * whole renewal periods as bring it to today or later; the last day to cancel is that date less
 * the notice (`shiftDate`): notice given on it still counts.
 */
const MONTHS_OR_YEARS: Choice[] = [
	{ value: "months", label: "Months" },
	{ value: "years", label: "Years" },
];

export const RENEWAL: TermType = {
	id: "renewal",
	label: "Renewal",
	icon: "refresh-cw",
	summary: "Whether it renews by itself, for how long and the notice to cancel.",
	describe: "Whether it renews automatically, for how long each time, and the notice needed to cancel. World works out the next renewal and the last day to cancel from the arrangement's Renews date.",
	fields: [
		{ id: "auto", form: "autoRenews", label: "Renews automatically", type: "switch", describe: "On when it renews by itself unless cancelled in time." },
		{ id: "months", form: "renewalMonths", label: "Renews for", type: "number", min: 1, max: 600, placeholder: "1", describe: "How long each renewal lasts, as a whole number of In's units (1 with years, 18 with months; at most 50 years); needed when it renews automatically." },
		{ id: "monthsUnit", form: "renewalUnit", label: "In", type: "choice", options: MONTHS_OR_YEARS, segmented: true, required: true, virtual: true, indent: true, describe: "months or years: what Renews for counts." },
		{ id: "notice", form: "cancelNotice", label: "Notice to cancel", type: "number", when: { field: "auto", is: true }, min: 0, max: 1000, placeholder: "60", describe: "How long before a renewal it must be cancelled, in Notice in's units; empty when not stated." },
		{ id: "noticeUnit", form: "cancelNoticeUnit", label: "Notice in", type: "choice", options: UNITS, segmented: true, when: { field: "auto", is: true }, required: true, describe: "days, weeks or months." },
	],
	initial: () => ({ auto: true, months: 1, monthsUnit: "years", notice: null, noticeUnit: "days" }),
	// The form counts in months or years; the term keeps months.
	fromForm: (raw) => {
		const { monthsUnit, ...rest } = raw;
		if (monthsUnit !== "years") return rest;
		try {
			const years = parseWhole(rest.months, "Renews for");
			return { ...rest, months: years === null ? null : years * 12 };
		} catch {
			return rest;
		}
	},
	toForm: (raw) => (typeof raw.months === "number" && raw.months % 12 === 0 ? { ...raw, months: raw.months / 12, monthsUnit: "years" } : { ...raw, monthsUnit: "months" }),
	check: (f) => {
		const auto = f.auto === true;
		if (f.months !== null && f.months !== undefined && !(positive(f.months) && f.months <= 600)) throw new Invalid("A renewal lasts from 1 month to 50 years.");
		if (auto && !positive(f.months)) throw new Invalid("Say how long each renewal lasts.");
		if (auto && f.notice !== null && f.notice !== undefined && !(count(f.notice) && f.notice <= 1000)) throw new Invalid("Notice to cancel is from 0 to 1000.");
		return { auto, months: f.months ?? null, notice: auto ? (f.notice ?? null) : null, noticeUnit: auto ? oneOf(f.noticeUnit, UNITS, "days, weeks or months") : "" };
	},
	reads: (f) => {
		const period = typeof f.months === "number" ? ` for ${monthsWords(f.months)}` : "";
		if (!f.auto) return `Renews by agreement${period}`;
		return `Renews automatically${period}${typeof f.notice === "number" ? `; cancel with ${noticeWords(f.notice, String(f.noticeUnit))}` : ""}`;
	},
	brief: (f) => (f.auto ? `Automatic${typeof f.months === "number" ? `, ${monthsWords(f.months)}` : ""}` : "By agreement"),
	next: (f, ctx) => {
		if (!ctx.renews) return "Its Renews date says when it next renews.";
		const step = f.auto && typeof f.months === "number" ? f.months : 0;
		let next = ctx.renews;
		for (let k = 1; step && next < ctx.today && k <= 1200; k++) next = shiftDate(ctx.renews, k * step, "months");
		if (next < ctx.today) return `It was due to renew ${shortDate(next)}.`;
		if (!f.auto || typeof f.notice !== "number") return `Next renewal ${shortDate(next)}.`;
		const cancel = shiftDate(next, -f.notice, String(f.noticeUnit) as "days");
		return cancel < ctx.today ? `Next renewal ${shortDate(next)}; the last day to cancel it was ${shortDate(cancel)}.` : `Next renewal ${shortDate(next)}; last day to cancel ${shortDate(cancel)}.`;
	},
};

// ── service interval ──

/** "every 12 months or 10,000 km", "yearly", "every 10,000 km". */
function intervalWords(f: TermFields): string {
	const repeat = f.recurrence ? recurrenceWords(f.recurrence as Recurrence) : "";
	const reading = typeof f.every === "number" ? `${repeat ? "" : "every "}${plainNumber(f.every)} ${f.unit || `on the ${String(f.quantity).toLowerCase()}`}` : "";
	return [repeat, reading].filter(Boolean).join(" or ");
}

/**
 * A service interval: a recurring obligation that isn't money (a car's service, a boiler's
 * inspection, a pet's check-up), due on a repeat, at an interval of a quantity World measures on
 * the arrangement's subject (the odometer), or whichever comes first, and the role responsible.
 * The next due point counts from the newest event about the subject whose title contains what's
 * due, and from the subject's reading on or before that day; until there is such an event, from
 * its Count from date (the purchase, the last service before World knew of it).
 */
export const SERVICE_INTERVAL: TermType = {
	id: "service-interval",
	label: "Service interval",
	icon: "wrench",
	summary: "Something due again and again that isn't money.",
	describe: "Something due again and again that isn't money (Car service, Vet check-up): on a repeat, every so much of a reading (10,000 on the Odometer), or whichever comes first. Events so named mark it done.",
	fields: [
		{ id: "what", form: "serviceWhat", label: "What's due", type: "text", required: true, placeholder: "Car service", describe: "What's due, as the person logs it when it happens (Car service): the newest event about the subject whose title contains it counts as the last one." },
		{ id: "recurrence", form: "serviceRepeats", label: "Repeats", type: "recurrence", none: "No set time", describe: "How often it's due (every 12 months), counted from the last time it happened; none when only a reading counts." },
		{ id: "quantity", form: "serviceQuantity", label: "Or by reading", type: "quantity", placeholder: "Odometer", describe: 'A quantity measured on the arrangement\'s subject (Vocabulary "quantities": Odometer), when it\'s due every so much of it; empty when only the repeat counts.' },
		{ id: "every", form: "serviceEvery", label: "Every", type: "number", min: 1, placeholder: "10,000", describe: "How much of that quantity between services (10,000)." },
		{ id: "unit", form: "serviceUnit", label: "Unit", type: "text", placeholder: "km", describe: "Its unit (km, mi, hours); the quantity's last unit when empty." },
		{ id: "from", form: "serviceFrom", label: "Count from", type: "date", hint: "Until one is logged: the purchase, or the last time it was done.", describe: "The day the first interval counts from while no event about it is logged (the purchase, the last service): the first due point is the repeat's next date after it and, by reading, the subject's reading on or before it (0 when none) plus Every. Optional." },
		{ id: "responsible", label: "Responsible", type: "role", required: true, describe: "The role responsible for seeing it done." },
	],
	initial: (roles) => ({ what: "", recurrence: { freq: "monthly", interval: 12 }, quantity: "", every: null, unit: "", from: "", responsible: at(roles, 0) }),
	added: { from: "" },
	check: (f, roles) => {
		const what = text(f.what, "What's due");
		if (!what) throw new Invalid("Say what's due (Car service).");
		const recurrence = checkRule(f.recurrence, "Repeats");
		const quantity = text(f.quantity, "The reading", 100);
		if (quantity && !positive(f.every)) throw new Invalid(`Say every how much of ${quantity} it's due.`);
		if (!quantity && f.every !== null && f.every !== undefined) throw new Invalid("Say which reading Every counts (Odometer).");
		if (!recurrence && !quantity) throw new Invalid("Say how often it's due: a repeat, a reading, or both.");
		if (f.from !== "" && f.from !== undefined && f.from !== null && !isDay(f.from)) throw new Invalid("Count from isn't a date.");
		return { what, recurrence, quantity, every: quantity ? f.every : null, unit: quantity ? text(f.unit, "Unit", 20) : "", from: isDay(f.from) ? f.from : "", responsible: role(roles, f.responsible, "is responsible") };
	},
	reads: (f, ctx) => `${f.what} ${intervalWords(f)}, by ${roleWords(ctx, f.responsible)}`,
	brief: (f) => intervalWords(f).replace(/^./, (c) => c.toUpperCase()),
	next: (f, ctx) => {
		// The newest time it happened, or, until it has, the day the person counts from.
		const done = ctx.lastEvent(String(f.what));
		const last = done ?? (isDay(f.from) ? f.from : undefined);
		if (!last) return "";
		const date = f.recurrence ? nextOccurrence(f.recurrence as Recurrence, last, last) : undefined;
		const read = f.quantity ? ctx.reading(String(f.quantity), last) : undefined;
		// Counted from a day with no reading on or before it, the reading starts at 0.
		const base = read ?? (f.quantity && !done ? { value: 0, unit: "", date: last } : undefined);
		const now = f.quantity ? ctx.reading(String(f.quantity)) : undefined;
		const unit = String(f.unit || base?.unit || now?.unit || "");
		const target = base && typeof f.every === "number" ? base.value + f.every : undefined;
		const points = [date && shortDate(date), target !== undefined && `at ${plainNumber(target)}${unit ? ` ${unit}` : ""}`].filter(Boolean);
		if (!points.length) return "";
		const due = (date !== undefined && date <= ctx.today) || (target !== undefined && now !== undefined && now.value >= target);
		const reading = now && target !== undefined ? `; now ${plainNumber(now.value)}${now.unit ? ` ${now.unit}` : ""}` : "";
		return `${due ? "Due now" : "Next due"}: ${points.join(" or ")}${points.length > 1 ? ", whichever comes first" : ""} (${done ? "last" : "counted from"} ${shortDate(last)}${reading}).`;
	},
};

// ── number or ID ──

/** The names Add term offers for a number or ID; any other name can be typed. */
export const IDENTIFIER_NAMES = ["Account number", "Routing number", "Policy number", "Loan number", "Member ID", "Customer number", "Contract number"];

/** A number as it's written while hidden: its last four characters ("··1234"), or only dots when it has four or fewer. */
export function maskNumber(value: string): string {
	const chars = [...value];
	return chars.length <= 4 ? "·".repeat(chars.length) : `··${chars.slice(-4).join("")}`;
}
const numberShown = (f: TermFields, reveal?: boolean) => (f.hidden === true && !reveal ? maskNumber(String(f.value ?? "")) : String(f.value ?? ""));

/**
 * A number or ID of the arrangement (an account, routing, policy, loan or member number), kept
 * exactly as written. One the person hides is written by its last four characters everywhere but
 * on their own screen once they chose Show; its full value never leaves World through a service.
 */
export const IDENTIFIER: TermType = {
	id: "identifier",
	label: "Number or ID",
	icon: "hash",
	unnamed: IDENTIFIER_NAMES[0],
	summary: "An account, policy or member number, kept exactly as written.",
	describe: "An account, routing, policy, loan or member number, kept as written. A hidden one reads as its last four characters (\"··1234\") everywhere: only the person can show or copy it.",
	fields: [
		{ id: "value", form: "idValue", label: "Number or ID", type: "text", exact: true, length: 100, required: true, placeholder: "As written on the statement or card", describe: 'The number or ID exactly as written (letters, digits, spaces and dashes are kept), at most 100 characters. When the person says or reads out the number, record it as they said it. Never ask for one: a person who keeps it out of the conversation adds the term themselves in World. A hidden one shows as its last four characters ("··1234"): leave that as it is to keep the value, or set a new one.' },
		{ id: "hidden", form: "idHidden", label: "Hide on screen", type: "switch", hint: "Shows only its last four characters until you choose Show.", describe: "On (as a new one starts) when only its last four characters show; off for a number that's fine to read in full." },
	],
	initial: () => ({ value: "", hidden: true }),
	check: (f) => {
		const value = typeof f.value === "string" ? f.value.trim() : "";
		if (!value) throw new Invalid("Give the number or ID.");
		if ([...value].length > 100) throw new Invalid("A number or ID has at most 100 characters.");
		return { value, hidden: f.hidden === true };
	},
	reads: (f, ctx) => numberShown(f, ctx.reveal),
	brief: (f, reveal) => numberShown(f, reveal),
	answer: (f) => ({ masked: maskNumber(String(f.value ?? "")), hidden: f.hidden === true, value: f.hidden === true ? null : String(f.value ?? "") }),
	hides: (f) => f.hidden === true,
};

/** The term types, in the order Add term offers them. */
export const TERM_TYPES: TermType[] = [COMMITMENT_SCHEDULE, INTEREST_RATE, LOAN, CREDIT_LINE, DEPOSIT, BILLING_RATE, PAY, COVERAGE, NOTICE_PERIOD, RENEWAL, SERVICE_INTERVAL, IDENTIFIER];
export const termType = (id: string) => TERM_TYPES.find((t) => t.id === id);

/** The most terms a `term` field offers by position: its form fields are declared once per count up to it. */
export const TERM_REF_MAX = 4;

// Form ids are unique across every type, but for the role slots; a type's field ids are unique in it but for alternatives
// (the same field for different values of one choice), and a `when` or `currency` names a field of
// its own type.
{
	const forms = new Set<string>();
	for (const t of TERM_TYPES) {
		for (const f of t.fields) {
			// A role slot is shared by the types that have it: once in each, and required, as its one declaration says.
			const slot = ROLE_SLOTS.includes(formId(f));
			if (slot && !(f.type === "role" && f.required && !f.none && !f.when && t.fields.filter((x) => formId(x) === formId(f)).length === 1)) throw new Error(`term field ${t.id}.${f.id} can't take the role slot ${formId(f)}`);
			if (!slot && forms.has(formId(f))) throw new Error(`term form field ${formId(f)} is declared twice`);
			forms.add(formId(f));
			const same = t.fields.filter((x) => x.id === f.id);
			if (same.length > 1 && !(same.every((x) => x.type === f.type && x.when?.field === f.when?.field && x.when) && new Set(same.map((x) => x.when!.is)).size === same.length)) throw new Error(`term field ${t.id}.${f.id} is declared twice`);
		}
		for (const f of t.fields) {
			if (f.when && !t.fields.some((x) => x.id === f.when!.field && (x.type === "switch" || x.type === "choice" || x.type === "term"))) throw new Error(`term field ${t.id}.${f.id} depends on a field its type lacks`);
			if (f.currency && !t.fields.some((x) => x.id === f.currency && x.type === "currency")) throw new Error(`term field ${t.id}.${f.id} counts in a currency field its type lacks`);
			if (f.segmented && !(f.type === "choice" && f.options && f.options.length >= 2 && f.options.length <= 4)) throw new Error(`term field ${t.id}.${f.id} is segmented without two to four choices`);
			if (f.segments && f.type !== "switch") throw new Error(`term field ${t.id}.${f.id} has segments but isn't a switch`);
			if (f.type === "term" && !(f.of && TERM_TYPES.some((x) => x.id === f.of) && f.none)) throw new Error(`term field ${t.id}.${f.id} names no type of term`);
			if (f.virtual && !(f.type === "choice" && t.fromForm && t.toForm)) throw new Error(`term field ${t.id}.${f.id} is of the form only, without its type saying what it means`);
		}
	}
}

/** The choice fields other fields depend on (`when`): each is a fact of the term dialogs, which always carry a value for it. */
export const TERM_FACT_CHOICES: TermField[] = [...new Map(TERM_TYPES.flatMap((t) => t.fields.filter((f) => f.when).map((f) => t.fields.find((x) => x.id === f.when!.field)!)).filter((f) => f.type === "choice").map((f) => [formId(f), f])).values()];
/** The `term` fields, by type: each has a dialog fact of how many such terms the arrangement has, and one of whether it names one. */
export const TERM_REF_FIELDS: TermField[] = TERM_TYPES.flatMap((t) => t.fields.filter((f) => f.type === "term"));

/** A `term` field's form field id on an arrangement with `count` terms it can name: a switch for one, a choice by position for several. */
export const termRefFieldId = (f: TermField, count: number) => (count === 1 ? `${formId(f)}One` : `${formId(f)}${Math.min(count, TERM_REF_MAX)}`);
/** The terms a `term` field can name, in the arrangement's order: the first `TERM_REF_MAX` of its type. */
export const termRefs = (f: TermField, terms: TermRef[]) => terms.filter((t) => t.type === f.of).slice(0, TERM_REF_MAX);

/** A switch's value as a form sends it: true, or its `segments`' second ("variable"). */
export const switchOn = (f: TermField, v: unknown) => v === true || (!!f.segments && v === f.segments[1].value);
/** A switch as its form field shows it: a boolean, or one of its `segments`' values. */
export const switchValue = (f: TermField, on: boolean): boolean | string => (f.segments ? f.segments[on ? 1 : 0].value : on);

/** Whether a field shows, given its type's values (raw or parsed: switches are booleans, choices text either way). */
export function shown(type: TermType, f: TermField, values: Record<string, unknown>): boolean {
	if (!f.when) return true;
	const dep = type.fields.find((x) => x.id === f.when!.field)!;
	const v = values[dep.id];
	// A term field names one by its id (parsed) or its position (raw: "0" none).
	if (dep.type === "term") return (v !== null && v !== undefined && v !== "" && v !== "0" && v !== 0 && v !== false) === f.when.is;
	return dep.type === "switch" ? (v === true) === f.when.is : v === f.when.is;
}

/**
 * A form's values with every shown choice holding one of its options: one whose options changed
 * under it (Quoted as, when Interest on changes) takes its first.
 */
export function settled(type: TermType, raw: RawFields): RawFields {
	const out = { ...raw };
	for (const f of type.fields) if (f.type === "choice" && f.required && shown(type, f, out) && !f.options!.some((o) => o.value === out[f.id])) out[f.id] = f.options![0].value;
	return out;
}

/**
 * A rate or other exact decimal as people write it ("6.25", "6,25 %", "4.125"), as canonical
 * decimal text: no float, no leading or trailing zeros ("06.250" → "6.25"). At most four
 * decimals. Empty is null.
 */
export function parseDecimal(v: unknown, label: string): string | null {
	const written = typeof v === "number" ? String(v) : String(v ?? "").trim();
	const t = written.replace(/[\s%]/g, "").replace(/^−/, "-");
	if (!t) return null;
	const m = /^([+-]?)(\d*)(?:[.,](\d*))?$/.exec(t);
	if (!m || (!m[2] && !m[3])) throw new Invalid(`${label} must be a number: "${written}".`);
	const whole = m[2].replace(/^0+(?=\d)/, "") || "0";
	const fraction = (m[3] ?? "").replace(/0+$/, "");
	if (fraction.length > 4) throw new Invalid(`${label} has at most four decimals: "${written}".`);
	const sign = m[1] === "-" && (whole !== "0" || fraction) ? "-" : "";
	return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** A whole number as people write it ("10,000", "10 000", "60"). Empty is null. */
export function parseWhole(v: unknown, label: string): number | null {
	if (typeof v === "number") {
		if (!Number.isSafeInteger(v) || v < 0) throw new Invalid(`${label} is a whole number: ${v}.`);
		return v;
	}
	const written = String(v ?? "").trim();
	if (!written) return null;
	const t = written.replace(/[\s\u00a0\u202f]/g, " ");
	if (!/^\d+$/.test(t) && !/^\d{1,3}([,.'’ ]\d{3})+$/.test(t)) throw new Invalid(`${label} is a whole number: "${written}".`);
	const n = Number(t.replace(/\D/g, ""));
	if (!Number.isSafeInteger(n)) throw new Invalid(`${label} is too large.`);
	return n;
}

/**
 * Parses a type's raw form values into a segment's fields, field by field, then its checks across
 * them. A hidden field holds nothing. `terms`: the arrangement's other terms, for a field that names one.
 */
export function parseFields(type: TermType, form: RawFields, roles: TermRole[], terms: TermRef[] = []): TermFields {
	const raw = type.fromForm ? type.fromForm(form) : form;
	const out: TermFields = {};
	for (const f of type.fields) {
		if (f.virtual) continue;
		const v = raw[f.id];
		if (!shown(type, f, raw)) {
			// One of several alternatives: the one that shows holds the value.
			if (type.fields.some((x) => x !== f && x.id === f.id && shown(type, x, raw))) continue;
			out[f.id] = f.type === "switch" ? false : f.type === "date" || f.type === "text" || f.type === "choice" || f.type === "quantity" ? "" : null;
		} else if (f.type === "term") {
			const at = Number(v);
			out[f.id] = Number.isInteger(at) && at >= 1 ? (termRefs(f, terms)[at - 1]?.id ?? null) : null;
		} else if (f.type === "role") {
			const at = Number(v);
			out[f.id] = Number.isInteger(at) && at >= 1 ? (roles[at - 1]?.id ?? null) : null;
		} else if (f.type === "switch") out[f.id] = switchOn(f, v);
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
			if (text && !isDay(text)) throw new Invalid(`${f.label} isn't a date: "${String(v)}".`);
			out[f.id] = text;
		} else if (f.type === "number") out[f.id] = parseWhole(v, f.label);
		else if (f.type === "decimal") out[f.id] = parseDecimal(v, f.label);
		else if (f.type === "choice") {
			const text = typeof v === "string" ? v.trim() : "";
			if (text && !f.options!.some((o) => o.value === text)) throw new Invalid(`${f.label} is one of ${f.options!.map((o) => o.value).join(", ")}: "${text}".`);
			out[f.id] = text;
		} else if (f.type === "text" || f.type === "quantity") out[f.id] = String(v ?? "").trim();
	}
	// Money counts in its currency, read after it: a money field's value carries its currency, which is the term's.
	for (const f of type.fields) {
		if (f.type !== "money" || !shown(type, f, raw)) continue;
		const amount = readAmount(raw[f.id], String(out[f.currency!] ?? ""), f.label);
		out[f.id] = amount?.minor ?? null;
		if (amount) out[f.currency!] = amount.currency;
	}
	return type.check(out, roles, terms);
}

/**
 * A segment's fields as its form fields show them: a role by its position ("0" for none), another
 * term by its position among those it can name ("0" for none), money as `{ minor, currency }`,
 * numbers and rates as numbers. `currency`: the one a type without one yet counts in (a rate paid
 * on any balance), so its money fields have one to offer.
 */
export function formatFields(type: TermType, fields: TermFields, roles: TermRole[], terms: TermRef[] = [], currency = ""): RawFields {
	const out: RawFields = {};
	const code = (f: TermField) => String(fields[f.currency!] || currency);
	for (const f of type.fields) {
		if (f.virtual) continue;
		const v = fields[f.id];
		if (f.type === "term") out[f.id] = String(termRefs(f, terms).findIndex((t) => t.id === v) + 1);
		else if (f.type === "currency") out[f.id] = typeof v === "string" && v ? v : currency;
		else if (f.type === "role") {
			const at = roles.findIndex((r) => r.id === v);
			out[f.id] = at >= 0 ? String(at + 1) : f.none && v === null ? "0" : "";
		} else if (f.type === "money") out[f.id] = typeof v === "number" ? { minor: v, currency: code(f) } : null;
		else if (f.type === "number") out[f.id] = typeof v === "number" ? v : null;
		else if (f.type === "decimal") out[f.id] = typeof v === "string" && v ? Number(v) : null;
		else if (f.type === "switch") out[f.id] = v === true;
		else if (f.type === "recurrence") out[f.id] = v ?? null;
		else out[f.id] = typeof v === "string" ? v : "";
	}
	return type.toForm ? type.toForm(out) : out;
}

/** The role ids a segment's fields name. */
export const rolesNamed = (type: TermType, fields: TermFields): number[] => type.fields.filter((f) => f.type === "role").flatMap((f) => (typeof fields[f.id] === "number" ? [fields[f.id] as number] : []));
/** How many roles a type needs at least: its required role fields, which must differ. */
export const rolesNeeded = (type: TermType) => type.fields.filter((f) => f.type === "role" && f.required).length;

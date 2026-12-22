// Term types: what the typed terms of an arrangement can be (LifeOR2's terms, redesign spec §5.4),
// declared here in code. Only declared types exist, because other plugins act on them (Money reads
// a commitment schedule to expect and settle payments); consumers ignore type ids they don't know.
// World draws every type from this registry alone: its fields (declared.ts makes them form fields),
// how raw form values become a segment's fields and back, the checks across fields, how a
// timeline reads and what it says next (a renewal's next date, a service's next due point). A new
// type is a new entry: its fields' form ids are new form fields, its id a new value of the dialogs'
// `termType` fact; the data schema doesn't change, as a term keeps its type's fields as they are.
// Candidates, not built: a coverage limit or deductible, a premium with what it covers, price
// indexation (how a schedule's amount moves with an index).
import { describeRecurrence, nextOccurrence, parseRecurrence, recurrenceProblem, type Recurrence } from "@toolbelt/sdk";
import { dateWords, knownCurrency, moneyWords, numberWords, readAmount, realDate } from "./format";
import { Invalid } from "./store";

/** A role a term can name, as the arrangement's kind has it now. */
export type TermRole = { id: number; name: string };
/** One of a `choice` field's values, and its label. */
export type Choice = { value: string; label: string };

/** A field of a term type: one form field (role fields one per role count, `declared.ts`). */
export type TermField = {
	/** The key the segment's fields keep it by, as `subjects.arrangements` answers it. Unique in its type. */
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
	 * of a quantity measured on the arrangement's things ("Odometer"), or "".
	 */
	type: "role" | "money" | "currency" | "switch" | "recurrence" | "date" | "text" | "number" | "decimal" | "choice" | "quantity";
	describe: string;
	/** `money`: the id of the currency field it counts in. A money field carries its currency: the form has no field for the currency. */
	currency?: string;
	/** `number` and `decimal`: the digits after the mark (0 when left out for `number`), the bounds, and a unit shown beside it ("%", "days"). */
	decimals?: number;
	min?: number;
	max?: number;
	unit?: string;
	/** Shown only while this switch or choice field of the type has this value. */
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

/** A field's form field id (before a role field's role count). */
export const formId = (f: TermField) => f.form ?? f.id;

/** A segment's fields, as a term keeps them: role fields hold role ids. */
export type TermFields = Record<string, unknown>;
/** A dialog's values, by field id, as its fields send them: a role by its position ("1" its kind's first role). */
export type RawFields = Record<string, unknown>;

/** What reading a term needs: its arrangement's roles and how many things are in each now. */
export type ReadContext = { roles: TermRole[]; count: (role: number) => number };
/** What saying what's next needs: today, the arrangement's renewal date, and what World recorded about its things. */
export type NextContext = ReadContext & {
	today: string;
	/** The arrangement's Renews date, or "". */
	renews: string;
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
	fields: TermField[];
	/** The values a new term of the type starts with, on an arrangement with these roles. */
	initial: (roles: TermRole[], currency: string, due: string) => RawFields;
	/** The checks across fields, on parsed fields; returns them tidied. Throws `Invalid`. */
	check: (fields: TermFields, roles: TermRole[]) => TermFields;
	/** How one segment reads: whole, or (given the one before) only what changed. */
	reads: (fields: TermFields, ctx: ReadContext, before?: TermFields) => string;
	/** One segment in a few words, for a list's one line: "€2,000 monthly". */
	brief: (fields: TermFields) => string;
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
const AMOUNT_WORDS = 'with its currency, in plain digits with "." as the decimal mark ("2000.50 EUR"; without a code, the currency it has)';

/** Most kinds name the one paid first and the one paying second (Landlord, Tenant; Lender, Borrower): the positions of a new term's roles. */
const at = (roles: TermRole[], i: number) => (roles[i] ? String(i + 1) : "");

// ── commitment schedule ──

/**
 * A commitment schedule (LifeOR2 §12.1): money its debtor role pays its creditor role, a fixed
 * amount or a variable one (with an optional estimate), once or on a repeat rule counted from its
 * first due date. Roles go by id, so whoever is in the role on an occurrence's date owes or is owed it.
 */
export const COMMITMENT_SCHEDULE: TermType = {
	id: "commitment-schedule",
	label: "Commitment schedule",
	icon: "calendar-clock",
	summary: "Who pays whom, how much and how often.",
	describe: "Money one role pays another: a fixed amount or a variable one, once or on a repeat, from its first due date. Rent, a premium, a salary, a loan payment.",
	fields: [
		{ id: "debtor", label: "Pays", type: "role", required: true, describe: "The role that pays (the debtor): whoever is in it on a due date owes that payment." },
		{ id: "creditor", label: "Receives", type: "role", required: true, describe: "The role that receives it (the creditor); another role than Pays." },
		{
			id: "variable",
			label: "Fixed or variable",
			type: "switch",
			segments: [
				{ value: "fixed", label: "Fixed" },
				{ value: "variable", label: "Variable" },
			],
			describe: "fixed: the same amount each time (Amount says how much); variable: it changes each time (a utility bill), and Estimate says about how much.",
		},
		{ id: "amount", label: "Amount", type: "money", currency: "currency", when: { field: "variable", is: false }, required: true, example: 2000, describe: `How much each time, ${AMOUNT_WORDS}.` },
		{ id: "estimate", label: "Estimate", type: "money", currency: "currency", when: { field: "variable", is: true }, placeholder: "Optional", describe: `About how much each time, if known, ${AMOUNT_WORDS}; empty when not.` },
		currencyField(),
		{ id: "recurrence", label: "Repeats", type: "recurrence", none: "Once", anchor: "due", describe: "How often it's due, counted from the first due date; Once when it's due a single time." },
		{ id: "due", label: "First due", type: "date", required: true, describe: "The first day it's due: a repeat counts from it." },
	],
	initial: (roles, code, due) => ({ debtor: at(roles, 1), creditor: at(roles, 0), variable: false, amount: null, estimate: null, currency: code, recurrence: { freq: "monthly", interval: 1 }, due }),
	check: (f, roles) => {
		const [debtor, creditor] = two(roles, f.debtor, f.creditor, ["pays", "receives"], ["Pays", "Receives"]);
		const variable = f.variable === true;
		const code = checkCurrency(f.currency);
		if (!variable && !positive(f.amount)) throw new Invalid("Give the amount, or mark it variable.");
		if (variable && f.estimate !== null && f.estimate !== undefined && !positive(f.estimate)) throw new Invalid("An estimate is more than zero.");
		if (!isDay(f.due)) throw new Invalid("Say when it's first due.");
		const recurrence = checkRule(f.recurrence, "Repeats");
		return { debtor, creditor, variable, amount: variable ? null : f.amount, estimate: variable ? (f.estimate ?? null) : null, currency: code, recurrence, due: f.due };
	},
	reads: (f, ctx, before) => {
		const amount = f.variable ? `a variable amount${typeof f.estimate === "number" ? ` (about ${money(f, "estimate")})` : ""}` : money(f);
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		const parties = `${says(ctx, f.debtor, "pays", "pay")} ${roleWords(ctx, f.creditor)}`;
		if (!before) return `${parties} ${amount} ${repeats} ${f.recurrence ? "from" : "on"} ${shortDate(String(f.due))}`;
		// A later segment reads as what changed ("€2,100"); its date follows it.
		const sameParties = before.debtor === f.debtor && before.creditor === f.creditor;
		const sameRule = JSON.stringify(before.recurrence ?? null) === JSON.stringify(f.recurrence ?? null);
		return [sameParties ? "" : parties, amount, sameRule ? "" : repeats].filter(Boolean).join(" ");
	},
	brief: (f) => {
		const repeats = recurrenceWords(f.recurrence as Recurrence | null);
		if (!f.variable) return `${money(f)} ${repeats}`;
		return typeof f.estimate === "number" ? `About ${money(f, "estimate")} ${repeats}` : `Variable, ${repeats}`;
	},
};

// ── interest rate ──

const RATE_TYPES: Choice[] = [
	{ value: "fixed", label: "Fixed" },
	{ value: "variable", label: "Variable" },
];
const QUOTED: Choice[] = [
	{ value: "apr", label: "APR" },
	{ value: "nominal", label: "Nominal" },
];
const COMPOUNDING: Choice[] = [
	{ value: "monthly", label: "Monthly" },
	{ value: "daily", label: "Daily" },
	{ value: "annual", label: "Annually" },
];
/** "6.25% fixed APR", "5.1% variable nominal (12-month SOFR + 2.25%)". */
const rateWords = (f: TermFields) => `${numberWords(Number(f.rate), (String(f.rate).split(".")[1] ?? "").length)}% ${f.rateType} ${f.quoted === "apr" ? "APR" : "nominal"}${f.rateType === "variable" && f.index ? ` (${f.index})` : ""}`;

/** An interest rate (LifeOR2 §3.3: a rate is exact decimal text): what one role pays another on a balance. */
export const INTEREST_RATE: TermType = {
	id: "interest-rate",
	label: "Interest rate",
	icon: "percent",
	summary: "Who pays whom interest, and at what rate.",
	describe: "The interest one role pays another on a balance: a yearly rate in percent (exact, as written), fixed or variable (with its index and margin), quoted as APR or nominal, and how it compounds. A mortgage's, a loan's or a savings account's rate.",
	fields: [
		{ id: "debtor", form: "rateDebtor", label: "Pays", type: "role", required: true, describe: "The role that pays the interest: the borrower on a loan, the bank on savings." },
		{ id: "creditor", form: "rateCreditor", label: "Receives", type: "role", required: true, describe: "The role that receives it; another role than Pays." },
		{ id: "rate", label: "Rate", type: "decimal", required: true, decimals: 4, min: -1000, max: 1000, unit: "%", describe: "The yearly rate in percent, exactly as written: 6.25 or 4.125 (at most four decimals), without the % sign." },
		{ id: "rateType", label: "Fixed or variable", type: "choice", options: RATE_TYPES, segmented: true, required: true, describe: "fixed: it stays until a change is recorded; variable: it follows an index." },
		{ id: "index", form: "rateIndex", label: "Index and margin", type: "text", when: { field: "rateType", is: "variable" }, placeholder: "12-month SOFR + 2.25%", describe: "What a variable rate follows, in the contract's words (12-month SOFR + 2.25%); optional." },
		{ id: "quoted", label: "Quoted as", type: "choice", options: QUOTED, segmented: true, required: true, describe: "apr: the annual percentage rate, fees included; nominal: the rate before compounding and fees." },
		{ id: "compounding", label: "Compounds", type: "choice", options: COMPOUNDING, segmented: true, required: true, describe: "How often interest is added to the balance: monthly, daily or annual." },
	],
	initial: (roles) => ({ debtor: at(roles, 1), creditor: at(roles, 0), rate: null, rateType: "fixed", index: "", quoted: "apr", compounding: "monthly" }),
	check: (f, roles) => {
		const [debtor, creditor] = two(roles, f.debtor, f.creditor, ["pays the interest", "receives it"], ["Pays", "Receives"]);
		if (typeof f.rate !== "string" || !f.rate) throw new Invalid("Give the rate, in percent.");
		if (parseDecimal(f.rate, "The rate") !== f.rate) throw new Invalid(`The rate is decimal text such as 6.25: "${f.rate}".`);
		if (Math.abs(Number(f.rate)) > 1000) throw new Invalid("A rate is at most 1000%.");
		const rateType = oneOf(f.rateType, RATE_TYPES, "fixed or variable");
		return { debtor, creditor, rate: f.rate, rateType, index: rateType === "variable" ? text(f.index, "Index and margin") : "", quoted: oneOf(f.quoted, QUOTED, "how it's quoted"), compounding: oneOf(f.compounding, COMPOUNDING, "how it compounds") };
	},
	reads: (f, ctx, before) => {
		const parties = `${says(ctx, f.debtor, "pays", "pay")} ${roleWords(ctx, f.creditor)}`;
		const compounds = `compounded ${f.compounding === "annual" ? "annually" : f.compounding}`;
		if (!before) return `${parties} ${rateWords(f)}, ${compounds}`;
		const sameParties = before.debtor === f.debtor && before.creditor === f.creditor;
		return [sameParties ? rateWords(f) : `${parties} ${rateWords(f)}`, before.compounding === f.compounding ? "" : compounds].filter(Boolean).join(", ");
	},
	brief: rateWords,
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
const repaymentWords = (v: unknown) => (v === "interest-only" ? "interest only" : v === "balloon" ? "with a balloon payment" : "amortizing");
/** "over 25 years (until Sep 1, 2043)", "until Sep 1, 2043". */
const loanTermWords = (f: TermFields) => (f.termBy === "months" ? `over ${monthsWords(Number(f.months))} (until ${shortDate(shiftDate(String(f.disbursed), Number(f.months), "months"))})` : `until ${shortDate(String(f.maturity))}`);

/** A loan: the principal a lender pays out to a borrower, for how long, and how it's repaid. Its payments are a commitment schedule, its rate an interest rate. */
export const LOAN: TermType = {
	id: "loan",
	label: "Loan",
	icon: "hand-coins",
	summary: "What a lender paid out, for how long and how it's repaid.",
	describe: "Money a lender pays out to a borrower: the principal and its currency, the day it was paid out, its term in months or until a maturity date, and how it's repaid (amortizing, interest only, or with a balloon payment). Its payments are a commitment schedule and its rate an interest rate, each a term of its own.",
	fields: [
		{ id: "lender", form: "loanLender", label: "Lender", type: "role", required: true, describe: "The role that lends the money." },
		{ id: "borrower", form: "loanBorrower", label: "Borrower", type: "role", required: true, describe: "The role that borrows it; another role than Lender." },
		{ id: "principal", label: "Principal", type: "money", currency: "currency", required: true, example: 300000, describe: `How much was lent, ${AMOUNT_WORDS}.` },
		currencyField("loanCurrency"),
		{ id: "disbursed", label: "Paid out", type: "date", required: true, describe: "The day the money was paid out (disbursed)." },
		{ id: "termBy", form: "loanTermBy", label: "Term", type: "choice", options: TERM_BY, segmented: true, required: true, describe: "months: its term is a number of months from the day it was paid out (Months); maturity: it runs until a date (Matures)." },
		{ id: "months", form: "loanMonths", label: "Months", type: "number", when: { field: "termBy", is: "months" }, required: true, min: 1, max: 1200, unit: "months", placeholder: "300", describe: "Its term in months from the day it was paid out (300 for 25 years)." },
		{ id: "maturity", label: "Matures", type: "date", when: { field: "termBy", is: "maturity" }, required: true, describe: "The day it's due in full (its maturity date)." },
		{ id: "repayment", label: "Repayment", type: "choice", options: REPAYMENTS, segmented: true, required: true, describe: "amortizing: each payment repays principal and interest; interest-only: the payments are interest, the principal is due at the end; balloon: smaller payments, then a large last one." },
	],
	initial: (roles, code, due) => ({ lender: at(roles, 0), borrower: at(roles, 1), principal: null, currency: code, disbursed: due, termBy: "months", months: null, maturity: "", repayment: "amortizing" }),
	check: (f, roles) => {
		const [lender, borrower] = two(roles, f.lender, f.borrower, ["lends", "borrows"], ["Lender", "Borrower"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.principal)) throw new Invalid("Give the principal: how much was lent.");
		if (!isDay(f.disbursed)) throw new Invalid("Say when it was paid out.");
		const termBy = oneOf(f.termBy, TERM_BY, "its term: in months or until a date");
		if (termBy === "months" && !(positive(f.months) && f.months <= 1200)) throw new Invalid("Give its term in months, from 1 to 1200.");
		if (termBy === "maturity" && !isDay(f.maturity)) throw new Invalid("Say when it matures.");
		if (termBy === "maturity" && String(f.maturity) <= f.disbursed) throw new Invalid("It matures after the day it was paid out.");
		return { lender, borrower, principal: f.principal, currency: code, disbursed: f.disbursed, termBy, months: termBy === "months" ? f.months : null, maturity: termBy === "maturity" ? f.maturity : "", repayment: oneOf(f.repayment, REPAYMENTS, "how it's repaid") };
	},
	reads: (f, ctx, before) => {
		const parties = `${says(ctx, f.lender, "lends", "lend")} ${roleWords(ctx, f.borrower)}`;
		const whole = `${money(f, "principal")} on ${shortDate(String(f.disbursed))} ${loanTermWords(f)}, ${repaymentWords(f.repayment)}`;
		if (before && before.lender === f.lender && before.borrower === f.borrower) return whole;
		return `${parties} ${whole}`;
	},
	brief: (f) => `${money(f, "principal")} ${f.termBy === "months" ? `over ${monthsWords(Number(f.months))}` : `until ${shortDate(String(f.maturity))}`}, ${repaymentWords(f.repayment)}`,
};

// ── deposit ──

/** A deposit: money one role holds from another (a lease's security deposit), refundable or not. */
export const DEPOSIT: TermType = {
	id: "deposit",
	label: "Deposit",
	icon: "lock-keyhole",
	summary: "Money one side holds from the other as security.",
	describe: "Money one role holds from another as security, such as a lease's security deposit: its amount and currency, who holds it and who paid it, whether it's refundable, and when it's due.",
	fields: [
		{ id: "holder", form: "depositHolder", label: "Held by", type: "role", required: true, describe: "The role that holds the deposit (a landlord)." },
		{ id: "payer", form: "depositPayer", label: "Paid by", type: "role", required: true, describe: "The role that paid it (a tenant); another role than Held by." },
		{ id: "amount", form: "depositAmount", label: "Amount", type: "money", currency: "currency", required: true, example: 4000, describe: `How much, ${AMOUNT_WORDS}.` },
		currencyField("depositCurrency"),
		{ id: "refundable", label: "Refundable", type: "switch", describe: "On when it's paid back at the end (less any agreed deductions)." },
		{ id: "due", form: "depositDue", label: "Due", type: "date", describe: "The day it's due, if it has one." },
	],
	initial: (roles, code, due) => ({ holder: at(roles, 0), payer: at(roles, 1), amount: null, currency: code, refundable: true, due }),
	check: (f, roles) => {
		const [holder, payer] = two(roles, f.holder, f.payer, ["holds it", "paid it"], ["Held by", "Paid by"]);
		const code = checkCurrency(f.currency);
		if (!positive(f.amount)) throw new Invalid("Give the deposit's amount.");
		if (f.due !== "" && f.due !== undefined && f.due !== null && !isDay(f.due)) throw new Invalid("Due isn't a date.");
		return { holder, payer, amount: f.amount, currency: code, refundable: f.refundable === true, due: isDay(f.due) ? f.due : "" };
	},
	reads: (f, ctx, before) => {
		const deposit = `a ${f.refundable ? "refundable" : "non-refundable"} ${money(f)} deposit`;
		const due = f.due ? `, due ${shortDate(String(f.due))}` : "";
		if (before && before.holder === f.holder && before.payer === f.payer) return `${deposit}${due}`;
		return `${says(ctx, f.holder, "holds", "hold")} ${deposit} from ${roleWords(ctx, f.payer)}${due}`;
	},
	brief: (f) => `${money(f)}, ${f.refundable ? "refundable" : "non-refundable"}`,
};

// ── billing rate ──

const PER: Choice[] = [
	{ value: "hour", label: "Hour" },
	{ value: "day", label: "Day" },
	{ value: "week", label: "Week" },
	{ value: "month", label: "Month" },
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
	describe: "What one role bills another for work, as in a master service agreement or a statement of work: an amount per hour, day, week or month, or a fixed fee, in a currency; how often it invoices (a repeat, or on completion); and how many days after an invoice payment is due (net 30).",
	fields: [
		{ id: "creditor", form: "billingCreditor", label: "Bills", type: "role", required: true, describe: "The role that does the work and bills for it." },
		{ id: "debtor", form: "billingDebtor", label: "Billed", type: "role", required: true, describe: "The role that's billed and pays; another role than Bills." },
		{ id: "amount", form: "billingAmount", label: "Rate", type: "money", currency: "currency", required: true, example: 120, describe: `How much per unit, or the whole fixed fee, ${AMOUNT_WORDS}.` },
		currencyField("billingCurrency"),
		{ id: "per", label: "Per", type: "choice", options: PER, required: true, describe: "What the rate is for: hour, day, week, month, or fixed (one fee for the whole work)." },
		{ id: "cadence", label: "Invoiced", type: "recurrence", none: "On completion", describe: "How often it invoices (monthly, every 2 weeks); On completion (none) when it invoices once the work is done." },
		{ id: "net", label: "Payment due", type: "number", min: 0, max: 365, unit: "days", placeholder: "30", describe: "How many days after an invoice payment is due (30 for net 30; 0 on receipt); empty when not agreed." },
	],
	initial: (roles, code) => ({ creditor: at(roles, 0), debtor: at(roles, 1), amount: null, currency: code, per: "hour", cadence: { freq: "monthly", interval: 1 }, net: 30 }),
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

// ── notice period ──

const PURPOSES: Choice[] = [
	{ value: "termination", label: "Ending it" },
	{ value: "non-renewal", label: "Not renewing it" },
	{ value: "rent-change", label: "A rent change" },
];
const purposeWords = (v: unknown) => (v === "non-renewal" ? "not to renew" : v === "rent-change" ? "before a rent change" : "to end it");

/** A notice period: how long before something (ending it, not renewing it, a rent change) a role, or either party, must say so. */
export const NOTICE_PERIOD: TermType = {
	id: "notice-period",
	label: "Notice period",
	icon: "hourglass",
	summary: "How much notice must be given, by whom and for what.",
	describe: "How much notice must be given, by whom and for what: a length in days, weeks or months; a role that must give it, or either party; and what for (ending it, not renewing it, a rent change). A lease's, a job's or a service agreement's notice.",
	fields: [
		{ id: "length", form: "noticeLength", label: "Notice", type: "number", required: true, min: 1, max: 1000, placeholder: "60", describe: "How long, as a whole number of In's units (60)." },
		{ id: "unit", form: "noticeUnit", label: "In", type: "choice", options: UNITS, segmented: true, required: true, describe: "days, weeks or months." },
		{ id: "by", form: "noticeBy", label: "Given by", type: "role", none: "Either party", describe: 'The role that must give it, or "0" for either party.' },
		{ id: "purpose", form: "noticePurpose", label: "For", type: "choice", options: PURPOSES, required: true, describe: "termination: to end it; non-renewal: not to renew it; rent-change: before the rent changes." },
	],
	initial: () => ({ length: null, unit: "days", by: "0", purpose: "termination" }),
	check: (f, roles) => {
		if (!(positive(f.length) && f.length <= 1000)) throw new Invalid("Give the notice's length, from 1 to 1000.");
		return { length: f.length, unit: oneOf(f.unit, UNITS, "days, weeks or months"), by: role(roles, f.by, "must give notice", true), purpose: oneOf(f.purpose, PURPOSES, "what it's for") };
	},
	reads: (f, ctx) => `${lengthWords(Number(f.length), String(f.unit))}, by ${f.by === null ? "either party" : roleWords(ctx, f.by)}, ${purposeWords(f.purpose)}`,
	brief: (f) => `${lengthWords(Number(f.length), String(f.unit))}, ${f.by === null ? "either party" : "one party"}`,
};

// ── renewal ──

/**
 * A renewal rule. The arrangement's own Renews date is its anchor, never copied here: the next
 * renewal is Renews, or, when it renews automatically and Renews has passed, Renews plus as many
 * whole renewal periods as bring it to today or later; the last day to cancel is that date less
 * the notice (`shiftDate`): notice given on it still counts.
 */
export const RENEWAL: TermType = {
	id: "renewal",
	label: "Renewal",
	icon: "refresh-cw",
	summary: "Whether it renews by itself, for how long and the notice to cancel.",
	describe: "Whether it renews automatically, for how many months each time, and the notice needed to cancel before a renewal. The arrangement's Renews date is when it next renews: World shows the next renewal and the last day to cancel from it.",
	fields: [
		{ id: "auto", form: "autoRenews", label: "Renews automatically", type: "switch", describe: "On when it renews by itself unless cancelled in time." },
		{ id: "months", form: "renewalMonths", label: "Renews for", type: "number", min: 1, max: 600, unit: "months", placeholder: "12", describe: "How many months each renewal lasts (12); needed when it renews automatically." },
		{ id: "notice", form: "cancelNotice", label: "Notice to cancel", type: "number", when: { field: "auto", is: true }, min: 0, max: 1000, placeholder: "60", describe: "How long before a renewal it must be cancelled, in Notice in's units; empty when not stated." },
		{ id: "noticeUnit", form: "cancelNoticeUnit", label: "Notice in", type: "choice", options: UNITS, segmented: true, when: { field: "auto", is: true }, required: true, describe: "days, weeks or months." },
	],
	initial: () => ({ auto: true, months: 12, notice: null, noticeUnit: "days" }),
	check: (f) => {
		const auto = f.auto === true;
		if (f.months !== null && f.months !== undefined && !(positive(f.months) && f.months <= 600)) throw new Invalid("A renewal lasts from 1 to 600 months.");
		if (auto && !positive(f.months)) throw new Invalid("Say how many months each renewal lasts.");
		if (auto && f.notice !== null && f.notice !== undefined && !(count(f.notice) && f.notice <= 1000)) throw new Invalid("Notice to cancel is from 0 to 1000.");
		return { auto, months: f.months ?? null, notice: auto ? (f.notice ?? null) : null, noticeUnit: auto ? oneOf(f.noticeUnit, UNITS, "days, weeks or months") : "" };
	},
	reads: (f) => {
		const period = typeof f.months === "number" ? ` for ${lengthWords(f.months, "months")}` : "";
		if (!f.auto) return `Renews by agreement${period}`;
		return `Renews automatically${period}${typeof f.notice === "number" ? `; cancel with ${noticeWords(f.notice, String(f.noticeUnit))}` : ""}`;
	},
	brief: (f) => (f.auto ? `Automatic${typeof f.months === "number" ? `, ${lengthWords(f.months, "months")}` : ""}` : "By agreement"),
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
 * due, and from the subject's reading on or before that day.
 */
export const SERVICE_INTERVAL: TermType = {
	id: "service-interval",
	label: "Service interval",
	icon: "wrench",
	summary: "Something due again and again that isn't money.",
	describe: "Something due again and again that isn't money: what's due (Car service, Boiler inspection, Vet check-up), on a repeat, every so much of a quantity World measures on the arrangement's subject (every 10,000 on the Odometer), or whichever comes first, and the role responsible. World shows when it's next due from the newest event about it whose title contains what's due.",
	fields: [
		{ id: "what", form: "serviceWhat", label: "What's due", type: "text", required: true, placeholder: "Car service", describe: "What's due, as the person logs it when it happens (Car service): the newest event about the subject whose title contains it counts as the last one." },
		{ id: "recurrence", form: "serviceRepeats", label: "Repeats", type: "recurrence", none: "No set time", describe: "How often it's due (every 12 months), counted from the last time it happened; none when only a reading counts." },
		{ id: "quantity", form: "serviceQuantity", label: "Or by reading", type: "quantity", placeholder: "Odometer", describe: 'A quantity measured on the arrangement\'s subject (Vocabulary "quantities": Odometer), when it\'s due every so much of it; empty when only the repeat counts.' },
		{ id: "every", form: "serviceEvery", label: "Every", type: "number", min: 1, placeholder: "10,000", describe: "How much of that quantity between services (10,000)." },
		{ id: "unit", form: "serviceUnit", label: "Unit", type: "text", placeholder: "km", describe: "Its unit (km, mi, hours); the quantity's last unit when empty." },
		{ id: "responsible", form: "serviceResponsible", label: "Responsible", type: "role", required: true, describe: "The role responsible for seeing it done." },
	],
	initial: (roles) => ({ what: "", recurrence: { freq: "monthly", interval: 12 }, quantity: "", every: null, unit: "", responsible: at(roles, 0) }),
	check: (f, roles) => {
		const what = text(f.what, "What's due");
		if (!what) throw new Invalid("Say what's due (Car service).");
		const recurrence = checkRule(f.recurrence, "Repeats");
		const quantity = text(f.quantity, "The reading", 100);
		if (quantity && !positive(f.every)) throw new Invalid(`Say every how much of ${quantity} it's due.`);
		if (!quantity && f.every !== null && f.every !== undefined) throw new Invalid("Say which reading Every counts (Odometer).");
		if (!recurrence && !quantity) throw new Invalid("Say how often it's due: a repeat, a reading, or both.");
		return { what, recurrence, quantity, every: quantity ? f.every : null, unit: quantity ? text(f.unit, "Unit", 20) : "", responsible: role(roles, f.responsible, "is responsible") };
	},
	reads: (f, ctx) => `${f.what} ${intervalWords(f)}, by ${roleWords(ctx, f.responsible)}`,
	brief: (f) => intervalWords(f).replace(/^./, (c) => c.toUpperCase()),
	next: (f, ctx) => {
		const last = ctx.lastEvent(String(f.what));
		if (!last) return "";
		const date = f.recurrence ? nextOccurrence(f.recurrence as Recurrence, last, last) : undefined;
		const base = f.quantity ? ctx.reading(String(f.quantity), last) : undefined;
		const now = f.quantity ? ctx.reading(String(f.quantity)) : undefined;
		const unit = String(f.unit || base?.unit || now?.unit || "");
		const target = base && typeof f.every === "number" ? base.value + f.every : undefined;
		const points = [date && shortDate(date), target !== undefined && `at ${plainNumber(target)}${unit ? ` ${unit}` : ""}`].filter(Boolean);
		if (!points.length) return "";
		const due = (date !== undefined && date <= ctx.today) || (target !== undefined && now !== undefined && now.value >= target);
		const reading = now && target !== undefined ? `; now ${plainNumber(now.value)}${now.unit ? ` ${now.unit}` : ""}` : "";
		return `${due ? "Due now" : "Next due"}: ${points.join(" or ")}${points.length > 1 ? ", whichever comes first" : ""} (last ${shortDate(last)}${reading}).`;
	},
};

/** The term types, in the order Add term offers them. */
export const TERM_TYPES: TermType[] = [COMMITMENT_SCHEDULE, INTEREST_RATE, LOAN, DEPOSIT, BILLING_RATE, NOTICE_PERIOD, RENEWAL, SERVICE_INTERVAL];
export const termType = (id: string) => TERM_TYPES.find((t) => t.id === id);

// Form ids are unique across every type; a type's field ids are unique in it, and a `when` or
// `currency` names a field of its own type.
{
	const forms = new Set<string>();
	for (const t of TERM_TYPES) {
		const ids = new Set<string>();
		for (const f of t.fields) {
			if (ids.has(f.id)) throw new Error(`term field ${t.id}.${f.id} is declared twice`);
			if (forms.has(formId(f))) throw new Error(`term form field ${formId(f)} is declared twice`);
			ids.add(f.id);
			forms.add(formId(f));
		}
		for (const f of t.fields) {
			if (f.when && !t.fields.some((x) => x.id === f.when!.field && (x.type === "switch" || x.type === "choice"))) throw new Error(`term field ${t.id}.${f.id} depends on a field its type lacks`);
			if (f.currency && !t.fields.some((x) => x.id === f.currency && x.type === "currency")) throw new Error(`term field ${t.id}.${f.id} counts in a currency field its type lacks`);
			if (f.segmented && !(f.type === "choice" && f.options && f.options.length >= 2 && f.options.length <= 4)) throw new Error(`term field ${t.id}.${f.id} is segmented without two to four choices`);
			if (f.segments && f.type !== "switch") throw new Error(`term field ${t.id}.${f.id} has segments but isn't a switch`);
		}
	}
}

/** The choice fields other fields depend on (`when`): each is a fact of the term dialogs, which always carry a value for it. */
export const TERM_FACT_CHOICES: TermField[] = [...new Map(TERM_TYPES.flatMap((t) => t.fields.filter((f) => f.when).map((f) => t.fields.find((x) => x.id === f.when!.field)!)).filter((f) => f.type === "choice").map((f) => [formId(f), f])).values()];

/** A role field's form field id for an arrangement with `count` roles: its options are those roles. */
export const roleFieldId = (field: string, count: number) => `${field}${count}`;

/** A switch's value as a form sends it: true, or its `segments`' second ("variable"). */
export const switchOn = (f: TermField, v: unknown) => v === true || (!!f.segments && v === f.segments[1].value);
/** A switch as its form field shows it: a boolean, or one of its `segments`' values. */
export const switchValue = (f: TermField, on: boolean): boolean | string => (f.segments ? f.segments[on ? 1 : 0].value : on);

/** Whether a field shows, given its type's values (raw or parsed: switches are booleans, choices text either way). */
export function shown(type: TermType, f: TermField, values: Record<string, unknown>): boolean {
	if (!f.when) return true;
	const dep = type.fields.find((x) => x.id === f.when!.field)!;
	return dep.type === "switch" ? (values[dep.id] === true) === f.when.is : values[dep.id] === f.when.is;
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

/** Parses a type's raw form values into a segment's fields, field by field, then its checks across them. A hidden field holds nothing. */
export function parseFields(type: TermType, raw: RawFields, roles: TermRole[]): TermFields {
	const out: TermFields = {};
	for (const f of type.fields) {
		const v = raw[f.id];
		if (!shown(type, f, raw)) {
			out[f.id] = f.type === "switch" ? false : f.type === "date" || f.type === "text" || f.type === "choice" || f.type === "quantity" ? "" : null;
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
	return type.check(out, roles);
}

/** A segment's fields as its form fields show them: a role by its position ("0" for none), money as `{ minor, currency }`, numbers and rates as numbers. */
export function formatFields(type: TermType, fields: TermFields, roles: TermRole[]): RawFields {
	const out: RawFields = {};
	for (const f of type.fields) {
		const v = fields[f.id];
		if (f.type === "role") {
			const at = roles.findIndex((r) => r.id === v);
			out[f.id] = at >= 0 ? String(at + 1) : f.none && v === null ? "0" : "";
		} else if (f.type === "money") out[f.id] = typeof v === "number" ? { minor: v, currency: String(fields[f.currency!] ?? "") } : null;
		else if (f.type === "number") out[f.id] = typeof v === "number" ? v : null;
		else if (f.type === "decimal") out[f.id] = typeof v === "string" && v ? Number(v) : null;
		else if (f.type === "switch") out[f.id] = v === true;
		else if (f.type === "recurrence") out[f.id] = v ?? null;
		else out[f.id] = typeof v === "string" ? v : "";
	}
	return out;
}

/** The role ids a segment's fields name. */
export const rolesNamed = (type: TermType, fields: TermFields): number[] => type.fields.filter((f) => f.type === "role").flatMap((f) => (typeof fields[f.id] === "number" ? [fields[f.id] as number] : []));
/** How many roles a type needs at least: its required role fields, which must differ. */
export const rolesNeeded = (type: TermType) => type.fields.filter((f) => f.type === "role" && f.required).length;

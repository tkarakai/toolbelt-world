// What a kind of arrangement is understood as: a fixed list of meanings (a loan, a lease), each
// with the parts its roles play (the lender, the borrower). A registry in code, like the types of
// term: the person names their kinds and roles as they like, and says which meaning a kind has and
// which part each role plays; other plugins read the keys, never the names.
//
// The keys are a public contract (`subjects`, "Arrangements in detail"). A meaning or an optional
// part can be added (a new minor `api`); a key is never renamed, removed or given another sense,
// and a meaning never gains a needed part: each would break callers or the person's kinds.
import { Invalid } from "./store";

type Place = "participant" | "subject";

/** A part a role plays in a meaning: the lender of a loan. */
export type MeaningPart = {
	/** Its key, unique in its meaning. */
	id: string;
	/** As a choice for a role reads, after "In a loan, this is": "The lender". */
	label: string;
	/** Whether the role playing it is a party or the subject: the part decides it. */
	place: Place;
	/** A kind with the meaning has to have a role playing it. */
	needed: boolean;
	/** The role playing it holds shares that are ownership of the subject (`shares` and `owns`). */
	owns?: true;
	/** Role names it is offered for when a meaning is chosen, in lower case. */
	names: string[];
};

/** What a kind of arrangement is understood as. */
export type Meaning = {
	id: string;
	/** As the choice and the column read: "Loan". */
	label: string;
	/** In a sentence, with its article: "a loan", "ownership". */
	noun: string;
	/** What it is, in one line. */
	summary: string;
	parts: MeaningPart[];
	/** The terms an arrangement of it usually has, most telling first: what Add term starts with and what it is missing. None for a meaning that is only who is what to whom. */
	terms: UsualTerm[];
};

/** A term an arrangement with a meaning usually has: a type of term (`terms.ts`) and what it is there ("the rent" of a lease is its commitment schedule). */
export type UsualTerm = {
	/** The type of term's id. An arrangement has it when it has any term of the type. */
	type: string;
	/** In a sentence: "the rent", "its policy number". */
	words: string;
};
const usual = (type: string, words: string): UsualTerm => ({ type, words });

const part = (id: string, label: string, place: Place, needed: boolean, names: string[], owns?: true): MeaningPart => ({ id, label, place, needed, names: [id, ...names], ...(owns && { owns }) });

export const MEANINGS: Meaning[] = [
	{
		id: "ownership",
		label: "Ownership",
		noun: "ownership",
		summary: "Someone owns something, alone or in shares.",
		parts: [part("owner", "The owner", "participant", true, ["owners"], true), part("owned", "What is owned", "subject", true, ["property", "asset"])],
		terms: [],
	},
	{
		id: "loan",
		label: "Loan",
		noun: "a loan",
		summary: "Someone lends money that is paid back over time.",
		parts: [
			part("lender", "The lender", "participant", true, ["bank", "creditor"]),
			part("borrower", "The borrower", "participant", true, ["borrowers", "debtor"]),
			part("servicer", "Who collects the payments", "participant", false, []),
			part("security", "What secures it", "subject", false, ["secured by", "collateral", "home", "house", "property", "vehicle", "car"]),
		],
		terms: [usual("loan", "the loan itself"), usual("interest-rate", "its interest rate"), usual("commitment-schedule", "its payments"), usual("identifier", "its loan number")],
	},
	{
		id: "account",
		label: "Account",
		noun: "an account",
		summary: "An institution holds money or investments for someone: a checking, savings, brokerage or pension account.",
		parts: [part("institution", "The institution", "participant", true, ["bank", "broker", "brokerage", "provider"]), part("holder", "The holder", "participant", true, ["account holder", "owner", "customer"])],
		terms: [usual("identifier", "its account number"), usual("interest-rate", "the interest it earns"), usual("commitment-schedule", "its fees")],
	},
	{
		id: "credit-line",
		label: "Credit card or line",
		noun: "a credit card or line",
		summary: "Credit to draw on and pay back, again and again: a credit card, an overdraft, a home equity line.",
		parts: [part("grantor", "Who grants the credit", "participant", true, ["issuer", "bank", "lender"]), part("holder", "The holder", "participant", true, ["cardholder", "card holder", "borrower", "customer"])],
		terms: [usual("credit-line", "its limit"), usual("interest-rate", "its interest rate"), usual("commitment-schedule", "its payments"), usual("identifier", "its account number")],
	},
	{
		id: "partnership",
		label: "Partnership",
		noun: "a partnership",
		summary: "People are partners in life: a couple.",
		parts: [part("partner", "A partner", "participant", true, ["partners", "spouse", "spouses"])],
		terms: [],
	},
	{
		id: "parenthood",
		label: "Parenthood",
		noun: "parenthood",
		summary: "Someone is a parent of someone.",
		parts: [part("parent", "The parent", "participant", true, ["parents"]), part("child", "The child", "participant", true, ["children", "kid", "kids"])],
		terms: [],
	},
	{
		id: "insurance",
		label: "Insurance",
		noun: "insurance",
		summary: "An insurer covers someone or something against a loss.",
		parts: [
			part("insurer", "The insurer", "participant", true, ["insurance company", "provider"]),
			part("insured", "Who or what is insured", "subject", true, ["covered"]),
			part("policyholder", "The policyholder", "participant", false, ["policy holder", "holder"]),
		],
		terms: [usual("commitment-schedule", "the premium"), usual("coverage", "what it covers"), usual("renewal", "how it renews"), usual("notice-period", "its notice period"), usual("identifier", "its policy number")],
	},
	{
		id: "lease",
		label: "Lease",
		noun: "a lease",
		summary: "Someone rents something from its owner for a time: a home, a car.",
		parts: [
			part("lessor", "The landlord or lessor", "participant", true, ["landlord", "owner"]),
			part("lessee", "The tenant or lessee", "participant", true, ["tenant", "tenants", "renter"]),
			part("leased", "What is leased", "subject", true, ["premises", "home", "apartment", "property", "vehicle", "car"]),
		],
		terms: [usual("commitment-schedule", "the rent"), usual("deposit", "its deposit"), usual("notice-period", "its notice period"), usual("renewal", "how it renews")],
	},
	{
		id: "employment",
		label: "Employment",
		noun: "employment",
		summary: "Someone works for an employer for pay.",
		parts: [part("employer", "The employer", "participant", true, ["company"]), part("employee", "The employee", "participant", true, ["worker", "staff"])],
		terms: [usual("pay", "the pay"), usual("commitment-schedule", "the paychecks"), usual("notice-period", "its notice period")],
	},
];

const BY_ID = new Map(MEANINGS.map((m) => [m.id, m]));

/** The usual terms of a meaning that an arrangement with terms of these types doesn't have yet, in the meaning's order. */
export const termsMissing = (means: string | undefined, types: Iterable<string>): UsualTerm[] => {
	const has = new Set(types);
	return (meaning(means)?.terms ?? []).filter((t) => !has.has(t.type));
};

/** A meaning by its key. */
export const meaning = (id: string | undefined): Meaning | undefined => (id ? BY_ID.get(id) : undefined);

/** A meaning's part by its key. */
export const meaningPart = (means: string | undefined, id: string | undefined): MeaningPart | undefined => (id ? meaning(means)?.parts.find((p) => p.id === id) : undefined);

/** A part in a sentence: "the lender", "what secures it". */
export const partWords = (p: MeaningPart) => p.label.charAt(0).toLowerCase() + p.label.slice(1);

/** A meaning's noun starting a sentence: "A loan", "Ownership". */
export const nounStart = (m: Meaning) => m.noun.charAt(0).toUpperCase() + m.noun.slice(1);

/** A place in words: "a party", "the subject". */
const placeWords = (p: Place) => (p === "subject" ? "the subject" : "a party");

type Meant = { name: string; participation: Place; shares?: boolean; owns?: boolean; part?: string };

/**
 * Checks a kind's roles against its meaning and returns them as kept: without a meaning no role
 * plays a part; with one, each part named is the meaning's and played once, the role's place is
 * the part's, the owner holds shares that own, and every needed part is played.
 */
export function checkMeaning<R extends Meant>(means: string | undefined, roles: R[]): R[] {
	const strip = ({ part: _part, ...r }: R) => r as R;
	if (!means) return roles.map(strip);
	const m = meaning(means);
	if (!m) throw new Invalid(`"${means}" isn't something a kind of arrangement can be understood as.`);
	const out = roles.map((r) => (r.part ? r : strip(r)));
	for (const r of out) {
		if (!r.part) continue;
		const p = m.parts.find((x) => x.id === r.part);
		if (!p) throw new Invalid(`"${r.part}" isn't a part of ${m.noun}.`);
		const twice = out.find((x) => x !== r && x.part === r.part);
		if (twice) throw new Invalid(`${r.name} and ${twice.name} are both ${partWords(p)}: one role plays each part of ${m.noun}.`);
		if (r.participation !== p.place) throw new Invalid(`${r.name} is ${partWords(p)}, so it is ${placeWords(p.place)}.`);
		if (p.owns && !(r.shares && r.owns)) throw new Invalid(`${r.name} is ${partWords(p)}, so it holds shares and owns the subject: turn both on.`);
	}
	const missing = m.parts.find((p) => p.needed && !out.some((r) => r.part === p.id));
	if (missing) throw new Invalid(`${nounStart(m)} needs ${partWords(missing)}: say which role that is.`);
	return out;
}

/**
 * The part each role is offered when a meaning is chosen, by position (undefined: none): a role
 * whose name is one a part goes by, then, for a needed part still unplayed, the only role left of
 * its place. The person checks and saves them; nothing is tagged without that.
 */
export function suggestParts(means: string, roles: { name: string; participation: Place }[]): (string | undefined)[] {
	const m = meaning(means);
	if (!m) return roles.map(() => undefined);
	const out: (string | undefined)[] = roles.map(() => undefined);
	const taken = () => new Set(out.filter((x) => x !== undefined));
	roles.forEach((r, i) => {
		const name = r.name.replace(/\s+/g, " ").trim().toLowerCase();
		const p = m.parts.find((x) => !taken().has(x.id) && x.names.includes(name));
		if (p) out[i] = p.id;
	});
	for (const p of m.parts.filter((x) => x.needed && !taken().has(x.id))) {
		const needed = m.parts.filter((x) => x.needed && x.place === p.place && !taken().has(x.id));
		const free = roles.map((r, i) => ({ r, i })).filter(({ r, i }) => out[i] === undefined && r.participation === p.place);
		if (needed.length === 1 && free.length === 1) out[free[0].i] = p.id;
	}
	return out;
}

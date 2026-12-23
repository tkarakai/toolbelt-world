// What a kind of arrangement is understood as: the registry, and the model's rules for a kind's
// meaning and the parts its roles play.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkMeaning, meaning, MEANINGS, suggestParts, termsMissing } from "../src/meanings";
import { TERM_TYPES, termType } from "../src/terms";
import { ARRANGEMENT_KIND, World, type ArrangementKindState, type RoleInput } from "../src/model";
import { Store } from "../src/store";
import { SCHEDULE } from "../src/occurrences";

const kindId = (w: World, name: string) => w.kindNamed(name)!.id;
const akind = (w: World, name: string) => w.arrangementKindNamed(name)!;

let dir: string;
let w: World;
let clock = Date.parse("2026-12-19T12:00:00");
beforeEach(() => {
	clock = Date.parse("2026-12-19T12:00:00");
	dir = mkdtempSync(join(tmpdir(), "world-meanings-"));
	w = new World(new Store(join(dir, "world.sqlite")), () => clock++);
});
afterEach(() => {
	w.store.close();
	rmSync(dir, { recursive: true, force: true });
});

const party = (name: string, more: Partial<RoleInput> = {}): RoleInput => ({ name, participation: "participant", kinds: [], ...more });
const subject = (name: string, more: Partial<RoleInput> = {}): RoleInput => ({ name, participation: "subject", kinds: [], ...more });
/** The person's own kind for a home loan, named and ordered their way: not yet understood as anything. */
const mortgage = () => w.addArrangementKind({ name: "Mortgage", verb: "lends to", roles: [party("Bank"), party("Borrower"), party("Servicer"), subject("Home"), party("Co-signer")] });

test("the registry's keys are a contract: these meanings, with these parts, needed or not, each a party or the subject", () => {
	expect(MEANINGS.map((m) => [m.id, m.parts.map((p) => `${p.id}${p.needed ? "" : "?"}${p.place === "subject" ? " (subject)" : ""}`)])).toEqual([
		["ownership", ["owner", "owned (subject)"]],
		["loan", ["lender", "borrower", "servicer?", "security? (subject)"]],
		["account", ["institution", "holder"]],
		["credit-line", ["grantor", "holder"]],
		["partnership", ["partner"]],
		["parenthood", ["parent", "child"]],
		["insurance", ["insurer", "insured (subject)", "policyholder?"]],
		["lease", ["lessor", "lessee", "leased (subject)"]],
		["employment", ["employer", "employee"]],
	]);
	// Only ownership's owner owns.
	expect(MEANINGS.flatMap((m) => m.parts.filter((p) => p.owns).map((p) => `${m.id}.${p.id}`))).toEqual(["ownership.owner"]);
	// A part's key is unique in its meaning, and every label and summary is said.
	for (const m of MEANINGS) {
		expect(new Set(m.parts.map((p) => p.id)).size).toBe(m.parts.length);
		expect(m.label && m.noun && m.summary.endsWith(".")).toBeTruthy();
	}
	expect(meaning("loan")!.noun).toBe("a loan");
	expect(meaning("nope")).toBeUndefined();
});

test("a new World's kinds say what they are understood as, each role its part; five are only the person's", () => {
	expect(w.arrangementKinds().map((k) => [k.name, k.means ?? null, k.roles.map((r) => r.part ?? null)])).toEqual([
		["Ownership", "ownership", ["owner", "owned"]],
		["Insurance", "insurance", ["insurer", "insured", "policyholder"]],
		["Care", null, [null, null]],
		["Service", null, [null, null]],
		["Employment", "employment", ["employer", "employee"]],
		["Lease", "lease", ["lessor", "lessee", "leased"]],
		["Membership", null, [null, null]],
		["Subscription", null, [null, null]],
		["Warranty", null, [null, null]],
		["Loan", "loan", ["lender", "borrower", "servicer", "security"]],
		["Bank account", "account", ["institution", "holder"]],
		["Credit card", "credit-line", ["grantor", "holder"]],
		["Partnership", "partnership", ["partner"]],
		["Parenthood", "parenthood", ["parent", "child"]],
	]);
	// Every one passes the rules it would be saved under.
	for (const k of w.arrangementKinds()) expect(() => checkMeaning(k.means, k.roles)).not.toThrow();
	// A kind understood as nothing stores nothing about it: the same bytes as before meanings.
	const care = w.store.revisions<ArrangementKindState>(akind(w, "Care").id)[0].state;
	expect("means" in care).toBe(false);
	expect(care.roles.some((r) => "part" in r)).toBe(false);
});

test("a meaning's rules: its own parts, each played once, in its place; the owner owns; every needed part is played", () => {
	const lender = party("Bank", { part: "lender" });
	const borrower = party("Borrower", { part: "borrower" });
	expect(checkMeaning("loan", [lender, borrower, party("Co-signer")]).map((r) => r.part)).toEqual(["lender", "borrower", undefined]);
	expect(() => checkMeaning("mortgage", [lender, borrower])).toThrow('"mortgage" isn\'t something a kind of arrangement can be understood as.');
	expect(() => checkMeaning("loan", [lender, borrower, party("Agent", { part: "insurer" })])).toThrow('"insurer" isn\'t a part of a loan.');
	expect(() => checkMeaning("loan", [lender, borrower, party("Other bank", { part: "lender" })])).toThrow("Bank and Other bank are both the lender: one role plays each part of a loan.");
	expect(() => checkMeaning("loan", [lender, borrower, party("Home", { part: "security" })])).toThrow("Home is what secures it, so it is the subject.");
	expect(() => checkMeaning("loan", [lender, subject("Borrower", { part: "borrower" })])).toThrow("Borrower is the borrower, so it is a party.");
	expect(() => checkMeaning("loan", [lender, party("Co-signer")])).toThrow("A loan needs the borrower: say which role that is.");
	expect(() => checkMeaning("ownership", [party("Owner", { part: "owner", shares: true }), subject("Owned", { part: "owned" })])).toThrow("Owner is the owner, so it holds shares and owns the subject: turn both on.");
	expect(() => checkMeaning("insurance", [party("Insurer", { part: "insurer" })])).toThrow("Insurance needs who or what is insured: say which role that is.");
	// Without a meaning no role plays a part.
	expect(checkMeaning(undefined, [lender, borrower]).map((r) => "part" in r)).toEqual([false, false]);
});

test("choosing a meaning offers each role its part by its name, then the only role left for a needed part", () => {
	const roles = (...names: [string, "participant" | "subject"][]) => names.map(([name, participation]) => ({ name, participation }));
	expect(suggestParts("loan", roles(["Bank", "participant"], ["Borrower", "participant"], ["Servicer", "participant"], ["Home", "subject"], ["Co-signer", "participant"]))).toEqual(["lender", "borrower", "servicer", "security", undefined]);
	// Names it doesn't know: nothing is guessed among two parties, but the one subject is what a lease needs.
	expect(suggestParts("lease", roles(["Owner side", "participant"], ["Our side", "participant"], ["The flat", "subject"]))).toEqual([undefined, undefined, "leased"]);
	// One needed party left and one party left: it is offered.
	expect(suggestParts("employment", roles(["Employer", "participant"], ["Me at work", "participant"]))).toEqual(["employer", "employee"]);
	// An optional part is never offered by elimination.
	expect(suggestParts("loan", roles(["Lender", "participant"], ["Borrower", "participant"], ["Helper", "participant"], ["Thing", "subject"]))).toEqual(["lender", "borrower", undefined, undefined]);
	expect(suggestParts("nope", roles(["A", "participant"]))).toEqual([undefined]);
});

test("a kind of the person's own becomes a loan: as it always was, or from a date; and stops being one", () => {
	const k = mortgage();
	expect(k.means).toBeUndefined();
	expect(w.meansFrom(k.id)).toBe("");
	const parts = ["lender", "borrower", "servicer", "security", undefined];
	const tagged = k.roles.map((r, i) => ({ ...r, ...(parts[i] && { part: parts[i] }) }));
	// A correction: it always was a loan.
	const done = w.setRoles(k.id, tagged, { means: "loan" }).kind;
	expect([done.means, done.roles.map((r) => r.part ?? null)]).toEqual(["loan", ["lender", "borrower", "servicer", "security", null]]);
	expect(w.store.revisions(k.id).at(-1)!.validFrom).toBeNull();
	expect(w.meansFrom(k.id)).toBe("");
	// Later changes to the kind don't move the day its meaning holds from.
	w.changeArrangementKind(k.id, { name: "Home loan" });
	expect(w.meansFrom(k.id)).toBe("");
	// A change in the world: understood as nothing from a day.
	w.setRoles(k.id, tagged, { means: undefined, from: "2026-07-01" });
	const cleared = w.arrangementKind(k.id)!;
	expect(cleared.means).toBeUndefined();
	expect(cleared.roles.some((r) => "part" in r)).toBe(false);
	expect(w.store.revisions(k.id).at(-1)!.validFrom).toBe("2026-07-01");
	expect(w.meansFrom(k.id)).toBe("2026-07-01");
	// And a loan again from another day; a rename after it keeps that day.
	w.setRoles(k.id, tagged, { means: "loan", from: "2026-09-15" });
	w.changeArrangementKind(k.id, { name: "Mortgage" });
	expect(w.meansFrom(k.id)).toBe("2026-09-15");
	// The same meaning said again changes nothing, whatever day is given.
	const revs = w.store.revisions(k.id).length;
	w.setRoles(k.id, w.arrangementKind(k.id)!.roles, { means: "loan", from: "2020-01-01" });
	expect(w.store.revisions(k.id)).toHaveLength(revs);
	expect(w.meansFrom(k.id)).toBe("2026-09-15");
	expect(() => w.setRoles(k.id, tagged, { means: undefined, from: "2026-02-30" })).toThrow();
});

test("a new kind can say what it is; one that doesn't hold up is refused", () => {
	const k = w.addArrangementKind({ name: "Car loan", means: "loan", roles: [party("Lender", { part: "lender" }), party("Borrower", { part: "borrower" }), subject("Car", { part: "security" })] });
	expect([k.means, k.roles.map((r) => r.part)]).toEqual(["loan", ["lender", "borrower", "security"]]);
	expect(w.meansFrom(k.id)).toBe("");
	expect(() => w.addArrangementKind({ name: "Student loan", means: "loan", roles: [party("Lender", { part: "lender" })] })).toThrow("A loan needs the borrower");
	expect(w.arrangementKindNamed("Student loan")).toBeUndefined();
	// Parts without a meaning are dropped.
	expect(w.addArrangementKind({ name: "Favor", roles: [party("Giver", { part: "lender" })] }).roles[0]).not.toHaveProperty("part");
});

test("a role that plays a part keeps its place, and a needed one can't go, until the kind is the person's own", () => {
	const loan = akind(w, "Loan");
	const [lender, borrower, servicer, security] = loan.roles;
	expect(() => w.removeTemplate(loan.id, borrower.id)).toThrow("A loan needs the borrower: say which role that is.");
	expect(() => w.setRoles(loan.id, [lender, servicer, security])).toThrow("A loan needs the borrower");
	expect(() => w.changeTemplate(loan.id, security.id, { participation: "participant" })).toThrow("Secured by is what secures it, so it is the subject.");
	expect(() => w.addTemplate(loan.id, party("Second lender", { part: "lender" }))).toThrow("are both the lender");
	// An optional part's role goes, a role of the person's own comes, and any role is renamed.
	w.removeTemplate(loan.id, servicer.id);
	w.addTemplate(loan.id, party("Guarantor"));
	w.changeTemplate(loan.id, lender.id, { name: "Bank" });
	expect(akind(w, "Loan").roles.map((r) => [r.name, r.part ?? null])).toEqual([["Bank", "lender"], ["Borrower", "borrower"], ["Secured by", "security"], ["Guarantor", null]]);
	// As the person's own kind, anything goes.
	w.setRoles(loan.id, akind(w, "Loan").roles, { means: undefined });
	w.removeTemplate(loan.id, borrower.id);
	expect(akind(w, "Loan").roles.map((r) => r.name)).toEqual(["Bank", "Secured by", "Guarantor"]);
});

test("moving an arrangement to a kind understood as the same thing puts everyone where their part is, whatever the roles are named", () => {
	const me = w.selfId();
	const bank = w.addThing({ name: "Harbor Bank", kind: kindId(w, "Organization") }).id;
	const home = w.addThing({ name: "12 Elm Street", kind: kindId(w, "Home") }).id;
	const loan = akind(w, "Loan");
	const a = w.addArrangement({ kind: loan.id, parties: [[bank], [me], [], [home]] });
	const t = w.addTerm({ arrangement: a.id, type: SCHEDULE, name: "Payment", fields: { debtor: 2, creditor: 1, variable: false, amount: 200000, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01" } });
	// The person's Mortgage, its roles in another order and under other names.
	const k = w.addArrangementKind({
		name: "Mortgage",
		means: "loan",
		roles: [party("Homeowner", { part: "borrower" }), subject("Home", { part: "security" }), party("Bank", { part: "lender" })],
	});
	expect(w.kindChange(a, k.id).dropped).toEqual([]);
	w.setArrangementKind(a.id, k.id);
	const moved = w.arrangement(a.id)!;
	expect(k.roles.map((r) => [r.name, w.inRole(moved, r.id)])).toEqual([["Homeowner", [me]], ["Home", [home]], ["Bank", [bank]]]);
	// Its term names the roles that play the same parts.
	expect(w.termWords(w.term(t.id)!)).toBe("Payment: Homeowner pays Bank $2,000.00 monthly from Jan 1, 2027");
	// To a kind understood as something else, or nothing, roles match by name as before.
	const plain = w.addArrangementKind({ name: "Debt", roles: [party("Bank"), party("Debtor")] });
	expect(w.kindChange(moved, plain.id).dropped.map((d) => d.role)).toEqual(["Homeowner", "Home"]);
	const card = akind(w, "Credit card");
	expect(w.kindChange(moved, card.id).kept).toEqual([]);
});

test("a kind's stored state keeps what it is understood as under its own key", () => {
	const state = w.store.get<ArrangementKindState>(ARRANGEMENT_KIND, akind(w, "Loan").id)!;
	expect(state.means).toBe("loan");
	expect(state.roles[3]).toEqual({ id: 4, name: "Secured by", participation: "subject", kinds: [], shares: false, owns: false, part: "security" });
});

test("each meaning names the terms such an arrangement usually has, each a type of term; what one lacks comes in that order", () => {
	expect(MEANINGS.map((m) => [m.id, m.terms.map((t) => t.type)])).toEqual([
		["ownership", []],
		["loan", ["loan", "interest-rate", "commitment-schedule", "identifier"]],
		["account", ["identifier", "interest-rate", "commitment-schedule"]],
		["credit-line", ["credit-line", "interest-rate", "commitment-schedule", "identifier"]],
		["partnership", []],
		["parenthood", []],
		["insurance", ["commitment-schedule", "coverage", "renewal", "notice-period", "identifier"]],
		["lease", ["commitment-schedule", "deposit", "notice-period", "renewal"]],
		["employment", ["pay", "commitment-schedule", "notice-period"]],
	]);
	const known = new Set(TERM_TYPES.map((t) => t.id));
	for (const m of MEANINGS) {
		for (const t of m.terms) expect(known.has(t.type)).toBe(true);
		expect(new Set(m.terms.map((t) => t.type)).size).toBe(m.terms.length);
	}
	expect(termsMissing("lease", ["commitment-schedule", "renewal"]).map((t) => t.words)).toEqual(["its deposit", "its notice period"]);
	expect(termsMissing("lease", ["commitment-schedule", "deposit", "notice-period", "renewal", "identifier"])).toEqual([]);
	// A kind that is only the person's, or a meaning World doesn't know, has no usual terms.
	expect(termsMissing(undefined, [])).toEqual([]);
	expect(termsMissing("barter", [])).toEqual([]);
});

test("a new term starts with the roles that play its parts, whatever they are named and wherever they stand; without parts, by their place", () => {
	const start = (type: string, roles: { id: number; name: string; part?: string }[], has: string[] = []) => termType(type)!.initial(roles, "USD", "2027-01-01", (t) => has.includes(t));
	// The person's own Mortgage kind: the bank is third, the borrower first.
	const loan = [{ id: 1, name: "Us", part: "borrower" }, { id: 2, name: "Home", part: "security" }, { id: 3, name: "Bank", part: "lender" }, { id: 4, name: "Servicer", part: "servicer" }];
	expect(start("loan", loan)).toMatchObject({ lender: "3", borrower: "1" });
	expect(start("commitment-schedule", loan)).toMatchObject({ debtor: "1", creditor: "3" });
	expect(start("interest-rate", loan)).toMatchObject({ on: "borrowing", debtor: "1", creditor: "3" });
	// Insurance: the policyholder pays the insurer, never the insured thing; without a policyholder role, the first role left.
	const policy = [{ id: 1, name: "Company", part: "insurer" }, { id: 2, name: "Covered", part: "insured" }, { id: 3, name: "Holder", part: "policyholder" }];
	expect(start("commitment-schedule", policy)).toMatchObject({ debtor: "3", creditor: "1" });
	expect(start("commitment-schedule", policy.slice(0, 2))).toMatchObject({ debtor: "2", creditor: "1" });
	// An account earns: the institution pays its holder. A card borrows: its holder pays who grants the credit.
	const account = [{ id: 1, name: "Me", part: "holder" }, { id: 2, name: "Bank", part: "institution" }];
	expect(start("interest-rate", account)).toMatchObject({ on: "savings", debtor: "2", creditor: "1" });
	expect(start("commitment-schedule", account)).toMatchObject({ debtor: "1", creditor: "2" });
	const card = [{ id: 1, name: "Me", part: "holder" }, { id: 2, name: "Issuer", part: "grantor" }];
	expect(start("interest-rate", card)).toMatchObject({ on: "borrowing", debtor: "1", creditor: "2" });
	expect(start("credit-line", card)).toMatchObject({ grantor: "2", holder: "1" });
	// A lease's deposit, a job's pay and paycheck.
	const lease = [{ id: 1, name: "Me", part: "lessee" }, { id: 2, name: "Flat", part: "leased" }, { id: 3, name: "Owner", part: "lessor" }];
	expect(start("deposit", lease)).toMatchObject({ holder: "3", payer: "1" });
	expect(start("commitment-schedule", lease)).toMatchObject({ debtor: "1", creditor: "3" });
	const job = [{ id: 1, name: "Me", part: "employee" }, { id: 2, name: "Company", part: "employer" }];
	expect(start("pay", job)).toMatchObject({ payer: "2", payee: "1" });
	expect(start("commitment-schedule", job)).toMatchObject({ debtor: "2", creditor: "1" });
	// Without parts (a kind that is only the person's), by place as before: the one paid first, the one paying second.
	const plain = [{ id: 1, name: "Club" }, { id: 2, name: "Member" }];
	expect(start("commitment-schedule", plain)).toMatchObject({ debtor: "2", creditor: "1" });
	expect(start("loan", plain)).toMatchObject({ lender: "1", borrower: "2" });
	expect(start("interest-rate", plain)).toMatchObject({ on: "savings", debtor: "1", creditor: "2" });
	expect(start("interest-rate", plain, ["loan"])).toMatchObject({ on: "borrowing", debtor: "2", creditor: "1" });
	expect(start("pay", [])).toMatchObject({ payer: "", payee: "" });
});

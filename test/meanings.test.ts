// What a kind of arrangement is understood as: the registry, and the model's rules for a kind's
// meaning and the parts its roles play.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkMeaning, meaning, MEANINGS, suggestParts } from "../src/meanings";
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

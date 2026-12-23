// Shares within a role and typed terms of an arrangement, on the model: their checks, how changes
// over time are kept, how they read, and how they follow a kind's roles.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseShare, shareWords, World, type Arrangement } from "../src/model";
import { Invalid, Store } from "../src/store";
import { DEFAULT_PREFERENCES } from "@toolbelt/sdk";
import { moneyWords, readAmount, setPreferences } from "../src/format";
import { formatFields, loanMonths, loanPayment, maskNumber, noticeDay, parseDecimal, parseFields, parseWhole, pluralNoun, settled, shiftDate, TERM_TYPES, termType } from "../src/terms";

let dir: string;
let w: World;
let clock = Date.parse("2026-12-19T12:00:00");
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-terms-"));
	clock = Date.parse("2026-12-19T12:00:00");
	w = new World(new Store(join(dir, "world.sqlite")), () => clock);
});
afterEach(() => {
	w.store.close();
	rmSync(dir, { recursive: true, force: true });
});

const kindId = (name: string) => w.kindNamed(name)!.id;
const akindId = (name: string) => w.arrangementKindNamed(name)!.id;
const person = (name: string) => w.addThing({ name, kind: kindId("Person") }).id;
const home = (name: string) => w.addThing({ name, kind: kindId("Home") }).id;
const nextDay = () => void (clock += 86_400_000);
const SCHEDULE = "commitment-schedule";
/** A commitment schedule's fields, rent-like, by role ids. */
const rent = (a: Arrangement, amount = 200_000, extra: Record<string, unknown> = {}) => {
	const [landlord, tenant] = w.roles(a);
	return { debtor: tenant.id, creditor: landlord.id, variable: false, amount, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01", ...extra };
};

test("shares are written as people write them and read back as percentages", () => {
	expect(parseShare("60")).toBe(6000);
	expect(parseShare(" 33.33 % ")).toBe(3333);
	expect(parseShare("0,5")).toBe(50);
	expect(parseShare("")).toBeNull();
	expect(() => parseShare("101")).toThrow("at most 100%");
	expect(() => parseShare("12.345")).toThrow("at most two decimals");
	expect(() => parseShare("-5")).toThrow("from 0 to 100");
	expect(shareWords(6000)).toBe("60%");
	expect(shareWords(3333)).toBe("33.33%");
});

test("a role's shares add up to at most 100% at a time; an unrecorded remainder is fine", () => {
	const me = w.selfId();
	const sam = person("Sam");
	const kim = person("Kim");
	const house = home("Oak house");
	const owner = w.arrangementKindNamed("Ownership")!.roles[0];
	const a = w.addArrangement({ kind: akindId("Ownership"), parties: [[{ thing: me, share: 6000 }, { thing: sam }], [house]] });
	expect(a.assignments.map((s) => s.share)).toEqual([6000, undefined, undefined]);
	expect(() => w.setRole(a.id, owner.id, [{ thing: me, share: 6000 }, { thing: sam, share: 5000 }])).toThrow("Shares in Owner add up to 110%: at most 100% at a time.");
	w.setRole(a.id, owner.id, [{ thing: me, share: 6000 }, { thing: sam, share: 3000 }]);
	expect(w.arrangement(a.id)!.assignments.filter((s) => s.role === owner.id).map((s) => s.share)).toEqual([6000, 3000]);
	// Overlapping periods count together; ones that don't overlap don't.
	const later = w.addArrangement({
		kind: akindId("Ownership"),
		parties: [
			[
				{ thing: me, share: 10000, to: "2022-12-31" },
				{ thing: me, share: 5000, from: "2023-01-01" },
				{ thing: kim, share: 5000, from: "2023-01-01" },
			],
			[house],
		],
	});
	expect(later.assignments.filter((s) => s.role === owner.id)).toHaveLength(3);
	const kimAt = later.assignments.find((s) => s.thing === kim)!;
	expect(() => w.changeAssignment(later.id, kimAt.id, { from: "2022-06-01" })).toThrow("add up to 150% from Jun 1, 2022");
	// A role that doesn't carry shares keeps none.
	const ins = w.addArrangement({ kind: akindId("Insurance"), parties: [[w.addThing({ name: "Acme", kind: kindId("Organization") }).id], [house], [{ thing: me, share: 5000 }]] });
	expect(ins.assignments.every((s) => s.share === undefined)).toBe(true);
});

test("a share changed from one percentage to another is a change in the world; recording one first is a correction", () => {
	const me = w.selfId();
	const sam = person("Sam");
	const house = home("Oak house");
	const a = w.addArrangement({ kind: akindId("Ownership"), parties: [[me, sam], [house]] });
	const owner = w.roles(a)[0].id;
	nextDay();
	nextDay();
	// The first share recorded: in place, a correction.
	w.setRole(a.id, owner, [{ thing: me, share: 5000 }, { thing: sam, share: 5000 }]);
	let mine = () => w.arrangement(a.id)!.assignments.filter((s) => s.role === owner);
	expect(mine().map((s) => [s.thing, s.share, s.from, s.to])).toEqual([
		[me, 5000, "", ""],
		[sam, 5000, "", ""],
	]);
	// Changed to another: the old share ends yesterday, the new one holds from today.
	w.setRole(a.id, owner, [{ thing: me, share: 6000 }, { thing: sam, share: 4000 }]);
	expect(mine().map((s) => [s.thing, s.share, s.from, s.to])).toEqual([
		[me, 5000, "", "2026-12-20"],
		[me, 6000, "2026-12-21", ""],
		[sam, 5000, "", "2026-12-20"],
		[sam, 4000, "2026-12-21", ""],
	]);
	// The same day again: a correction of today's.
	w.setRole(a.id, owner, [{ thing: me, share: 7000 }, { thing: sam, share: 3000 }]);
	expect(mine().filter((s) => w.current(s)).map((s) => s.share)).toEqual([7000, 3000]);
	expect(mine()).toHaveLength(4);
	// Taken off: no longer recorded, a correction.
	w.setRole(a.id, owner, [{ thing: me, share: null }, { thing: sam, share: 3000 }]);
	expect(mine().filter((s) => w.current(s)).map((s) => s.share)).toEqual([undefined, 3000]);
	// Plain ids keep every share as it is.
	w.setRole(a.id, owner, [me, sam]);
	expect(mine().filter((s) => w.current(s)).map((s) => s.share)).toEqual([undefined, 3000]);
	// Edit dates corrects a share in place.
	const samNow = mine().find((s) => s.thing === sam && w.current(s))!;
	w.changeAssignment(a.id, samNow.id, { share: 2500 });
	expect(w.arrangement(a.id)!.assignments.find((s) => s.id === samNow.id)!.share).toBe(2500);
	w.changeAssignment(a.id, samNow.id, { share: null });
	expect("share" in w.arrangement(a.id)!.assignments.find((s) => s.id === samNow.id)!).toBe(false);
});

test("a role's shares and owning are flags of its own: owning needs shares, and a participant", () => {
	const lease = w.arrangementKindNamed("Lease")!;
	expect(() => w.changeTemplate(lease.id, lease.roles[0].id, { owns: true })).toThrow("turn Shares on too");
	expect(() => w.changeTemplate(lease.id, lease.roles[2].id, { shares: true, owns: true })).toThrow("only a participant role owns the subject");
	w.changeTemplate(lease.id, lease.roles[0].id, { shares: true });
	expect(w.arrangementKind(lease.id)!.roles[0]).toMatchObject({ name: "Landlord", shares: true, owns: false });
	// Turning shares on checks what is recorded already.
	const own = w.arrangementKindNamed("Ownership")!;
	const a = w.addArrangement({ kind: own.id, parties: [[{ thing: w.selfId(), share: 7000 }, { thing: person("Sam"), share: 3000 }], [home("Oak house")]] });
	// Ownership's owner holds shares that own while the kind is understood as ownership: as a kind of the person's own it needn't.
	expect(() => w.changeTemplate(own.id, own.roles[0].id, { shares: false, owns: false })).toThrow("Owner is the owner, so it holds shares and owns the subject: turn both on.");
	w.setRoles(own.id, own.roles, { means: undefined });
	w.changeTemplate(own.id, own.roles[0].id, { shares: false, owns: false });
	w.setRole(a.id, own.roles[0].id, [w.selfId(), w.things().find((t) => t.name === "Sam")!.id]);
	expect(w.arrangement(a.id)!.assignments.filter((s) => s.share !== undefined)).toHaveLength(2);
	w.changeTemplate(own.id, own.roles[0].id, { shares: true, owns: true });
	// A new kind's roles don't share.
	expect(w.addArrangementKind({ name: "Fostering" }).roles.every((r) => !r.shares && !r.owns)).toBe(true);
});

test("money is read exactly in a currency's minor units by the person's region, and written by it", () => {
	// The region decides the marks; the currency only its decimals and symbol (ToolBelt's rule).
	setPreferences(DEFAULT_PREFERENCES);
	expect(readAmount("2,000", "USD")).toEqual({ minor: 200_000, currency: "USD" });
	expect(readAmount("$84.5", "USD")).toEqual({ minor: 8_450, currency: "USD" });
	expect(readAmount("2,000.50", "EUR")).toEqual({ minor: 200_050, currency: "EUR" });
	expect(readAmount("1,200", "JPY")).toEqual({ minor: 1_200, currency: "JPY" });
	expect(readAmount("12.345", "KWD")).toEqual({ minor: 12_345, currency: "KWD" });
	// An agent's plain digits, with a code naming another currency, or a money field's value.
	expect(readAmount("2000.50 EUR", "USD")).toEqual({ minor: 200_050, currency: "EUR" });
	expect(readAmount(84.5, "EUR")).toEqual({ minor: 8_450, currency: "EUR" });
	expect(readAmount({ minor: 500, currency: "gbp" }, "USD")).toEqual({ minor: 500, currency: "GBP" });
	expect(readAmount("", "EUR")).toBeNull();
	expect(readAmount(null, "EUR")).toBeNull();
	expect(() => readAmount("12.5", "JPY")).toThrow("a whole number in JPY");
	expect(() => readAmount("1.234", "USD")).toThrow("at most 2 decimals in USD");
	expect(() => readAmount("-5", "USD")).toThrow("positive amount");
	expect(() => readAmount({ minor: -5, currency: "USD" }, "USD")).toThrow("positive amount");
	expect(() => readAmount("lots", "EUR")).toThrow(Invalid);
	expect(() => readAmount("5", "XXX")).toThrow("isn't a currency World knows");
	expect(moneyWords(200_000, "USD")).toBe("$2,000.00");
	expect(moneyWords(200_050, "EUR")).toBe("€2,000.50");
	expect(moneyWords(1_200, "JPY")).toBe("¥1,200");
	// A Hungarian region writes every currency its own way, foreign ones by their code.
	setPreferences({ ...DEFAULT_PREFERENCES, region: "HU", currency: "HUF" });
	expect(readAmount("2 000,50", "EUR")).toEqual({ minor: 200_050, currency: "EUR" });
	expect(readAmount("2000,5", "HUF")).toEqual({ minor: 200_050, currency: "HUF" });
	expect(moneyWords(200_050, "EUR")).toBe("2\u00a0000,50\u00a0EUR");
	expect(moneyWords(123_456_750, "HUF")).toBe("1\u00a0234\u00a0567,50\u00a0Ft");
	expect(shareWords(3_333)).toBe("33,33%");
	expect(() => readAmount("lots", "HUF")).toThrow("written as 1\u00a0234,56");
	setPreferences(DEFAULT_PREFERENCES);
	expect(shareWords(3_333)).toBe("33.33%");
	expect(pluralNoun("Tenant")).toBe("Tenants");
	expect(pluralNoun("Beneficiary")).toBe("Beneficiaries");
});

test("a commitment schedule's fields are checked by its type: two different roles, an amount or a variable one", () => {
	const type = termType(SCHEDULE)!;
	const roles = [
		{ id: 1, name: "Landlord" },
		{ id: 2, name: "Tenant" },
	];
	const raw = { debtor: "2", creditor: "1", variable: false, amount: "2,000", estimate: "", currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01" };
	const fields = parseFields(type, raw, roles);
	expect(fields).toEqual({ debtor: 2, creditor: 1, repays: null, variable: false, amount: 200_000, estimate: null, escrow: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01", autopay: false, graceDays: null, lateFee: "" });
	expect(formatFields(type, fields, roles)).toEqual({ ...raw, amount: { minor: 200_000, currency: "USD" }, estimate: null, repays: "0", escrow: null, autopay: false, graceDays: null, lateFee: "" });
	// The host's money field sends the amount with its currency, which becomes the term's.
	expect(parseFields(type, { ...raw, amount: { minor: 150_050, currency: "EUR" } }, roles)).toMatchObject({ amount: 150_050, currency: "EUR" });
	expect(() => parseFields(type, { ...raw, creditor: "2" }, roles)).toThrow("Pays and Receives are different roles.");
	expect(() => parseFields(type, { ...raw, amount: "" }, roles)).toThrow("Give the amount, or mark it variable.");
	expect(() => parseFields(type, { ...raw, due: "2027-02-30" }, roles)).toThrow("isn't a date");
	expect(() => parseFields(type, { ...raw, recurrence: { freq: "hourly", interval: 1 } }, roles)).toThrow("Repeats: freq");
	// Variable: the amount is left out, the estimate is optional; typed text is read as a rule.
	expect(parseFields(type, { ...raw, variable: true, amount: "999", estimate: "", recurrence: "every 3 months" }, roles)).toMatchObject({ variable: true, amount: null, estimate: null, recurrence: { freq: "monthly", interval: 3 } });
	expect(parseFields(type, { ...raw, variable: true, estimate: "150" }, roles)).toMatchObject({ estimate: 15_000 });
	expect(parseFields(type, { ...raw, recurrence: null }, roles).recurrence).toBeNull();
});

test("a schedule can repay the arrangement's loan, part of it escrow, be paid automatically and say when it's late", () => {
	const type = termType(SCHEDULE)!;
	const roles = [
		{ id: 1, name: "Lender" },
		{ id: 2, name: "Borrower" },
		{ id: 3, name: "Servicer" },
	];
	const terms = [
		{ id: 7, type: "loan", name: "Loan" },
		{ id: 8, type: "interest-rate", name: "Interest" },
		{ id: 9, type: "loan", name: "Second loan" },
	];
	const raw = { debtor: "2", creditor: "3", repays: "1", variable: false, amount: "2,150", estimate: "", escrow: "450", currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01", autopay: true, graceDays: "15", lateFee: " 5% of the  payment " };
	const fields = parseFields(type, raw, roles, terms);
	expect(fields).toMatchObject({ repays: 7, amount: 215_000, escrow: 45_000, autopay: true, graceDays: 15, lateFee: "5% of the payment" });
	// A loan is named by its place among the arrangement's loans, and shown the same way.
	expect(parseFields(type, { ...raw, repays: "2" }, roles, terms).repays).toBe(9);
	expect(formatFields(type, fields, roles, terms)).toMatchObject({ repays: "1", escrow: { minor: 45_000, currency: "USD" }, autopay: true, graceDays: 15, lateFee: "5% of the payment" });
	expect(formatFields(type, { ...fields, repays: 9 }, roles, terms).repays).toBe("2");
	const ctx = { roles, count: (r: number) => (r === 2 ? 2 : 1), term: (id: number) => terms.find((t) => t.id === id)?.name };
	expect(type.reads(fields, ctx)).toBe("Borrowers pay Servicer $2,150.00 monthly from Jan 1, 2027, repaying Loan ($450.00 of it escrow), paid automatically, late after 15 days (late fee: 5% of the payment)");
	expect(type.reads({ ...fields, graceDays: null, lateFee: "$75" }, ctx)).toEndWith("paid automatically, late fee: $75");
	// A later segment reads as what changed.
	expect(type.reads({ ...fields, autopay: false }, ctx, fields)).toBe("$2,150.00, not paid automatically");
	expect(type.reads({ ...fields, graceDays: 0, lateFee: "" }, ctx, fields)).toBe("$2,150.00, late from the day after it's due");
	expect(type.reads({ ...fields, repays: null, escrow: null }, ctx, fields)).toBe("$2,150.00, no longer repaying a loan");
	// Escrow goes with a loan only, and is part of the payment.
	expect(parseFields(type, { ...raw, repays: "0" }, roles, terms)).toMatchObject({ repays: null, escrow: null });
	expect(parseFields(type, raw, roles, [])).toMatchObject({ repays: null, escrow: null });
	expect(() => parseFields(type, { ...raw, escrow: "2,150" }, roles, terms)).toThrow("Escrow is part of each payment: less than the amount.");
	expect(() => parseFields(type, { ...raw, graceDays: "120" }, roles, terms)).toThrow("late from 0 to 90 days");
	expect(() => type.check({ ...fields, repays: 8 }, roles, terms)).toThrow("Repays names one of the arrangement's loan terms.");
	// A schedule kept before these fields reads as it did.
	const { repays: _r, escrow: _e, autopay: _a, graceDays: _g, lateFee: _l, ...old } = fields;
	expect(type.reads({ ...type.added, ...old }, ctx)).toBe("Borrowers pay Servicer $2,150.00 monthly from Jan 1, 2027");
});

test("a loan's payment is worked out exactly: amortizing, interest only, none for a balloon", () => {
	// $200,000 at 6% over 30 years; $100,000 at 5% over 15: as every amortization table has them.
	expect(loanPayment({ principal: 20_000_000, months: 360, rate: "6", repayment: "amortizing" })).toBe(119_910);
	expect(loanPayment({ principal: 10_000_000, months: 180, rate: "5", repayment: "amortizing" })).toBe(79_079);
	expect(loanPayment({ principal: 32_000_000, months: 300, rate: "4.6", repayment: "amortizing" })).toBe(179_688);
	// Interest only: a month's interest. Without interest: the principal over its months.
	expect(loanPayment({ principal: 20_000_000, months: 120, rate: "6", repayment: "interest-only" })).toBe(100_000);
	expect(loanPayment({ principal: 1_200_000, months: 12, rate: "0", repayment: "amortizing" })).toBe(100_000);
	// Exact text, to four decimals; never a float.
	expect(loanPayment({ principal: 25_000_000, months: 360, rate: "6.875", repayment: "amortizing" })).toBe(164_232);
	expect(loanPayment({ principal: 20_000_000, months: 360, rate: "6", repayment: "balloon" })).toBeNull();
	expect(loanPayment({ principal: 20_000_000, months: 360, rate: "six", repayment: "amortizing" })).toBeNull();
	expect(loanPayment({ principal: 20_000_000, months: 360, rate: "-1", repayment: "amortizing" })).toBeNull();
	expect(loanPayment({ principal: 0, months: 360, rate: "6", repayment: "amortizing" })).toBeNull();
	// A loan's months: as given, or the whole months from the day it was paid out to its maturity.
	expect(loanMonths({ termBy: "months", months: 300 })).toBe(300);
	expect(loanMonths({ termBy: "maturity", disbursed: "2018-09-01", maturity: "2043-09-01" })).toBe(300);
	expect(loanMonths({ termBy: "maturity", disbursed: "2018-09-15", maturity: "2019-09-01" })).toBe(11);
	expect(loanMonths({ termBy: "maturity", disbursed: "2018-09-15", maturity: "" })).toBeNull();
});

test("a term's timeline: a change from a day adds a segment, a correction rewrites one, and each revision is kept", () => {
	const lease = w.addArrangement({ kind: akindId("Lease"), parties: [[w.selfId()], [person("Robin"), person("Jo")], [home("Oak house")]], name: "Oak lease" });
	const t = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: " Rent ", fields: rent(lease) });
	expect(t).toMatchObject({ name: "Rent", arrangement: lease.id, timeline: [{ from: "", until: "" }] });
	expect(w.termWords(t)).toBe("Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027");
	// Rent rises from Mar 1: a new segment, its revision valid from that day.
	nextDay();
	w.changeTermFrom(t.id, "2027-03-01", rent(lease, 210_000));
	const now = () => w.term(t.id)!;
	expect(now().timeline.map((s) => [s.from, s.until, s.fields.amount])).toEqual([
		["", "2027-03-01", 200_000],
		["2027-03-01", "", 210_000],
	]);
	expect(w.timelineWords(now())).toBe("Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027; $2,100.00 from Mar 1, 2027");
	const revs = w.store.revisions<any>(t.id);
	expect(revs.map((r) => [r.validFrom, r.state.timeline.length])).toEqual([
		[null, 1],
		["2027-03-01", 2],
	]);
	// What was known when stays: the first revision still says $2,000.00 throughout.
	expect(revs[0].state.timeline[0].fields.amount).toBe(200_000);
	// A correction of the first period.
	w.correctSegment(t.id, 0, { fields: rent(lease, 195_000) });
	expect(now().timeline.map((s) => s.fields.amount)).toEqual([195_000, 210_000]);
	expect(w.store.revisions(t.id).at(-1)!.validFrom).toBeNull();
	// Moving when the change starts, within its neighbours only.
	w.correctSegment(t.id, 1, { from: "2027-04-01" });
	expect(now().timeline.map((s) => [s.from, s.until])).toEqual([
		["", "2027-04-01"],
		["2027-04-01", ""],
	]);
	// A third period, then one moved before its neighbour is refused.
	w.changeTermFrom(t.id, "2028-03-01", rent(lease, 220_000));
	expect(() => w.correctSegment(t.id, 2, { from: "2027-01-01" })).toThrow("comes after the one before it");
	// A correction that makes a period equal to the one before merges them.
	w.correctSegment(t.id, 2, { fields: rent(lease, 210_000) });
	expect(now().timeline.map((s) => [s.from, s.until, s.fields.amount])).toEqual([
		["", "2027-04-01", 195_000],
		["2027-04-01", "", 210_000],
	]);
	// A change on the day a period starts rewrites it; one before the term starts is refused.
	w.correctSegment(t.id, 0, { from: "2026-06-01" });
	expect(() => w.changeTermFrom(t.id, "2026-01-01", rent(lease))).toThrow("correct it with Edit instead");
	w.changeTermFrom(t.id, "2027-04-01", rent(lease, 215_000));
	expect(now().timeline.map((s) => s.fields.amount)).toEqual([195_000, 215_000]);
	// Which period holds on a day.
	expect(w.segmentOn(now().timeline, "2026-05-31")).toBe(-1);
	expect(w.segmentOn(now().timeline, "2027-03-31")).toBe(0);
	expect(w.segmentOn(now().timeline, "2027-04-01")).toBe(1);
	expect(w.currentSegment(now())).toBe(0);
	// Name and notes.
	w.changeTerm(t.id, { name: "Monthly rent", notes: "Due on the 1st." });
	expect(now()).toMatchObject({ name: "Monthly rent", notes: "Due on the 1st." });
	expect(() => w.changeTerm(t.id, { name: "  " })).toThrow("can't be empty");
});

test("how terms read: once, a variable amount, a single payer, a change of rule", () => {
	const lease = w.addArrangement({ kind: akindId("Lease"), parties: [[w.selfId()], [person("Robin")], [home("Oak house")]] });
	const deposit = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: "Deposit", fields: rent(lease, 400_000, { recurrence: null, due: "2027-01-01" }) });
	expect(w.termWords(deposit)).toBe("Deposit: Tenant pays Landlord $4,000.00 once on Jan 1, 2027");
	const bills = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: "", fields: rent(lease, 0, { variable: true, amount: null, estimate: 15_000 }) });
	expect(bills.name).toBe("Commitment schedule");
	expect(w.timelineWords(bills)).toBe("Tenant pays Landlord a variable amount (about $150.00) monthly from Jan 1, 2027");
	w.changeTermFrom(bills.id, "2027-06-01", rent(lease, 0, { variable: true, amount: null, estimate: null, recurrence: { freq: "monthly", interval: 3 } }));
	expect(w.timelineWords(w.term(bills.id)!)).toBe("Tenant pays Landlord a variable amount (about $150.00) monthly from Jan 1, 2027; a variable amount every 3 months from Jun 1, 2027");
	expect(() => w.addTerm({ arrangement: lease.id, type: "price-indexation", fields: {} })).toThrow('"price-indexation" isn\'t a kind of term World knows.');
	expect(() => w.addTerm({ arrangement: 9999, type: SCHEDULE, fields: {} })).toThrow("no longer here");
});

test("terms follow their kind's roles: a kind change maps them by name, and a role a term names can't go", () => {
	const lease = w.addArrangement({ kind: akindId("Lease"), parties: [[w.selfId()], [person("Robin")], [home("Oak house")]] });
	const t = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: "Rent", fields: rent(lease) });
	const leaseKind = w.arrangementKindNamed("Lease")!;
	// Removing a role a term names is refused, naming the term.
	expect(() => w.removeTemplate(leaseKind.id, leaseKind.roles[1].id)).toThrow('Rent on "I rent to Robin" names Tenant: change or delete that term first.');
	expect(() => w.setRoles(leaseKind.id, [leaseKind.roles[0], leaseKind.roles[2]])).toThrow("names Tenant");
	// Renaming one is fine: terms name roles by id.
	w.changeTemplate(leaseKind.id, leaseKind.roles[1].id, { name: "Resident" });
	expect(w.termWords(w.term(t.id)!)).toBe("Rent: Resident pays Landlord $2,000.00 monthly from Jan 1, 2027");
	// A kind with the same role names takes it, its terms naming its roles' ids.
	const rental = w.addArrangementKind({
		name: "Rental",
		roles: [
			{ name: "Resident", participation: "participant", kinds: [] },
			{ name: "Landlord", participation: "participant", kinds: [] },
			{ name: "Leased", participation: "subject", kinds: [] },
		],
	});
	w.setArrangementKind(lease.id, rental.id);
	expect(w.term(t.id)!.timeline[0].fields).toMatchObject({ debtor: rental.roles[0].id, creditor: rental.roles[1].id });
	expect(w.termWords(w.term(t.id)!)).toBe("Rent: Resident pays Landlord $2,000.00 monthly from Jan 1, 2027");
	// One without a role of that name is refused, naming the term.
	const service = w.arrangementKindNamed("Service")!.id;
	expect(() => w.setArrangementKind(lease.id, service, true)).toThrow("Rent names Resident, which Service has no place for: change or delete that term first.");
	expect(w.arrangement(lease.id)!.kind).toBe(rental.id);
	// Deleting the arrangement deletes its terms.
	w.deleteArrangement(lease.id);
	expect(w.term(t.id)).toBeUndefined();
});

// ── the other types ──

const ROLES = [
	{ id: 1, name: "Lender" },
	{ id: 2, name: "Borrower" },
	{ id: 3, name: "Home" },
];
/** Parses raw form values by a type, and checks that formatting them back gives what the form showed. */
function roundTrip(type: string, raw: Record<string, unknown>) {
	const t = termType(type)!;
	const fields = parseFields(t, raw, ROLES);
	expect(parseFields(t, formatFields(t, fields, ROLES), ROLES)).toEqual(fields);
	return fields;
}

test("rates are exact decimal text, whole numbers are read as people write them, and dates move by days or months", () => {
	expect(parseDecimal("6.25", "Rate")).toBe("6.25");
	expect(parseDecimal(" 06,250 % ", "Rate")).toBe("6.25");
	expect(parseDecimal("4.125", "Rate")).toBe("4.125");
	expect(parseDecimal("-0.75", "Rate")).toBe("-0.75");
	expect(parseDecimal("-0", "Rate")).toBe("0");
	expect(parseDecimal(".5", "Rate")).toBe("0.5");
	expect(parseDecimal("", "Rate")).toBeNull();
	expect(() => parseDecimal("6.12345", "Rate")).toThrow("at most four decimals");
	expect(() => parseDecimal("six", "Rate")).toThrow("must be a number");
	expect(parseWhole("10,000", "Every")).toBe(10_000);
	expect(parseWhole("10 000", "Every")).toBe(10_000);
	expect(parseWhole("60", "Notice")).toBe(60);
	expect(parseWhole("", "Notice")).toBeNull();
	expect(() => parseWhole("10.5", "Every")).toThrow("whole number");
	expect(() => parseWhole("1,00", "Every")).toThrow("whole number");
	expect(shiftDate("2027-12-31", -60, "days")).toBe("2027-11-01");
	expect(shiftDate("2027-03-31", -1, "months")).toBe("2027-02-28");
	expect(shiftDate("2028-01-31", 1, "months")).toBe("2028-02-29");
	expect(shiftDate("2027-01-01", 2, "weeks")).toBe("2027-01-15");
	expect(shiftDate("2018-09-01", 300, "months")).toBe("2043-09-01");
});

test("every type has a label, a description and fields, and starts from values its own checks can complete", () => {
	expect(TERM_TYPES.map((t) => t.id)).toEqual(["commitment-schedule", "interest-rate", "loan", "credit-line", "deposit", "billing-rate", "pay", "coverage", "notice-period", "renewal", "service-interval", "identifier"]);
	for (const t of TERM_TYPES) {
		expect(t.label.length).toBeGreaterThan(0);
		expect(t.describe.length).toBeLessThan(1000);
		const raw = t.initial(ROLES, "USD", "2027-01-01");
		for (const f of t.fields) expect(Object.keys(raw)).toContain(f.id);
	}
});

test("an interest rate: two roles, an exact rate, fixed or variable with its index, how it's quoted and compounds", () => {
	const raw = { debtor: "2", creditor: "1", rate: "6,250", rateType: "fixed", index: "ignored while fixed", quoted: "apr", compounding: "monthly" };
	const fields = roundTrip("interest-rate", raw);
	// Without Interest on (as before it existed), a rate is on borrowing, and keeps no balances.
	expect(fields).toEqual({ on: "borrowing", debtor: 2, creditor: 1, rate: "6.25", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly", balanceFrom: null, balanceTo: null, currency: "" });
	const t = termType("interest-rate")!;
	const ctx = { roles: ROLES, count: (r: number) => (r === 2 ? 2 : 1) };
	expect(t.reads(fields, ctx)).toBe("Borrowers pay Lender 6.25% fixed APR, compounded monthly");
	expect(t.brief(fields)).toBe("6.25% fixed APR");
	const variable = roundTrip("interest-rate", { ...raw, rate: "5.1", rateType: "variable", index: " 12-month SOFR  + 2.25% ", quoted: "nominal", compounding: "daily" });
	expect(variable).toMatchObject({ rate: "5.1", rateType: "variable", index: "12-month SOFR + 2.25%" });
	expect(t.reads(variable, ctx)).toBe("Borrowers pay Lender 5.1% variable nominal (12-month SOFR + 2.25%), compounded daily");
	// A later segment reads as what changed.
	expect(t.reads(variable, ctx, fields)).toBe("5.1% variable nominal (12-month SOFR + 2.25%), compounded daily");
	expect(t.reads({ ...fields, rate: "6.5" }, ctx, fields)).toBe("6.5% fixed APR");
	expect(() => parseFields(t, { ...raw, creditor: "2" }, ROLES)).toThrow("Pays and Receives are different roles.");
	expect(() => parseFields(t, { ...raw, rate: "" }, ROLES)).toThrow("Give the rate, in percent.");
	expect(() => parseFields(t, { ...raw, rate: "1200" }, ROLES)).toThrow("at most 1000%");
	expect(() => parseFields(t, { ...raw, rateType: "floating" }, ROLES)).toThrow("Fixed or variable is one of fixed, variable");
	expect(() => parseFields(t, { ...raw, compounding: "" }, ROLES)).toThrow("Choose how it compounds");
});

test("an interest rate on savings: quoted as an APY, compounded daily, on the balances a tier pays", () => {
	const t = termType("interest-rate")!;
	const roles = [
		{ id: 1, name: "Bank" },
		{ id: 2, name: "Account holder" },
	];
	const raw = { on: "savings", debtor: "1", creditor: "2", rate: "4.00", rateType: "variable", index: "", quoted: "apy", compounding: "daily", balanceFrom: "10,000", balanceTo: "", currency: "USD" };
	const fields = parseFields(t, raw, roles);
	expect(fields).toEqual({ on: "savings", debtor: 1, creditor: 2, rate: "4", rateType: "variable", index: "", quoted: "apy", compounding: "daily", balanceFrom: 1_000_000, balanceTo: null, currency: "USD" });
	expect(parseFields(t, formatFields(t, fields, roles), roles)).toEqual(fields);
	const ctx = { roles, count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Bank pays Account holder 4% variable APY on balances from $10,000.00, compounded daily");
	expect(t.brief(fields)).toBe("4% variable APY");
	expect(t.reads({ ...fields, balanceTo: 5_000_000 }, ctx)).toContain("on balances from $10,000.00 to $50,000.00");
	expect(t.reads({ ...fields, balanceFrom: null, balanceTo: 5_000_000 }, ctx)).toContain("on balances up to $50,000.00");
	expect(t.reads({ ...fields, balanceFrom: null, compounding: "none" }, ctx)).toBe("Bank pays Account holder 4% variable APY, simple interest");
	expect(t.reads({ ...fields, compounding: "quarterly" }, ctx)).toEndWith("compounded quarterly");
	// A later segment says what changed: the rate, or the balances it's paid on.
	expect(t.reads({ ...fields, rate: "4.25" }, ctx, fields)).toBe("4.25% variable APY");
	expect(t.reads({ ...fields, balanceFrom: null }, ctx, fields)).toBe("4% variable APY on any balance");
	// Savings are quoted as an APY, borrowing as an APR; either can be nominal.
	expect(() => parseFields(t, { ...raw, quoted: "apr" }, roles)).toThrow('Quoted as is one of apy, nominal: "apr"');
	expect(() => parseFields(t, { ...raw, on: "borrowing", quoted: "apy" }, roles)).toThrow('Quoted as is one of apr, nominal: "apy"');
	expect(() => parseFields(t, { ...raw, on: "loans" }, roles)).toThrow("Interest on is one of savings, borrowing");
	expect(() => parseFields(t, { ...raw, balanceTo: "5,000" }, roles)).toThrow("Up to is more than On balances from.");
	// On borrowing there are no balances to pay on.
	expect(parseFields(t, { ...raw, on: "borrowing", debtor: "2", creditor: "1", quoted: "apr" }, roles)).toMatchObject({ balanceFrom: null, balanceTo: null, currency: "" });
	// Add term: changing Interest on starts who pays, how it's quoted and how it compounds again; another field changes nothing else.
	expect(t.follow!({ ...t.initial(roles, "USD", "2027-01-01"), on: "savings" }, "on", roles)).toMatchObject({ debtor: "1", creditor: "2", quoted: "apy", compounding: "daily" });
	expect(t.follow!({ ...raw, on: "borrowing" }, "on", roles)).toMatchObject({ debtor: "2", creditor: "1", quoted: "apr", compounding: "monthly", balanceFrom: null, balanceTo: null });
	expect(t.follow!(raw, "rate", roles)).toBe(raw);
	// Edit only shows and hides: a choice whose options changed under it takes its first.
	expect(settled(t, { ...raw, on: "borrowing" })).toMatchObject({ quoted: "apr", compounding: "daily" });
	expect(settled(t, raw)).toEqual(raw);
	expect(t.hints!(raw)).toEqual({ debtor: "The bank, which pays the interest.", creditor: "The account holder, who earns it." });
	expect(t.hints!({ ...raw, on: "borrowing" }).debtor).toBe("The borrower or cardholder, who is charged it.");
});

test("a loan: its principal, when it was paid out, its term in months or until a date, and how it's repaid", () => {
	const raw = { lender: "1", borrower: "2", principal: "320,000", currency: "USD", disbursed: "2018-09-01", termBy: "months", months: "300", maturity: "2030-01-01", repayment: "amortizing" };
	const fields = roundTrip("loan", raw);
	expect(fields).toEqual({ lender: 1, borrower: 2, principal: 32_000_000, currency: "USD", disbursed: "2018-09-01", termBy: "months", months: 300, maturity: "", repayment: "amortizing", balloon: null });
	const t = termType("loan")!;
	const ctx = { roles: ROLES, count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Lender lends Borrower $320,000.00 on Sep 1, 2018 over 25 years (until Sep 1, 2043), amortizing");
	expect(t.brief(fields)).toBe("$320,000.00 over 25 years, amortizing");
	const dated = roundTrip("loan", { ...raw, termBy: "maturity", months: "18", repayment: "balloon" });
	expect(dated).toMatchObject({ months: null, maturity: "2030-01-01" });
	expect(t.reads(dated, ctx)).toBe("Lender lends Borrower $320,000.00 on Sep 1, 2018 until Jan 1, 2030, with a balloon payment");
	expect(t.brief({ ...dated, repayment: "interest-only" })).toBe("$320,000.00 until Jan 1, 2030, interest only");
	// A balloon loan can say how much its last payment is; another kind of repayment keeps none.
	const balloon = roundTrip("loan", { ...raw, repayment: "balloon", balloon: "50,000" });
	expect(balloon.balloon).toBe(5_000_000);
	expect(t.reads(balloon, ctx)).toEndWith("over 25 years (until Sep 1, 2043), with a balloon payment of $50,000.00");
	expect(roundTrip("loan", { ...raw, balloon: "50,000" }).balloon).toBeNull();
	expect(t.reads({ ...fields, months: 18 }, ctx)).toContain("over 18 months (until Mar 1, 2020)");
	expect(() => parseFields(t, { ...raw, principal: "" }, ROLES)).toThrow("Give the principal");
	expect(() => parseFields(t, { ...raw, months: "" }, ROLES)).toThrow("Give its term in months");
	expect(() => parseFields(t, { ...raw, termBy: "maturity", maturity: "2018-01-01" }, ROLES)).toThrow("It matures after the day it was paid out.");
	expect(() => parseFields(t, { ...raw, disbursed: "" }, ROLES)).toThrow("Say when it was paid out.");
	expect(() => parseFields(t, { ...raw, borrower: "1" }, ROLES)).toThrow("Lender and Borrower are different roles.");
});

test("a credit line: who grants it to whom, its limit, when its statement closes and its payment is due", () => {
	const t = termType("credit-line")!;
	const roles = [
		{ id: 1, name: "Issuer" },
		{ id: 2, name: "Cardholder" },
	];
	const raw = { grantor: "1", holder: "2", limit: "10,000", cashLimit: "2,000", currency: "USD", statementDay: "25", dueDay: "20", minimum: " 2% of the balance " };
	const fields = parseFields(t, raw, roles);
	expect(fields).toEqual({ grantor: 1, holder: 2, limit: 1_000_000, cashLimit: 200_000, currency: "USD", statementDay: 25, dueDay: 20, minimum: "2% of the balance" });
	expect(parseFields(t, formatFields(t, fields, roles), roles)).toEqual(fields);
	const ctx = { roles, count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Issuer grants Cardholder a $10,000.00 credit line ($2,000.00 for cash advances); statement closes on the 25th, payment due on the 20th, minimum payment: 2% of the balance");
	expect(t.reads({ ...fields, cashLimit: null, minimum: "" }, ctx)).toBe("Issuer grants Cardholder a $10,000.00 credit line; statement closes on the 25th, payment due on the 20th");
	expect(t.reads({ ...fields, cashLimit: null, minimum: "", statementDay: 1, dueDay: 22 }, ctx)).toEndWith("statement closes on the 1st, payment due on the 22nd");
	expect(t.reads({ ...fields, cashLimit: null, minimum: "", statementDay: null, dueDay: null }, ctx)).toBe("Issuer grants Cardholder a $10,000.00 credit line");
	expect(t.reads({ ...fields, limit: 1_500_000 }, ctx, fields)).toStartWith("a $15,000.00 credit line");
	expect(t.brief(fields)).toBe("$10,000.00 limit");
	expect(parseFields(t, { ...raw, cashLimit: "", statementDay: "", dueDay: "", minimum: "" }, roles)).toMatchObject({ cashLimit: null, statementDay: null, dueDay: null, minimum: "" });
	expect(() => parseFields(t, { ...raw, limit: "" }, roles)).toThrow("Give the limit");
	expect(() => parseFields(t, { ...raw, holder: "1" }, roles)).toThrow("Granted by and Held by are different roles.");
	expect(() => parseFields(t, { ...raw, cashLimit: "20,000" }, roles)).toThrow("The cash advance limit is at most the limit.");
	expect(() => parseFields(t, { ...raw, dueDay: "32" }, roles)).toThrow("A day of the month is from 1 to 31.");
	expect(() => parseFields(t, { ...raw, statementDay: "0" }, roles)).toThrow("A day of the month is from 1 to 31.");
	// It has no payments of its own: its type says where they are.
	expect(t.summary).toContain("variable commitment schedule");
});

test("a number or ID is kept exactly as written; one the person hides reads as its last four characters", () => {
	const t = termType("identifier")!;
	const fields = parseFields(t, { value: "  4417 2290-6031 ", hidden: true }, []);
	expect(fields).toEqual({ value: "4417 2290-6031", hidden: true });
	expect(formatFields(t, fields, [])).toEqual({ value: "4417 2290-6031", hidden: true });
	const ctx = { roles: [], count: () => 0 };
	expect(t.reads(fields, ctx)).toBe("··6031");
	expect(t.brief(fields)).toBe("··6031");
	// Only on the person's own screen, once they chose Show.
	expect(t.reads(fields, { ...ctx, reveal: true })).toBe("4417 2290-6031");
	expect(t.brief(fields, true)).toBe("4417 2290-6031");
	expect(t.reads({ ...fields, hidden: false }, ctx)).toBe("4417 2290-6031");
	expect(maskNumber("1234567")).toBe("··4567");
	expect(maskNumber("12345")).toBe("··2345");
	expect(maskNumber("1234")).toBe("····");
	expect(maskNumber("A1")).toBe("··");
	// What a service answers: the mask, and the value only when it isn't hidden.
	expect(t.answer!(fields)).toEqual({ masked: "··6031", hidden: true, value: null });
	expect(t.answer!({ ...fields, hidden: false })).toEqual({ masked: "··6031", hidden: false, value: "4417 2290-6031" });
	expect(t.hides!(fields)).toBe(true);
	expect(t.hides!({ ...fields, hidden: false })).toBe(false);
	expect(t.initial([], "USD", "2027-01-01")).toEqual({ value: "", hidden: true });
	expect(() => parseFields(t, { value: "  ", hidden: true }, [])).toThrow("Give the number or ID.");
	expect(() => parseFields(t, { value: "9".repeat(101), hidden: false }, [])).toThrow("at most 100 characters");
	expect(parseFields(t, { value: "9".repeat(100), hidden: false }, []).value).toHaveLength(100);
});

test("a deposit: who holds it and who paid it, refundable or not, and an optional due date", () => {
	const raw = { holder: "1", payer: "2", amount: { minor: 400_000, currency: "EUR" }, currency: "EUR", refundable: true, due: "2026-01-01" };
	const fields = roundTrip("deposit", raw);
	expect(fields).toEqual({ holder: 1, payer: 2, amount: 400_000, currency: "EUR", refundable: true, returnDays: null, due: "2026-01-01" });
	const t = termType("deposit")!;
	const ctx = { roles: [{ id: 1, name: "Landlord" }, { id: 2, name: "Tenant" }], count: (r: number) => (r === 2 ? 2 : 1) };
	expect(t.reads(fields, ctx)).toBe("Landlord holds a refundable €4,000.00 deposit from Tenants, due Jan 1, 2026");
	expect(t.brief(fields)).toBe("€4,000.00, refundable");
	const kept = roundTrip("deposit", { ...raw, amount: "500", refundable: false, due: "" });
	expect(t.reads(kept, ctx)).toBe("Landlord holds a non-refundable €500.00 deposit from Tenants");
	expect(t.reads(kept, ctx, fields)).toBe("a non-refundable €500.00 deposit");
	// A refundable one can say within how many days of the arrangement's end it comes back.
	const back = roundTrip("deposit", { ...raw, returnDays: "30" });
	expect(back.returnDays).toBe(30);
	expect(t.reads(back, ctx)).toBe("Landlord holds a refundable €4,000.00 deposit from Tenants, due Jan 1, 2026, returned within 30 days of its end");
	expect(t.reads({ ...back, returnDays: 0 }, ctx)).toEndWith("returned the day it ends");
	expect(roundTrip("deposit", { ...raw, refundable: false, returnDays: "30" }).returnDays).toBeNull();
	expect(() => parseFields(t, { ...raw, returnDays: "400" }, ROLES)).toThrow("returned within 0 to 365 days");
	expect(() => parseFields(t, { ...raw, amount: "" }, ROLES)).toThrow("Give the deposit's amount.");
	expect(() => parseFields(t, { ...raw, payer: "1" }, ROLES)).toThrow("Held by and Paid by are different roles.");
});

test("pay: who pays whom how much per year, month, week, day or hour, gross or net, how often and for how many hours", () => {
	const raw = { payer: "1", payee: "2", amount: "96,000", currency: "USD", per: "year", quoted: "gross", hours: "40", paid: { freq: "monthly", interval: 1 }, extras: "" };
	const fields = roundTrip("pay", raw);
	expect(fields).toEqual({ payer: 1, payee: 2, amount: 9_600_000, currency: "USD", per: "year", quoted: "gross", hours: "40", paid: { freq: "monthly", interval: 1 }, extras: "" });
	const t = termType("pay")!;
	const ctx = { roles: [{ id: 1, name: "Employer" }, { id: 2, name: "Employee" }], count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Employer pays Employee $96,000.00 a year gross, paid monthly, for 40 hours a week");
	expect(t.brief(fields)).toBe("$96,000.00 a year gross");
	// Hours are exact decimal text, the repeat and the hours may be left out, and what comes with it is the contract's words.
	const hourly = roundTrip("pay", { ...raw, amount: "45", per: "hour", quoted: "net", hours: "37,50", paid: null, extras: " 13th month,  bonus up to 10% " });
	expect(hourly).toMatchObject({ amount: 4_500, per: "hour", quoted: "net", hours: "37.5", paid: null, extras: "13th month, bonus up to 10%" });
	expect(t.reads(hourly, ctx)).toBe("Employer pays Employee $45.00 an hour net, for 37.5 hours a week; also 13th month, bonus up to 10%");
	expect(roundTrip("pay", { ...raw, hours: "" }).hours).toBeNull();
	// A later segment (a raise) reads as what changed.
	expect(t.reads({ ...fields, amount: 10_200_000 }, ctx, fields)).toBe("$102,000.00 a year gross, paid monthly, for 40 hours a week");
	expect(() => parseFields(t, { ...raw, amount: "" }, ROLES)).toThrow("Give the amount it pays.");
	expect(() => parseFields(t, { ...raw, payee: "1" }, ROLES)).toThrow("Paid by and Paid to are different roles.");
	expect(() => parseFields(t, { ...raw, quoted: "" }, ROLES)).toThrow("Choose gross or net");
	expect(() => parseFields(t, { ...raw, hours: "200" }, ROLES)).toThrow("at most 168");
	expect(() => parseFields(t, { ...raw, hours: "0" }, ROLES)).toThrow("more than 0");
	expect(() => parseFields(t, { ...raw, hours: "37.125" }, ROLES)).toThrow("at most two decimals");
	expect(() => t.check({ ...fields, hours: 40 }, ROLES)).toThrow("decimal text");
});

test("a coverage: a limit per claim, per year or in total, or none; a deductible per claim or per year, or none; conditions", () => {
	const raw = { limit: "50,000", limitPer: "claim", deductible: "500", deductiblePer: "claim", currency: "USD", conditions: "" };
	const fields = roundTrip("coverage", raw);
	expect(fields).toEqual({ limit: 5_000_000, limitPer: "claim", deductible: 50_000, deductiblePer: "claim", currency: "USD", conditions: "" });
	const t = termType("coverage")!;
	const ctx = { roles: ROLES, count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("covers up to $50,000.00 per claim, $500.00 deductible");
	expect(t.brief(fields)).toBe("Up to $50,000.00 per claim, $500.00 deductible");
	// It names no role: who insures whom is the arrangement's roles.
	expect(t.fields.some((f) => f.type === "role")).toBe(false);
	const yearly = roundTrip("coverage", { ...raw, limit: "1,000,000", limitPer: "total", deductible: "1,000", deductiblePer: "year", conditions: " Named drivers only " });
	expect(t.reads(yearly, ctx)).toBe("covers up to $1,000,000.00 in total, $1,000.00 deductible per year (Named drivers only)");
	expect(t.reads(roundTrip("coverage", { ...raw, limitPer: "year", deductible: "" }), ctx)).toBe("covers up to $50,000.00 per year");
	// Without a limit or a deductible it keeps no word for what each applies to, and no currency.
	const open = roundTrip("coverage", { ...raw, limit: "", deductible: "" });
	expect(open).toEqual({ limit: null, limitPer: "", deductible: null, deductiblePer: "", currency: "", conditions: "" });
	expect(t.reads(open, ctx)).toBe("covers without a limit");
	expect(t.brief(open)).toBe("Without a limit");
	// The form starts each again per claim.
	expect(formatFields(t, open, ROLES, [], "USD")).toMatchObject({ limitPer: "claim", deductiblePer: "claim", currency: "USD" });
	expect(() => t.check({ ...fields, limitPer: "" }, ROLES)).toThrow("Choose what the limit applies to");
	expect(() => t.check({ ...fields, deductiblePer: "total" }, ROLES)).toThrow("Choose what the deductible applies to");
	expect(() => t.check({ ...fields, limit: 0 }, ROLES)).toThrow("A limit is more than zero.");
});

test("a billing rate: per hour, day, week, month or a fixed fee, invoiced on a repeat or on completion, net N days", () => {
	const raw = { creditor: "1", debtor: "2", amount: "120", currency: "USD", per: "hour", cadence: { freq: "monthly", interval: 1 }, net: "30" };
	const fields = roundTrip("billing-rate", raw);
	expect(fields).toEqual({ creditor: 1, debtor: 2, amount: 12_000, currency: "USD", per: "hour", cadence: { freq: "monthly", interval: 1 }, net: 30 });
	const t = termType("billing-rate")!;
	const ctx = { roles: [{ id: 1, name: "Contractor" }, { id: 2, name: "Client" }], count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Contractor bills Client $120.00 an hour, invoiced monthly, net 30");
	expect(t.brief(fields)).toBe("$120.00 an hour, net 30");
	const fixed = roundTrip("billing-rate", { ...raw, amount: "15,000", per: "fixed", cadence: null, net: "0" });
	expect(t.reads(fixed, ctx)).toBe("Contractor bills Client $15,000.00 as a fixed fee, invoiced on completion, due on receipt");
	const daily = roundTrip("billing-rate", { ...raw, per: "day", net: "" });
	expect(daily.net).toBeNull();
	expect(t.brief(daily)).toBe("$120.00 a day");
	expect(t.brief(roundTrip("billing-rate", { ...raw, amount: "120,000", per: "year", net: "" }))).toBe("$120,000.00 a year");
	expect(() => parseFields(t, { ...raw, net: "400" }, ROLES)).toThrow("from 0 to 365 days");
	expect(() => parseFields(t, { ...raw, per: "" }, ROLES)).toThrow("Choose what the rate is per");
});

test("a notice period: a length, by a role or either party, and what it's for", () => {
	const raw = { length: "60", unit: "days", by: "0", purpose: "termination" };
	const fields = roundTrip("notice-period", raw);
	expect(fields).toEqual({ length: 60, unit: "days", by: null, purpose: "termination", how: "" });
	expect(formatFields(termType("notice-period")!, fields, ROLES).by).toBe("0");
	const t = termType("notice-period")!;
	const ctx = { roles: [{ id: 1, name: "Landlord" }, { id: 2, name: "Tenant" }], count: (r: number) => (r === 2 ? 2 : 1) };
	expect(t.reads(fields, ctx)).toBe("60 days, by either party, to end it");
	expect(t.brief(fields)).toBe("60 days, either party");
	const tenant = roundTrip("notice-period", { length: "1", unit: "months", by: "2", purpose: "non-renewal" });
	expect(t.reads(tenant, ctx)).toBe("1 month, by Tenants, not to renew");
	// `rent-change` keeps its id and reads as any price changing.
	expect(t.reads({ ...tenant, purpose: "rent-change", by: 1 }, ctx)).toBe("1 month, by Landlord, before the price changes");
	expect(t.fields.find((f) => f.id === "purpose")!.options).toContainEqual({ value: "rent-change", label: "A price change" });
	// How it's given, in the contract's words.
	const written = roundTrip("notice-period", { ...raw, how: " in writing,  by certified mail " });
	expect(written.how).toBe("in writing, by certified mail");
	expect(t.reads(written, ctx)).toBe("60 days, by either party, to end it (in writing, by certified mail)");
	// The last day to give it: before the arrangement's end while that's ahead; before the next renewal, unless the renewal gives a day to cancel.
	const on = { today: "2026-12-19", ends: "2027-12-01" };
	expect(noticeDay(fields, on)).toBe("2027-10-02");
	expect(noticeDay(fields, { ...on, ends: "" })).toBe("");
	expect(noticeDay(fields, { ...on, ends: "2026-12-01" })).toBe("");
	expect(noticeDay(tenant, { ...on, nextRenewal: "2027-12-31" })).toBe("2027-11-30");
	expect(noticeDay(tenant, { ...on, nextRenewal: "2027-12-31", cancelBy: "2027-11-01" })).toBe("");
	expect(noticeDay({ ...fields, purpose: "rent-change" }, on)).toBe("");
	const next = (f: Record<string, unknown>, today: string) => t.next!(f, { ...ctx, today, renews: "", ends: "2027-12-01", lastEvent: () => undefined, reading: () => undefined });
	expect(next(fields, "2026-12-19")).toBe("Give notice by Oct 2, 2027.");
	expect(next(fields, "2027-10-02")).toBe("Give notice by Oct 2, 2027.");
	expect(next(fields, "2027-11-01")).toBe("The last day to give notice was Oct 2, 2027.");
	expect(next(fields, "2027-12-02")).toBe("");
	expect(() => parseFields(t, { ...raw, length: "" }, ROLES)).toThrow("Give the notice's length");
	expect(() => parseFields(t, { ...raw, unit: "years" }, ROLES)).toThrow("In is one of days, weeks, months");
});

test("a renewal: automatic or not, its period and notice; the next renewal and the last day to cancel come from Renews", () => {
	const raw = { auto: true, months: "12", notice: "60", noticeUnit: "days" };
	const fields = roundTrip("renewal", raw);
	expect(fields).toEqual({ auto: true, months: 12, notice: 60, noticeUnit: "days" });
	const t = termType("renewal")!;
	const base = { roles: [], count: () => 0, lastEvent: () => undefined, reading: () => undefined };
	// Whole years read as years.
	expect(t.reads(fields, base)).toBe("Renews automatically for 1 year; cancel with 60 days' notice");
	expect(t.reads({ ...fields, notice: 1, noticeUnit: "months" }, base)).toBe("Renews automatically for 1 year; cancel with 1 month's notice");
	expect(t.reads({ ...fields, months: 24 }, base)).toStartWith("Renews automatically for 2 years");
	expect(t.reads({ ...fields, months: 18 }, base)).toStartWith("Renews automatically for 18 months");
	expect(t.brief(fields)).toBe("Automatic, 1 year");
	// The form counts in months or years; the term keeps months.
	expect(formatFields(t, fields, ROLES)).toEqual({ auto: true, months: 1, monthsUnit: "years", notice: 60, noticeUnit: "days" });
	expect(formatFields(t, { ...fields, months: 18 }, ROLES)).toMatchObject({ months: 18, monthsUnit: "months" });
	expect(parseFields(t, { ...raw, months: "2", monthsUnit: "years" }, ROLES).months).toBe(24);
	expect(parseFields(t, { ...raw, months: "18", monthsUnit: "months" }, ROLES).months).toBe(18);
	expect(parseFields(t, t.initial(ROLES, "USD", "2027-01-01"), ROLES)).toEqual({ auto: true, months: 12, notice: null, noticeUnit: "days" });
	expect(() => parseFields(t, { ...raw, months: "51", monthsUnit: "years" }, ROLES)).toThrow("A renewal lasts from 1 month to 50 years.");
	const next = (f: Record<string, unknown>, today: string, renews: string) => t.next!(f, { ...base, today, renews, ends: "" });
	expect(next(fields, "2026-12-19", "2027-12-31")).toBe("Next renewal Dec 31, 2027; last day to cancel Nov 1, 2027.");
	// Past its Renews date, an automatic renewal rolls on by whole periods from it.
	expect(next(fields, "2028-03-01", "2027-12-31")).toBe("Next renewal Dec 31, 2028; last day to cancel Nov 1, 2028.");
	expect(next(fields, "2027-11-15", "2027-12-31")).toBe("Next renewal Dec 31, 2027; the last day to cancel it was Nov 1, 2027.");
	expect(next(fields, "2026-12-19", "")).toBe("Its Renews date says when it next renews.");
	// Not automatic: no notice, and a past Renews date stays past.
	const manual = roundTrip("renewal", { auto: false, months: "", notice: "60", noticeUnit: "days" });
	expect(manual).toEqual({ auto: false, months: null, notice: null, noticeUnit: "" });
	expect(t.reads(manual, base)).toBe("Renews by agreement");
	expect(t.brief(manual)).toBe("By agreement");
	expect(next(manual, "2028-03-01", "2027-12-31")).toBe("It was due to renew Dec 31, 2027.");
	expect(next(manual, "2026-03-01", "2027-12-31")).toBe("Next renewal Dec 31, 2027.");
	expect(() => parseFields(t, { ...raw, months: "" }, ROLES)).toThrow("Say how long each renewal lasts.");
});

test("a service interval: a repeat, a reading, or both; next due from the last time it happened and the reading then", () => {
	const raw = { what: " Car service ", recurrence: { freq: "monthly", interval: 12 }, quantity: "Odometer", every: "10,000", unit: "mi", responsible: "1" };
	const fields = roundTrip("service-interval", raw);
	expect(fields).toEqual({ what: "Car service", recurrence: { freq: "monthly", interval: 12 }, quantity: "Odometer", every: 10_000, unit: "mi", from: "", responsible: 1 });
	const t = termType("service-interval")!;
	const ctx = { roles: [{ id: 1, name: "Owner" }], count: () => 1 };
	expect(t.reads(fields, ctx)).toBe("Car service every 12 months or 10,000 mi, by Owner");
	expect(t.brief(fields)).toBe("Every 12 months or 10,000 mi");
	const yearly = roundTrip("service-interval", { ...raw, what: "Boiler inspection", recurrence: { freq: "yearly", interval: 1 }, quantity: "", every: "", unit: "" });
	expect(t.reads(yearly, ctx)).toBe("Boiler inspection yearly, by Owner");
	const reading = roundTrip("service-interval", { ...raw, recurrence: null, unit: "" });
	expect(t.reads(reading, ctx)).toBe("Car service every 10,000 on the odometer, by Owner");
	expect(() => parseFields(t, { ...raw, recurrence: null, quantity: "" , every: ""}, ROLES)).toThrow("Say how often it's due: a repeat, a reading, or both.");
	expect(() => parseFields(t, { ...raw, every: "" }, ROLES)).toThrow("Say every how much of Odometer it's due.");
	expect(() => parseFields(t, { ...raw, quantity: "" }, ROLES)).toThrow("Say which reading Every counts");
	expect(() => parseFields(t, { ...raw, what: "" }, ROLES)).toThrow("Say what's due");
	// Next due: from the last time, by the date and the reading then, whichever comes first.
	const readings = [
		{ value: 71_000, unit: "mi", date: "2026-03-01" },
		{ value: 75_500, unit: "mi", date: "2026-11-30" },
	];
	const next = (f: Record<string, unknown>, today: string, last: string | undefined) =>
		t.next!(f, { ...ctx, today, renews: "", ends: "", lastEvent: () => last, reading: (_q, on) => readings.filter((r) => !on || r.date <= on).at(-1) });
	expect(next(fields, "2026-12-19", "2026-03-04")).toBe("Next due: Mar 4, 2027 or at 81,000 mi, whichever comes first (last Mar 4, 2026; now 75,500 mi).");
	expect(next(fields, "2027-03-05", "2026-03-04")).toStartWith("Due now: Mar 4, 2027 or at 81,000 mi");
	expect(next({ ...fields, every: 4_000 }, "2026-12-19", "2026-03-04")).toStartWith("Due now:");
	expect(next(yearly, "2026-12-19", "2026-03-04")).toBe("Next due: Mar 4, 2027 (last Mar 4, 2026).");
	// Nothing recorded yet: only the rule.
	expect(next(fields, "2026-12-19", undefined)).toBe("");
	// Until it has happened, it counts from the day the person gives: the repeat's next date after it, and the reading then plus Every.
	const counted = roundTrip("service-interval", { ...raw, from: "2026-03-10" });
	expect(counted.from).toBe("2026-03-10");
	expect(next(counted, "2026-12-19", undefined)).toBe("Next due: Mar 10, 2027 or at 81,000 mi, whichever comes first (counted from Mar 10, 2026; now 75,500 mi).");
	// No reading on or before that day: it starts at 0.
	expect(next({ ...counted, from: "2021-05-14", every: 100_000 }, "2026-12-19", undefined)).toBe("Next due: May 14, 2022 or at 100,000 mi, whichever comes first (counted from May 14, 2021; now 75,500 mi).".replace("Next due", "Due now"));
	// Once it has happened, the last time counts.
	expect(next(counted, "2026-12-19", "2026-06-01")).toContain("(last Jun 1, 2026;");
	expect(() => parseFields(t, { ...raw, from: "2026-02-30" }, ROLES)).toThrow("isn't a date");
});

test("World finds a service's last time and readings on the arrangement's subject, and a term of any type changes from a date", () => {
	const owner = w.selfId();
	const car = w.addThing({ name: "Grey van", kind: kindId("Vehicle") }).id;
	const garage = w.addThing({ name: "Ridge Garage", kind: kindId("Organization") }).id;
	const a = w.addArrangement({ kind: akindId("Service"), parties: [[garage], [car]], name: "Van servicing" });
	const [provider] = w.roles(a);
	const t = w.addTerm({ arrangement: a.id, type: "service-interval", name: "Service", fields: { what: "Van service", recurrence: { freq: "monthly", interval: 12 }, quantity: "odometer", every: 10_000, unit: "", responsible: provider.id } });
	expect(w.termNext(t)).toBe("");
	w.addMeasurement({ thing: car, quantity: "Odometer", value: "40,000", unit: "km", date: "2026-02-01" });
	w.addMeasurement({ thing: car, quantity: "Odometer", value: "47,250", unit: "km", date: "2026-12-01" });
	// An event about something else, or titled otherwise, doesn't count.
	w.addEvent({ title: "Van service", date: "2026-05-01", involved: [owner] });
	w.addEvent({ title: "Tyres", date: "2026-03-01", involved: [car] });
	expect(w.termNext(t)).toBe("");
	w.addEvent({ title: "Annual van service at Ridge", date: "2026-02-10", involved: [car, garage] });
	expect(w.termNext(t)).toBe("Next due: Feb 10, 2027 or at 50,000 km, whichever comes first (last Feb 10, 2026; now 47,250 km).");
	expect(w.quantityNames()).toEqual(["Odometer"]);
	expect(w.quantityUnit("odometer")).toBe("km");
	// Change from a date works for every type: an interest rate going variable.
	const loan = w.addArrangement({ kind: akindId("Loan"), parties: [[garage], [owner]], name: "Van loan" });
	const [lender, borrower] = w.roles(loan);
	const rate = (f: Record<string, unknown>) => ({ debtor: borrower.id, creditor: lender.id, rate: "5.5", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly", ...f });
	const r = w.addTerm({ arrangement: loan.id, type: "interest-rate", fields: rate({}) });
	expect(r.name).toBe("Interest rate");
	w.changeTermFrom(r.id, "2027-06-01", rate({ rate: "4.9", rateType: "variable", index: "Prime − 1%" }));
	expect(w.termWords(w.term(r.id)!)).toBe("Interest rate: Borrower pays Lender 5.5% fixed APR, compounded monthly; 4.9% variable APR (Prime − 1%) from Jun 1, 2027");
	expect(w.termBrief(w.term(r.id)!)).toBe("5.5% fixed APR");
	expect(() => w.addTerm({ arrangement: loan.id, type: "interest-rate", fields: rate({ rate: "6.250" }) })).toThrow("decimal text such as 6.25");
});

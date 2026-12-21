// Shares within a role and typed terms of an arrangement, on the model: their checks, how changes
// over time are kept, how they read, and how they follow a kind's roles.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseShare, shareWords, World, type Arrangement } from "../src/model";
import { Store } from "../src/store";
import { formatFields, moneyText, moneyWords, parseFields, parseMoney, pluralNoun, termType } from "../src/terms";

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
	return { debtor: tenant.id, creditor: landlord.id, variable: false, amount, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01", ...extra };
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
	w.changeTemplate(own.id, own.roles[0].id, { shares: false, owns: false });
	w.setRole(a.id, own.roles[0].id, [w.selfId(), w.things().find((t) => t.name === "Sam")!.id]);
	expect(w.arrangement(a.id)!.assignments.filter((s) => s.share !== undefined)).toHaveLength(2);
	w.changeTemplate(own.id, own.roles[0].id, { shares: true, owns: true });
	// A new kind's roles don't share.
	expect(w.addArrangementKind({ name: "Fostering" }).roles.every((r) => !r.shares && !r.owns)).toBe(true);
});

test("money is parsed exactly in a currency's minor units and read back in words", () => {
	expect(parseMoney("2,000", "EUR")).toBe(200_000);
	expect(parseMoney("€ 84.5", "EUR")).toBe(8_450);
	expect(parseMoney("84 EUR", "EUR")).toBe(8_400);
	expect(parseMoney("1 200", "JPY")).toBe(1_200);
	expect(parseMoney("12.345", "KWD")).toBe(12_345);
	expect(parseMoney("", "EUR")).toBeNull();
	expect(() => parseMoney("12.345", "EUR")).toThrow("at most 2 decimals");
	expect(() => parseMoney("12.5", "JPY")).toThrow("whole number in JPY");
	expect(() => parseMoney("lots", "EUR")).toThrow("positive number");
	expect(() => parseMoney("5", "XXX")).toThrow("isn't one of the currencies");
	expect(moneyText(200_050, "EUR")).toBe("2000.50");
	expect(moneyText(200_000, "EUR")).toBe("2000");
	expect(moneyWords(200_000, "EUR")).toBe("€2,000");
	expect(moneyWords(8_450, "USD")).toBe("$84.50");
	expect(pluralNoun("Tenant")).toBe("Tenants");
	expect(pluralNoun("Beneficiary")).toBe("Beneficiaries");
});

test("a commitment schedule's fields are checked by its type: two different roles, an amount or a variable one", () => {
	const type = termType(SCHEDULE)!;
	const roles = [
		{ id: 1, name: "Landlord" },
		{ id: 2, name: "Tenant" },
	];
	const raw = { debtor: "2", creditor: "1", variable: false, amount: "2,000", estimate: "", currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01" };
	const fields = parseFields(type, raw, roles);
	expect(fields).toEqual({ debtor: 2, creditor: 1, variable: false, amount: 200_000, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2027-01-01" });
	expect(formatFields(type, fields, roles)).toEqual({ ...raw, amount: "2000" });
	expect(() => parseFields(type, { ...raw, creditor: "2" }, roles)).toThrow("Pays and Receives are different roles.");
	expect(() => parseFields(type, { ...raw, amount: "" }, roles)).toThrow("Give the amount, or mark it variable.");
	expect(() => parseFields(type, { ...raw, due: "2027-02-30" }, roles)).toThrow("isn't a date");
	expect(() => parseFields(type, { ...raw, recurrence: { freq: "hourly", interval: 1 } }, roles)).toThrow("Repeats: freq");
	// Variable: the amount is left out, the estimate is optional; typed text is read as a rule.
	expect(parseFields(type, { ...raw, variable: true, amount: "999", estimate: "", recurrence: "every 3 months" }, roles)).toMatchObject({ variable: true, amount: null, estimate: null, recurrence: { freq: "monthly", interval: 3 } });
	expect(parseFields(type, { ...raw, variable: true, estimate: "150" }, roles)).toMatchObject({ estimate: 15_000 });
	expect(parseFields(type, { ...raw, recurrence: null }, roles).recurrence).toBeNull();
});

test("a term's timeline: a change from a day adds a segment, a correction rewrites one, and each revision is kept", () => {
	const lease = w.addArrangement({ kind: akindId("Lease"), parties: [[w.selfId()], [person("Robin"), person("Jo")], [home("Oak house")]], name: "Oak lease" });
	const t = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: " Rent ", fields: rent(lease) });
	expect(t).toMatchObject({ name: "Rent", arrangement: lease.id, timeline: [{ from: "", until: "" }] });
	expect(w.termWords(t)).toBe("Rent: Tenants pay Landlord €2,000 monthly from Jan 1, 2027");
	// Rent rises from Mar 1: a new segment, its revision valid from that day.
	nextDay();
	w.changeTermFrom(t.id, "2027-03-01", rent(lease, 210_000));
	const now = () => w.term(t.id)!;
	expect(now().timeline.map((s) => [s.from, s.until, s.fields.amount])).toEqual([
		["", "2027-03-01", 200_000],
		["2027-03-01", "", 210_000],
	]);
	expect(w.timelineWords(now())).toBe("Tenants pay Landlord €2,000 monthly from Jan 1, 2027; €2,100 from Mar 1, 2027");
	const revs = w.store.revisions<any>(t.id);
	expect(revs.map((r) => [r.validFrom, r.state.timeline.length])).toEqual([
		[null, 1],
		["2027-03-01", 2],
	]);
	// What was known when stays: the first revision still says €2,000 throughout.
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
	expect(w.termWords(deposit)).toBe("Deposit: Tenant pays Landlord €4,000 once on Jan 1, 2027");
	const bills = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: "", fields: rent(lease, 0, { variable: true, amount: null, estimate: 15_000 }) });
	expect(bills.name).toBe("Commitment schedule");
	expect(w.timelineWords(bills)).toBe("Tenant pays Landlord a variable amount (about €150) monthly from Jan 1, 2027");
	w.changeTermFrom(bills.id, "2027-06-01", rent(lease, 0, { variable: true, amount: null, estimate: null, recurrence: { freq: "monthly", interval: 3 } }));
	expect(w.timelineWords(w.term(bills.id)!)).toBe("Tenant pays Landlord a variable amount (about €150) monthly from Jan 1, 2027; a variable amount every 3 months from Jun 1, 2027");
	expect(() => w.addTerm({ arrangement: lease.id, type: "notice-period", fields: {} })).toThrow('"notice-period" isn\'t a kind of term World knows.');
	expect(() => w.addTerm({ arrangement: 9999, type: SCHEDULE, fields: {} })).toThrow("no longer here");
});

test("terms follow their kind's roles: a kind change maps them by name, and a role a term names can't go", () => {
	const lease = w.addArrangement({ kind: akindId("Lease"), parties: [[w.selfId()], [person("Robin")], [home("Oak house")]] });
	const t = w.addTerm({ arrangement: lease.id, type: SCHEDULE, name: "Rent", fields: rent(lease) });
	const leaseKind = w.arrangementKindNamed("Lease")!;
	// Removing a role a term names is refused, naming the term.
	expect(() => w.removeTemplate(leaseKind.id, leaseKind.roles[1].id)).toThrow("Rent on Me rents to Robin names Tenant: change or delete that term first.");
	expect(() => w.setRoles(leaseKind.id, [leaseKind.roles[0], leaseKind.roles[2]])).toThrow("names Tenant");
	// Renaming one is fine: terms name roles by id.
	w.changeTemplate(leaseKind.id, leaseKind.roles[1].id, { name: "Resident" });
	expect(w.termWords(w.term(t.id)!)).toBe("Rent: Resident pays Landlord €2,000 monthly from Jan 1, 2027");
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
	expect(w.termWords(w.term(t.id)!)).toBe("Rent: Resident pays Landlord €2,000 monthly from Jan 1, 2027");
	// One without a role of that name is refused, naming the term.
	const service = w.arrangementKindNamed("Service")!.id;
	expect(() => w.setArrangementKind(lease.id, service, true)).toThrow("Rent names Resident, which Service has no place for: change or delete that term first.");
	expect(w.arrangement(lease.id)!.kind).toBe(rental.id);
	// Deleting the arrangement deletes its terms.
	w.deleteArrangement(lease.id);
	expect(w.term(t.id)).toBeUndefined();
});

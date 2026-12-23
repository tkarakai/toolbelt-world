import { DEFAULT_PREFERENCES } from "@toolbelt/sdk";
import { setPreferences } from "../src/format";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDate, checkPath, KIND, measured, parseNumber, pluralName, pluralVerb, selfVerb, World } from "../src/model";
import { Invalid, Store } from "../src/store";

/** A kind's or an arrangement kind's id by its name. */
const kindId = (w: World, name: string) => w.kindNamed(name)!.id;
const akindId = (w: World, name: string) => w.arrangementKindNamed(name)!.id;


let dir: string;
let w: World;
let clock = Date.parse("2026-12-19T12:00:00");
beforeEach(() => {
	clock = Date.parse("2026-12-19T12:00:00");
	dir = mkdtempSync(join(tmpdir(), "world-model-"));
	w = new World(new Store(join(dir, "world.sqlite")), () => clock++);
});
afterEach(() => {
	w.store.close();
	rmSync(dir, { recursive: true, force: true });
});

test("Me is made once and kept; it can be renamed but not archived or deleted, and found as me", () => {
	const me = w.selfId();
	expect(w.selfId()).toBe(me);
	expect(w.thing(me)).toMatchObject({ name: "Me", kind: kindId(w, "Person") });
	w.changeThing(me, { name: "Tamsin" });
	expect(w.thing(me)!.name).toBe("Tamsin");
	expect(() => w.changeThing(me, { archived: true })).toThrow("can't be archived");
	expect(() => w.deleteThing(me)).toThrow("can't be deleted");
	w.store.close();
	w = new World(new Store(join(dir, "world.sqlite")));
	expect(w.selfId()).toBe(me);
});

test("names are tidied and checked; kinds must be there", () => {
	expect(w.addThing({ name: "  Dr.   Kim ", kind: kindId(w, "Person") }).name).toBe("Dr. Kim");
	expect(() => w.addThing({ name: "   ", kind: kindId(w, "Person") })).toThrow(Invalid);
	expect(() => w.addThing({ name: "x".repeat(201), kind: kindId(w, "Person") })).toThrow("at most 200");
	expect(() => w.addThing({ name: "Rock", kind: 9999 })).toThrow("That kind is no longer here.");
});

test("a new World starts with kinds and kinds of arrangement, once, in order, and no Other", () => {
	expect(w.kinds().map((k) => k.name)).toEqual(["Person", "Organization", "Home", "Vehicle", "Pet", "Device", "Place"]);
	expect(w.kindNamed("  person ")).toMatchObject({ plural: "People", color: "blue", icon: "user" });
	const insurance = w.arrangementKindNamed("insurance")!;
	expect(insurance.verb).toBe("insures");
	expect(insurance.roles).toEqual([
			{ id: 1, name: "Insurer", participation: "participant", kinds: [kindId(w, "Organization")], shares: false, owns: false, part: "insurer" },
			{ id: 2, name: "Insured", participation: "subject", kinds: [], shares: false, owns: false, part: "insured" },
			{ id: 3, name: "Policyholder", participation: "participant", kinds: [kindId(w, "Person"), kindId(w, "Organization")], shares: false, owns: false, part: "policyholder" },
		]);
		// Ownership's Owner holds shares of what it owns: the one default that does.
		expect(w.arrangementKindNamed("Ownership")!.roles.map((r) => [r.name, r.shares, r.owns])).toEqual([
			["Owner", true, true],
			["Owned", false, false],
		]);
	expect(w.arrangementKinds().some((k) => k.name === "Other")).toBe(false);
	w.store.close();
	w = new World(new Store(join(dir, "world.sqlite")));
	expect(w.kinds()).toHaveLength(7);
	expect(w.arrangementKinds()).toHaveLength(14);
});

test("family kinds: partners share one role and read together; a parent reads in the first person; a family is assembled from the two", () => {
	const person = kindId(w, "Person");
	const [sam, zoe, ilona] = ["Sam", "Zoe", "Ilona"].map((name) => w.addThing({ name, kind: person }).id);
	const me = w.selfId();
	const kind = (name: string) => w.arrangementKindNamed(name)!;
	expect(["Partnership", "Parenthood"].map((n) => [kind(n).verb, kind(n).roles.map((r) => [r.name, r.participation, r.kinds])])).toEqual([
		["are partners", [["Partner", "participant", [person]]]],
		["is a parent of", [["Parent", "participant", [person]], ["Child", "participant", [person]]]],
	]);
	// One role, two or more in it: what they are together, the verb as written.
	const partners = w.addArrangement({ kind: kind("Partnership").id, parties: [[me, sam]] });
	expect(w.title(partners)).toBe("Sam and I are partners");
	// No kind for a family as a whole: it is its partnerships and who is a parent of whom.
	expect(w.arrangementKindNamed("Family")).toBeUndefined();
	// One alone in it has nobody to be it with: it reads as its kind.
	expect(w.title(w.addArrangement({ kind: kind("Partnership").id, parties: [[sam]] }))).toBe("Partnership: Sam");
	// Parents: one, several, and the person alone.
	const parents = w.addArrangement({ kind: kind("Parenthood").id, parties: [[sam], [zoe]] });
	expect(w.title(parents)).toBe("Sam is a parent of Zoe");
	w.setRole(parents.id, 1, [sam, me]);
	expect(w.title(w.arrangement(parents.id)!)).toBe("Sam and I are parents of Zoe");
	expect(w.title(w.addArrangement({ kind: kind("Parenthood").id, parties: [[ilona], [me]] }))).toBe("Ilona is a parent of me");
	expect(w.title(w.addArrangement({ kind: kind("Parenthood").id, parties: [[me], [zoe]] }))).toBe("I am a parent of Zoe");
	// A family of four is two arrangements, and each generation up is one more.
	const robin = w.addThing({ name: "Robin", kind: person }).id;
	expect(w.title(w.addArrangement({ kind: kind("Parenthood").id, parties: [[me, sam], [robin, zoe]] }))).toBe("Sam and I are parents of Robin and Zoe");
	expect(w.title(w.addArrangement({ kind: kind("Parenthood").id, parties: [[ilona], [me, sam]] }))).toBe("Ilona is a parent of Sam and me");
	// A role takes people only.
	const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }).id;
	expect(() => w.addArrangement({ kind: kind("Partnership").id, parties: [[me, car]] })).toThrow("Partner takes person: Blue hatchback is vehicle.");
});

test("the person alone reads in the first person: I own, I am a member of", () => {
	const gym = w.addThing({ name: "City Gym", kind: kindId(w, "Organization") }).id;
	const me = w.selfId();
	expect(w.title(w.addArrangement({ kind: w.arrangementKindNamed("Membership")!.id, parties: [[me], [gym]] }))).toBe("I am a member of City Gym");
	expect(w.title(w.addArrangement({ kind: w.arrangementKindNamed("Ownership")!.id, parties: [[me], [gym]] }))).toBe("I own City Gym");
	expect(["owns", "is a member of", "was insured by", "has", "cares for"].map(selfVerb)).toEqual(["own", "am a member of", "was insured by", "have", "care for"]);
	expect(["Partner", "Party", "Witness", "Relative", "Child"].map(pluralName)).toEqual(["Partners", "Parties", "Witnesses", "Relatives", "Children"]);
});

test("a new World's Loan has a servicer and what secures it; Bank account and Credit card are kinds of arrangement", () => {
	const org = kindId(w, "Organization");
	const person = kindId(w, "Person");
	expect(w.arrangementKinds().map((k) => k.name)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "Bank account", "Credit card", "Partnership", "Parenthood"]);
	expect(w.arrangementKindNamed("Loan")!.roles.map((r) => [r.id, r.name, r.participation, r.kinds])).toEqual([
		[1, "Lender", "participant", []],
		[2, "Borrower", "participant", []],
		[3, "Servicer", "participant", [org]],
		[4, "Secured by", "subject", []],
	]);
	const account = w.arrangementKindNamed("bank account")!;
	expect([account.verb, account.color, account.icon]).toEqual(["holds an account for", "lime", "wallet"]);
	expect(account.roles).toEqual([
		{ id: 1, name: "Bank", participation: "participant", kinds: [org], shares: false, owns: false, part: "institution" },
		{ id: 2, name: "Account holder", participation: "participant", kinds: [person, org], shares: false, owns: false, part: "holder" },
	]);
	const card = w.arrangementKindNamed("Credit card")!;
	expect([card.verb, card.color, card.icon]).toEqual(["issues a card to", "pink", "credit-card"]);
	expect(card.roles.map((r) => [r.name, r.participation, r.kinds, r.shares, r.owns])).toEqual([
		["Issuer", "participant", [org], false, false],
		["Cardholder", "participant", [person, org], false, false],
	]);
	// Each default kind has a color and an icon of its own, among the kinds of arrangement and the kinds of thing alike.
	const all = [...w.kinds(), ...w.arrangementKinds()];
	for (const k of [account, card]) {
		expect(all.filter((x) => x.color === k.color)).toHaveLength(1);
		expect(all.filter((x) => x.icon === k.icon)).toHaveLength(1);
	}
	// They read as English does.
	const bank = w.addThing({ name: "Harbor Bank", kind: org }).id;
	expect(w.title(w.addArrangement({ kind: account.id, parties: [[bank], [w.selfId()]] }))).toBe("Harbor Bank holds an account for me");
	expect(w.title(w.addArrangement({ kind: card.id, parties: [[bank], [w.selfId()]] }))).toBe("Harbor Bank issues a card to me");
});

test("kinds are the person's: added with a free color, renamed, reordered, deleted by moving their things", () => {
	const boat = w.addKind({ name: " Boat " });
	expect(boat).toMatchObject({ name: "Boat", icon: "shapes", order: 8 });
	expect(w.kinds().filter((k) => k.color === boat.color)).toHaveLength(1);
	expect(() => w.addKind({ name: "boat" })).toThrow("There's a kind named Boat already.");
	expect(() => w.changeKind(boat.id, { color: "plaid" as never })).toThrow("isn't a color");
	expect(() => w.changeKind(boat.id, { icon: "rocket-launcher" })).toThrow("isn't one of the icons");
	w.changeKind(boat.id, { name: "Boat", plural: "Boats", icon: "sailboat", color: "cyan" });
	w.reorder(KIND, boat.id, kindId(w, "Vehicle"));
	expect(w.kinds().map((k) => k.name).slice(2, 5)).toEqual(["Home", "Boat", "Vehicle"]);
	w.reorder(KIND, boat.id, null);
	expect(w.kinds().at(-1)!.name).toBe("Boat");
	const dinghy = w.addThing({ name: "Dinghy", kind: boat.id });
	expect(() => w.deleteKind(boat.id)).toThrow("Choose the kind its thing moves to.");
	const gone = w.deleteKind(boat.id, kindId(w, "Vehicle"))!;
	expect(gone.moved.map((t) => t.id)).toEqual([dinghy.id]);
	expect(w.thing(dinghy.id)!.kind).toBe(kindId(w, "Vehicle"));
	expect(w.kind(boat.id)).toBeUndefined();
});

test("deleting a kind puts the kind its things move to in the roles that took it; the last kind stays", () => {
	const org = kindId(w, "Organization");
	const person = kindId(w, "Person");
	expect(w.deleteKind(org, person)!.moved).toEqual([]);
	expect(w.arrangementKindNamed("Insurance")!.roles[0].kinds).toEqual([person]);
	for (const k of w.kinds().slice(1)) w.deleteKind(k.id, w.kinds()[0].id);
	expect(() => w.deleteKind(w.kinds()[0].id)).toThrow("at least one kind");
});

test("kinds of arrangement are the person's: verb, roles to start from, and deleting by moving", () => {
	const loan = w.arrangementKindNamed("Loan")!;
	const club = w.addArrangementKind({ name: "Club", verb: "hosts" });
	expect(club.roles.map((r) => r.name)).toEqual(["Party", "Subject"]);
	w.changeTemplate(club.id, 1, { name: "Club" });
	w.addTemplate(club.id, { name: "Member", participation: "participant", kinds: [kindId(w, "Person")] });
	expect(() => w.addTemplate(club.id, { name: "member", participation: "participant", kinds: [] })).toThrow("There's a role named Member already.");
	w.moveTemplate(club.id, 3, 2);
	expect(w.arrangementKind(club.id)!.roles.map((r) => r.name)).toEqual(["Club", "Member", "Subject"]);
	w.removeTemplate(club.id, 2);
	expect(w.arrangementKind(club.id)!.roles.map((r) => r.name)).toEqual(["Club", "Member"]);
	expect(() => w.changeArrangementKind(club.id, { verb: "x".repeat(61) })).toThrow();
	const me = w.selfId();
	const a = w.addArrangement({ kind: club.id, parties: [[], [me]] });
	expect(() => w.deleteArrangementKind(club.id)).toThrow();
	const gone = w.deleteArrangementKind(club.id, loan.id)!;
	expect(gone.moved.map((x) => x.id)).toEqual([a.id]);
	// Its roles are its new kind's: Loan has no Member, so Me leaves it.
	expect(w.roles(w.arrangement(a.id)!).map((r) => r.name)).toEqual(["Lender", "Borrower", "Servicer", "Secured by"]);
	expect(w.arrangement(a.id)!.kind).toBe(loan.id);
	expect(w.arrangement(a.id)!.assignments).toEqual([]);
});

test("labels are unique: the name, else with the kind, else with the id too", () => {
	const a = w.addThing({ name: "Jordan", kind: kindId(w, "Person") });
	const b = w.addThing({ name: "Jordan", kind: kindId(w, "Pet") });
	const c = w.addThing({ name: "Jordan", kind: kindId(w, "Pet") });
	const d = w.addThing({ name: "Pepper", kind: kindId(w, "Pet") });
	const labels = w.labels();
	expect([a, b, c, d].map((t) => labels.get(t.id))).toEqual(["Jordan (Person)", `Jordan (Pet ${b.id})`, `Jordan (Pet ${c.id})`, "Pepper"]);
});

test("an arrangement reads by its kind and parties until it has a name of its own", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") });
	const insurer = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") });
	const own = w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id]] });
	const ins = w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[insurer.id], [car.id]], renews: "2027-03-01T09:00" });
	expect(w.title(own)).toBe("I own Blue hatchback");
	expect(w.title(ins)).toBe("Harbor Mutual insures Blue hatchback");
	expect(ins.renews).toBe("2027-03-01");
	w.changeArrangement(ins.id, { name: "Car insurance" });
	expect(w.title(w.arrangement(ins.id)!)).toBe("Car insurance");
	expect(w.arrangementsOf(car.id).map((a) => a.id)).toEqual([own.id, ins.id]);
	expect(w.arrangementsOf(insurer.id).map((a) => a.id)).toEqual([ins.id]);
});

test("an arrangement has its kind's roles, with things that fit them", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") });
	const ins = akindId(w, "Insurance");
	expect(() => w.addArrangement({ kind: ins })).toThrow("Choose who or what is in it: its Insurer or Insured.");
	expect(() => w.addArrangement({ kind: ins, parties: [[me]] })).toThrow("Insurer takes organization: Me is person.");
	expect(() => w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [9999]] })).toThrow("no longer in World");
	expect(() => w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id]], ends: "soon" })).toThrow('Ends isn\'t a date: "soon"');
	expect(() => w.addArrangement({ kind: 9999, parties: [[me]] })).toThrow("Choose its kind.");
	expect(() => w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id], [me]] })).toThrow("Ownership has 2 roles.");
	// Several in a role, and the same one in two roles.
	const sam = w.addThing({ name: "Sam", kind: kindId(w, "Person") }).id;
	const health = w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[], [me, sam], [me]] });
	expect(health.assignments.map((s) => [s.role, s.thing, s.from, s.to, s.added])).toEqual([
		[2, me, "", "", "2026-12-19"],
		[2, sam, "", "", "2026-12-19"],
		[3, me, "", "", "2026-12-19"],
	]);
	expect(w.rolesOf(health, me).map((r) => r.role.name)).toEqual(["Insured", "Policyholder"]);
	expect(w.title(health)).toBe("Insurance: Me and Sam");
	// The kind's roles are its arrangements': a rename shows in every one.
	w.changeTemplate(akindId(w, "Insurance"), 2, { name: "Covered" });
	expect(w.rolesOf(w.arrangement(health.id)!, sam).map((r) => r.role.name)).toEqual(["Covered"]);
	expect(() => checkDate("2027-02-30", "Starts")).toThrow("isn't a date");
	expect(checkDate("2028-02-29T08:00", "Starts")).toBe("2028-02-29");
});

test("an arrangement's verb reads for several", () => {
	expect(["owns", "insures", "cares for", "is a member of", "services", "employs", "rents to", "watches", "carries", "pays"].map(pluralVerb)).toEqual([
		"own", "insure", "care for", "are members of", "service", "employ", "rent to", "watch", "carry", "pay",
	]);
});

test("a role's pills: added today come in from its start; taken out end yesterday, or go when a correction", () => {
	const me = w.selfId();
	const sam = w.addThing({ name: "Sam", kind: kindId(w, "Person") }).id;
	const house = w.addThing({ name: "House", kind: kindId(w, "Home") }).id;
	const own = w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [house]] });
	// The same day: corrections, with no dates.
	w.setRole(own.id, 1, [me, sam]);
	expect(w.inRole(w.arrangement(own.id)!, 1)).toEqual([me, sam]);
	expect(w.arrangement(own.id)!.assignments.find((s) => s.thing === sam)!.from).toBe("");
	w.setRole(own.id, 1, [me]);
	expect(w.arrangement(own.id)!.assignments.map((s) => s.thing)).toEqual([me, house]);
	// Days later: changes in the world, kept with their dates.
	clock = Date.parse("2027-01-10T12:00:00");
	w.setRole(own.id, 1, [me, sam]);
	expect(w.arrangement(own.id)!.assignments.find((s) => s.thing === sam)).toMatchObject({ from: "2027-01-10", to: "" });
	clock = Date.parse("2027-02-01T12:00:00");
	w.setRole(own.id, 1, [sam]);
	const a = w.arrangement(own.id)!;
	expect(a.assignments.find((s) => s.thing === me)).toMatchObject({ from: "", to: "2027-01-31" });
	expect(w.inRole(a, 1)).toEqual([sam]);
	expect(w.inRole(a, 1, true)).toEqual([me, sam]);
	expect(w.rolesOf(a, me)).toEqual([expect.objectContaining({ current: false })]);
	// Dates checked; deleting one is for mistakes.
	const mine = a.assignments.find((s) => s.thing === me)!;
	expect(() => w.changeAssignment(own.id, mine.id, { from: "2027-02-01" })).toThrow("Until can't be before From.");
	w.changeAssignment(own.id, mine.id, { from: "2020-06-01" });
	expect(w.arrangement(own.id)!.assignments.find((s) => s.id === mine.id)!.from).toBe("2020-06-01");
	w.deleteAssignment(own.id, mine.id);
	expect(w.inRole(w.arrangement(own.id)!, 1, true)).toEqual([sam]);
	expect(() => w.setRole(own.id, 2, [me])).not.toThrow();
});

test("a kind's roles are every arrangement's: added, renamed, removed with who was in them", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const kind = akindId(w, "Subscription");
	const one = w.addArrangement({ kind, parties: [[], [me]] });
	const two = w.addArrangement({ kind, parties: [[], [me]] });
	// Added to the kind: both have it, nobody in it yet.
	w.addTemplate(kind, { name: "Collateral", participation: "subject", kinds: [] });
	expect(w.roles(w.arrangement(one.id)!).map((r) => r.name)).toEqual(["Subscriber", "Provider", "Collateral"]);
	w.setRole(one.id, 3, [car]);
	w.changeTemplate(kind, 3, { name: "Security" });
	expect(w.rolesOf(w.arrangement(one.id)!, car)[0].role).toMatchObject({ name: "Security", participation: "subject" });
	// Taking only people would leave the car out: refused, naming it.
	expect(() => w.changeTemplate(kind, 3, { kinds: [kindId(w, "Person")] })).toThrow("Car is Security in");
	// Removing it says who goes, and takes them out.
	expect(w.templateUses(kind, 3).map((u) => [u.arrangement.id, u.assignment.thing])).toEqual([[one.id, car]]);
	const removed = w.removeTemplate(kind, 3);
	expect(removed.touched.map((a) => a.id)).toEqual([one.id]);
	expect(w.arrangement(one.id)!.assignments.map((s) => s.thing)).toEqual([me]);
	expect(w.roles(w.arrangement(two.id)!).map((r) => r.name)).toEqual(["Subscriber", "Provider"]);
});

test("changing an arrangement's kind moves each to the role of the same name, and asks before anyone leaves", () => {
	const me = w.selfId();
	const garage = w.addThing({ name: "Garage", kind: kindId(w, "Organization") }).id;
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const service = w.addArrangement({ kind: akindId(w, "Service"), parties: [[garage], [car]] });
	// Care has a Provider, no Serviced: the car would leave, so it's refused until agreed.
	expect(w.kindChange(service, akindId(w, "Care")).dropped.map((d) => [d.assignment.thing, d.role])).toEqual([[car, "Serviced"]]);
	expect(() => w.setArrangementKind(service.id, akindId(w, "Care"))).toThrow("Car (Serviced) has no place in Care.");
	expect(w.arrangement(service.id)!.kind).toBe(akindId(w, "Service"));
	w.setArrangementKind(service.id, akindId(w, "Care"), true);
	const care = w.arrangement(service.id)!;
	expect(care.kind).toBe(akindId(w, "Care"));
	expect(w.rolesOf(care, garage).map((r) => r.role.name)).toEqual(["Provider"]);
	expect(care.assignments.map((s) => s.thing)).toEqual([garage]);
	// A role of the same name that doesn't take its kind is no place either.
	const own = w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car]] });
	const club = w.addArrangementKind({ name: "Club", roles: [{ name: "Owner", participation: "participant", kinds: [kindId(w, "Organization")] }] });
	expect(w.kindChange(own, club.id).dropped.map((d) => d.why)).toEqual(["Owner doesn't take person", "no Owned role"]);
});

test("a thing's kind and a kind's deletion keep it fitting the roles it is in", () => {
	const harbor = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") }).id;
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const ins = w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[harbor], [car]] });
	expect(() => w.changeThing(harbor, { kind: kindId(w, "Person") })).toThrow(`Harbor Mutual is Insurer in "${w.title(ins)}", which takes organization`);
	// Deleting Organization moves its things to Place, and the roles that took it take Place.
	const place = kindId(w, "Place");
	w.deleteKind(kindId(w, "Organization"), place);
	expect(w.roles(w.arrangement(ins.id)!).find((r) => r.name === "Insurer")!.kinds).toEqual([place]);
	expect(w.thing(harbor)!.kind).toBe(place);
});

test("Replaces and Part of link arrangements, never to themselves or in a loop; deleting one unlinks", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const kind = akindId(w, "Insurance");
	const harbor = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") }).id;
	const old = w.addArrangement({ kind, parties: [[harbor], [car]], name: "Car insurance 2025" });
	const now = w.addArrangement({ kind, parties: [[harbor], [car]], name: "Car insurance", replaces: old.id });
	const umbrella = w.addArrangement({ kind: akindId(w, "Membership"), parties: [[me]], name: "Harbor membership" });
	w.changeArrangement(now.id, { parent: umbrella.id });
	expect(() => w.changeArrangement(now.id, { replaces: now.id })).toThrow("can't replace itself");
	expect(() => w.changeArrangement(old.id, { replaces: now.id })).toThrow("already replaces this one");
	expect(() => w.changeArrangement(umbrella.id, { parent: now.id })).toThrow("already part of this one");
	expect(() => w.changeArrangement(now.id, { parent: 9999 })).toThrow("no longer here");
	expect(w.linkedTo(old.id).replacedBy.map((a) => a.id)).toEqual([now.id]);
	expect(w.linkedTo(umbrella.id).parts.map((a) => a.id)).toEqual([now.id]);
	const gone = w.deleteArrangement(old.id)!;
	expect(gone.touched.map((a) => [a.id, a.replaces])).toEqual([[now.id, null]]);
	expect(w.arrangement(now.id)!.parent).toBe(umbrella.id);
	expect(w.arrangementLabels().get(now.id)).toBe("Car insurance");
});

test("an arrangement has ended once its end date is before today", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") });
	const a = w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id]], ends: "2026-12-18" });
	expect(w.ended(a)).toBe(true);
	expect(w.ended({ ends: "2026-12-19" })).toBe(false);
	expect(w.ended({ ends: "" })).toBe(false);
});

test("deleting a thing takes it out of its arrangements, each with a revision", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") });
	const own = w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id]] });
	const gone = w.deleteThing(car.id)!;
	expect(gone.thing.name).toBe("Car");
	expect(gone.arrangements.map((a) => [a.id, a.assignments.map((s) => s.thing)])).toEqual([[own.id, [me]]]);
	expect(w.title(w.arrangement(own.id)!)).toBe("Ownership: Me");
	expect(w.store.revisions(own.id)).toHaveLength(2);
});

test("events are past facts, newest first, about things that exist", () => {
	const me = w.selfId();
	const pepper = w.addThing({ name: "Pepper", kind: kindId(w, "Pet") }).id;
	const today = w.addEvent({ title: "  Vet   visit ", involved: [pepper, pepper, me] });
	expect(today).toMatchObject({ title: "Vet visit", date: "2026-12-19", involved: [pepper, me], notes: "" });
	w.addEvent({ title: "Adopted Pepper", date: "2023-04-02", involved: [me, pepper] });
	expect(w.events().map((h) => h.title)).toEqual(["Vet visit", "Adopted Pepper"]);
	expect(w.eventsOf(pepper)).toHaveLength(2);
	expect(w.involvedLabels(today)).toEqual(["Pepper", "Me"]);
	expect(() => w.addEvent({ title: "Future", date: "2026-12-20" })).toThrow("can't be after today");
	expect(() => w.addEvent({ title: "", date: "2026-12-01" })).toThrow("What happened can't be empty.");
	expect(() => w.addEvent({ title: "x", date: "2026-02-30" })).toThrow("isn't a date");
	expect(() => w.addEvent({ title: "x", involved: [9999] })).toThrow(Invalid);
	expect(() => w.changeEvent(today.id, { date: "" })).toThrow("Say when it happened.");
	expect(w.store.revisions(today.id)[0].validFrom).toBe("2026-12-19");
	const gone = w.deleteThing(pepper)!;
	expect(gone.events.map((h) => h.involved)).toEqual([[me], [me]]);
	expect(w.deleteEvent(today.id)!.title).toBe("Vet visit");
	expect(w.events()).toHaveLength(1);
});

test("an event can involve arrangements too; deleting one takes it out", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const harbor = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") }).id;
	const ins = w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[harbor], [car], [me]], name: "Car insurance" });
	const claim = w.addEvent({ title: "Windshield claim", date: "2026-11-02", involved: [car, ins.id] });
	expect(w.eventsOf(ins.id).map((h) => h.id)).toEqual([claim.id]);
	expect(w.involvedLabels(claim)).toEqual(["Car", "Car insurance"]);
	expect(w.involvedOf(claim)).toEqual({ things: [car], arrangements: [ins.id] });
	expect(w.typeOf(ins.id)).toBe("arrangement");
	expect(w.typeOf(claim.id)).toBe("event");
	expect(w.eventLabels().get(claim.id)).toBe("Windshield claim, Nov 2, 2026");
	// An event can't involve another event.
	expect(() => w.addEvent({ title: "Follow-up", involved: [claim.id] })).toThrow("no longer in World");
	const gone = w.deleteArrangement(ins.id)!;
	expect(gone.events.map((h) => h.involved)).toEqual([[car]]);
});

test("measurements: numbers as people write them, units kept per quantity, past days only", () => {
	expect(parseNumber("84,900")).toBe(84900);
	expect(parseNumber(" 1 250.5 ")).toBe(1250.5);
	expect(parseNumber("-3")).toBe(-3);
	expect(() => parseNumber("12km")).toThrow("must be a number");
	expect(() => parseNumber("")).toThrow(Invalid);
	expect(measured({ value: 84900, unit: "km" })).toBe("84,900\u00a0km");
	// A reading keeps the unit it was recorded in, its number by the person's region.
	setPreferences({ ...DEFAULT_PREFERENCES, region: "HU", measurement: "metric" });
	expect(parseNumber("1 250,5")).toBe(1250.5);
	expect(measured({ value: 84900.5, unit: "mi" })).toBe("84\u00a0900,5\u00a0mi");
	setPreferences(DEFAULT_PREFERENCES);
	expect(measured({ value: 4.25, unit: "" })).toBe("4.25");
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	w.addMeasurement({ thing: car, quantity: "Odometer", value: 100, unit: "km", date: "2026-01-01" });
	const next = w.addMeasurement({ thing: car, quantity: "  odometer ", value: 200 });
	expect(next).toMatchObject({ quantity: "Odometer", unit: "km", date: "2026-12-19" });
	expect(w.quantities(car)[0].readings.map((m) => m.value)).toEqual([100, 200]);
	expect(() => w.addMeasurement({ thing: car, quantity: "Odometer", value: 1, date: "2026-12-20" })).toThrow("can't be after today");
	expect(() => w.addMeasurement({ thing: 9999, quantity: "Odometer", value: 1 })).toThrow(Invalid);
});

test("documents are links: paths made absolute, titled by the file's name, expiry checked", () => {
	expect(checkPath("~/Documents/a.pdf")).toMatch(/^\/.+\/Documents\/a\.pdf$/);
	expect(checkPath("file:///tmp/a.pdf")).toBe("/tmp/a.pdf");
	expect(() => checkPath("a.pdf")).toThrow("full path");
	expect(() => checkPath("  ")).toThrow("Give the file's path.");
	const car = w.addThing({ name: "Car", kind: kindId(w, "Vehicle") }).id;
	const d = w.addDocument({ thing: car, path: "/tmp/World test/Policy.pdf", expires: "2026-12-18" });
	expect(d).toMatchObject({ title: "Policy.pdf", path: "/tmp/World test/Policy.pdf", expires: "2026-12-18" });
	expect(w.expired(d)).toBe(true);
	expect(() => w.addDocument({ thing: car, path: "/tmp/x", expires: "soon" })).toThrow("isn't a date");
	const { after } = w.changeDocument(d.id, { title: "Car policy", expires: "" })!;
	expect(w.expired(after)).toBe(false);
	expect(w.documentsOf(car).map((x) => x.title)).toEqual(["Car policy"]);
});

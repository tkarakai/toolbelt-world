import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDate, checkPath, measured, parseNumber, World } from "../src/model";
import { Invalid, Store } from "../src/store";

let dir: string;
let w: World;
let clock = Date.parse("2026-12-19T12:00:00");
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-model-"));
	w = new World(new Store(join(dir, "world.sqlite")), () => clock++);
});
afterEach(() => {
	w.store.close();
	rmSync(dir, { recursive: true, force: true });
});

test("Me is made once and kept; it can be renamed but not archived or deleted", () => {
	const me = w.selfId();
	expect(w.selfId()).toBe(me);
	expect(w.thing(me)).toMatchObject({ name: "Me", kind: "person" });
	w.changeThing(me, { name: "Tamsin" });
	expect(w.thing(me)!.name).toBe("Tamsin");
	expect(() => w.changeThing(me, { archived: true })).toThrow("can't be archived");
	expect(() => w.deleteThing(me)).toThrow("can't be deleted");
	w.store.close();
	w = new World(new Store(join(dir, "world.sqlite")));
	expect(w.selfId()).toBe(me);
});

test("names are tidied and checked; kinds must be known", () => {
	expect(w.addThing({ name: "  Dr.   Kim ", kind: "person" }).name).toBe("Dr. Kim");
	expect(() => w.addThing({ name: "   ", kind: "person" })).toThrow(Invalid);
	expect(() => w.addThing({ name: "x".repeat(201), kind: "person" })).toThrow("at most 200");
	expect(() => w.addThing({ name: "Rock", kind: "mineral" as never })).toThrow('no kind "mineral"');
});

test("labels are unique: the name, else with the kind, else with the id too", () => {
	const a = w.addThing({ name: "Jordan", kind: "person" });
	const b = w.addThing({ name: "Jordan", kind: "pet" });
	const c = w.addThing({ name: "Jordan", kind: "pet" });
	const d = w.addThing({ name: "Pepper", kind: "pet" });
	const labels = w.labels();
	expect([a, b, c, d].map((t) => labels.get(t.id))).toEqual(["Jordan (Person)", `Jordan (Pet ${b.id})`, `Jordan (Pet ${c.id})`, "Pepper"]);
});

test("an arrangement reads by its kind and parties until it has a name of its own", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Blue hatchback", kind: "vehicle" });
	const insurer = w.addThing({ name: "Harbor Mutual", kind: "organization" });
	const own = w.addArrangement({ type: "ownership", a: me, b: car.id });
	const ins = w.addArrangement({ type: "insurance", a: insurer.id, b: car.id, renews: "2027-03-01T09:00" });
	expect(w.title(own)).toBe("Me owns Blue hatchback");
	expect(w.title(ins)).toBe("Harbor Mutual insures Blue hatchback");
	expect(ins.renews).toBe("2027-03-01");
	w.changeArrangement(ins.id, { name: "Car insurance" });
	expect(w.title(w.arrangement(ins.id)!)).toBe("Car insurance");
	expect(w.arrangementsOf(car.id).map((a) => a.id)).toEqual([own.id, ins.id]);
	expect(w.arrangementsOf(insurer.id).map((a) => a.id)).toEqual([ins.id]);
});

test("an arrangement needs two different parties that exist, and real dates", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: "vehicle" });
	expect(() => w.addArrangement({ type: "ownership", a: me })).toThrow("Choose its Owner and its Owned");
	expect(() => w.addArrangement({ type: "ownership", a: me, b: me })).toThrow("two different");
	expect(() => w.addArrangement({ type: "ownership", a: me, b: 9999 })).toThrow("no longer in World");
	expect(() => w.addArrangement({ type: "ownership", a: me, b: car.id, ends: "soon" })).toThrow('Ends isn\'t a date: "soon"');
	expect(() => w.addArrangement({ type: "pact" as never, a: me, b: car.id })).toThrow('no kind of arrangement "pact"');
	const own = w.addArrangement({ type: "ownership", a: me, b: car.id });
	expect(() => w.changeArrangement(own.id, { b: me })).toThrow("two different");
	expect(() => checkDate("2027-02-30", "Starts")).toThrow("isn't a date");
	expect(checkDate("2028-02-29T08:00", "Starts")).toBe("2028-02-29");
});

test("an arrangement has ended once its end date is before today", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: "vehicle" });
	const a = w.addArrangement({ type: "ownership", a: me, b: car.id, ends: "2026-12-18" });
	expect(w.ended(a)).toBe(true);
	expect(w.ended({ ends: "2026-12-19" })).toBe(false);
	expect(w.ended({ ends: "" })).toBe(false);
});

test("deleting a thing takes it out of its arrangements, each with a revision", () => {
	const me = w.selfId();
	const car = w.addThing({ name: "Car", kind: "vehicle" });
	const own = w.addArrangement({ type: "ownership", a: me, b: car.id });
	const gone = w.deleteThing(car.id)!;
	expect(gone.thing.name).toBe("Car");
	expect(gone.arrangements.map((a) => [a.id, a.a, a.b])).toEqual([[own.id, me, null]]);
	expect(w.title(w.arrangement(own.id)!)).toBe("Me owns —");
	expect(w.store.revisions(own.id)).toHaveLength(2);
});

test("happenings are past facts, newest first, about things that exist", () => {
	const me = w.selfId();
	const pepper = w.addThing({ name: "Pepper", kind: "pet" }).id;
	const today = w.addHappening({ title: "  Vet   visit ", things: [pepper, pepper, me] });
	expect(today).toMatchObject({ title: "Vet visit", date: "2026-12-19", things: [pepper, me], notes: "" });
	w.addHappening({ title: "Adopted Pepper", date: "2023-04-02", things: [me, pepper] });
	expect(w.happenings().map((h) => h.title)).toEqual(["Vet visit", "Adopted Pepper"]);
	expect(w.happeningsOf(pepper)).toHaveLength(2);
	expect(w.involved(today)).toEqual(["Pepper", "Me"]);
	expect(() => w.addHappening({ title: "Future", date: "2026-12-20" })).toThrow("can't be after today");
	expect(() => w.addHappening({ title: "", date: "2026-12-01" })).toThrow("What happened can't be empty.");
	expect(() => w.addHappening({ title: "x", date: "2026-02-30" })).toThrow("isn't a date");
	expect(() => w.addHappening({ title: "x", things: [9999] })).toThrow(Invalid);
	expect(() => w.changeHappening(today.id, { date: "" })).toThrow("Say when it happened.");
	expect(w.store.revisions(today.id)[0].validFrom).toBe("2026-12-19");
	const gone = w.deleteThing(pepper)!;
	expect(gone.happenings.map((h) => h.things)).toEqual([[me], [me]]);
	expect(w.deleteHappening(today.id)!.title).toBe("Vet visit");
	expect(w.happenings()).toHaveLength(1);
});

test("measurements: numbers as people write them, units kept per quantity, past days only", () => {
	expect(parseNumber("84,900")).toBe(84900);
	expect(parseNumber(" 1 250.5 ")).toBe(1250.5);
	expect(parseNumber("-3")).toBe(-3);
	expect(() => parseNumber("12km")).toThrow("must be a number");
	expect(() => parseNumber("")).toThrow(Invalid);
	expect(measured({ value: 84900, unit: "km" })).toBe("84,900 km");
	expect(measured({ value: 4.25, unit: "" })).toBe("4.25");
	const car = w.addThing({ name: "Car", kind: "vehicle" }).id;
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
	const car = w.addThing({ name: "Car", kind: "vehicle" }).id;
	const d = w.addDocument({ thing: car, path: "/tmp/World test/Policy.pdf", expires: "2026-12-18" });
	expect(d).toMatchObject({ title: "Policy.pdf", path: "/tmp/World test/Policy.pdf", expires: "2026-12-18" });
	expect(w.expired(d)).toBe(true);
	expect(() => w.addDocument({ thing: car, path: "/tmp/x", expires: "soon" })).toThrow("isn't a date");
	const { after } = w.changeDocument(d.id, { title: "Car policy", expires: "" })!;
	expect(w.expired(after)).toBe(false);
	expect(w.documentsOf(car).map((x) => x.title)).toEqual(["Car policy"]);
});

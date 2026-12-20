// Upgrading a World 0.1.0 database (schema 1), made by World 0.1.0's own code, to schema 2.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { World } from "../src/model";
import { SCHEMA, Store } from "../src/store";
import { upgrade } from "../src/upgrade";

let dir: string;
let file: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-upgrade-"));
	file = join(dir, "world.sqlite");
	copyFileSync(join(import.meta.dir, "fixtures", "world-0.1.0.sqlite"), file);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const open = () => new World(new Store(file), () => Date.parse("2026-12-19T12:00:00"));

test("schema 1 can't be read until it's upgraded; then it is schema 2", () => {
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 1; this version reads 2");
	expect(upgrade(file)).toBe(1);
	expect(upgrade(file)).toBe(SCHEMA);
	const w = open();
	expect(w.store.meta("schema")).toBe("2");
	w.store.close();
});

test("kinds become the person's records, with Other only because a thing was one", () => {
	upgrade(file);
	const w = open();
	try {
		expect(w.kinds().map((k) => k.name)).toEqual(["Person", "Organization", "Home", "Vehicle", "Pet", "Device", "Place", "Other"]);
		expect(w.things().map((t) => [t.name, w.kindOf(t).name])).toEqual([
			["Alex", "Person"],
			["Blue hatchback", "Vehicle"],
			["Harbor Mutual", "Organization"],
			["Lucky rock", "Other"],
		]);
		expect(w.isSelf({ id: w.selfId() })).toBe(true);
		expect(w.thing(w.selfId())!.name).toBe("Alex");
		// Every revision reads in the new shape, as it was then.
		expect(w.store.revisions<any>(w.selfId()).map((r) => [r.state.name, r.state.kind])).toEqual([
			["Me", w.kindNamed("Person")!.id],
			["Alex", w.kindNamed("Person")!.id],
		]);
	} finally {
		w.store.close();
	}
});

test("arrangements get their own roles from their kind, each party in the role it had", () => {
	upgrade(file);
	const w = open();
	try {
		expect(w.arrangementKinds().map((k) => k.name)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "Other"]);
		const titles = w.arrangements().map((a) => w.title(a));
		expect(titles).toEqual(["Alex owns Blue hatchback", "Car insurance", "Alex is a member of Harbor Mutual", "Other: Alex and Lucky rock", "Care: Alex"]);
		const [own, ins, member] = w.arrangements();
		expect(own).toMatchObject({ starts: "2021-05-14", replaces: null, parent: null });
		expect(w.roles(own).map((r) => [r.name, r.participation])).toEqual([
			["Owner", "participant"],
			["Owned", "subject"],
		]);
		expect(own.assignments).toEqual([
			{ id: 1, role: 1, thing: w.selfId(), from: "", to: "", added: "2026-06-01" },
			{ id: 2, role: 2, thing: w.things()[1].id, from: "", to: "", added: "2026-06-01" },
		]);
		// Its roles are its kind's (by id), with Policyholder nobody is in yet; Harbor Mutual fits Insurer's limit.
		const kindIdOf = (n: string) => w.kindNamed(n)!.id;
		expect(w.roles(ins).map((r) => [r.name, r.kinds])).toEqual([
			["Insurer", [kindIdOf("Organization")]],
			["Insured", []],
			["Policyholder", [kindIdOf("Person"), kindIdOf("Organization")]],
		]);
		expect("roles" in ins).toBe(false);
		expect(w.store.revisions<any>(ins.id).map((r) => [r.state.name, r.state.kind, r.state.assignments.length, "type" in r.state])).toEqual([
			["", w.arrangementKindNamed("Insurance")!.id, 2, false],
			["Car insurance", w.arrangementKindNamed("Insurance")!.id, 2, false],
		]);
		// Membership's first party was the organization.
		expect(w.rolesOf(member, w.selfId()).map((r) => r.role.name)).toEqual(["Member"]);
		// The upgraded World is seeded once: nothing is added a second time.
		expect(w.kinds()).toHaveLength(8);
		// Everything else is as it was.
		expect(w.happenings().map((h) => [h.title, h.involved, "things" in h])).toEqual([["Oil change", [w.things()[1].id], false]]);
		expect(w.quantities(w.things()[1].id)[0].latest.value).toBe(84000);
		expect(w.documentsOf(w.things()[1].id).map((d) => d.title)).toEqual(["Policy"]);
	} finally {
		w.store.close();
	}
});

test("a failed upgrade leaves the database as it was", () => {
	const w0 = new Database(file);
	// A revision that can't be read stops the upgrade part-way.
	w0.run("insert into record(type, created) values ('thing', 1)");
	const id = (w0.query("select max(id) as id from record").get() as { id: number }).id;
	w0.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, 1, 'not json', null, 1)", [id]);
	w0.close();
	expect(() => upgrade(file)).toThrow();
	expect(() => new Store(file)).toThrow("data schema 1");
	const db = new Database(file);
	expect((db.query("select count(*) as n from record where type = 'kind'").get() as { n: number }).n).toBe(0);
	db.close();
});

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

test("schema 1 can't be read until it's upgraded; then it is schema 3", () => {
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 1; this version reads 3");
	expect(upgrade(file)).toBe(1);
	expect(upgrade(file)).toBe(SCHEMA);
	const w = open();
	expect(w.store.meta("schema")).toBe("3");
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

// ── schema 2 → 3: World 0.4.0's data (test/fixtures/world-0.4.0.sqlite, made by World 0.4.0's own code) ──

const from040 = () => {
	copyFileSync(join(import.meta.dir, "fixtures", "world-0.4.0.sqlite"), file);
};

test("schema 2 can't be read until it's upgraded; then it is schema 3", () => {
	from040();
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 2; this version reads 3");
	expect(upgrade(file, Date.parse("2026-12-21T08:00:00"))).toBe(2);
	expect(upgrade(file)).toBe(SCHEMA);
	const w = open();
	expect(w.store.meta("schema")).toBe("3");
	w.store.close();
});

test("every role says whether it shares and owns; Ownership's Owner does, from the upgrade on", () => {
	from040();
	const at = Date.parse("2026-12-21T08:00:00");
	upgrade(file, at);
	const w = open();
	try {
		const ownership = w.arrangementKindNamed("Ownership")!;
		expect(ownership.roles.map((r) => [r.name, r.shares, r.owns])).toEqual([
			["Owner", true, true],
			["Owned", false, false],
		]);
		// Its first revision is as it was, in the new shape; the second, recorded at the upgrade, turns them on.
		const revs = w.store.revisions<any>(ownership.id);
		expect(revs.map((r) => [r.recordedAt === at, r.validFrom, r.state.roles.map((x: any) => [x.shares, x.owns])])).toEqual([
			[false, null, [[false, false], [false, false]]],
			[true, null, [[true, true], [false, false]]],
		]);
		// Every other kind's roles, in every revision, are off.
		for (const k of w.arrangementKinds().filter((x) => x.id !== ownership.id)) {
			for (const r of w.store.revisions<any>(k.id)) expect(r.state.roles.every((x: any) => x.shares === false && x.owns === false)).toBe(true);
			expect(w.store.revisions(k.id)).toHaveLength(1);
		}
		expect(w.arrangementKindNamed("Fostering")!.roles.map((r) => r.name)).toEqual(["Party", "Subject"]);
		// Arrangements are as they were: who is in each role and since when, with no shares recorded.
		const own = w.arrangements().find((a) => w.title(a) === "Alex and Sam own Elm Street house")!;
		expect(own.assignments.map((s) => [w.thing(s.thing)!.name, s.from, "share" in s])).toEqual([
			["Alex", "", false],
			["Elm Street house", "", false],
			["Sam", "2026-12-12", false],
		]);
		expect(w.arrangements().map((a) => w.title(a))).toEqual(["Alex and Sam own Elm Street house", "Alex owns Red wagon", "Elm Street lease", "Car insurance", "Alex fosters Red wagon"]);
		expect(w.terms()).toEqual([]);
		// Shares can be recorded now.
		const owner = w.roles(own)[0].id;
		w.setRole(own.id, owner, [{ thing: w.selfId(), share: 5000 }, { thing: w.things().find((t) => t.name === "Sam")!.id, share: 5000 }]);
		expect(w.arrangement(own.id)!.assignments.filter((s) => s.role === owner).map((s) => s.share)).toEqual([5000, 5000]);
	} finally {
		w.store.close();
	}
});

test("a kind no longer named Ownership isn't given shares", () => {
	from040();
	const db = new Database(file);
	db.run("update revision set state = json_set(state, '$.name', 'Owning') where record = (select id from record where type = 'arrangement-kind' order by id limit 1)");
	db.close();
	upgrade(file);
	const w = open();
	try {
		expect(w.arrangementKindNamed("Owning")!.roles.every((r) => !r.shares && !r.owns)).toBe(true);
		expect(w.store.revisions(w.arrangementKindNamed("Owning")!.id)).toHaveLength(1);
	} finally {
		w.store.close();
	}
});

test("a failed upgrade from schema 2 leaves the database as it was", () => {
	from040();
	const db0 = new Database(file);
	db0.run("insert into record(type, created) values ('arrangement-kind', 1)");
	const id = (db0.query("select max(id) as id from record").get() as { id: number }).id;
	db0.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, 1, 'not json', null, 1)", [id]);
	db0.close();
	expect(() => upgrade(file)).toThrow();
	expect(() => new Store(file)).toThrow("data schema 2");
	const db = new Database(file);
	const states = db.query<{ state: string }, []>("select v.state from revision v join record r on r.id = v.record where r.type = 'arrangement-kind' and v.state != 'not json'").all();
	expect(states.every((s) => !s.state.includes('"shares"'))).toBe(true);
	db.close();
});

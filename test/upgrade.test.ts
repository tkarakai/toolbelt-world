// Upgrading older world.sqlite files, each made by that World's own code: 0.1.0 (schema 1), 0.4.0
// (schema 2), unreleased 0.5.0 work (schemas 3 and 4), 0.6.0 (schema 5) and 0.7.0 (schema 6), to
// the schema this code reads (7).
import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { World } from "../src/model";
import { reminderOf } from "../src/reminders";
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

test("schema 1 can't be read until it's upgraded; then it is this code's schema", () => {
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 1; this version reads 7");
	expect(upgrade(file)).toBe(1);
	expect(upgrade(file)).toBe(SCHEMA);
	const w = open();
	expect(w.store.meta("schema")).toBe("7");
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
		expect(w.arrangementKinds().map((k) => k.name)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "Other", "Bank account", "Credit card", "Partnership", "Parenthood"]);
		// Loan came without them at schema 2: it gets its Servicer and Secured by as every World does.
		expect(w.arrangementKindNamed("Loan")!.roles.map((r) => r.name)).toEqual(["Lender", "Borrower", "Servicer", "Secured by"]);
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
		expect(w.events().map((h) => [h.title, h.involved, "things" in h])).toEqual([["Oil change", [w.things()[1].id], false]]);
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

test("schema 2 can't be read until it's upgraded; then it is this code's schema, its happenings events", () => {
	from040();
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 2; this version reads 7");
	expect(upgrade(file, Date.parse("2026-12-21T08:00:00"))).toBe(2);
	expect(upgrade(file)).toBe(SCHEMA);
	const w = open();
	expect(w.store.meta("schema")).toBe("7");
	expect(w.events().map((e) => [e.id, e.title, e.date, e.involved])).toEqual([[30, "Oil change", "2026-12-01", [21]]]);
	const db = new Database(file);
	expect(db.query<{ type: string }, []>("select distinct type from record order by type").all().map((r) => r.type)).toEqual(["arrangement", "arrangement-kind", "document", "event", "kind", "measurement", "thing"]);
	db.close();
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
		// Every other kind's roles, in every revision, are off (Loan's second is its two new roles).
		for (const k of w.arrangementKinds().filter((x) => x.id !== ownership.id)) {
			for (const r of w.store.revisions<any>(k.id)) expect(r.state.roles.every((x: any) => x.shares === false && x.owns === false)).toBe(true);
			expect(w.store.revisions(k.id)).toHaveLength(k.name === "Loan" ? 2 : 1);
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

// ── schema 3 → 4: happenings are events (test/fixtures/world-schema-3.sqlite: World 0.4.0's fixture
// upgraded by World main's own code at schema 3, edc07fb, with a happening that involves a thing and
// an arrangement, corrected once) ──

const fromSchema3 = () => {
	copyFileSync(join(import.meta.dir, "fixtures", "world-schema-3.sqlite"), file);
};

test("schema 3's happenings become events: the same ids, states and both times of every revision", () => {
	fromSchema3();
	const db0 = new Database(file, { readonly: true });
	const before = db0.query<{ record: number; rev: number; state: string; valid_from: string | null; recorded_at: number }, []>("select v.record, v.rev, v.state, v.valid_from, v.recorded_at from revision v join record r on r.id = v.record where r.type = 'happening' order by v.record, v.rev").all();
	const others = db0.query<{ n: number }, []>("select count(*) as n from record where type != 'happening'").get()!.n;
	db0.close();
	expect(before).toHaveLength(3);
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 3; this version reads 7");
	expect(upgrade(file)).toBe(3);
	expect(upgrade(file)).toBe(SCHEMA);
	const db = new Database(file, { readonly: true });
	expect(db.query("select v.record, v.rev, v.state, v.valid_from, v.recorded_at from revision v join record r on r.id = v.record where r.type = 'event' order by v.record, v.rev").all()).toEqual(before);
	expect(db.query<{ n: number }, []>("select count(*) as n from record where type = 'happening'").get()!.n).toBe(0);
	// Nothing else changed but the four kinds of arrangement every older World gets (schemas 6 and 7).
	expect(db.query<{ n: number }, []>("select count(*) as n from record where type != 'event'").get()!.n).toBe(others + 4);
	db.close();
	const w = open();
	try {
		expect(w.store.meta("schema")).toBe("7");
		expect(w.events().map((e) => [e.id, e.title, e.involved, e.notes])).toEqual([
			[33, "Windscreen claim", [21, 27], "Stone chip on the motorway."],
			[30, "Oil change", [21], ""],
		]);
		// The things and arrangements they involve still find them.
		expect(w.eventsOf(27).map((e) => e.title)).toEqual(["Windscreen claim"]);
	} finally {
		w.store.close();
	}
});

test("a failed upgrade from schema 3 leaves the database as it was", () => {
	fromSchema3();
	const db0 = new Database(file);
	// A trigger that refuses the new type stops the upgrade part-way.
	db0.run("create trigger refuse after update on record when new.type = 'event' begin select raise(abort, 'refused'); end");
	db0.close();
	expect(() => upgrade(file)).toThrow("refused");
	expect(() => new Store(file)).toThrow("data schema 3");
	const db = new Database(file, { readonly: true });
	expect(db.query<{ n: number }, []>("select count(*) as n from record where type = 'happening'").get()!.n).toBe(2);
	db.close();
});

// ── schema 4 → 5: reminders are a new type of record (test/fixtures/world-schema-4.sqlite: made by
// World main's own code at schema 4, 91c2067: a lease with its rent, a car's service interval with
// its last service, and Me's passport with an expiry) ──

const fromSchema4 = () => {
	copyFileSync(join(import.meta.dir, "fixtures", "world-schema-4.sqlite"), file);
};

test("schema 4 takes reminders as they come: every record and revision stays as it was", () => {
	fromSchema4();
	const read = () => {
		const db = new Database(file, { readonly: true });
		try {
			return db.query<{ recorded_at: number }, []>("select r.id, r.type, r.created, v.rev, v.state, v.valid_from, v.recorded_at from record r join revision v on v.record = r.id order by r.id, v.rev").all();
		} finally {
			db.close();
		}
	};
	const before = read();
	expect(before.length).toBeGreaterThan(20);
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 4; this version reads 7");
	const at = Date.parse("2026-12-22T08:00:00");
	expect(upgrade(file, at)).toBe(4);
	expect(upgrade(file)).toBe(SCHEMA);
	// (What the next step writes, Loan's roles and two kinds of arrangement, is recorded at the upgrade.)
	expect(read().filter((r) => r.recorded_at !== at)).toEqual(before);
	const w = open();
	try {
		expect(w.store.meta("schema")).toBe("7");
		expect(w.terms().map((t) => [t.type, t.name])).toEqual([
			["commitment-schedule", "Rent"],
			["service-interval", "Car service"],
		]);
		// A reminder is kept from now on.
		const passport = w.documents()[0];
		expect(passport.title).toBe("Passport");
		expect(w.store.add("reminder", { target: passport.id, for: "expires", days: 30, active: true, since: "2026-12-20", tasks: [] }, Date.now()).id).toBeGreaterThan(passport.id);
	} finally {
		w.store.close();
	}
});

test("a failed upgrade from schema 4 leaves the database as it was", () => {
	fromSchema4();
	const db0 = new Database(file);
	db0.run("create trigger refuse before update on meta when new.value = '5' begin select raise(abort, 'refused'); end");
	db0.close();
	expect(() => upgrade(file)).toThrow("refused");
	expect(() => new Store(file)).toThrow("data schema 4");
});

// ── schema 5 → 6: Loan's Servicer and Secured by roles, and the Bank account and Credit card kinds
// (test/fixtures/world-0.6.0.sqlite, made by World 0.6.0's own code: a mortgage with its loan,
// payment and rate, a lease with its rent, deposit, notices, renewal and a fee, a car's service
// interval and a reminder; world-0.6.0-own-kinds.sqlite, the same with the person's own kind named
// "bank account" and their own "servicer" role on Loan) ──

const from060 = (name = "world-0.6.0") => {
	copyFileSync(join(import.meta.dir, "fixtures", `${name}.sqlite`), file);
};
type Row = { id: number; type: string; created: number; rev: number; state: string; valid_from: string | null; recorded_at: number };
const everything = () => {
	const db = new Database(file, { readonly: true });
	try {
		return db.query<Row, []>("select r.id, r.type, r.created, v.rev, v.state, v.valid_from, v.recorded_at from record r join revision v on v.record = r.id order by r.id, v.rev").all();
	} finally {
		db.close();
	}
};

test("schema 5 gets Loan's Servicer and Secured by as a revision of its own, and the two new kinds; nothing else changes", () => {
	from060();
	const before = everything();
	expect(before.length).toBeGreaterThan(40);
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 5; this version reads 7");
	const at = Date.parse("2026-12-22T08:00:00");
	expect(upgrade(file, at)).toBe(5);
	expect(upgrade(file)).toBe(SCHEMA);
	const after = everything();
	// Every record and revision is as it was; three were written, at the upgrade.
	expect(after.filter((r) => r.recorded_at !== at)).toEqual(before);
	expect(after.filter((r) => r.recorded_at === at).map((r) => [r.type, r.rev, JSON.parse(r.state).name])).toEqual([
		["arrangement-kind", 2, "Loan"],
		["arrangement-kind", 1, "Bank account"],
		["arrangement-kind", 1, "Credit card"],
		// Schema 7's kinds, in the same transaction.
		["arrangement-kind", 1, "Partnership"],
		["arrangement-kind", 1, "Parenthood"],
	]);
	const w = open();
	try {
		expect(w.store.meta("schema")).toBe("7");
		const org = w.kindNamed("Organization")!.id;
		const person = w.kindNamed("Person")!.id;
		// Loan keeps its roles' ids; the new ones follow them.
		expect(w.arrangementKindNamed("Loan")!.roles).toEqual([
			{ id: 1, name: "Lender", participation: "participant", kinds: [], shares: false, owns: false },
			{ id: 2, name: "Borrower", participation: "participant", kinds: [], shares: false, owns: false },
			{ id: 3, name: "Servicer", participation: "participant", kinds: [org], shares: false, owns: false },
			{ id: 4, name: "Secured by", participation: "subject", kinds: [], shares: false, owns: false },
		]);
		// The mortgage has them to fill, with who was in it where they were.
		const mortgage = w.arrangements().find((a) => a.name === "Maple Street mortgage")!;
		expect(w.roles(mortgage).map((r) => [r.name, w.inRole(mortgage, r.id).map((t) => w.thing(t)!.name)])).toEqual([
			["Lender", ["Cedar Bank"]],
			["Borrower", ["Me", "Sam Rivera"]],
			["Servicer", []],
			["Secured by", []],
		]);
		// The new kinds come after the person's last, as a new World has them.
		expect(w.arrangementKinds().map((k) => k.name)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "Bank account", "Credit card", "Partnership", "Parenthood"]);
		expect(w.arrangementKinds().slice(-4, -2).map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation, r.kinds])])).toEqual([
			["Bank account", "holds an account for", "lime", "wallet", [[1, "Bank", "participant", [org]], [2, "Account holder", "participant", [person, org]]]],
			["Credit card", "issues a card to", "pink", "credit-card", [[1, "Issuer", "participant", [org]], [2, "Cardholder", "participant", [person, org]]]],
		]);
		const fresh = new World(new Store(join(dir, "fresh.sqlite")), () => at);
		fresh.seed();
		expect(w.arrangementKinds().map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation, r.shares, r.owns])])).toEqual(fresh.arrangementKinds().map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation, r.shares, r.owns])]));
		fresh.store.close();
		// Terms kept before the new fields read with them: empty, off, on borrowing.
		const fields = (name: string) => w.terms().find((t) => t.name === name)!.timeline.at(-1)!.fields;
		expect(fields("Payment")).toMatchObject({ amount: 165_000, autopay: false, graceDays: null, lateFee: "", repays: null, escrow: null });
		expect(fields("Interest")).toMatchObject({ rate: "4.6", on: "borrowing", quoted: "apr", balanceFrom: null, balanceTo: null });
		expect(fields("Loan")).toMatchObject({ principal: 32_000_000, balloon: null });
		expect(fields("Deposit")).toMatchObject({ refundable: true, returnDays: null });
		expect(fields("Notice")).toMatchObject({ length: 2, how: "" });
		expect(fields("Servicing")).toMatchObject({ every: 10_000, from: "" });
		expect(w.terms().map((t) => `${t.name}: ${w.timelineWords(t)}`)).toEqual([
			"Loan: Lender lends Borrowers $320,000.00 on Sep 1, 2018 over 25 years (until Sep 1, 2043), amortizing",
			"Payment: Borrowers pay Lender $1,650.00 monthly from Oct 1, 2018",
			"Interest: Borrowers pay Lender 3.85% fixed APR, compounded monthly; 4.6% variable APR (12-month SOFR + 1.2%) from Sep 1, 2023",
			"Rent: Tenant pays Landlord $2,000.00 monthly from Jan 1, 2026",
			"Deposit: Landlord holds a refundable $4,000.00 deposit from Tenant, due Jan 1, 2026",
			"Notice: 2 months, by either party, to end it",
			"Rent change: 30 days, by Landlord, before the price changes",
			"Renewal: Renews automatically for 1 year; cancel with 60 days' notice",
			"Management fee: Landlord bills Tenant $120.00 a month, invoiced monthly, net 30",
			"Servicing: Car service every 12 months or 10,000 mi, by Provider",
		]);
		// What the terms now give: the last day to give notice, from the lease's end.
		expect(w.noticeBy(w.arrangements().find((a) => a.name === "Harbor View lease")!)).toMatchObject({ date: "2028-10-31" });
		// The reminder kept is still its term's.
		expect(reminderOf(w, w.terms().find((t) => t.name === "Rent")!.id, "occurrences")).toMatchObject({ days: 5, active: true });
		// And the mortgage can name a servicer now.
		const servicer = w.addThing({ name: "Summit Loan Servicing", kind: org }).id;
		w.setRole(mortgage.id, 3, [servicer]);
		expect(w.inRole(w.arrangement(mortgage.id)!, 3)).toEqual([servicer]);
	} finally {
		w.store.close();
	}
});

test("the person's own stay theirs: a kind named \"bank account\" gets no twin, a Loan with their \"servicer\" role no roles", () => {
	from060("world-0.6.0-own-kinds");
	const before = everything();
	const at = Date.parse("2026-12-22T08:00:00");
	expect(upgrade(file, at)).toBe(5);
	const after = everything();
	expect(after.filter((r) => r.recorded_at !== at)).toEqual(before);
	// Only Credit card is new of schema 6's kinds; schema 7's follow.
	expect(after.filter((r) => r.recorded_at === at).map((r) => [r.type, r.rev, JSON.parse(r.state).name])).toEqual([["arrangement-kind", 1, "Credit card"], ["arrangement-kind", 1, "Partnership"], ["arrangement-kind", 1, "Parenthood"]]);
	const w = open();
	try {
		expect(w.arrangementKinds().map((k) => k.name)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "bank account", "Credit card", "Partnership", "Parenthood"]);
		expect(w.arrangementKindNamed("bank account")!.roles.map((r) => r.name)).toEqual(["Customer", "Institution"]);
		expect(w.arrangementKindNamed("Loan")!.roles.map((r) => r.name)).toEqual(["Lender", "Borrower", "servicer"]);
		const account = w.arrangements().find((a) => a.name === "Everyday account")!;
		expect([w.arrangementKindOf(account).name, w.roles(account).map((r) => r.name)]).toEqual(["bank account", ["Customer", "Institution"]]);
	} finally {
		w.store.close();
	}
});

test("a Loan the person renamed, or whose Lender or Borrower they renamed, is left alone", () => {
	for (const change of ["json_set(state, '$.name', 'Mortgage')", "json_set(state, '$.roles[0].name', 'Bank')"]) {
		from060();
		const db = new Database(file);
		db.run(`update revision set state = ${change} where record = (select r.id from record r join revision v on v.record = r.id where r.type = 'arrangement-kind' and json_extract(v.state, '$.name') = 'Loan')`);
		db.close();
		upgrade(file);
		const w = open();
		try {
			const kind = w.arrangementKindOf(w.arrangements().find((a) => a.name === "Maple Street mortgage")!);
			expect(kind.roles).toHaveLength(2);
			expect(w.store.revisions(kind.id)).toHaveLength(1);
			expect(w.arrangementKinds().slice(-4, -2).map((k) => k.name)).toEqual(["Bank account", "Credit card"]);
		} finally {
			w.store.close();
		}
	}
});

test("a failed upgrade from schema 5 leaves the database as it was", () => {
	from060();
	const before = everything();
	const db0 = new Database(file);
	db0.run("create trigger refuse before update on meta when new.value = '6' begin select raise(abort, 'refused'); end");
	db0.close();
	expect(() => upgrade(file)).toThrow("refused");
	expect(() => new Store(file)).toThrow("data schema 5");
	expect(everything()).toEqual(before);
});

// ── schema 6 → 7: the family kinds (test/fixtures/world-0.7.0.sqlite, made by World 0.7.0's own
// code: its sandbox sample, with a lease, a mortgage and its servicer, a checking account with a
// hidden number, a credit card and a car's services; world-0.7.0-own-kinds.sqlite, the same with
// the person's own kind named "partnership" and an arrangement of it) ──

const from070 = (name = "world-0.7.0") => {
	copyFileSync(join(import.meta.dir, "fixtures", `${name}.sqlite`), file);
};
const FAMILY = [
	["Partnership", "are partners", "fuchsia", "heart", [[1, "Partner", "participant"]]],
	["Parenthood", "is a parent of", "orange", "baby", [[1, "Parent", "participant"], [2, "Child", "participant"]]],
];

test("schema 6 gets Partnership and Parenthood after the person's last kind; nothing else changes", () => {
	from070();
	const before = everything();
	expect(before.length).toBeGreaterThan(80);
	expect(() => new Store(file)).toThrow("world.sqlite has data schema 6; this version reads 7");
	const at = Date.parse("2026-12-22T08:00:00");
	expect(upgrade(file, at)).toBe(6);
	expect(upgrade(file)).toBe(SCHEMA);
	const after = everything();
	// Every record and revision is as it was; two kinds were written, at the upgrade.
	expect(after.filter((r) => r.recorded_at !== at)).toEqual(before);
	expect(after.filter((r) => r.recorded_at === at).map((r) => [r.type, r.rev, JSON.parse(r.state).name])).toEqual(FAMILY.map((k) => ["arrangement-kind", 1, k[0]]));
	const w = open();
	try {
		expect(w.store.meta("schema")).toBe("7");
		const person = w.kindNamed("Person")!.id;
		expect(w.arrangementKinds().slice(-2).map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation])])).toEqual(FAMILY);
		// Each role takes people, and none holds shares.
		expect(w.arrangementKinds().slice(-2).flatMap((k) => k.roles.map((r) => [r.kinds, r.shares, r.owns]))).toEqual(Array.from({ length: 3 }, () => [[person], false, false]));
		// As a new World has them, in the same order.
		const fresh = new World(new Store(join(dir, "fresh.sqlite")), () => at);
		fresh.seed();
		expect(w.arrangementKinds().map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation, r.shares, r.owns])])).toEqual(fresh.arrangementKinds().map((k) => [k.name, k.verb, k.color, k.icon, k.roles.map((r) => [r.id, r.name, r.participation, r.shares, r.owns])]));
		fresh.store.close();
		// What was there reads as it did: the hidden account number by its mask, the mortgage with its servicer.
		expect(w.arrangements()).toHaveLength(12);
		expect(w.terms().map((t) => w.timelineWords(t)).filter((words) => words.includes("··"))).toHaveLength(1);
		const mortgage = w.arrangements().find((a) => a.name === "Maple Street mortgage")!;
		expect(w.roles(mortgage).map((r) => [r.name, w.inRole(mortgage, r.id).map((t) => w.thing(t)!.name)])).toEqual([
			["Lender", ["Cedar Bank"]],
			["Borrower", ["Me", "Sam Rivera"]],
			["Servicer", ["Summit Loan Servicing"]],
			["Secured by", ["Maple Street house"]],
		]);
		// And the new kinds take the people who were there.
		const sam = w.things().find((t) => t.name === "Sam Rivera")!.id;
		const partners = w.addArrangement({ kind: w.arrangementKindNamed("Partnership")!.id, parties: [[w.selfId(), sam]] });
		expect(w.title(partners)).toBe("Sam Rivera and I are partners");
	} finally {
		w.store.close();
	}
});

test("the person's own kind named \"partnership\" gets no twin; Parenthood is added", () => {
	from070("world-0.7.0-own-kinds");
	const before = everything();
	const at = Date.parse("2026-12-22T08:00:00");
	expect(upgrade(file, at)).toBe(6);
	const after = everything();
	expect(after.filter((r) => r.recorded_at !== at)).toEqual(before);
	expect(after.filter((r) => r.recorded_at === at).map((r) => [r.type, r.rev, JSON.parse(r.state).name])).toEqual([["arrangement-kind", 1, "Parenthood"]]);
	const w = open();
	try {
		expect(w.arrangementKinds().slice(-2).map((k) => k.name)).toEqual(["partnership", "Parenthood"]);
		expect(w.arrangementKindNamed("Partnership")!.roles.map((r) => r.name)).toEqual(["Senior partner", "Junior partner"]);
		const practice = w.arrangements().find((a) => a.name === "Rivera practice")!;
		expect([w.arrangementKindOf(practice).name, w.roles(practice).map((r) => r.name)]).toEqual(["partnership", ["Senior partner", "Junior partner"]]);
	} finally {
		w.store.close();
	}
});

test("a role's kind the person deleted is left out: the role then takes any", () => {
	from070();
	const db = new Database(file);
	db.run("update revision set state = json_set(state, '$.name', 'Human') where record = (select r.id from record r join revision v on v.record = r.id where r.type = 'kind' and json_extract(v.state, '$.name') = 'Person')");
	db.close();
	upgrade(file);
	const w = open();
	try {
		expect(w.arrangementKindNamed("Partnership")!.roles.map((r) => r.kinds)).toEqual([[]]);
	} finally {
		w.store.close();
	}
});

test("a failed upgrade from schema 6 leaves the database as it was", () => {
	from070();
	const before = everything();
	const db0 = new Database(file);
	db0.run("create trigger refuse before update on meta when new.value = '7' begin select raise(abort, 'refused'); end");
	db0.close();
	expect(() => upgrade(file)).toThrow("refused");
	expect(() => new Store(file)).toThrow("data schema 6");
	expect(everything()).toEqual(before);
});

// ── what a kind is understood as: only the person says, on data from before it ──

test("no upgrade says what a kind is understood as: on older data every kind is only the person's until they say", () => {
	for (const fixture of ["world-0.1.0", "world-0.4.0", "world-schema-3", "world-schema-4", "world-0.6.0", "world-0.6.0-own-kinds", "world-0.7.0", "world-0.7.0-own-kinds"]) {
		copyFileSync(join(import.meta.dir, "fixtures", `${fixture}.sqlite`), file);
		upgrade(file);
		const w = open();
		const kinds = w.arrangementKinds();
		expect(kinds.length).toBeGreaterThan(8);
		expect(kinds.filter((k) => k.means !== undefined || k.roles.some((r) => r.part !== undefined)).map((k) => k.name)).toEqual([]);
		// The kinds an upgrade added (Loan's roles, Bank account, Partnership) among them.
		expect(kinds.some((k) => k.name.toLowerCase() === "parenthood")).toBe(true);
		w.store.close();
	}
});

// Upgrades world.sqlite to the schema this code reads (store.ts SCHEMA), in one transaction, so a
// failure leaves it as it was and a retry starts over. Schema 1 (World 0.1.0) → 2: kinds and kinds
// of arrangement become records the person edits (the defaults, plus "Other" when something was
// one); a thing's `kind` and an arrangement's `kind` hold their ids, and an arrangement's two
// parties (`a`, `b`) go into its kind's roles (named by id), one thing in each; a
// happening's (an event's) `things` become its `involved`, which can also name arrangements. Schema 2 (World
// 0.2.0–0.4.0) → 3: every role of a kind of arrangement says whether its assignments carry shares
// and whether it owns the subject (both off); then the kind of arrangement named Ownership, as
// World seeded it, gets a revision turning both on for its Owner role, as a new World has them.
// Terms are a new type of record: there are none to upgrade. Schema 3 → 4: the records schemas 1–3
// called happenings are events (`type` "event"); their revisions keep their states, which have
// the same fields. Schema 4 → 5: reminders ("Remind me when…") are a new type of record, kept from
// then on; nothing older changes. Every revision is rewritten into the new shape: what was true and
// when stays as it was.
import { Database } from "bun:sqlite";
import { ARRANGEMENT, ARRANGEMENT_KIND, DEFAULT_ARRANGEMENT_KINDS, EVENT, DEFAULT_KINDS, KIND, localDate, THING, type ArrangementState, type KindState, type RoleTemplate } from "./model";
import { SCHEMA, stable } from "./store";

/** Schema 1's kinds, by value: the default they became. */
const OLD_KINDS: Record<string, string> = { person: "Person", organization: "Organization", home: "Home", vehicle: "Vehicle", pet: "Pet", device: "Device", place: "Place", other: "Other" };
/** Schema 1's kinds of arrangement, by value: the default they became, and the roles its first and second party took. */
const OLD_TYPES: Record<string, { kind: string; a: string; b: string }> = {
	ownership: { kind: "Ownership", a: "Owner", b: "Owned" },
	insurance: { kind: "Insurance", a: "Insurer", b: "Insured" },
	care: { kind: "Care", a: "Provider", b: "Patient" },
	service: { kind: "Service", a: "Provider", b: "Serviced" },
	employment: { kind: "Employment", a: "Employer", b: "Employee" },
	lease: { kind: "Lease", a: "Landlord", b: "Tenant" },
	membership: { kind: "Membership", a: "Organization", b: "Member" },
	subscription: { kind: "Subscription", a: "Provider", b: "Subscriber" },
	warranty: { kind: "Warranty", a: "Warrantor", b: "Covered" },
	loan: { kind: "Loan", a: "Lender", b: "Borrower" },
	other: { kind: "Other", a: "First party", b: "Second party" },
};

type Revision = { record: number; rev: number; state: string; created: number };
/** A schema 2 role: no shares yet. */
type Role2 = Omit<RoleTemplate, "shares" | "owns">;

/** The type schemas 1–3 kept events as. */
const OLD_EVENT = "happening";

/** Upgrades the database at `file`; returns the schema it had. */
export function upgrade(file: string, now = Date.now()): number {
	const db = new Database(file, { strict: true });
	try {
		const schema = Number(db.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value ?? SCHEMA);
		if (schema === SCHEMA) return schema;
		if (![1, 2, 3, 4].includes(schema)) throw new Error(`world.sqlite has data schema ${schema}; this version upgrades 1, 2, 3 and 4 to ${SCHEMA}`);
		db.transaction(() => {
			if (schema === 1) upgrade1to2(db, now);
			if (schema <= 2) upgrade2to3(db, now);
			if (schema <= 3) upgrade3to4(db);
			upgrade4to5(db);
		})();
		return schema;
	} finally {
		db.close();
	}
}

function upgrade1to2(db: Database, now: number) {
	const revisions = (type: string) =>
		db.query<Revision, [string]>("select v.record, v.rev, v.state, r.created from revision v join record r on r.id = v.record where r.type = ? order by v.record, v.rev").all(type);
	const add = (type: string, state: object) => {
		const id = Number(db.run("insert into record(type, created) values (?, ?)", [type, now]).lastInsertRowid);
		db.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, 1, ?, null, ?)", [id, stable(state), now]);
		return id;
	};
	const rewrite = (r: Revision, state: object) => db.run("update revision set state = ? where record = ? and rev = ?", [stable(state), r.record, r.rev]);

	const things = revisions(THING);
	const arrangements = revisions(ARRANGEMENT);
	const usedKinds = new Set(things.map((r) => JSON.parse(r.state).kind as string));
	const usedTypes = new Set(arrangements.map((r) => JSON.parse(r.state).type as string));

	// Kinds: the defaults, then Other when a thing was one.
	const kinds = new Map<string, number>();
	const kindRows: Omit<KindState, "order">[] = [...DEFAULT_KINDS, ...(usedKinds.has("other") ? [{ name: "Other", plural: "Other", color: "stone" as const, icon: "shapes" }] : [])];
	kindRows.forEach((k, i) => kinds.set(k.name, add(KIND, { ...k, order: i + 1 })));
	for (const r of things) {
		const s = JSON.parse(r.state);
		rewrite(r, { ...s, kind: kinds.get(OLD_KINDS[s.kind] ?? "Other") ?? kinds.get("Person")! });
	}

	// Kinds of arrangement, with their roles; Other when an arrangement was one. Arrangements name
	// their kind's roles by id. A role whose kinds a 0.1.0 arrangement's thing doesn't fit takes
	// any kind instead, so nothing is lost.
	const typeRows = [
		...DEFAULT_ARRANGEMENT_KINDS,
		...(usedTypes.has("other") ? [{ name: "Other", verb: "", color: "stone" as const, icon: "link", roles: [{ name: "First party", participation: "participant" as const }, { name: "Second party", participation: "participant" as const }] }] : []),
	];
	const rolesOf = new Map<string, Role2[]>(typeRows.map((k) => [k.name, k.roles.map((r, j) => ({ id: j + 1, name: r.name, participation: r.participation, kinds: ("kinds" in r ? (r.kinds ?? []) : []).map((n) => kinds.get(n)!) }))]));
	const kindOfThing = new Map<number, number>();
	for (const r of revisions(THING)) kindOfThing.set(r.record, JSON.parse(r.state).kind);
	const planned = arrangements.map((r) => {
		const { type, a, b, ...rest } = JSON.parse(r.state);
		const old = OLD_TYPES[type] ?? OLD_TYPES.other;
		const name = rolesOf.has(old.kind) ? old.kind : "Ownership";
		const roles = rolesOf.get(name)!;
		const role = (n: string) => roles.find((x) => x.name === n) ?? roles[0];
		const parties = [
			...(a === null || a === undefined ? [] : [{ id: 1, role: role(old.a), thing: a as number }]),
			...(b === null || b === undefined ? [] : [{ id: 2, role: role(old.b), thing: b as number }]),
		];
		for (const p of parties) if (p.role.kinds.length && !p.role.kinds.includes(kindOfThing.get(p.thing) ?? -1)) p.role.kinds = [];
		return { r, rest, name, parties };
	});
	const kindIds = new Map<string, number>();
	typeRows.forEach((k, i) => {
		const state = { name: k.name, verb: k.verb, color: k.color, icon: k.icon, order: i + 1, roles: rolesOf.get(k.name)! };
		kindIds.set(k.name, add(ARRANGEMENT_KIND, state));
	});
	for (const { r, rest, name, parties } of planned) {
		const added = localDate(r.created);
		const assignments = parties.map((p) => ({ id: p.id, role: p.role.id, thing: p.thing, from: "", to: "", added }));
		const state: ArrangementState = { ...rest, kind: kindIds.get(name)!, replaces: null, parent: null, assignments };
		rewrite(r, state);
	}
	// Happenings (events): `things` becomes `involved`, which also takes arrangements.
	for (const r of revisions(OLD_EVENT)) {
		const { things, ...rest } = JSON.parse(r.state);
		rewrite(r, { ...rest, involved: things ?? [] });
	}
	db.run("insert into meta(key, value) values ('seeded', '1') on conflict(key) do update set value = excluded.value");
	db.run("update meta set value = '2' where key = 'schema'");
}

function upgrade2to3(db: Database, now: number) {
	const revisions = db
		.query<{ record: number; rev: number; state: string }, []>("select v.record, v.rev, v.state from revision v join record r on r.id = v.record where r.type = 'arrangement-kind' order by v.record, v.rev")
		.all();
	// Every revision of every kind of arrangement: its roles say whether they share and own (off).
	const latest = new Map<number, { rev: number; state: { name: string; roles: RoleTemplate[] } }>();
	for (const r of revisions) {
		const s = JSON.parse(r.state);
		const state = { ...s, roles: (s.roles as Role2[]).map((x) => ({ ...x, shares: false, owns: false })) };
		db.run("update revision set state = ? where record = ? and rev = ?", [stable(state), r.record, r.rev]);
		latest.set(r.record, { rev: r.rev, state });
	}
	// Ownership's Owner shares and owns, as World seeds them: a new revision, recorded now.
	for (const [record, { rev, state }] of latest) {
		if (state.name.toLowerCase() !== "ownership") continue;
		const owner = state.roles.find((x) => x.name.toLowerCase() === "owner" && x.participation === "participant");
		if (!owner) continue;
		const roles = state.roles.map((x) => (x === owner ? { ...x, shares: true, owns: true } : x));
		db.run("insert into revision(record, rev, state, valid_from, recorded_at) values (?, ?, ?, null, ?)", [record, rev + 1, stable({ ...state, roles }), now]);
	}
	db.run("update meta set value = '3' where key = 'schema'");
}

function upgrade3to4(db: Database) {
	// Happenings are events: the same records, ids and revisions, under their new type.
	db.run("update record set type = ? where type = ?", [EVENT, OLD_EVENT]);
	db.run("update meta set value = '4' where key = 'schema'");
}

function upgrade4to5(db: Database) {
	// Reminders are records of a new type (`reminder`): a schema 4 database has none, and nothing else changes.
	if (db.query<{ n: number }, []>("select count(*) as n from record where type = 'reminder'").get()!.n) throw new Error("world.sqlite at data schema 4 already has reminders");
	db.run("update meta set value = ? where key = 'schema'", [String(SCHEMA)]);
}

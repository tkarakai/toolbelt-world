// World's data: one SQLite database, `world.sqlite`, in the plugin's data folder.
//
// Facts are never overwritten. A thing is an identity (`thing`) and its revisions (`thing_rev`):
// every change adds a revision holding the whole state after it, with two times. `recorded_at`
// is when World learned it (epoch ms); `valid_from` is when it became true in the world (a local
// date, `YYYY-MM-DD`), or null when that is the time it was recorded. A thing's state now is its
// newest revision. Ids come from AUTOINCREMENT, so a deleted thing's id is never given to another.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** The data schema this code reads and writes (the manifest's `data.schema`). */
export const SCHEMA = 1;

/** What a thing can be, in the order the screen groups them. */
export const KINDS = [
	{ value: "person", label: "Person", group: "People", icon: "user" },
	{ value: "organization", label: "Organization", group: "Organizations", icon: "building-2" },
	{ value: "home", label: "Home", group: "Homes", icon: "house" },
	{ value: "vehicle", label: "Vehicle", group: "Vehicles", icon: "car" },
	{ value: "pet", label: "Pet", group: "Pets", icon: "paw-print" },
	{ value: "device", label: "Device", group: "Devices", icon: "smartphone" },
	{ value: "place", label: "Place", group: "Places", icon: "map-pin" },
	{ value: "other", label: "Other", group: "Other", icon: "shapes" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];
export const isKind = (v: unknown): v is Kind => KINDS.some((k) => k.value === v);
export const kindOf = (v: Kind) => KINDS.find((k) => k.value === v)!;

export const LIMITS = { name: 200, notes: 100_000 };

/** A thing as it is now: its newest revision. */
export type Thing = {
	id: number;
	name: string;
	kind: Kind;
	notes: string;
	archived: boolean;
	/** When it was added (epoch ms). */
	created: number;
	/** When its newest revision was recorded (epoch ms). */
	updated: number;
};

/** One revision of a thing: its whole state after a change, with both times. */
export type Revision = Omit<Thing, "id" | "created" | "updated"> & { rev: number; recordedAt: number; validFrom: string | null };

/** What a change may set. */
export type ThingFields = Partial<Pick<Thing, "name" | "kind" | "notes" | "archived">>;

type RevRow = { thing: number; rev: number; name: string; kind: Kind; notes: string; archived: number; valid_from: string | null; recorded_at: number; created: number };

const toThing = (r: RevRow): Thing => ({ id: r.thing, name: r.name, kind: r.kind, notes: r.notes, archived: !!r.archived, created: r.created, updated: r.recorded_at });

export class InvalidThing extends Error {}

/** Checks and tidies a change's fields; throws `InvalidThing` with words for the person. */
export function checkFields(fields: ThingFields): ThingFields {
	const out: ThingFields = { ...fields };
	if (out.name !== undefined) {
		out.name = out.name.replace(/\s+/g, " ").trim();
		if (!out.name) throw new InvalidThing("A name can't be empty.");
		if (out.name.length > LIMITS.name) throw new InvalidThing(`A name can be at most ${LIMITS.name} characters.`);
	}
	if (out.kind !== undefined && !isKind(out.kind)) throw new InvalidThing(`There's no kind "${out.kind}".`);
	if (out.notes !== undefined && out.notes.length > LIMITS.notes) throw new InvalidThing(`Notes can be at most ${LIMITS.notes} characters.`);
	return out;
}

export class Store {
	readonly db: Database;

	constructor(readonly file: string) {
		mkdirSync(dirname(file), { recursive: true });
		this.db = new Database(file, { create: true, strict: true });
		this.db.run("pragma journal_mode = wal");
		this.db.run("pragma foreign_keys = on");
		this.db.transaction(() => {
			this.db.run("create table if not exists meta(key text primary key, value text not null)");
			this.db.run("create table if not exists thing(id integer primary key autoincrement, created integer not null)");
			this.db.run(
				"create table if not exists thing_rev(thing integer not null references thing(id) on delete cascade, rev integer not null, name text not null, kind text not null, notes text not null, archived integer not null, valid_from text, recorded_at integer not null, primary key (thing, rev))",
			);
			this.db.run("insert or ignore into meta(key, value) values ('schema', ?)", [String(SCHEMA)]);
		})();
		const schema = Number(this.db.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value);
		if (schema !== SCHEMA) throw new Error(`world.sqlite has data schema ${schema}; this version reads ${SCHEMA}`);
	}

	close() {
		this.db.close();
	}

	private readonly current = `select r.*, t.created from thing t join thing_rev r on r.thing = t.id where r.rev = (select max(rev) from thing_rev where thing = t.id)`;

	/** Every thing as it is now, by name. */
	list(): Thing[] {
		return this.db.query<RevRow, []>(`${this.current} order by r.name collate nocase, t.id`).all().map(toThing);
	}

	get(id: number): Thing | undefined {
		const row = this.db.query<RevRow, [number]>(`${this.current} and t.id = ?`).get(id);
		return row ? toThing(row) : undefined;
	}

	/** Adds a thing with its first revision; returns it. */
	add(fields: Required<Pick<ThingFields, "name" | "kind">> & Pick<ThingFields, "notes">, now: number): Thing {
		const f = checkFields({ notes: "", ...fields });
		return this.db.transaction(() => {
			const id = Number(this.db.run("insert into thing(created) values (?)", [now]).lastInsertRowid);
			this.insertRev(id, 1, { name: f.name!, kind: f.kind!, notes: f.notes ?? "", archived: false }, now, null);
			return this.get(id)!;
		})();
	}

	/**
	 * Changes a thing: adds a revision with its whole state after the change. Returns the thing
	 * before and after, or undefined when there's no such thing. A change that changes nothing adds
	 * no revision.
	 */
	change(id: number, fields: ThingFields, now: number, validFrom: string | null = null): { before: Thing; after: Thing } | undefined {
		const f = checkFields(fields);
		return this.db.transaction(() => {
			const before = this.get(id);
			if (!before) return undefined;
			const next = { name: before.name, kind: before.kind, notes: before.notes, archived: before.archived, ...f };
			if (next.name === before.name && next.kind === before.kind && next.notes === before.notes && next.archived === before.archived) return { before, after: before };
			const rev = this.db.query<{ n: number }, [number]>("select max(rev) as n from thing_rev where thing = ?").get(id)!.n + 1;
			this.insertRev(id, rev, next, now, validFrom);
			return { before, after: this.get(id)! };
		})();
	}

	/** Deletes a thing and every revision of it, for good. Returns what it was. */
	delete(id: number): Thing | undefined {
		return this.db.transaction(() => {
			const before = this.get(id);
			if (before) this.db.run("delete from thing where id = ?", [id]);
			return before;
		})();
	}

	/** A thing's revisions, oldest first. */
	revisions(id: number): Revision[] {
		return this.db
			.query<RevRow, [number]>("select r.*, 0 as created from thing_rev r where thing = ? order by rev")
			.all(id)
			.map((r) => ({ rev: r.rev, name: r.name, kind: r.kind, notes: r.notes, archived: !!r.archived, recordedAt: r.recorded_at, validFrom: r.valid_from }));
	}

	private insertRev(id: number, rev: number, s: Pick<Thing, "name" | "kind" | "notes" | "archived">, now: number, validFrom: string | null) {
		this.db.run("insert into thing_rev(thing, rev, name, kind, notes, archived, valid_from, recorded_at) values (?, ?, ?, ?, ?, ?, ?, ?)", [id, rev, s.name, s.kind, s.notes, s.archived ? 1 : 0, validFrom, now]);
	}
}

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InvalidThing, Store } from "../src/store";

let dir: string;
let store: Store;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-store-"));
	store = new Store(join(dir, "world.sqlite"));
});
afterEach(() => {
	store.close();
	rmSync(dir, { recursive: true, force: true });
});

test("a change adds a revision with the whole state and both times; nothing is overwritten", () => {
	const car = store.add({ name: "Blue hatchback", kind: "vehicle" }, 1000);
	store.change(car.id, { notes: "Winter tyres" }, 2000);
	store.change(car.id, { name: "Blue Civic" }, 3000, "2026-01-15");
	expect(store.get(car.id)).toEqual({ id: car.id, name: "Blue Civic", kind: "vehicle", notes: "Winter tyres", archived: false, created: 1000, updated: 3000 });
	expect(store.revisions(car.id)).toEqual([
		{ rev: 1, name: "Blue hatchback", kind: "vehicle", notes: "", archived: false, recordedAt: 1000, validFrom: null },
		{ rev: 2, name: "Blue hatchback", kind: "vehicle", notes: "Winter tyres", archived: false, recordedAt: 2000, validFrom: null },
		{ rev: 3, name: "Blue Civic", kind: "vehicle", notes: "Winter tyres", archived: false, recordedAt: 3000, validFrom: "2026-01-15" },
	]);
});

test("a change that changes nothing adds no revision", () => {
	const t = store.add({ name: "Pepper", kind: "pet" }, 1000);
	const { before, after } = store.change(t.id, { name: " Pepper " }, 2000)!;
	expect(after).toBe(before);
	expect(store.revisions(t.id)).toHaveLength(1);
});

test("names are tidied and checked; kinds must be known", () => {
	expect(store.add({ name: "  Dr.   Kim ", kind: "person" }, 1).name).toBe("Dr. Kim");
	expect(() => store.add({ name: "   ", kind: "person" }, 1)).toThrow(InvalidThing);
	expect(() => store.add({ name: "x".repeat(201), kind: "person" }, 1)).toThrow("at most 200");
	expect(() => store.add({ name: "Rock", kind: "mineral" as never }, 1)).toThrow('no kind "mineral"');
});

test("a deleted thing goes with its revisions, and its id is never given to another", () => {
	const a = store.add({ name: "A", kind: "other" }, 1);
	store.change(a.id, { notes: "n" }, 2);
	expect(store.delete(a.id)?.name).toBe("A");
	expect(store.get(a.id)).toBeUndefined();
	expect(store.revisions(a.id)).toEqual([]);
	expect(store.add({ name: "B", kind: "other" }, 3).id).toBeGreaterThan(a.id);
});

test("the list is by name, ignoring case, and survives reopening the database", () => {
	for (const name of ["banana", "Apple", "cherry"]) store.add({ name, kind: "other" }, 1);
	store.close();
	store = new Store(join(dir, "world.sqlite"));
	expect(store.list().map((t) => t.name)).toEqual(["Apple", "banana", "cherry"]);
});

test("a database from another data schema is refused", () => {
	store.db.run("update meta set value = '99' where key = 'schema'");
	store.close();
	expect(() => (store = new Store(join(dir, "world.sqlite")))).toThrow("data schema 99");
	store = new Store(join(dir, "other.sqlite"));
});

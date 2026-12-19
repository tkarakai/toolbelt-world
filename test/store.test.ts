import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stable, Store } from "../src/store";

type S = { name: string; notes: string };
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
	const car = store.add<S>("thing", { name: "Blue hatchback", notes: "" }, 1000);
	store.change<S>("thing", car.id, { notes: "Winter tyres" }, 2000);
	store.change<S>("thing", car.id, { name: "Blue Civic" }, 3000, "2026-01-15");
	expect(store.get<S>("thing", car.id)).toEqual({ id: car.id, name: "Blue Civic", notes: "Winter tyres", created: 1000, updated: 3000 });
	expect(store.revisions<S>(car.id)).toEqual([
		{ rev: 1, state: { name: "Blue hatchback", notes: "" }, recordedAt: 1000, validFrom: null },
		{ rev: 2, state: { name: "Blue hatchback", notes: "Winter tyres" }, recordedAt: 2000, validFrom: null },
		{ rev: 3, state: { name: "Blue Civic", notes: "Winter tyres" }, recordedAt: 3000, validFrom: "2026-01-15" },
	]);
});

test("a change that changes nothing adds no revision", () => {
	const t = store.add<S>("thing", { name: "Pepper", notes: "" }, 1000);
	const { before, after } = store.change<S>("thing", t.id, { name: "Pepper" }, 2000)!;
	expect(after).toBe(before);
	expect(store.revisions(t.id)).toHaveLength(1);
});

test("records are kept by type; a record of another type isn't found", () => {
	const t = store.add("thing", { name: "A" }, 1);
	store.add("arrangement", { type: "care" }, 2);
	expect(store.all("thing").map((r) => r.id)).toEqual([t.id]);
	expect(store.get("arrangement", t.id)).toBeUndefined();
	expect(store.change("arrangement", t.id, { x: 1 }, 3)).toBeUndefined();
});

test("a deleted record goes with its revisions, and its id is never given to another", () => {
	const a = store.add<S>("thing", { name: "A", notes: "" }, 1);
	store.change<S>("thing", a.id, { notes: "n" }, 2);
	expect(store.delete<S>("thing", a.id)?.name).toBe("A");
	expect(store.get("thing", a.id)).toBeUndefined();
	expect(store.revisions(a.id)).toEqual([]);
	expect(store.add("arrangement", {}, 3).id).toBeGreaterThan(a.id);
});

test("states are written with their keys in a stable order", () => {
	expect(stable({ b: 1, a: { d: 2, c: [{ f: 1, e: 2 }] } })).toBe('{"a":{"c":[{"e":2,"f":1}],"d":2},"b":1}');
	store.add("thing", { notes: "x", name: "y" }, 1);
	store.close();
	store = new Store(join(dir, "world.sqlite"));
	expect(store.all("thing")[0]).toMatchObject({ name: "y", notes: "x" });
	expect(readFileSync(join(dir, "world.sqlite")).length).toBeGreaterThan(0);
});

test("a database from another data schema is refused", () => {
	store.setMeta("schema", "99");
	store.close();
	expect(() => (store = new Store(join(dir, "world.sqlite")))).toThrow("data schema 99");
	store = new Store(join(dir, "other.sqlite"));
});

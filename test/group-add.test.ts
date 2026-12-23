// New from a kind group's header (ui.group-add): People & things and Arrangements offer a + on each
// kind's header that opens New with that kind chosen; Ended takes none; Events has none.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, EVENTS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { world } from "../src/plugin";
import { Store } from "../src/store";
import manifest from "../toolbelt.json";

const CAPS = ["ui.core", "ui.typed-values", "preferences", "agent.declared-map", "ui.tag-multiple", "ui.options-field", "ui.recurrence-field", "ui.rich-fields", "ui.row-pane", "ui.action-key", "event.unchanged", "navigate"];
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);
const H = surface(EVENTS);

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-group-add-"));
	file = join(dir, "world.sqlite");
});
afterEach(() => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

function withWorld<R>(fn: (w: World) => R): R {
	const w = new World(new Store(file), () => clock);
	try {
		return fn(w);
	} finally {
		w.store.close();
	}
}

/** A car insured and owned, and a lease that ended. */
async function start(caps: string[]) {
	withWorld((w) => {
		const me = w.selfId();
		const car = w.addThing({ name: "Blue hatchback", kind: w.kindNamed("Vehicle")!.id });
		const insurer = w.addThing({ name: "Acme Insurance", kind: w.kindNamed("Organization")!.id });
		w.addArrangement({ kind: w.arrangementKindNamed("Insurance")!.id, parties: [[insurer.id], [car.id]], renews: "2027-03-01" });
		w.addArrangement({ kind: w.arrangementKindNamed("Lease")!.id, parties: [[insurer.id], [me]], ends: "2025-01-31" });
	});
	host = fakeHost(world({ file, now: () => ++clock }));
	await host.hello(caps);
	for (const s of [T, A, H]) await host.open(s);
}

const tree = (s: string): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === s && m.instance === PERSON).at(-1) as any)?.tree;
const table = (s: string) => tree(s).children[0];
const event = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload);
const fields = (s: string) => tree(s).dialog.children.flatMap((n: any) => n.fields ?? []);
const value = (s: string, id: string) => fields(s).find((f: any) => f.id === id).value;

test("it is an optional capability", () => {
	expect(manifest.capabilities.optional).toContain("ui.group-add");
});

test("only hosts with ui.group-add get the header button, and never on Events", async () => {
	await start(CAPS);
	expect(table(T).groupAdd).toBeUndefined();
	expect(table(A).groupAdd).toBeUndefined();
	host!.close();
	rmSync(dir, { recursive: true, force: true });
	dir = mkdtempSync(join(tmpdir(), "world-group-add-"));
	file = join(dir, "world.sqlite");
	await start([...CAPS, "ui.group-add"]);
	expect(table(T).groupAdd).toMatchObject({ id: "new-thing-in", label: "New", key: "n" });
	expect(table(A).groupAdd).toMatchObject({ id: "new-arrangement-in", label: "New arrangement", key: "n" });
	expect(JSON.stringify(tree(H))).not.toContain("groupAdd");
});

test("a kind's + opens New with that kind, and Save keeps it", async () => {
	await start([...CAPS, "ui.group-add"]);
	const vehicle = String(withWorld((w) => w.kindNamed("Vehicle")!.id));
	await event(T, "new-thing-in", { table: "things", groups: [vehicle] });
	expect(tree(T).dialog.id).toBe("thing-new");
	expect(value(T, "kind")).toBe("Vehicle");
	await event(T, "field", { form: "thing-draft", field: "name", value: "Red bike" });
	expect((await event(T, "save", { dialog: "thing-new" })).error).toBeUndefined();
	expect(withWorld((w) => w.kindOf(w.things().find((t) => t.name === "Red bike")!).name)).toBe("Vehicle");
	// A kind that's gone starts as New does.
	await event(T, "new-thing-in", { table: "things", groups: ["999"] });
	expect(value(T, "kind")).toBe("Person");
});

test("an arrangement kind's + opens New arrangement of that kind with its roles; Ended has none", async () => {
	await start([...CAPS, "ui.group-add"]);
	const ended = table(A).rows.find((r: any) => r.group[0].id === "ended");
	expect(ended.group[0].add).toBe(false);
	const insurance = String(withWorld((w) => w.arrangementKindNamed("Insurance")!.id));
	await event(A, "new-arrangement-in", { table: "arrangements", groups: [insurance] });
	expect(tree(A).dialog.id).toBe("arrangement-new");
	expect(value(A, "kind")).toBe("Insurance");
	// The kind is chosen already, so typing starts in Name.
	expect(fields(A).filter((f: any) => f.autofocus).map((f: any) => f.id)).toEqual(["name"]);
	const roles = withWorld((w) => w.arrangementKindNamed("Insurance")!.roles.map((r) => r.name));
	expect(fields(A).filter((f: any) => f.id.startsWith("role")).map((f: any) => f.label)).toEqual(roles);
});

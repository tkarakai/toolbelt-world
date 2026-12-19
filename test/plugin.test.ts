// World's screens on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { world } from "../src/plugin";
import { SAMPLE, SAMPLE_ARRANGEMENTS } from "../src/sample";
import { Store } from "../src/store";

const CAPS = ["ui.core", "agent.declared-map", "ui.rich-fields", "ui.row-pane", "ui.action-key", "event.unchanged", "ui.history", "ui.history-created", "navigate", "ui.list-open", "ui.cell-suffix"];
const AGENT = "agent-1";
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-"));
	file = join(dir, "world.sqlite");
	clock = Date.parse("2026-12-19T12:00:00");
});
afterEach(() => {
	// Every screen rendered in a test matched the declaration, and every message passed the host's checks.
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** Opens the database the plugin uses, runs `fn` on it and closes it again. */
function withWorld<T>(fn: (w: World) => T): T {
	const w = new World(new Store(file), () => clock);
	try {
		return fn(w);
	} finally {
		w.store.close();
	}
}

async function start(seed: (w: World) => void = () => {}, options: { sandbox?: boolean; caps?: string[] } = {}) {
	withWorld(seed);
	host = fakeHost(world({ file, now: () => ++clock }), { sandbox: options.sandbox });
	await host.hello(options.caps ?? CAPS);
	await host.open(T);
	await host.open(A);
	return host;
}

const tree = (s: string = T, instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === s && m.instance === instance).at(-1) as any)?.tree;
const table = (s: string = T, instance?: string) => tree(s, instance).children[0];
const titles = (s: string = T) => table(s).rows.map((r: any) => (s === T ? r.cells.name.text : r.cells.title.text));
const row = (s: string, title: string) => table(s).rows.find((r: any) => (s === T ? r.cells.name.text : r.cells.title.text) === title);
const event = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload);
const agentEvent = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const nodeIn = (nodes: any[], type: string, title?: string): any => nodes.find((n) => n.type === type && (title === undefined || n.title === title));

// ── People & things ──

test("a new World holds Me, marked as you, which can't be archived or deleted", async () => {
	await start();
	expect(titles()).toEqual(["Me"]);
	const me = table().rows[0];
	expect(me.cells.name.suffix).toEqual({ text: "You" });
	expect(me.actions).toEqual([]);
	expect(tree().summary).toBe("1 thing");
	expect((await event(T, "delete", { rowId: me.id })).error).toContain("Me can't be deleted.");
});

test("rows are grouped by kind, Me first among people, each with its drawer and history", async () => {
	await start((w) => {
		w.addThing({ name: "Blue hatchback", kind: "vehicle" });
		w.addThing({ name: "Dr. Kim", kind: "person", notes: "Family doctor" });
		w.addThing({ name: "Acme Insurance", kind: "organization" });
	});
	expect(titles()).toEqual(["Me", "Dr. Kim", "Acme Insurance", "Blue hatchback"]);
	const kim = row(T, "Dr. Kim");
	expect(kim.group).toEqual([{ id: "person", label: "People", icon: "user" }]);
	expect(kim.actions).toEqual(["archive", "delete"]);
	expect(nodeIn(kim.pane, "form").fields.map((f: any) => [f.id, f.value])).toEqual([
		["name", "Dr. Kim"],
		["kind", "person"],
		["notes", "Family doctor"],
	]);
	expect(nodeIn(kim.pane, "card", "History").children[0]).toMatchObject({ type: "history", row: kim.id });
});

test("New opens a draft; Save adds it, selects it and records the add", async () => {
	await start();
	await event(T, "new-thing", {});
	expect(tree().dialog.id).toBe("thing-new");
	await event(T, "field", { form: "thing-draft", field: "name", value: "Lake house" });
	await event(T, "field", { form: "thing-draft", field: "kind", value: "home" });
	const result = await event(T, "save", { dialog: "thing-new" });
	expect(result.error).toBeUndefined();
	const lake = row(T, "Lake house");
	expect(result.records).toEqual([{ row: lake.id, kind: "add" }]);
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === THINGS && m.select === lake.id)).toBe(true);
	expect(tree().dialog).toBeUndefined();
});

test("Save without a name says so in the dialog and adds nothing", async () => {
	await start();
	await event(T, "new-thing", {});
	const result = await event(T, "save", { dialog: "thing-new" });
	expect(result.error).toContain("A name can't be empty.");
	expect(tree().dialog.children[0]).toEqual({ type: "text", text: "A name can't be empty.", tone: "danger" });
	expect(titles()).toEqual(["Me"]);
});

test("an agent's New runs in its own instance, apart from the person's draft", async () => {
	await start();
	await host!.open(T, AGENT);
	await event(T, "new-thing", {});
	await event(T, "field", { form: "thing-draft", field: "name", value: "Person's draft" });
	await agentEvent(T, "new-thing", {});
	await agentEvent(T, "field", { form: "thing-draft", field: "name", value: "Pepper" });
	await agentEvent(T, "field", { form: "thing-draft", field: "kind", value: "pet" });
	await agentEvent(T, "save", { dialog: "thing-new" });
	expect(titles()).toEqual(["Me", "Pepper"]);
	expect(tree().dialog.children.at(-1).fields[0].value).toBe("Person's draft");
	expect(host!.messages.some((m: any) => m.type === "navigate")).toBe(false);
});

test("the drawer's fields save as they change, each a revision", async () => {
	await start((w) => void w.addThing({ name: "Blue hatchback", kind: "vehicle" }));
	const id = row(T, "Blue hatchback").id;
	await event(T, "field", { form: "thing", field: "notes", value: "Oil every 8,000 km", rowId: id });
	await event(T, "field", { form: "thing", field: "name", value: "Blue Civic", rowId: id });
	expect((await event(T, "field", { form: "thing", field: "name", value: "Blue Civic", rowId: id })).unchanged).toBe(true);
	expect(withWorld((w) => w.store.revisions<any>(Number(id)).map((r) => [r.state.name, r.state.notes]))).toEqual([
		["Blue hatchback", ""],
		["Blue hatchback", "Oil every 8,000 km"],
		["Blue Civic", "Oil every 8,000 km"],
	]);
	expect((await event(T, "field", { form: "thing", field: "name", value: " ", rowId: id })).error).toContain("A name can't be empty.");
	expect((await event(T, "field", { form: "thing", field: "kind", value: "spaceship", rowId: id })).error).toContain('no kind "spaceship"');
});

test("Archive hides it behind the Archive filter, and its record reverts", async () => {
	await start((w) => void w.addThing({ name: "Old phone", kind: "device" }));
	const id = row(T, "Old phone").id;
	const result = await event(T, "archive", { rowId: id });
	expect(result.records).toEqual([{ row: id, field: "Archived", from: "No", to: "Yes", revert: { archived: false } }]);
	expect(host!.revertible("archive")).toBe(true);
	expect(titles()).toEqual(["Me"]);
	await host!.setView(T, PERSON, { filters: { archived: ["yes"] } });
	expect(titles()).toEqual(["Old phone"]);
	expect(table().rows[0].actions).toEqual(["unarchive", "delete"]);
	expect((await event(T, "archive", { rowId: id })).unchanged).toBe(true);
	expect((await host!.revert({ row: id, name: "archive", revert: { archived: false } })).error).toBeUndefined();
	expect(withWorld((w) => w.thing(Number(id))!.archived)).toBe(false);
	expect((await host!.revert({ row: id, name: "archive", revert: { archived: false } })).error).toContain("not archived already");
});

test("search and the Kind filter narrow the rows, and the filter counts each kind", async () => {
	await start((w) => {
		w.addThing({ name: "Dr. Kim", kind: "person", notes: "Family doctor at Lakeside" });
		w.addThing({ name: "Lakeside Clinic", kind: "organization" });
		w.addThing({ name: "Pepper", kind: "pet" });
	});
	await host!.setView(T, PERSON, { search: "lakeside" });
	expect(titles()).toEqual(["Dr. Kim", "Lakeside Clinic"]);
	await host!.setView(T, PERSON, { search: "lakeside", filters: { kind: ["organization"] } });
	expect(titles()).toEqual(["Lakeside Clinic"]);
	expect(tree().filters[0].options.find((o: any) => o.value === "pet").count).toBe(1);
	await host!.setView(T, PERSON, { search: "nothing like this" });
	expect(table().empty.title).toBe("Nothing matches");
});

// ── Arrangements ──

function insured(w: World) {
	const me = w.selfId();
	const car = w.addThing({ name: "Blue hatchback", kind: "vehicle" });
	const insurer = w.addThing({ name: "Harbor Mutual", kind: "organization" });
	w.addArrangement({ type: "ownership", a: me, b: car.id, starts: "2021-05-14" });
	w.addArrangement({ type: "insurance", a: insurer.id, b: car.id, renews: "2027-03-01" });
	w.addArrangement({ type: "lease", a: insurer.id, b: me, ends: "2025-01-31" });
}

test("an empty Arrangements screen says what arrangements are", async () => {
	await start();
	expect(table(A).empty.title).toBe("No arrangements yet");
});

test("arrangements are grouped by kind, ended ones last, each reading by its parties", async () => {
	await start(insured);
	expect(titles(A)).toEqual(["Me owns Blue hatchback", "Harbor Mutual insures Blue hatchback", "Harbor Mutual rents to Me"]);
	expect(table(A).rows.map((r: any) => r.group[0].label)).toEqual(["Ownership", "Insurance", "Ended"]);
	const ins = row(A, "Harbor Mutual insures Blue hatchback");
	expect(ins.cells.renews).toBe("Mar 1, 2027");
	const form = nodeIn(ins.pane, "form");
	expect(form.fields.map((f: any) => [f.id, f.label])).toEqual([
		["name", "Name"],
		["type", "Kind"],
		["a", "Insurer"],
		["b", "Insured"],
		["starts", "Starts"],
		["renews", "Renews"],
		["ends", "Ends"],
		["notes", "Notes"],
	]);
	expect(form.fields.find((f: any) => f.id === "a").options.map((o: any) => o.label)).toEqual(["Me", "Blue hatchback", "Harbor Mutual"]);
	expect(nodeIn(ins.pane, "card", "Parties").children[0].items.map((i: any) => [i.title, i.subtitle])).toEqual([
		["Harbor Mutual", "Insurer"],
		["Blue hatchback", "Insured"],
	]);
});

test("a thing's drawer lists its arrangements with its role, and opening one goes there", async () => {
	await start(insured);
	const car = row(T, "Blue hatchback");
	const list = nodeIn(car.pane, "card", "Arrangements").children[0];
	expect(list.items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([
		["Harbor Mutual insures Blue hatchback", "Insured", "Renews Mar 1, 2027"],
		["Me owns Blue hatchback", "Owned", undefined],
	]);
	expect(list.open.id).toBe("open-arrangement");
	await event(T, "open-arrangement", { list: "arrangements", item: list.items[0].id, rowId: car.id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === ARRANGEMENTS && m.select === list.items[0].id)).toBe(true);
	// And back: an arrangement's party opens the thing.
	const parties = nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "Parties").children[0];
	await event(A, "open-party", { list: "parties", item: car.id, rowId: list.items[0].id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === THINGS && m.select === car.id)).toBe(true);
	expect(parties.open.id).toBe("open-party");
});

test("New arrangement starts with Me as the first party; Save adds it", async () => {
	await start((w) => void w.addThing({ name: "Pepper", kind: "pet" }));
	const pepper = row(T, "Pepper").id;
	await event(A, "new-arrangement", {});
	const dialog = tree(A).dialog;
	expect(dialog.id).toBe("arrangement-new");
	expect(dialog.children.at(-1).fields.find((f: any) => f.id === "a").value).toBe(row(T, "Me").id);
	const refused = await event(A, "save-arrangement", { dialog: "arrangement-new" });
	expect(refused.error).toContain("Choose its Owner and its Owned.");
	await event(A, "field", { form: "arrangement-draft", field: "b", value: pepper });
	await event(A, "field", { form: "arrangement-draft", field: "starts", value: "2024-06-01" });
	const result = await event(A, "save-arrangement", { dialog: "arrangement-new" });
	expect(result.error).toBeUndefined();
	expect(titles(A)).toEqual(["Me owns Pepper"]);
	expect(row(A, "Me owns Pepper").pane[0].fields.find((f: any) => f.id === "starts").value).toBe("2024-06-01");
	expect(tree(A).dialog).toBeUndefined();
});

test("an arrangement's fields save as they change; the parties' labels follow its kind", async () => {
	await start(insured);
	const id = row(A, "Me owns Blue hatchback").id;
	await event(A, "field", { form: "arrangement", field: "type", value: "warranty", rowId: id });
	const warranty = row(A, "Me's warranty covers Blue hatchback").pane[0].fields;
	expect(warranty.find((f: any) => f.id === "a").label).toBe("Provider");
	expect(warranty.find((f: any) => f.id === "name")).toMatchObject({ heading: true, value: "", placeholder: "Me's warranty covers Blue hatchback" });
	await event(A, "field", { form: "arrangement", field: "name", value: "Extended warranty", rowId: id });
	expect(titles(A)).toContain("Extended warranty");
	expect((await event(A, "field", { form: "arrangement", field: "b", value: "", rowId: id })).error).toContain("Choose its Covered.");
	expect((await event(A, "field", { form: "arrangement", field: "ends", value: "never", rowId: id })).error).toContain("isn't a date");
});

test("deleting a thing takes it out of its arrangements; deleting an arrangement removes it", async () => {
	await start(insured);
	const car = row(T, "Blue hatchback").id;
	const result = await event(T, "delete", { rowId: car });
	expect(result.records).toContainEqual({ row: car, kind: "remove" });
	expect(result.records!.filter((r: any) => r.field === "Party")).toHaveLength(2);
	expect(titles(A)).toEqual(["Me owns —", "Harbor Mutual insures —", "Harbor Mutual rents to Me"]);
	const lease = row(A, "Harbor Mutual rents to Me").id;
	expect((await event(A, "delete-arrangement", { rowId: lease })).records).toEqual([{ row: lease, kind: "remove" }]);
	expect(titles(A)).not.toContain("Harbor Mutual rents to Me");
});

test("search and the Kind filter narrow arrangements", async () => {
	await start(insured);
	await host!.setView(A, PERSON, { search: "insures" });
	expect(titles(A)).toEqual(["Harbor Mutual insures Blue hatchback"]);
	await host!.setView(A, PERSON, { filters: { type: ["lease"] } });
	expect(titles(A)).toEqual(["Harbor Mutual rents to Me"]);
});

// ── everything else ──

test("a sandboxed profile starts with the fictional sample, once", async () => {
	await start(() => {}, { sandbox: true });
	expect(titles()).toHaveLength(SAMPLE.length + 1);
	expect(titles(A)).toHaveLength(SAMPLE_ARRANGEMENTS.length);
	host!.close();
	host = fakeHost(world({ file }), { sandbox: true });
	await host.hello(CAPS);
	expect(withWorld((w) => w.things().length)).toBe(SAMPLE.length + 1);
});

test("without ui.history or ui.list-open the drawers do without them", async () => {
	await start(insured, { caps: CAPS.filter((c) => c !== "ui.history" && c !== "ui.list-open") });
	const car = row(T, "Blue hatchback");
	expect(car.pane.map((n: any) => n.type)).toEqual(["form", "card"]);
	expect(nodeIn(car.pane, "card", "Arrangements").children[0].open).toBeUndefined();
});

test("events that aren't World's, or write nothing, are not handled", async () => {
	await start();
	expect((await event(T, "save", { dialog: "thing-new" })).handled).toBe(false);
	expect((await event(A, "save-arrangement", { dialog: "arrangement-new" })).handled).toBe(false);
	expect((await event(T, "field", { form: "thing-draft", field: "name", value: "x" })).handled).toBe(false);
});

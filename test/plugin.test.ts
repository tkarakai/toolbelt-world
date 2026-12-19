// World's screen on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { SCREEN } from "../src/declared";
import { world } from "../src/plugin";
import { SAMPLE } from "../src/sample";
import { Store } from "../src/store";

const CAPS = ["ui.core", "agent.declared-map", "ui.rich-fields", "ui.row-pane", "ui.action-key", "event.unchanged", "ui.history", "ui.history-created", "navigate"];
const AGENT = "agent-1";

let dir: string;
let file: string;
let clock = 1_000_000;
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-"));
	file = join(dir, "world.sqlite");
	clock = 1_000_000;
});
afterEach(async () => {
	// Every screen rendered in a test matched the declaration, and every message passed the host's checks.
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

async function start(seed: (s: Store) => void = () => {}, sandbox = false) {
	const s = new Store(file);
	seed(s);
	s.close();
	host = fakeHost(world({ file, now: () => ++clock }), { sandbox });
	await host.hello(CAPS);
	await host.open(SCREEN);
	return host;
}

const tree = (instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === SCREEN && m.instance === instance).at(-1) as any)?.tree;
const table = (instance?: string) => tree(instance).children[0];
const names = (instance?: string) => table(instance).rows.map((r: any) => r.cells.name.text);
const event = (name: string, payload?: unknown) => host!.event(SCREEN, name, payload);
const agentEvent = (name: string, payload?: unknown) => host!.event(SCREEN, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const saved = () => {
	const s = new Store(file);
	try {
		return s.list();
	} finally {
		s.close();
	}
};

test("an empty World says what it's for", async () => {
	await start();
	expect(table().rows).toEqual([]);
	expect(table().empty.title).toBe("No people or things yet");
	expect(tree().summary).toBe("0 things");
});

test("rows are grouped by kind, people first, each with its drawer and history", async () => {
	await start((s) => {
		s.add({ name: "Blue hatchback", kind: "vehicle" }, 1);
		s.add({ name: "Dr. Kim", kind: "person", notes: "Family doctor" }, 2);
		s.add({ name: "Acme Insurance", kind: "organization" }, 3);
	});
	expect(names()).toEqual(["Dr. Kim", "Acme Insurance", "Blue hatchback"]);
	const kim = table().rows[0];
	expect(kim.group).toEqual([{ id: "person", label: "People", icon: "user" }]);
	expect(kim.actions).toEqual(["archive", "delete"]);
	const form = kim.pane.find((n: any) => n.type === "form");
	expect(form.fields.map((f: any) => [f.id, f.value])).toEqual([
		["name", "Dr. Kim"],
		["kind", "person"],
		["notes", "Family doctor"],
	]);
	expect(kim.pane.find((n: any) => n.type === "card").children[0]).toEqual({ type: "history", row: kim.id, created: 2 });
});

test("New opens a draft; Save adds it, selects it and records the add", async () => {
	await start();
	await event("new-thing", {});
	expect(tree().dialog.id).toBe("thing-new");
	await event("field", { form: "thing-draft", field: "name", value: "Lake house" });
	await event("field", { form: "thing-draft", field: "kind", value: "home" });
	const result = await event("save", { dialog: "thing-new" });
	expect(result.error).toBeUndefined();
	const [lake] = saved();
	expect(lake).toMatchObject({ name: "Lake house", kind: "home" });
	expect(result.records).toEqual([{ row: String(lake!.id), kind: "add" }]);
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.select === String(lake!.id))).toBe(true);
	expect(tree().dialog).toBeUndefined();
	expect(names()).toEqual(["Lake house"]);
});

test("Save without a name says so in the dialog and adds nothing", async () => {
	await start();
	await event("new-thing", {});
	const result = await event("save", { dialog: "thing-new" });
	expect(result.error).toContain("A name can't be empty.");
	expect(tree().dialog.children[0]).toEqual({ type: "text", text: "A name can't be empty.", tone: "danger" });
	expect(saved()).toEqual([]);
});

test("an agent's New runs in its own instance, apart from the person's draft", async () => {
	await start();
	await host!.open(SCREEN, AGENT);
	await event("new-thing", {});
	await event("field", { form: "thing-draft", field: "name", value: "Person's draft" });
	await agentEvent("new-thing", {});
	await agentEvent("field", { form: "thing-draft", field: "name", value: "Pepper" });
	await agentEvent("field", { form: "thing-draft", field: "kind", value: "pet" });
	await agentEvent("save", { dialog: "thing-new" });
	expect(saved().map((t) => t.name)).toEqual(["Pepper"]);
	// The person's dialog is still open with their draft; the agent's result navigates nowhere.
	expect(tree().dialog.children.at(-1).fields[0].value).toBe("Person's draft");
	expect(host!.messages.some((m: any) => m.type === "navigate")).toBe(false);
});

test("the drawer's fields save as they change, each a revision", async () => {
	await start((s) => void s.add({ name: "Blue hatchback", kind: "vehicle" }, 1));
	const id = table().rows[0].id;
	await event("field", { form: "thing", field: "notes", value: "Oil every 8,000 km", rowId: id });
	await event("field", { form: "thing", field: "name", value: "Blue Civic", rowId: id });
	const same = await event("field", { form: "thing", field: "name", value: "Blue Civic", rowId: id });
	expect(same.unchanged).toBe(true);
	expect(names()).toEqual(["Blue Civic"]);
	const s = new Store(file);
	expect(s.revisions(Number(id)).map((r) => [r.name, r.notes])).toEqual([
		["Blue hatchback", ""],
		["Blue hatchback", "Oil every 8,000 km"],
		["Blue Civic", "Oil every 8,000 km"],
	]);
	s.close();
	const empty = await event("field", { form: "thing", field: "name", value: " ", rowId: id });
	expect(empty.error).toContain("A name can't be empty.");
	const kind = await event("field", { form: "thing", field: "kind", value: "spaceship", rowId: id });
	expect(kind.error).toContain('no kind "spaceship"');
});

test("Archive hides it behind the Archive filter, and its record reverts", async () => {
	await start((s) => void s.add({ name: "Old phone", kind: "device" }, 1));
	const id = table().rows[0].id;
	const result = await event("archive", { rowId: id });
	expect(result.records).toEqual([{ row: id, field: "Archived", from: "No", to: "Yes", revert: { archived: false } }]);
	expect(host!.revertible("archive")).toBe(true);
	expect(names()).toEqual([]);
	await host!.setView(SCREEN, PERSON, { filters: { archived: ["yes"] } });
	expect(names()).toEqual(["Old phone"]);
	expect(table().rows[0].actions).toEqual(["unarchive", "delete"]);
	expect((await event("archive", { rowId: id })).unchanged).toBe(true);

	const reverted = await host!.revert({ row: id, name: "archive", revert: { archived: false } });
	expect(reverted.error).toBeUndefined();
	expect(saved()[0]!.archived).toBe(false);
	const again = await host!.revert({ row: id, name: "archive", revert: { archived: false } });
	expect(again.error).toContain("not archived already");
});

test("Delete removes it for good, and a row that's gone is refused", async () => {
	await start((s) => void s.add({ name: "Scratch", kind: "other" }, 1));
	const id = table().rows[0].id;
	expect((await event("delete", { rowId: id })).records).toEqual([{ row: id, kind: "remove" }]);
	expect(saved()).toEqual([]);
	expect((await event("archive", { rowId: id })).error).toContain("no longer here");
});

test("search and the Kind filter narrow the rows, and the filter counts each kind", async () => {
	await start((s) => {
		s.add({ name: "Dr. Kim", kind: "person", notes: "Family doctor at Lakeside" }, 1);
		s.add({ name: "Lakeside Clinic", kind: "organization" }, 2);
		s.add({ name: "Pepper", kind: "pet" }, 3);
	});
	await host!.setView(SCREEN, PERSON, { search: "lakeside" });
	expect(names()).toEqual(["Dr. Kim", "Lakeside Clinic"]);
	await host!.setView(SCREEN, PERSON, { search: "lakeside", filters: { kind: ["organization"] } });
	expect(names()).toEqual(["Lakeside Clinic"]);
	expect(tree().filters[0].options.find((o: any) => o.value === "pet").count).toBe(1);
	await host!.setView(SCREEN, PERSON, { search: "nothing like this" });
	expect(table().empty.title).toBe("Nothing matches");
});

test("a sandboxed profile starts with the fictional sample, once", async () => {
	await start(() => {}, true);
	expect(saved()).toHaveLength(SAMPLE.length);
	host!.close();
	host = fakeHost(world({ file }), { sandbox: true });
	await host.hello(CAPS);
	expect(saved()).toHaveLength(SAMPLE.length);
});

test("without ui.history the drawer has no History section", async () => {
	const s = new Store(file);
	s.add({ name: "Pepper", kind: "pet" }, 1);
	s.close();
	host = fakeHost(world({ file }));
	await host.hello(CAPS.filter((c) => c !== "ui.history"));
	await host.open(SCREEN);
	expect(table().rows[0].pane.map((n: any) => n.type)).toEqual(["form"]);
});

test("events that aren't World's, or write nothing, are not handled", async () => {
	await start();
	expect((await event("save", { dialog: "thing-new" })).handled).toBe(false);
	expect((await event("field", { form: "thing-draft", field: "name", value: "x" })).handled).toBe(false);
});

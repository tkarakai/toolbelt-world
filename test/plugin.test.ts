// World's screens on the SDK's fake host: every render is checked against the declaration (the map
// agents read), and every change goes through the events the person's screen or an agent sends.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PREFERENCES, PERSON, type Preferences } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, EVENTS, SETTINGS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { namedAlike, world } from "../src/plugin";
import { SAMPLE, SAMPLE_ARRANGEMENTS, SAMPLE_DOCUMENTS, SAMPLE_EVENTS, SAMPLE_MEASUREMENTS } from "../src/sample";
import { Store } from "../src/store";
import { TERM_TYPES } from "../src/terms";

/** A kind's or an arrangement kind's id by its name. */
const kindId = (w: World, name: string) => w.kindNamed(name)!.id;
const akindId = (w: World, name: string) => w.arrangementKindNamed(name)!.id;
/** Makes a kind of arrangement one of the person's own: understood as nothing, so its roles are free to change. */
const plain = (w: World, name: string) => {
	const k = w.arrangementKindNamed(name)!;
	w.setRoles(k.id, k.roles, { means: undefined });
};
/** `seed`, then the kind named made the person's own (`plain`). */
const withPlain = (seed: (w: World) => void, name: string) => (w: World) => {
	seed(w);
	plain(w, name);
};


const CAPS = ["ui.core", "ui.typed-values", "preferences", "agent.declared-map", "ui.tag-multiple", "ui.options-field", "ui.recurrence-field", "ui.rich-fields", "ui.row-pane", "ui.action-key", "event.unchanged", "ui.history", "ui.history-created", "navigate", "ui.list-open", "ui.cell-suffix"];
const AGENT = "agent-1";
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);
const H = surface(EVENTS);
const S = surface(SETTINGS);
/** The Settings page's two tables, each by its own name here: both are on the one surface. */
const K = "settings:kinds";
const AK = "settings:arrangement-kinds";
const real = (s: string) => (s === K || s === AK ? S : s);

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
/** What the plugin asked to open: [path, reveal]. */
let opened: [string, boolean][] = [];
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-"));
	file = join(dir, "world.sqlite");
	clock = Date.parse("2026-12-19T12:00:00");
	opened = [];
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

async function start(seed: (w: World) => void = () => {}, options: { sandbox?: boolean; caps?: string[]; preferences?: Partial<Preferences> } = {}) {
	withWorld(seed);
	host = fakeHost(world({ file, now: () => ++clock, open: (path, reveal) => void opened.push([path, reveal]) }), { sandbox: options.sandbox, ...(options.preferences && { preferences: { ...DEFAULT_PREFERENCES, timeZone: "UTC", ...options.preferences } }) });
	await host.hello(options.caps ?? CAPS);
	await host.open(T);
	await host.open(A);
	await host.open(H);
	return host;
}

const tree = (s: string = T, instance: string = PERSON): any =>
	// As the person reads it: typed values formatted by the preferences (US English).
	host!.shown(real(s), instance) as any;
const table = (s: string = T, instance?: string) => (s === K ? tree(s, instance).children[0].children[0] : s === AK ? tree(s, instance).children[1].children[0] : tree(s, instance).children[0]);
const titleOf = (s: string, r: any) => (s === T || s === K || s === AK ? r.cells.name.text : r.cells.title.text);
const titles = (s: string = T) => table(s).rows.map((r: any) => titleOf(s, r));
const row = (s: string, title: string) => table(s).rows.find((r: any) => titleOf(s, r) === title);
const event = (s: string, name: string, payload?: unknown) => host!.event(real(s), name, payload);
const agentEvent = (s: string, name: string, payload?: unknown) => host!.event(s, name, payload, { instance: AGENT, origin: "agent", agent: "Claude Code" });
const nodeIn = (nodes: any[], type: string, title?: string): any => nodes.find((n) => n.type === type && (title === undefined || n.title === title));

/** A list item's second line as it reads: its pills (roles, kinds), then its text. */
const said = (i: any) => [...(i.tags ?? []).map((t: any) => t.text), i.subtitle].filter(Boolean).join(" · ") || undefined;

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
		w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") });
		w.addThing({ name: "Dr. Kim", kind: kindId(w, "Person"), notes: "Family doctor" });
		w.addThing({ name: "Acme Insurance", kind: kindId(w, "Organization") });
	});
	expect(titles()).toEqual(["Me", "Dr. Kim", "Acme Insurance", "Blue hatchback"]);
	const kim = row(T, "Dr. Kim");
	const person = String(withWorld((w) => kindId(w, "Person")));
	expect(kim.group).toEqual([{ id: person, label: "People", icon: "user" }]);
	expect(kim.actions).toEqual(["archive", "delete"]);
	expect(nodeIn(kim.pane, "form").fields.map((f: any) => [f.id, f.value])).toEqual([
		["name", "Dr. Kim"],
		["kind", "Person"],
		["notes", "Family doctor"],
	]);
	// Its kind is one choice among the person's kinds, or a new name: never empty, never a pill.
	const kind = nodeIn(kim.pane, "form").fields[1];
	expect(kind).toMatchObject({ type: "combobox", freeform: true });
	expect(kind.options.map((o: any) => o.value)).toEqual(["Person", "Organization", "Home", "Vehicle", "Pet", "Device", "Place"]);
	expect(nodeIn(kim.pane, "card", "History").children[0]).toMatchObject({ type: "history", row: kim.id });
});

test("New opens a draft; Save adds it, selects it and records the add", async () => {
	await start();
	await event(T, "new-thing", {});
	expect(tree().dialog.id).toBe("thing-new");
	await event(T, "field", { form: "thing-draft", field: "name", value: "Lake house" });
	await event(T, "field", { form: "thing-draft", field: "kind", value: "Home" });
	const result = await event(T, "save", { dialog: "thing-new" });
	expect(result.error).toBeUndefined();
	const lake = row(T, "Lake house");
	expect(lake.group[0].label).toBe("Homes");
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
	await agentEvent(T, "field", { form: "thing-draft", field: "kind", value: "Pet" });
	await agentEvent(T, "save", { dialog: "thing-new" });
	expect(titles()).toEqual(["Me", "Pepper"]);
	expect(tree().dialog.children.at(-1).fields[0].value).toBe("Person's draft");
	expect(host!.messages.some((m: any) => m.type === "navigate")).toBe(false);
});

test("the drawer's fields save as they change, each a revision", async () => {
	await start((w) => void w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }));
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
	// A kind typed by a new name is a new kind, with its own color, for every thing after.
	await event(T, "field", { form: "thing", field: "kind", value: "Spaceship", rowId: id });
	expect(row(T, "Blue Civic").group[0].label).toBe("Spaceship");
	expect(withWorld((w) => w.kinds().at(-1)!.name)).toBe("Spaceship");
	expect((await event(T, "field", { form: "thing", field: "kind", value: "", rowId: id })).error).toContain("Choose its kind.");
});

test("Archive hides it behind the Archive filter, and its record reverts", async () => {
	await start((w) => void w.addThing({ name: "Old phone", kind: kindId(w, "Device") }));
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
		w.addThing({ name: "Dr. Kim", kind: kindId(w, "Person"), notes: "Family doctor at Lakeside" });
		w.addThing({ name: "Lakeside Clinic", kind: kindId(w, "Organization") });
		w.addThing({ name: "Pepper", kind: kindId(w, "Pet") });
	});
	await host!.setView(T, PERSON, { search: "lakeside" });
	expect(titles()).toEqual(["Dr. Kim", "Lakeside Clinic"]);
	const [org, pet] = withWorld((w) => [kindId(w, "Organization"), kindId(w, "Pet")].map(String));
	await host!.setView(T, PERSON, { search: "lakeside", filters: { kind: [org] } });
	expect(titles()).toEqual(["Lakeside Clinic"]);
	expect(tree().filters[0].options.find((o: any) => o.value === pet).count).toBe(1);
	// Me is found by "me" as well as by the name the person gave it.
	await host!.setView(T, PERSON, { search: "me" });
	expect(titles()).toContain("Me");
	withWorld((w) => w.changeThing(w.selfId(), { name: "Tamsin" }));
	await host!.setView(T, PERSON, { search: "myself" });
	expect(titles()).toEqual(["Tamsin"]);
	await host!.setView(T, PERSON, { search: "nothing like this" });
	expect(table().empty.title).toBe("Nothing matches");
});

// ── Arrangements ──

function insured(w: World) {
	const me = w.selfId();
	const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") });
	const insurer = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") });
	w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[me], [car.id]], starts: "2021-05-14" });
	w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[insurer.id], [car.id]], renews: "2027-03-01" });
	w.addArrangement({ kind: akindId(w, "Lease"), parties: [[insurer.id], [me]], ends: "2025-01-31" });
}

test("things and arrangements show their kind's color, and roles their own, on every screen", async () => {
	const seed = (w: World) => {
		insured(w);
		const kind = w.arrangementKindNamed("Insurance")!;
		w.saveArrangementKind(kind.id, {}, kind.roles.map((r) => (r.name === "Insured" ? { ...r, color: "green" } : r)));
		w.addEvent({ title: "Claim", date: "2026-12-01", involved: [w.arrangements().find((a) => a.renews)!.id] });
	};
	await start(seed, { caps: [...CAPS, "ui.section-pill", "ui.list-rail-dot"] });
	// Each kind with rows heads them as a pill in its color; Ended has none, and its rows keep their kinds' dots.
	expect(table(T).sections.map((x: any) => [x.label, x.pill?.color])).toEqual([["People", "blue"], ["Organizations", "violet"], ["Vehicles", "sky"]]);
	expect(table(A).sections.map((x: any) => [x.label, x.pill?.color, x.add])).toEqual([["Ownership", "amber", undefined], ["Insurance", "blue", undefined], ["Ended", undefined, false]]);
	expect(table(T).rows.map((r: any) => r.cells.name.dot)).toEqual(["blue", "violet", "sky"]);
	expect(table(A).rows.map((r: any) => r.cells.title.dot)).toEqual(["amber", "blue", "teal"]);
	expect(tree(A).filters[0].options.find((o: any) => o.label === "Lease").dot).toBe("teal");
	// In a drawer: who is in a role by their kind's color, the role by its own.
	const ins = row(A, "Harbor Mutual insures Blue hatchback");
	const car = row(T, "Blue hatchback").id;
	const insuredField = nodeIn(ins.pane, "form").fields.find((f: any) => f.id === "role2");
	expect(insuredField.keys.filter((k: any) => k.color).map((k: any) => [k.label, k.color])).toEqual([["Blue hatchback", "sky"], ["Harbor Mutual", "violet"]]);
	expect(insuredField.value).toEqual([{ key: car }]);
	expect(nodeIn(ins.pane, "card", "Dates & history").children[0].items.map((i: any) => [i.railDot, i.tags])).toEqual([
		[{ color: "violet" }, [{ text: "Insurer", color: "blue" }]],
		[{ color: "sky" }, [{ text: "Insured", color: "green" }]],
	]);
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Arrangements").children[0].items[0]).toMatchObject({ railDot: { color: "blue" }, tags: [{ text: "Insured", color: "green" }] });
	const claim = row(H, "Claim");
	expect(claim.cells.involved.marks).toEqual([{ icon: "shield", color: "blue", tooltip: "Harbor Mutual insures Blue hatchback · Insurance" }]);
	expect(nodeIn(claim.pane, "form").fields.find((f: any) => f.id === "involved").keys.map((k: any) => k.colors)).toEqual([{}, { "Harbor Mutual insures Blue hatchback": "blue" }]);
});

test("on hosts without section pills, rail dots and item pills, colors are dots and roles are words", async () => {
	await start(insured, { caps: CAPS.filter((c) => c !== "ui.list-open") });
	expect(table(A).sections).toBeUndefined();
	const items = nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "Dates & history").children[0].items;
	expect(items.map((i: any) => [i.dot, i.railDot, i.tags, i.subtitle])).toEqual([["violet", undefined, undefined, "Insurer"], ["sky", undefined, undefined, "Insured"]]);
});

test("a role someone left says when, after its pill", async () => {
	await start((w) => {
		const [old, now] = ["Old Mutual", "New Mutual"].map((name) => w.addThing({ name, kind: kindId(w, "Organization") }).id);
		w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[{ thing: old, to: "2025-02-01" }, { thing: now, from: "2025-02-02" }], [w.selfId()]] });
	});
	const item = (name: string) => nodeIn(row(T, name).pane, "card", "Arrangements").children[0].items[0];
	expect([item("Old Mutual"), item("New Mutual")].map(said)).toEqual(["Insurer · Until Feb 1, 2025", "Insurer"]);
});

test("Missing shows what isn't said yet: things in no arrangement; arrangements without terms, dates or someone in a role", async () => {
	await start((w) => {
		insured(w);
		w.addThing({ name: "Pepper", kind: kindId(w, "Pet") });
		w.addThing({ name: "Old phone", kind: kindId(w, "Device"), archived: true });
		const insurance = w.arrangements().find((a) => a.renews)!;
		w.addTerm({ arrangement: insurance.id, type: "renewal", fields: { autoRenews: true, months: 12, cancelNotice: 30 } });
		// Complete: both roles filled, a date and a term.
		const ownership = w.arrangements().find((a) => a.starts === "2021-05-14")!;
		w.addTerm({ arrangement: ownership.id, type: "identifier", fields: { value: "VIN 123", hidden: false } });
	});
	// People & things: Pepper is in no arrangement; the archived phone isn't counted until the Archive filter.
	const missingT = () => tree().filters.find((f: any) => f.id === "missing");
	expect(missingT()).toMatchObject({ label: "Missing", options: [{ value: "arrangement", label: "An arrangement", count: 1 }] });
	expect(titles()).toEqual(["Me", "Harbor Mutual", "Blue hatchback", "Pepper"]);
	await host!.setView(T, PERSON, { filters: { missing: ["arrangement"] } });
	expect(titles()).toEqual(["Pepper"]);
	await host!.setView(T, PERSON, { filters: { missing: ["arrangement"], archived: ["yes"] } });
	expect([titles(), missingT().options[0].count]).toEqual([["Old phone"], 1]);
	// Arrangements: the insurance has no Policyholder; the ended lease misses nothing.
	const missingA = () => tree(A).filters.find((f: any) => f.id === "missing");
	expect(missingA().options).toEqual([
		{ value: "terms", label: "Terms", count: 0 },
		// The insurance says its premium, not what it covers, how it renews, its notice or its policy number.
		{ value: "usual", label: "A usual term", count: 1 },
		{ value: "dates", label: "Dates", count: 0 },
		{ value: "role", label: "Someone in a role", count: 1 },
	]);
	await host!.setView(A, PERSON, { filters: { missing: ["role"] } });
	expect(titles(A)).toEqual(["Harbor Mutual insures Blue hatchback"]);
	// One without terms or dates shows under either; several chosen show those that lack any of them.
	withWorld((w) => w.addArrangement({ kind: akindId(w, "Care"), parties: [[w.things().find((t) => t.name === "Harbor Mutual")!.id], [w.selfId()]] }));
	await host!.setView(A, PERSON, { filters: { missing: ["terms"] } });
	expect(titles(A)).toEqual(["Harbor Mutual cares for me"]);
	// Care is only the person's: nothing says which terms it usually has.
	expect(missingA().options.map((o: any) => o.count)).toEqual([1, 1, 1, 1]);
	await host!.setView(A, PERSON, { filters: { missing: ["usual"] } });
	expect(titles(A)).toEqual(["Harbor Mutual insures Blue hatchback"]);
	await host!.setView(A, PERSON, { filters: { missing: ["dates", "role"] } });
	expect(titles(A)).toEqual(["Harbor Mutual insures Blue hatchback", "Harbor Mutual cares for me"]);
	// With a filter and nothing to show, the table says nothing matches.
	await host!.setView(A, PERSON, { search: "nobody", filters: { missing: ["terms"] } });
	expect(table(A).empty.title).toBe("Nothing matches");
});

test("an empty Arrangements screen says what arrangements are", async () => {
	await start();
	expect(table(A).empty.title).toBe("No arrangements yet");
});

test("arrangements are grouped by kind, ended ones last, each reading by its parties", async () => {
	await start(insured);
	expect(titles(A)).toEqual(["I own Blue hatchback", "Harbor Mutual insures Blue hatchback", "Harbor Mutual rents to me"]);
	expect(table(A).rows.map((r: any) => r.group[0].label)).toEqual(["Ownership", "Insurance", "Ended"]);
	const ins = row(A, "Harbor Mutual insures Blue hatchback");
	expect(ins.cells.renews).toBe("Mar 1");
	const form = nodeIn(ins.pane, "form");
	expect(form.fields.map((f: any) => [f.id, f.label])).toEqual([
		["name", "Name"],
		["kind", "Kind"],
		["role1", "Insurer"],
		["role2", "Insured"],
		["role3", "Policyholder"],
		["starts", "Starts"],
		["renews", "Renews"],
		["ends", "Ends"],
		["replaces", "Replaces"],
		["partOf", "Part of"],
		["notes", "Notes"],
	]);
	const harbor = row(T, "Harbor Mutual").id;
	expect(form.fields.find((f: any) => f.id === "role1").value).toEqual([{ key: harbor }]);
	expect(form.fields.find((f: any) => f.id === "role3").value).toEqual([]);
	// The role fields say who is in it; one card keeps since when and who was before.
	expect(nodeIn(ins.pane, "card", "People & things")).toBeUndefined();
	expect(nodeIn(ins.pane, "card", "Roles")).toBeUndefined();
	const dates = nodeIn(ins.pane, "card", "Dates & history");
	expect(dates).toMatchObject({ id: "dates", description: "Everyone since its start" });
	expect(dates.collapsible).toBeUndefined();
	expect(dates.children[0].items.map((i: any) => [i.title, said(i)])).toEqual([
		["Harbor Mutual", "Insurer"],
		["Blue hatchback", "Insured"],
	]);
});

test("a thing's drawer lists its arrangements with its role, and opening one goes there", async () => {
	await start(insured);
	const car = row(T, "Blue hatchback");
	const list = nodeIn(car.pane, "card", "Arrangements").children[0];
	expect(list.items.map((i: any) => [i.title, said(i), i.meta])).toEqual([
		["Harbor Mutual insures Blue hatchback", "Insured", "Renews Mar 1"],
		["I own Blue hatchback", "Owned", undefined],
	]);
	expect(list.open.id).toBe("open-arrangement");
	await event(T, "open-arrangement", { list: "arrangements", item: list.items[0].id, rowId: car.id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === ARRANGEMENTS && m.select === list.items[0].id)).toBe(true);
	// And back: an arrangement's party opens the thing.
	const parties = nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "Dates & history").children[0];
	await event(A, "open-party", { list: "assignments", item: parties.items[1].id, rowId: list.items[0].id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === THINGS && m.select === car.id)).toBe(true);
	expect(parties.open.id).toBe("open-party");
});

test("New arrangement starts empty, its name first; its kind brings its roles; Save adds it with several in a role", async () => {
	await start((w) => {
		w.addThing({ name: "Pepper", kind: kindId(w, "Pet") });
		w.addThing({ name: "Sam", kind: kindId(w, "Person") });
	});
	const [me, pepper, sam] = ["Me", "Pepper", "Sam"].map((t) => row(T, t).id);
	await event(A, "new-arrangement", {});
	const dialog = tree(A).dialog;
	expect(dialog.id).toBe("arrangement-new");
	// Its kind first, a divider, then the rest in the drawer's order.
	expect(dialog.children.map((n: any) => n.id ?? n.text)).toEqual(["arrangement-new-kind-draft", "---", "arrangement-draft"]);
	expect(dialog.children[0].fields).toMatchObject([{ id: "kind", label: "Kind", value: "", autofocus: true }]);
	const fields = () => tree(A).dialog.children.at(-1).fields;
	expect(fields().map((f: any) => [f.id, f.value])).toEqual([
		["name", ""],
		["starts", ""],
		["renews", ""],
		["ends", ""],
		["remind", null],
		["replaces", ""],
		["partOf", ""],
		["notes", ""],
	]);
	expect((await event(A, "save-arrangement", { dialog: "arrangement-new" })).error).toContain("Choose its kind.");
	await event(A, "field", { form: "arrangement-new-kind-draft", field: "kind", value: "Ownership" });
	// Owner carries shares: its pills are the share slot's.
	expect(fields().filter((f: any) => /^(role|share)\d$/.test(f.id)).map((f: any) => [f.id, f.label, f.value])).toEqual([
		["share1", "Owner", []],
		["role2", "Owned", []],
	]);
	const refused = await event(A, "save-arrangement", { dialog: "arrangement-new" });
	expect(refused.error).toContain("Choose who or what is in it: its Owner or Owned.");
	await event(A, "field", { form: "arrangement-draft", field: "share1", value: [{ key: me, value: "60%" }, { key: sam }] });
	await event(A, "field", { form: "arrangement-draft", field: "role2", value: [{ key: pepper }] });
	await event(A, "field", { form: "arrangement-draft", field: "starts", value: "2024-06-01" });
	const result = await event(A, "save-arrangement", { dialog: "arrangement-new" });
	expect(result.error).toBeUndefined();
	expect(titles(A)).toEqual(["Sam and I own Pepper"]);
	expect(row(A, "Sam and I own Pepper").pane[0].fields.find((f: any) => f.id === "starts").value).toBe("2024-06-01");
	// Me's share is kept; Sam's isn't known.
	expect(row(A, "Sam and I own Pepper").pane[0].fields.find((f: any) => f.id === "share1").value).toEqual([{ key: me, value: "60%" }, { key: sam }]);
	expect(tree(A).dialog).toBeUndefined();
});

test("a kind of arrangement typed by a new name starts with a Party and a Subject, made on Save", async () => {
	await start((w) => void w.addThing({ name: "Pepper", kind: kindId(w, "Pet") }));
	const pepper = row(T, "Pepper").id;
	await event(A, "new-arrangement", {});
	await event(A, "field", { form: "arrangement-new-kind-draft", field: "kind", value: "Fostering" });
	const fields = tree(A).dialog.children.at(-1).fields;
	expect(tree(A).dialog.children[0].fields[0].value).toBe("Fostering");
	expect(fields.filter((f: any) => f.id.startsWith("role")).map((f: any) => f.label)).toEqual(["Party", "Subject"]);
	expect(withWorld((w) => w.arrangementKindNamed("Fostering"))).toBeUndefined();
	await event(A, "field", { form: "arrangement-draft", field: "role2", value: [{ key: pepper }] });
	expect((await event(A, "save-arrangement", { dialog: "arrangement-new" })).error).toBeUndefined();
	expect(titles(A)).toEqual(["Fostering: Pepper"]);
	expect(withWorld((w) => w.arrangementKindNamed("Fostering")!.roles.map((r) => r.name))).toEqual(["Party", "Subject"]);
});

test("an arrangement's fields save as they change; its roles' pills put things in and take them out", async () => {
	await start(insured);
	const id = row(A, "I own Blue hatchback").id;
	const sam = withWorld((w) => String(w.addThing({ name: "Sam", kind: kindId(w, "Person") }).id));
	const me = row(T, "Me").id;
	await event(A, "field", { form: "arrangement", field: "role1", value: [{ key: me }, { key: sam }], rowId: id });
	expect(titles(A)).toContain("Sam and I own Blue hatchback");
	const fields = row(A, "Sam and I own Blue hatchback").pane[0].fields;
	expect(fields.find((f: any) => f.id === "name")).toMatchObject({ heading: true, value: "", placeholder: "Sam and I own Blue hatchback" });
	await event(A, "field", { form: "arrangement", field: "name", value: "Extended warranty", rowId: id });
	expect(titles(A)).toContain("Extended warranty");
	expect((await event(A, "field", { form: "arrangement", field: "ends", value: "never", rowId: id })).error).toContain("isn't a date");
	expect((await event(A, "field", { form: "arrangement", field: "replaces", value: id, rowId: id })).error).toContain("can't replace itself");
	const ins = row(A, "Harbor Mutual insures Blue hatchback").id;
	await event(A, "field", { form: "arrangement", field: "replaces", value: ins, rowId: id });
	const linked = nodeIn(row(A, "Extended warranty").pane, "card", "Linked arrangements").children[0];
	expect(linked.items.map((i: any) => [i.title, i.subtitle])).toEqual([["Harbor Mutual insures Blue hatchback", "Replaces"]]);
	expect(nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "Linked arrangements").children[0].items.map((i: any) => i.subtitle)).toEqual(["Replaced by"]);
	await event(A, "open-linked", { list: "linked", item: ins, rowId: id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === ARRANGEMENTS && m.select === ins)).toBe(true);
});

test("an arrangement's kind can't be emptied; changing it moves each to the role of the same name, asking before any leave", async () => {
	await start((w) => {
		const garage = w.addThing({ name: "Main St Garage", kind: kindId(w, "Organization") });
		const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") });
		w.addArrangement({ kind: akindId(w, "Service"), parties: [[garage.id], [car.id]] });
	});
	const id = row(A, "Main St Garage services Blue hatchback").id;
	expect((await event(A, "field", { form: "arrangement", field: "kind", value: "", rowId: id })).error).toContain("Choose its kind.");
	expect((await event(A, "field", { form: "arrangement", field: "kind", value: "Service", rowId: id })).unchanged).toBe(true);
	// Care has a Provider but no place for what was serviced: it asks first.
	expect((await event(A, "field", { form: "arrangement", field: "kind", value: "Care", rowId: id })).records ?? []).toEqual([]);
	const dialog = tree(A).dialog;
	expect(dialog).toMatchObject({ id: "kind-change", title: "Change to Care?" });
	expect(dialog.children[0].text).toBe("Care has no place for this one: it leaves the arrangement (its history keeps it).");
	expect(nodeIn(dialog.children, "list").items.map((i: any) => [i.title, i.subtitle])).toEqual([["Blue hatchback", "Serviced: no Serviced role"]]);
	expect(dialog.children.at(-1).text).toBe("Staying: Main St Garage as Provider.");
	expect(withWorld((w) => w.arrangementKindOf(w.arrangement(Number(id))!).name)).toBe("Service");
	const result = await event(A, "confirm-kind-change", { dialog: "kind-change" });
	expect(result.error).toBeUndefined();
	expect(result.records).toContainEqual({ row: id, field: "Kind", from: "Service", to: "Care" });
	expect(tree(A).dialog).toBeUndefined();
	const care = table(A).rows.find((r: any) => r.id === id);
	expect(care.pane[0].fields.filter((f: any) => f.id.startsWith("role")).map((f: any) => f.label)).toEqual(["Provider", "Patient"]);
	expect(nodeIn(care.pane, "card", "Dates & history").children[0].items.map((i: any) => i.title)).toEqual(["Main St Garage"]);
	// A new name is a new kind, made only when the change is confirmed: Cancel leaves no kind behind.
	await event(A, "field", { form: "arrangement", field: "kind", value: "Stewardship", rowId: id });
	expect(tree(A).dialog).toMatchObject({ id: "kind-change", title: "Change to Stewardship?" });
	expect(tree(A).dialog.children[0].text).toBe("Stewardship is a new kind of arrangement: changing makes it, with a Party and a Subject role.");
	expect(withWorld((w) => w.arrangementKindNamed("Stewardship"))).toBeUndefined();
	await event(A, "dialog-close", { dialog: "kind-change" });
	expect(withWorld((w) => w.arrangementKindNamed("Stewardship"))).toBeUndefined();
	// When everyone has a role of the same name, it changes at once.
	expect((await event(A, "field", { form: "arrangement", field: "kind", value: "Subscription", rowId: id })).records).toContainEqual({ row: id, field: "Kind", from: "Care", to: "Subscription" });
	expect(tree(A).dialog).toBeUndefined();
	// Confirming a new kind makes it, and the change.
	await event(A, "field", { form: "arrangement", field: "kind", value: "Stewardship", rowId: id });
	expect((await event(A, "confirm-kind-change", { dialog: "kind-change" })).error).toBeUndefined();
	expect(withWorld((w) => w.arrangementKindOf(w.arrangement(Number(id))!).name)).toBe("Stewardship");
});

test("an arrangement's people's dates are edited in a dialog; who was before is shown apart", async () => {
	await start(insured);
	const id = row(A, "Harbor Mutual rents to me").id;
	const people = nodeIn(row(A, "Harbor Mutual rents to me").pane, "card", "Dates & history").children[0];
	await event(A, "edit-assignment", { list: "assignments", item: people.items[1].id, rowId: id });
	expect(tree(A).dialog.id).toBe("assignment-edit");
	await event(A, "field", { form: "assignment-draft", field: "to", value: "2024-06-30" });
	await event(A, "field", { form: "assignment-draft", field: "from", value: "2024-07-01" });
	expect((await event(A, "save-assignment", { dialog: "assignment-edit" })).error).toContain("Until can't be before From.");
	await event(A, "field", { form: "assignment-draft", field: "from", value: "2023-07-01" });
	expect((await event(A, "save-assignment", { dialog: "assignment-edit" })).error).toBeUndefined();
	// Its title reads by who is in it now.
	expect(titles(A)).toContain("Lease: Harbor Mutual");
	const lease = () => table(A).rows.find((r: any) => r.id === id);
	const card = nodeIn(lease().pane, "card", "Dates & history");
	expect(card.description).toBe("1 who left");
	const mine = card.children[0].items.find((i: any) => i.id === people.items[1].id);
	expect(mine).toMatchObject({ meta: "Jul 1, 2023 – Jun 30, 2024", titleStyle: { color: "muted" } });
	await event(A, "delete-assignment", { list: "assignments", item: people.items[1].id, rowId: id });
	expect(nodeIn(lease().pane, "card", "Dates & history").children[0].items.map((i: any) => i.title)).toEqual(["Harbor Mutual"]);
});

test("Add to role puts someone in a role with its days in one step: who joined on a day, or was in it before", async () => {
	await start((w) => {
		insured(w);
		w.addThing({ name: "Sam Rivera", kind: kindId(w, "Person") });
		w.addThing({ name: "Robin Vale", kind: kindId(w, "Person") });
	});
	const insurance = () => row(A, "Harbor Mutual insures Blue hatchback");
	const id = insurance().id;
	const history = () => nodeIn(table(A).rows.find((r: any) => r.id === id).pane, "card", "Dates & history");
	expect(history().actions.map((a: any) => a.label)).toEqual(["Add to role…"]);
	await event(A, "add-assignment", { rowId: id });
	const dialog = () => tree(A).dialog;
	const fields = () => nodeIn(dialog().children, "form").fields;
	expect(dialog()).toMatchObject({ id: "assignment-new", title: "Add to role", facts: { kind: "Insurance" } });
	// Its first role unless another is chosen; from its start while the arrangement is new today (from today otherwise).
	expect(fields().map((f: any) => [f.id, f.label, f.value])).toEqual([
		["into", "Role", "1"],
		["who", "Who or what", ""],
		["from", "From", ""],
		["to", "Until", ""],
	]);
	expect(fields()[0].options.map((o: any) => o.label)).toEqual(["Insurer", "Insured", "Policyholder"]);
	// Who is offered is what the role takes: an Insurer is an organization.
	expect(fields()[1].options.map((o: any) => o.label)).toEqual(["Harbor Mutual"]);
	expect((await event(A, "save-new-assignment", { dialog: "assignment-new" })).error).toContain("Choose who or what is Insurer.");
	await event(A, "field", { form: "assignment-new-draft", field: "into", value: "3" });
	expect(fields()[1].options.map((o: any) => o.label)).toEqual(["Me", "Harbor Mutual", "Sam Rivera", "Robin Vale"]);
	const sam = fields()[1].options.find((o: any) => o.label === "Sam Rivera").value;
	const robin = fields()[1].options.find((o: any) => o.label === "Robin Vale").value;
	await event(A, "field", { form: "assignment-new-draft", field: "who", value: sam });
	await event(A, "field", { form: "assignment-new-draft", field: "from", value: "2025-03-01" });
	const added = await event(A, "save-new-assignment", { dialog: "assignment-new" });
	expect(added.error).toBeUndefined();
	expect(added.records).toEqual([{ row: id, field: "Policyholder", to: "Sam Rivera: 2025-03-01 – still" }]);
	expect(dialog()).toBeUndefined();
	// One who was in it before: with both days, in the past.
	await event(A, "add-assignment", { rowId: id });
	await event(A, "field", { form: "assignment-new-draft", field: "into", value: "3" });
	await event(A, "field", { form: "assignment-new-draft", field: "who", value: robin });
	await event(A, "field", { form: "assignment-new-draft", field: "from", value: "2022-01-01" });
	await event(A, "field", { form: "assignment-new-draft", field: "to", value: "2025-02-28" });
	expect((await event(A, "save-new-assignment", { dialog: "assignment-new" })).error).toBeUndefined();
	expect(history().children[0].items.map((i: any) => [i.title, said(i), i.meta])).toEqual([
		["Harbor Mutual", "Insurer", undefined],
		["Blue hatchback", "Insured", undefined],
		["Sam Rivera", "Policyholder", "Since Mar 1, 2025"],
		["Robin Vale", "Policyholder", "Jan 1, 2022 – Feb 28, 2025"],
	]);
	expect(titles(A)).toContain("Harbor Mutual insures Blue hatchback");
	// The same one twice on a day is refused, saying what to do; another stretch of days isn't.
	await event(A, "add-assignment", { rowId: id });
	await event(A, "field", { form: "assignment-new-draft", field: "into", value: "3" });
	await event(A, "field", { form: "assignment-new-draft", field: "who", value: sam });
	expect((await event(A, "save-new-assignment", { dialog: "assignment-new" })).error).toContain("Sam Rivera is Policyholder on those days already: Edit dates changes when.");
	await event(A, "field", { form: "assignment-new-draft", field: "from", value: "2020-01-01" });
	await event(A, "field", { form: "assignment-new-draft", field: "to", value: "2020-12-31" });
	expect((await event(A, "save-new-assignment", { dialog: "assignment-new" })).error).toBeUndefined();
	// A kind the role doesn't take is refused in World's words.
	expect(() => withWorld((w) => w.addAssignment(Number(id), w.roles(w.arrangement(Number(id))!)[0].id, Number(sam)))).toThrow("Insurer takes organization: Sam Rivera is person.");
	// A role that carries shares takes the share with it.
	const own = row(A, "I own Blue hatchback").id;
	await event(A, "add-assignment", { rowId: own });
	expect(dialog().facts).toEqual({ kind: "Ownership", shares: true });
	await event(A, "field", { form: "assignment-new-draft", field: "who", value: sam });
	await event(A, "field", { form: "assignment-new-draft", field: "share", value: 40 });
	expect((await event(A, "save-new-assignment", { dialog: "assignment-new" })).records).toEqual([{ row: own, field: "Owner", to: "Sam Rivera: start – still, 40%" }]);
	expect(titles(A)).toContain("Sam Rivera and I own Blue hatchback");
});

test("with collapsible cards, Dates & history starts closed", async () => {
	await start(insured, { caps: [...CAPS, "ui.collapsible-cards"] });
	expect(nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "Dates & history").collapsible).toBe(true);
});

test("deleting a thing takes it out of its arrangements; deleting an arrangement removes it", async () => {
	await start(insured);
	const car = row(T, "Blue hatchback").id;
	const result = await event(T, "delete", { rowId: car });
	expect(result.records).toContainEqual({ row: car, kind: "remove" });
	expect(result.records!.filter((r: any) => r.field === "People & things")).toHaveLength(2);
	expect(titles(A)).toEqual(["Ownership: Me", "Insurance: Harbor Mutual", "Harbor Mutual rents to me"]);
	const lease = row(A, "Harbor Mutual rents to me").id;
	expect((await event(A, "delete-arrangement", { rowId: lease })).records).toEqual([{ row: lease, kind: "remove" }]);
	expect(titles(A)).not.toContain("Harbor Mutual rents to me");
});

test("search and the Kind filter narrow arrangements", async () => {
	await start(insured);
	await host!.setView(A, PERSON, { search: "insures" });
	expect(titles(A)).toEqual(["Harbor Mutual insures Blue hatchback"]);
	await host!.setView(A, PERSON, { filters: { kind: [String(withWorld((w) => akindId(w, "Lease")))] } });
	expect(titles(A)).toEqual(["Harbor Mutual rents to me"]);
});

// ── Settings: kinds ──

test("Kinds has no drawers: its columns say each kind's group, the roles only for it and its things; New adds one with an icon", async () => {
	await start((w) => void w.addThing({ name: "Pepper", kind: kindId(w, "Pet") }), { caps: [...CAPS, "ui.rich-tag-picker"] });
	await host!.open(S);
	expect(titles(K)).toEqual(["Person", "Organization", "Home", "Vehicle", "Pet", "Device", "Place"]);
	expect(table(K).columns.map((c: any) => c.title)).toEqual(["Kind", "Group", "Only for roles", "Things"]);
	const org = row(K, "Organization");
	expect(org.pane).toBeUndefined();
	expect(org.cells).toMatchObject({ name: { text: "Organization", icon: "building-2", dot: "violet" }, group: "Organizations", roles: { text: "Insurance: Insurer and Policyholder · Membership: Organization · Loan: Servicer · Bank account: Bank and Account holder · Credit card: Issuer and Cardholder" }, count: 0 });
	expect(row(K, "Pet").cells).toMatchObject({ roles: { text: "—", tone: "muted" }, count: 1 });
	expect(row(K, "Pet").facts).toMatchObject({ used: true });
	expect(row(K, "Person").facts).toMatchObject({ used: true, first: true });
	expect(org.actions).toEqual(["edit-kind", "delete-kind", "move-up", "move-down"]);
	await event(K, "new-kind", {});
	const dialog = tree(K).dialog;
	expect(dialog).toMatchObject({ id: "kind", title: "New kind" });
	// Its icon is a pill of the icon's name that shows the icon itself.
	expect(tree(K).tagCatalogs.icons.details.Shapes).toMatchObject({ icon: "shapes" });
	const icon = dialog.children.at(-1).fields.find((f: any) => f.id === "icon");
	expect(icon.value).toEqual([{ key: "icon", value: "Shapes" }]);
	expect(icon.keys).toHaveLength(1);
	// It always has one: its pill has no × (hosts that know `required`).
	expect(icon.required).toBe(true);
	expect(icon.keys[0]).toMatchObject({ key: "icon", catalog: "icons" });
	await event(K, "field", { form: "kind-draft", field: "name", value: "Boat" });
	await event(K, "field", { form: "kind-draft", field: "plural", value: "Boats" });
	await event(K, "field", { form: "kind-draft", field: "icon", value: [{ key: "icon", value: "Boat" }] });
	await event(K, "field", { form: "kind-draft", field: "color", value: "cyan" });
	const result = await event(K, "save-kind", { dialog: "kind" });
	expect(result.error).toBeUndefined();
	expect(row(K, "Boat").cells.name).toMatchObject({ icon: "sailboat", dot: "cyan" });
	expect(withWorld((w) => w.kindNamed("Boat"))).toMatchObject({ plural: "Boats", color: "cyan", icon: "sailboat" });
	// A Kind field on Things offers it at once.
	const kindField = nodeIn(row(T, "Pepper").pane, "form").fields.find((f: any) => f.id === "kind");
	expect(kindField.options.map((o: any) => o.value)).toContain("Boat");
});

test("Edit opens a kind in the same dialog; Save changes it, recording each field, and a refusal stays in the dialog", async () => {
	await start();
	await host!.open(S);
	const home = row(K, "Home").id;
	await event(K, "edit-kind", { rowId: home });
	const dialog = tree(K).dialog;
	expect(dialog).toMatchObject({ id: "kind", title: "Edit Home" });
	expect(dialog.children.at(-1).fields.map((f: any) => [f.id, f.value])).toEqual([
		["name", "Home"],
		["plural", "Homes"],
		["color", "amber"],
		["icon", [{ key: "icon", value: "House" }]],
	]);
	await event(K, "field", { form: "kind-draft", field: "name", value: "person" });
	expect((await event(K, "save-kind", { dialog: "kind" })).error).toContain("There's a kind named Person already.");
	expect(tree(K).dialog.children[0]).toEqual({ type: "text", text: "There's a kind named Person already.", tone: "danger" });
	expect((await event(K, "field", { form: "kind-draft", field: "icon", value: [] })).error).toContain("A kind always has an icon");
	expect((await event(K, "field", { form: "kind-draft", field: "icon", value: [{ key: "icon", value: "nope" }] })).error).toContain("Choose one of the icons.");
	await event(K, "field", { form: "kind-draft", field: "name", value: "House" });
	await event(K, "field", { form: "kind-draft", field: "icon", value: [{ key: "icon", value: "Office" }] });
	// Nothing changes until Save.
	expect(titles(K)).toContain("Home");
	const result = await event(K, "save-kind", { dialog: "kind" });
	expect(result.error).toBeUndefined();
	expect(result.records).toEqual([
		{ row: home, field: "Name", from: "Home", to: "House" },
		{ row: home, field: "Icon", from: "House", to: "Office" },
	]);
	expect(tree(K).dialog).toBeUndefined();
	expect(row(K, "House").cells.name.icon).toBe("building");
});

test("a kind moves up and down", async () => {
	await start();
	await host!.open(S);
	const home = row(K, "Home").id;
	await event(K, "move-up", { rowId: home });
	expect(titles(K).slice(0, 3)).toEqual(["Person", "Home", "Organization"]);
	await event(K, "move-down", { rowId: home });
	await event(K, "move-down", { rowId: home });
	expect(titles(K).slice(2, 4)).toEqual(["Vehicle", "Home"]);
	expect((await event(K, "move-up", { rowId: row(K, "Person").id })).unchanged).toBe(true);
});

test("deleting an unused kind is one step; a used one asks where its things go", async () => {
	await start((w) => void w.addThing({ name: "Old phone", kind: kindId(w, "Device") }));
	await host!.open(S);
	const place = row(K, "Place").id;
	expect(row(K, "Place").actions).toContain("delete-kind");
	expect((await event(K, "delete-kind", { rowId: place })).records).toEqual([{ row: place, kind: "remove" }]);
	const device = row(K, "Device");
	expect(device.actions).toContain("delete-used-kind");
	expect(device.actions).not.toContain("delete-kind");
	await event(K, "delete-used-kind", { rowId: device.id });
	expect(tree(K).dialog.id).toBe("kind-delete");
	expect((await event(K, "confirm-delete-kind", { dialog: "kind-delete" })).error).toContain("Choose the kind its things move to.");
	await event(K, "field", { form: "move-draft", field: "to", value: device.id });
	expect((await event(K, "confirm-delete-kind", { dialog: "kind-delete" })).error).toContain("Choose another kind for its things");
	await event(K, "field", { form: "move-draft", field: "to", value: row(K, "Vehicle").id });
	const result = await event(K, "confirm-delete-kind", { dialog: "kind-delete" });
	expect(result.error).toBeUndefined();
	const phone = row(T, "Old phone");
	expect(result.records).toContainEqual({ row: phone.id, field: "Kind", from: "Device", to: "Vehicle" });
	expect(phone.group[0].label).toBe("Vehicles");
	expect(titles(K)).not.toContain("Device");
});

// ── Settings: kinds of arrangement ──

test("Kinds of arrangement has no drawers: its columns say how each reads, its roles with what they take, and how many there are", async () => {
	await start(insured);
	await host!.open(S);
	expect(titles(AK)).toEqual(["Ownership", "Insurance", "Care", "Service", "Employment", "Lease", "Membership", "Subscription", "Warranty", "Loan", "Bank account", "Credit card", "Partnership", "Parenthood"]);
	expect(table(AK).columns.map((c: any) => c.title)).toEqual(["Kind", "Reads as", "Roles", "Understood as", "Arrangements"]);
	const ins = row(AK, "Insurance");
	expect(ins.pane).toBeUndefined();
	expect(ins.cells).toMatchObject({ name: { text: "Insurance", icon: "shield", dot: "blue" }, reads: "Insurer insures Insured", count: 1 });
	expect(ins.cells.roles.tags.map((t: any) => t.text)).toEqual(["Insurer", "Insured", "Policyholder"]);
	expect(ins.cells.roles.tags).toEqual([
		// Its own color, else the kind's (a subject's slate) until one is picked.
		{ text: "Insurer", color: "blue", tooltip: "The insurer · Party · takes organization" },
		{ text: "Insured", color: "slate", tooltip: "Who or what is insured · Subject, what it's about · takes any kind" },
		{ text: "Policyholder", color: "blue", tooltip: "The policyholder · Party · takes person or organization" },
	]);
	// What each is understood as: a kind World came with says, one of the person's own is only theirs.
	expect(titles(AK).map((t: string) => [t, row(AK, t).cells.means])).toEqual([
		["Ownership", "Ownership"],
		["Insurance", "Insurance"],
		["Care", { text: "Only in World", tone: "muted" }],
		["Service", { text: "Only in World", tone: "muted" }],
		["Employment", "Employment"],
		["Lease", "Lease"],
		["Membership", { text: "Only in World", tone: "muted" }],
		["Subscription", { text: "Only in World", tone: "muted" }],
		["Warranty", { text: "Only in World", tone: "muted" }],
		["Loan", "Loan"],
		["Bank account", "Account"],
		["Credit card", "Credit card or line"],
		["Partnership", "Partnership"],
		["Parenthood", "Parenthood"],
	]);
	expect(ins.actions).toEqual(["edit-arrangement-kind", "delete-used-arrangement-kind", "move-arrangement-kind-up", "move-arrangement-kind-down"]);
});

test("on a host with the grid, a kind of arrangement's roles are rows with their fields in cells, its color is the box's dot and its icon a dropdown", async () => {
	await start(withPlain(insured, "Insurance"), { caps: [...CAPS, "ui.card-boxed", "ui.segmented-field", "ui.rich-tag-picker", "ui.options-columns", "ui.card-color", "ui.form-row", "ui.tag-placeholder", "ui.tag-select"] });
	await host!.open(S);
	await event(AK, "edit-arrangement-kind", { rowId: row(AK, "Insurance").id });
	const dialog = () => tree(AK).dialog;
	const form = (id: string) => dialog().children.find((n: any) => n.type === "form" && n.id === id);
	const roles = () => form("arrangement-kind-roles").fields[0];
	// The roles' grid needs the room.
	expect(dialog()).toMatchObject({ id: "arrangement-kind", title: "Edit Insurance", wide: true });
	// The kind as it shows elsewhere (its icon and name) over how it reads; its dot is the draft's color field.
	expect(dialog().children[0]).toEqual({ type: "card", id: "kind-reads", title: "Insurance", icon: "shield", color: { form: "arrangement-kind-draft", field: "color" }, boxed: true, children: [{ type: "text", text: "Insurer insures Insured." }] });
	// Name, verb and icon share a line; the color stays a field of the form (the box draws it), and the icon is a dropdown.
	expect(form("arrangement-kind-draft").appearance).toBe("row");
	expect(form("arrangement-kind-draft").fields.map((f: any) => f.id)).toEqual(["name", "verb", "color", "icon", "means"]);
	expect(form("arrangement-kind-draft").fields[3]).toMatchObject({ type: "tags", required: true, appearance: "select", value: [{ key: "icon", value: "Shield" }] });
	// A column per setting of a role, each saying what it means, and the count of who is in it now.
	expect(roles().textColumn).toEqual({ label: "Role", tooltip: expect.stringContaining("between the first two") });
	expect(roles().columns.map((c: any) => [c.id, c.label, c.align])).toEqual([["place", "Party or Subject", undefined], ["takes", "Takes", undefined], ["shares", "Shares", "center"], ["owns", "Owns", "center"]]);
	for (const c of roles().columns) expect(c.tooltip.length).toBeGreaterThan(40);
	expect(roles().countColumn).toEqual({ label: "In it", tooltip: expect.stringContaining("across all your insurance arrangements") });
	// Each role's fields are its row's cells; a role that can't own says why.
	expect(roles().value).toEqual([
		{ key: "r1", text: "Insurer", color: "blue", count: 1, cells: { place: "place1", takes: "takes1", shares: "shares1" }, blank: { owns: "Needs Shares first" } },
		{ key: "r2", text: "Insured", color: "slate", count: 1, cells: { place: "place2", takes: "takes2", shares: "shares2" }, blank: { owns: "The subject is what's owned" } },
		{ key: "r3", text: "Policyholder", color: "blue", count: 0, cells: { place: "place3", takes: "takes3", shares: "shares3" }, blank: { owns: "Needs Shares first" } },
	]);
	// The fields are the same fields, named by their role: a cell has no label beside it.
	expect(form("arrangement-kind-roles").fields.slice(1, 4).map((f: any) => [f.id, f.label])).toEqual([["place1", "Insurer: party or subject"], ["takes1", "Insurer takes"], ["shares1", "Insurer holds shares"]]);
	expect(form("arrangement-kind-roles").fields[2]).toMatchObject({ placeholder: "Any kind" });
	// A role that holds shares gets its Owns switch in its row.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "shares1", value: true });
	expect(roles().value[0]).toEqual({ key: "r1", text: "Insurer", color: "blue", count: 1, cells: { place: "place1", takes: "takes1", shares: "shares1", owns: "owns1" } });
	expect(form("arrangement-kind-roles").fields.some((f: any) => f.id === "owns1")).toBe(true);
	// The dot's pick is the color field's event: the participants without a color of their own follow it.
	await event(AK, "field", { form: "arrangement-kind-draft", field: "color", value: "teal" });
	expect(form("arrangement-kind-draft").fields[2]).toMatchObject({ id: "color", value: "teal" });
	expect(roles().value.map((r: any) => r.color)).toEqual(["teal", "slate", "teal"]);
	// The list comes back without cells, as the host sends it, and the new role gets a row of its own.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [{ key: "r1", text: "Insurer", color: "teal" }, { key: "r2", text: "Insured", color: "slate" }, { key: "r3", text: "Policyholder", color: "teal" }, { text: "Broker", color: "pink" }] });
	expect(roles().value[3]).toMatchObject({ text: "Broker", count: 0, cells: { place: "place4", takes: "takes4", shares: "shares4" }, blank: { owns: "Needs Shares first" } });
	await event(AK, "dialog-close", { dialog: "arrangement-kind" });
	// A new kind has no name to show yet and nobody in its roles to count.
	await event(AK, "new-arrangement-kind", {});
	expect(dialog().children[0]).toMatchObject({ type: "card", title: "New kind", icon: "link", color: { form: "arrangement-kind-draft", field: "color" } });
	expect(roles().countColumn).toBeUndefined();
	expect(roles().value.map((r: any) => [r.text, r.count, r.blank])).toEqual([["Party", undefined, { owns: "Needs Shares first" }], ["Subject", undefined, { owns: "The subject is what's owned" }]]);
	await event(AK, "dialog-close", { dialog: "arrangement-kind" });
	// Every icon field is the same dropdown: a kind of people and things too.
	await event(K, "new-kind", {});
	expect(tree(K).dialog.children.find((n: any) => n.type === "form").fields.find((f: any) => f.id === "icon")).toMatchObject({ type: "tags", required: true, appearance: "select" });
});

test("Edit opens a kind of arrangement with its roles: renamed, added, moved and given kinds on Save, on every arrangement of it", async () => {
	await start(withPlain(insured, "Insurance"), { caps: [...CAPS, "ui.options-field"] });
	await host!.open(S);
	const ins = row(AK, "Insurance").id;
	const policy = row(A, "Harbor Mutual insures Blue hatchback").id;
	await event(AK, "edit-arrangement-kind", { rowId: ins });
	const roles = () => tree(AK).dialog.children.find((n: any) => n.type === "form" && n.id === "arrangement-kind-roles");
	expect(tree(AK).dialog).toMatchObject({ id: "arrangement-kind", title: "Edit Insurance" });
	expect(tree(AK).dialog.children[0]).toMatchObject({ type: "card", id: "kind-reads", title: "How it reads", children: [{ type: "text", text: "Insurer insures Insured." }] });
	// The list counts who is in each role now, each with its color's dot to pick another.
	expect(roles().fields[0]).toMatchObject({ colors: true, reorder: true });
	expect(roles().fields[0].value).toEqual([
		{ key: "r1", text: "Insurer", color: "blue", count: 1 },
		{ key: "r2", text: "Insured", color: "slate", count: 1 },
		{ key: "r3", text: "Policyholder", color: "blue", count: 0 },
	]);
	expect(roles().fields.slice(1).map((f: any) => [f.id, f.label, f.value])).toEqual([
			["place1", "Insurer: party or subject", "participant"],
			["takes1", "Insurer takes", [{ key: String(withWorld((w) => kindId(w, "Organization"))) }]],
			["shares1", "Insurer holds shares", false],
			["place2", "Insured: party or subject", "subject"],
			["takes2", "Insured takes", []],
			["shares2", "Insured holds shares", false],
			["place3", "Policyholder: party or subject", "participant"],
			["takes3", "Policyholder takes", expect.any(Array)],
			["shares3", "Policyholder holds shares", false],
		]);
	// Rename Insured, add Beneficiary (a person) and move it second.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [{ key: "r1", text: "Insurer" }, { text: "Beneficiary" }, { key: "r2", text: "Covered" }, { key: "r3", text: "Policyholder" }] });
	expect(roles().fields[0].value.map((o: any) => o.text)).toEqual(["Insurer", "Beneficiary", "Covered", "Policyholder"]);
	await event(AK, "field", { form: "arrangement-kind-roles", field: "takes2", value: [{ key: String(withWorld((w) => kindId(w, "Person"))) }] });
	// Nothing changes until Save.
	expect(nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "form").fields.find((f: any) => f.id === "role2").label).toBe("Insured");
	const result = await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" });
	expect(result.error).toBeUndefined();
	expect(result.records).toEqual([{ row: ins, field: "Roles", from: "Insurer [Organization], Insured (subject), Policyholder [Person, Organization]", to: "Insurer [Organization], Beneficiary [Person], Covered (subject), Policyholder [Person, Organization]" }]);
	// Every arrangement of it has the roles as they are now; Blue hatchback is still the one covered.
	const fields = nodeIn(table(A).rows.find((r: any) => r.id === policy).pane, "form").fields.filter((f: any) => f.id.startsWith("role"));
	expect(fields.map((f: any) => [f.label, f.value.length])).toEqual([
		["Insurer", 1],
		["Beneficiary", 0],
		["Covered", 1],
		["Policyholder", 0],
	]);
	expect(row(AK, "Insurance").cells.reads).toBe("Insurer insures Beneficiary");
});

test("a role's dot picks its color: a new role comes with the host's, and Save keeps and records them", async () => {
	await start(insured, { caps: [...CAPS, "ui.options-field"] });
	await host!.open(S);
	const ins = row(AK, "Insurance").id;
	await event(AK, "edit-arrangement-kind", { rowId: ins });
	const roles = () => tree(AK).dialog.children.find((n: any) => n.type === "form" && n.id === "arrangement-kind-roles");
	// Insured's dot picks green; a new Beneficiary comes with the color the host gave it.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [{ key: "r1", text: "Insurer", color: "blue" }, { key: "r2", text: "Insured", color: "green" }, { key: "r3", text: "Policyholder", color: "blue" }, { text: "Beneficiary", color: "amber" }] });
	expect(roles().fields[0].value.map((o: any) => [o.text, o.color])).toEqual([
		["Insurer", "blue"],
		["Insured", "green"],
		["Policyholder", "blue"],
		["Beneficiary", "amber"],
	]);
	// A color that isn't one keeps the role's.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [{ key: "r1", text: "Insurer", color: "plaid" }, { key: "r2", text: "Insured", color: "green" }, { key: "r3", text: "Policyholder" }, { key: roles().fields[0].value[3].key, text: "Beneficiary", color: "amber" }] });
	expect(roles().fields[0].value.map((o: any) => o.color)).toEqual(["blue", "green", "blue", "amber"]);
	const result = await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" });
	expect(result.error).toBeUndefined();
	expect(result.records).toContainEqual({ row: ins, field: "Role colors", from: "Insured slate", to: "Insured green" });
	expect(row(AK, "Insurance").cells.roles.tags.map((t: any) => [t.text, t.color])).toEqual([
		["Insurer", "blue"],
		["Insured", "green"],
		["Policyholder", "blue"],
		["Beneficiary", "amber"],
	]);
	// Changing the kind's color later leaves the roles' own colors as they are.
	await event(AK, "edit-arrangement-kind", { rowId: ins });
	await event(AK, "field", { form: "arrangement-kind-draft", field: "color", value: "red" });
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
	expect(row(AK, "Insurance").cells.roles.tags.map((t: any) => t.color)).toEqual(["blue", "green", "blue", "amber"]);
	expect(withWorld((w) => w.arrangementKindNamed("Insurance")!.roles.map((r) => r.color))).toEqual(["blue", "green", "blue", "amber"]);
});

test("removing a role someone is in names who leaves, and only the Save that asks first takes them out", async () => {
	await start(withPlain(insured, "Insurance"), { caps: [...CAPS, "ui.options-field"] });
	await host!.open(S);
	const ins = row(AK, "Insurance").id;
	await event(AK, "edit-arrangement-kind", { rowId: ins });
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [{ key: "r1", text: "Insurer" }, { key: "r3", text: "Policyholder" }] });
	const dialog = tree(AK).dialog;
	expect(dialog.facts).toMatchObject({ loses: true, role1: true, role2: true });
	expect(dialog.actions.at(-1)).toMatchObject({ id: "save-arrangement-kind-losing", confirm: "Blue hatchback leaves 1 insurance arrangement: Insured is removed. Save anyway?" });
	expect(nodeIn(dialog.children, "list").items.map((i: any) => [i.title, i.subtitle])).toEqual([["Blue hatchback", "Insured in Harbor Mutual insures Blue hatchback"]]);
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toContain("save again");
	expect(withWorld((w) => w.arrangementKindNamed("Insurance")!.roles.map((r) => r.name))).toEqual(["Insurer", "Insured", "Policyholder"]);
	const result = await event(AK, "save-arrangement-kind-losing", { dialog: "arrangement-kind" });
	expect(result.error).toBeUndefined();
	const insurance = row(A, "Insurance: Harbor Mutual").id;
	expect(result.records).toContainEqual({ row: insurance, field: "Insured", from: "Blue hatchback", to: "—" });
	expect(nodeIn(row(A, "Insurance: Harbor Mutual").pane, "form").fields.filter((f: any) => f.id.startsWith("role")).map((f: any) => f.label)).toEqual(["Insurer", "Policyholder"]);
	// A role's kinds that someone in it doesn't fit are refused, in the dialog.
	await event(AK, "edit-arrangement-kind", { rowId: ins });
	await event(AK, "field", { form: "arrangement-kind-roles", field: "takes1", value: [{ key: String(withWorld((w) => kindId(w, "Person"))) }] });
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toContain("Harbor Mutual is Insurer in");
	expect(tree(AK).dialog.id).toBe("arrangement-kind");
	// And a kind always keeps a role.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "roles", value: [] });
	expect((await event(AK, "save-arrangement-kind-losing", { dialog: "arrangement-kind" })).error).toContain("at least one role");
});

test("a new kind of arrangement starts with a Party and a Subject; a used one is deleted by moving", async () => {
	await start(insured);
	await host!.open(S);
	await event(AK, "new-arrangement-kind", {});
	// The dialog starts with how an arrangement of the kind reads, in a box: nothing yet, so it says how it will.
	const kindReads = () => tree(AK).dialog.children.find((n: any) => n.type === "card" && n.id === "kind-reads");
	expect(tree(AK).dialog.children[0]).toMatchObject({ type: "card", id: "kind-reads", title: "How it reads", tone: "info" });
	expect(kindReads().children).toEqual([{ type: "text", text: "With a verb in Reads as, it reads between its first two roles: Insurer insures Insured. With one role, as what those in it are: Partners are partners.", tone: "muted" }]);
	await event(AK, "field", { form: "arrangement-kind-draft", field: "name", value: "Guardianship" });
	// Without a verb it reads as its name and roles.
	expect(kindReads().children).toEqual([{ type: "text", text: "Guardianship: Party and Subject." }]);
	await event(AK, "field", { form: "arrangement-kind-draft", field: "verb", value: "looks after" });
	expect(kindReads().children).toEqual([{ type: "text", text: "Party looks after Subject." }]);
	// It was the dialog's last line: now the roles' form is.
	expect(tree(AK).dialog.children.at(-1).type).toBe("form");
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
	expect(row(AK, "Guardianship").cells.reads).toBe("Party looks after Subject");
	const lease = row(AK, "Lease");
	expect(lease.actions).toContain("delete-used-arrangement-kind");
	await event(AK, "delete-used-arrangement-kind", { rowId: lease.id });
	await event(AK, "field", { form: "move-arrangement-draft", field: "to", value: row(AK, "Guardianship").id });
	// Guardianship has no Landlord or Tenant: the dialog says who would leave.
	expect(nodeIn(tree(AK).dialog.children, "list").items.map((i: any) => [i.title, i.subtitle])).toEqual([
		["Harbor Mutual", "Landlord in Harbor Mutual rents to me"],
		["Me", "Tenant in Harbor Mutual rents to me"],
	]);
	await event(AK, "field", { form: "move-arrangement-draft", field: "to", value: row(AK, "Subscription").id });
	expect(nodeIn(tree(AK).dialog.children, "list").items.map((i: any) => i.title)).toEqual(["Harbor Mutual", "Me"]);
	await event(AK, "field", { form: "move-arrangement-draft", field: "to", value: row(AK, "Guardianship").id });
	const result = await event(AK, "confirm-delete-arrangement-kind", { dialog: "arrangement-kind-delete" });
	expect(result.error).toBeUndefined();
	expect(titles(A)).toContain("Guardianship");
	expect(titles(AK)).not.toContain("Lease");
});

// ── Understood as: what a kind of arrangement is, and the part each role plays ──

const GRID = [...CAPS, "ui.card-boxed", "ui.segmented-field", "ui.rich-tag-picker", "ui.options-columns", "ui.card-color", "ui.form-row", "ui.tag-placeholder", "ui.tag-select"];
/** The person's own kind for a home loan, with one arrangement of it. */
function mortgaged(w: World) {
	const bank = w.addThing({ name: "Harbor Bank", kind: kindId(w, "Organization") }).id;
	const home = w.addThing({ name: "12 Elm Street", kind: kindId(w, "Home") }).id;
	const role = (name: string, participation: "participant" | "subject" = "participant") => ({ name, participation, kinds: [] });
	const k = w.addArrangementKind({ name: "Mortgage", verb: "lends to", roles: [role("Bank"), role("Borrower"), role("Servicer"), role("Home", "subject"), role("Co-signer")] });
	w.addArrangement({ kind: k.id, parties: [[bank], [w.selfId()], [], [home]] });
}
const kindDialog = () => tree(AK).dialog;
const kindForm = (id: string) => kindDialog().children.find((n: any) => n.type === "form" && n.id === id);
const kindField = (id: string) => [...kindForm("arrangement-kind-draft").fields, ...kindForm("arrangement-kind-roles").fields].find((f: any) => f.id === id);
const kindTexts = () => kindDialog().children.filter((n: any) => n.type === "text").map((n: any) => n.text);
const setKind = (field: string, value: unknown) => event(AK, "field", { form: field === "means" ? "arrangement-kind-draft" : "arrangement-kind-roles", field, value });

test("a kind of the person's own is understood as a loan once they say so: each role is offered its part, and Save asks since when", async () => {
	await start(mortgaged, { caps: GRID });
	await host!.open(S);
	const mortgage = row(AK, "Mortgage");
	expect(mortgage.cells.means).toEqual({ text: "Only in World", tone: "muted" });
	await event(AK, "edit-arrangement-kind", { rowId: mortgage.id });
	// Understood as nothing: the choices, no column for parts, nothing asked.
	expect(kindField("means")).toMatchObject({ type: "select", label: "Understood as", value: "none" });
	expect(kindField("means").options.map((o: any) => o.label)).toEqual(["Only in World", "Ownership", "Loan", "Account", "Credit card or line", "Partnership", "Parenthood", "Insurance", "Lease", "Employment"]);
	expect(kindDialog().facts).not.toHaveProperty("meant");
	expect(kindField("roles").columns.map((c: any) => c.id)).toEqual(["place", "takes", "shares", "owns"]);
	expect(kindField("since")).toBeUndefined();

	// A loan: what that is, and each role offered its part by its name.
	await setKind("means", "loan");
	expect(kindDialog().facts).toMatchObject({ meant: true, means: "loan", changed: true, played1: true, played2: true, played3: true, played4: true });
	expect(kindDialog().facts).not.toHaveProperty("played5");
	expect(kindTexts()).toEqual(["A loan: someone lends money that is paid back over time. Other plugins can rely on it, whatever you name the kind and its roles."]);
	expect(kindField("roles").columns.map((c: any) => [c.id, c.label])).toEqual([["part", "In a loan, this is"], ["place", "Party or Subject"], ["takes", "Takes"], ["shares", "Shares"], ["owns", "Owns"]]);
	expect(["part1", "part2", "part3", "part4", "part5"].map((f) => kindField(f).value)).toEqual(["lender", "borrower", "servicer", "security", "none"]);
	expect(kindField("part1")).toMatchObject({ type: "select", label: "What Bank is" });
	expect(kindField("part1").options).toEqual([
		{ value: "none", label: "Only in World" },
		{ value: "lender", label: "The lender" },
		{ value: "borrower", label: "The borrower" },
		{ value: "servicer", label: "Who collects the payments" },
		{ value: "security", label: "What secures it" },
	]);
	// A role that plays a part is a party or the subject as its part is: a dash that says so. One of the person's own keeps the choice.
	expect(kindField("roles").value.map((r: any) => [r.text, r.cells, r.blank])).toEqual([
		["Bank", { part: "part1", takes: "takes1", shares: "shares1" }, { owns: "Needs Shares first", place: "Party: the lender always is" }],
		["Borrower", { part: "part2", takes: "takes2", shares: "shares2" }, { owns: "Needs Shares first", place: "Party: the borrower always is" }],
		["Servicer", { part: "part3", takes: "takes3", shares: "shares3" }, { owns: "Needs Shares first", place: "Party: who collects the payments always is" }],
		["Home", { part: "part4", takes: "takes4", shares: "shares4" }, { owns: "The subject is what's owned", place: "Subject: what secures it always is" }],
		["Co-signer", { part: "part5", place: "place5", takes: "takes5", shares: "shares5" }, { owns: "Needs Shares first" }],
	]);
	expect(kindField("place1")).toBeUndefined();
	expect((await setKind("place4", "participant")).error).toBe("Home is what secures it, so it is the subject: change what it is first.");

	// One role plays each part: given to another role, it leaves the first, and the dialog says what is missing.
	await setKind("part5", "borrower");
	expect(["part2", "part5"].map((f) => kindField(f).value)).toEqual(["none", "borrower"]);
	await setKind("part5", "none");
	expect(kindTexts()[1]).toBe("A loan needs the borrower: say which role that is.");
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("Say since when Mortgage is a loan: always, or from a date.");
	await setKind("part2", "borrower");
	expect(kindTexts()).toHaveLength(1);
	expect((await setKind("part2", "insurer")).error).toBe("That isn't a part of a loan.");

	// Since when: nothing is assumed.
	expect(kindField("since")).toMatchObject({ type: "select", label: "Since when is it a loan?", value: "", appearance: "segmented", options: [{ value: "always", label: "It always was" }, { value: "from", label: "From a date" }] });
	expect(kindField("from")).toBeUndefined();
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("Say since when Mortgage is a loan: always, or from a date.");
	await setKind("since", "from");
	expect(kindDialog().facts).toMatchObject({ sinceFrom: true });
	expect(kindField("from")).toMatchObject({ type: "datetime", label: "From", value: "" });
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("Give the day from which Mortgage is a loan.");
	await setKind("from", "2026-06-01");
	const saved = await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" });
	expect(saved.error).toBeUndefined();
	expect(saved.records).toEqual([
		{ row: mortgage.id, field: "Understood as", from: "—", to: "Loan" },
		{ row: mortgage.id, field: "Roles", from: "Bank, Borrower, Servicer, Home (subject), Co-signer", to: "Bank (the lender), Borrower (the borrower), Servicer (who collects the payments), Home (what secures it) (subject), Co-signer" },
	]);
	withWorld((w) => {
		const k = w.arrangementKindNamed("Mortgage")!;
		expect([k.means, k.roles.map((r) => r.part ?? null)]).toEqual(["loan", ["lender", "borrower", "servicer", "security", null]]);
		expect(w.store.revisions(k.id).at(-1)!.validFrom).toBe("2026-06-01");
		expect(w.meansFrom(k.id)).toBe("2026-06-01");
	});
	expect(row(AK, "Mortgage").cells.means).toBe("Loan");
	expect(row(AK, "Mortgage").cells.roles.tags.map((t: any) => t.tooltip)).toEqual([
		"The lender · Party · takes any kind",
		"The borrower · Party · takes any kind",
		"Who collects the payments · Party · takes any kind",
		"What secures it · Subject, what it's about · takes any kind",
		"Party · takes any kind",
	]);
	// Opened again, nothing has changed, so nothing is asked.
	await event(AK, "edit-arrangement-kind", { rowId: mortgage.id });
	expect(kindDialog().facts).toMatchObject({ meant: true, means: "loan" });
	expect(kindDialog().facts).not.toHaveProperty("changed");
	expect(kindField("since")).toBeUndefined();
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
});

test("a kind stops being understood as what it was only when the person says since when; choosing it back asks nothing", async () => {
	await start((w) => {
		const bank = w.addThing({ name: "Harbor Bank", kind: kindId(w, "Organization") }).id;
		w.addArrangement({ kind: akindId(w, "Loan"), parties: [[bank], [w.selfId()]] });
	});
	await host!.open(S);
	const loan = row(AK, "Loan");
	await event(AK, "edit-arrangement-kind", { rowId: loan.id });
	// Without the grid a role's part is a row of its own, named in full.
	expect(kindField("part1")).toMatchObject({ label: "In a loan, Lender is", value: "lender" });
	expect(kindForm("arrangement-kind-roles").fields.map((f: any) => f.id).slice(0, 5)).toEqual(["roles", "part1", "takes1", "shares1", "part2"]);
	await setKind("means", "none");
	expect(kindDialog().facts).toMatchObject({ changed: true });
	expect(kindDialog().facts).not.toHaveProperty("meant");
	expect(kindTexts()).toEqual(["1 loan arrangement is no longer understood as a loan."]);
	expect(kindField("since")).toMatchObject({ label: "Since when is it no longer a loan?", value: "" });
	expect(kindField("part1")).toBeUndefined();
	expect(kindField("place1")).toMatchObject({ value: "participant" });
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("Say since when Loan is no longer a loan: always, or from a date.");
	// Another meaning says both.
	await setKind("means", "credit-line");
	expect(kindTexts()).toEqual([
		"A credit card or line: credit to draw on and pay back, again and again: a credit card, an overdraft, a home equity line. Other plugins can rely on it, whatever you name the kind and its roles.",
		"1 loan arrangement is no longer understood as a loan, but as a credit card or line.",
	]);
	expect(["part1", "part2", "part3", "part4"].map((f) => kindField(f).value)).toEqual(["grantor", "holder", "none", "none"]);
	// Back to what it is saved as: its own parts again, and nothing to ask.
	await setKind("since", "always");
	await setKind("means", "loan");
	expect(kindDialog().facts).not.toHaveProperty("changed");
	expect(["part1", "part2", "part3", "part4"].map((f) => kindField(f).value)).toEqual(["lender", "borrower", "servicer", "security"]);
	expect(kindField("since")).toBeUndefined();
	// Only the person's: it always was.
	await setKind("means", "none");
	await setKind("since", "always");
	const saved = await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" });
	expect(saved.error).toBeUndefined();
	expect(saved.records).toEqual([
		{ row: loan.id, field: "Understood as", from: "Loan", to: "—" },
		{ row: loan.id, field: "Roles", from: "Lender (the lender), Borrower (the borrower), Servicer (who collects the payments) [Organization], Secured by (what secures it) (subject)", to: "Lender, Borrower, Servicer [Organization], Secured by (subject)" },
	]);
	withWorld((w) => {
		const k = w.arrangementKindNamed("Loan")!;
		expect(k.means).toBeUndefined();
		expect(k.roles.some((r) => r.part !== undefined)).toBe(false);
		expect(w.store.revisions(k.id).at(-1)!.validFrom).toBeNull();
		expect(w.meansFrom(k.id)).toBe("");
	});
	expect(row(AK, "Loan").cells.means).toEqual({ text: "Only in World", tone: "muted" });
});

test("a new kind says what it is as it's made: its needed parts are asked for, since when is not; the owner holds shares that own", async () => {
	await start();
	await host!.open(S);
	await event(AK, "new-arrangement-kind", {});
	await event(AK, "field", { form: "arrangement-kind-draft", field: "name", value: "Car lease" });
	await setKind("means", "lease");
	// Party and Subject: the one subject is what is leased; which party is which is the person's to say.
	expect(["part1", "part2"].map((f) => kindField(f).value)).toEqual(["none", "leased"]);
	expect(kindDialog().facts).not.toHaveProperty("changed");
	expect(kindField("since")).toBeUndefined();
	expect(kindTexts()[1]).toBe("A lease needs the landlord or lessor: say which role that is.");
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("A lease needs the landlord or lessor: say which role that is.");
	await setKind("roles", [{ key: kindField("roles").value[0].key, text: "Leasing company" }, { key: kindField("roles").value[1].key, text: "Car" }, { text: "Driver" }]);
	await setKind("part1", "lessor");
	await setKind("part3", "lessee");
	expect(kindTexts()).toHaveLength(1);
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
	withWorld((w) => {
		const k = w.arrangementKindNamed("Car lease")!;
		expect([k.means, k.roles.map((r) => [r.name, r.part, r.participation])]).toEqual(["lease", [["Leasing company", "lessor", "participant"], ["Car", "leased", "subject"], ["Driver", "lessee", "participant"]]]);
		expect(w.meansFrom(k.id)).toBe("");
	});
	expect(row(AK, "Car lease").cells.means).toBe("Lease");
	// Ownership: the role that is the owner holds shares that own, and the role that is owned becomes the subject.
	await event(AK, "new-arrangement-kind", {});
	await event(AK, "field", { form: "arrangement-kind-draft", field: "name", value: "Co-ownership" });
	await setKind("roles", [{ key: kindField("roles").value[1].key, text: "Thing" }, { key: kindField("roles").value[0].key, text: "Holder" }]);
	await setKind("means", "ownership");
	expect(["part1", "part2"].map((f) => kindField(f).value)).toEqual(["owned", "owner"]);
	expect([kindField("shares2").value, kindField("owns2").value]).toEqual([true, true]);
	// Turning its shares off is refused on Save, saying why.
	await setKind("shares2", false);
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBe("Holder is the owner, so it holds shares and owns the subject: turn both on.");
	await setKind("shares2", true);
	await setKind("owns2", true);
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
	expect(withWorld((w) => w.arrangementKindNamed("Co-ownership")!.roles.map((r) => [r.name, r.part, r.shares, r.owns]))).toEqual([["Thing", "owned", false, false], ["Holder", "owner", true, true]]);
	expect((await setKind("means", "loan")).error).toBeUndefined();
});

// ── Events ──

function happened(w: World) {
	const me = w.selfId();
	const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }).id;
	const garage = w.addThing({ name: "Northside Garage", kind: kindId(w, "Organization") }).id;
	w.addEvent({ title: "Bought the car", date: "2021-05-14", involved: [me, car] });
	w.addEvent({ title: "Oil change", date: "2026-12-07", involved: [car, garage], notes: "At 84,200 km." });
	w.addEvent({ title: "Winter tyres on", date: "2026-11-19", involved: [car, garage] });
	w.addThing({ name: "Pepper", kind: kindId(w, "Pet") });
}

test("an empty Events screen says what events are", async () => {
	await start();
	expect(table(H).empty.title).toBe("Nothing has happened yet");
	expect(tree(H).summary).toBe("0 events");
});

test("events are newest first, grouped by month, with who was involved", async () => {
	await start(happened);
	expect(titles(H)).toEqual(["Oil change", "Winter tyres on", "Bought the car"]);
	expect(table(H).rows.map((r: any) => r.group[0].label)).toEqual(["December 2026", "November 2026", "May 2021"]);
	const oil = row(H, "Oil change");
	expect(oil.cells).toMatchObject({ involved: { text: "Blue hatchback, Northside Garage", marks: [{ icon: "car", color: "sky", tooltip: "Blue hatchback · Vehicle" }, { icon: "building-2", color: "violet", tooltip: "Northside Garage · Organization" }] }, date: "Mon, Dec 7" });
	const form = oil.pane[0];
	const involved = form.fields.find((f: any) => f.id === "involved");
	expect(involved.value).toEqual([
		{ key: "thing", value: "Blue hatchback" },
		{ key: "thing", value: "Northside Garage" },
	]);
	// Two steps: what kind of record, then which one, several of each.
	expect(involved.keys.map((k: any) => [k.key, k.label, k.multiple])).toEqual([
		["thing", "Person or thing", true],
		["arrangement", "Arrangement", true],
	]);
	expect(nodeIn(oil.pane, "card", "Involved").children[0].items.map((i: any) => i.title)).toEqual(["Blue hatchback", "Northside Garage"]);
	expect(nodeIn(oil.pane, "card", "History")).toBeDefined();
	// Search reaches who was involved and the notes.
	await host!.setView(H, PERSON, { search: "84,200" });
	expect(titles(H)).toEqual(["Oil change"]);
	await host!.setView(H, PERSON, { search: "me" });
	expect(titles(H)).toEqual(["Bought the car"]);
});

test("a thing's drawer shows what happened to it; opening one goes there, and back", async () => {
	await start(happened);
	const car = row(T, "Blue hatchback");
	const card = nodeIn(car.pane, "card", "What happened");
	expect(card.actions.map((a: any) => a.id)).toEqual(["log-event"]);
	const list = card.children[0];
	expect(list.items.map((i: any) => [i.title, said(i), i.meta])).toEqual([
		["Oil change", "Northside Garage", "Dec 7"],
		["Winter tyres on", "Northside Garage", "Nov 19"],
		["Bought the car", "Me", "May 14, 2021"],
	]);
	await event(T, "open-event", { list: "happened", item: list.items[0].id, rowId: car.id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === EVENTS && m.select === list.items[0].id)).toBe(true);
	await event(H, "open-involved", { list: "involved", item: car.id, rowId: list.items[0].id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === THINGS && m.select === car.id)).toBe(true);
	// A thing nothing happened to says what goes there.
	expect(nodeIn(row(T, "Pepper").pane, "card", "What happened").children[0].text).toContain("Nothing yet");
});

test("a thing's drawer lists its ten newest events and counts the rest", async () => {
	await start((w) => {
		const pepper = w.addThing({ name: "Pepper", kind: kindId(w, "Pet") }).id;
		for (let i = 1; i <= 12; i++) w.addEvent({ title: `Walk ${i}`, date: `2026-11-${String(i).padStart(2, "0")}`, involved: [pepper] });
	});
	const card = nodeIn(row(T, "Pepper").pane, "card", "What happened");
	expect(card.children[0].items).toHaveLength(10);
	expect(card.children[0].items[0].title).toBe("Walk 12");
	expect(card.children[1].text).toBe("2 earlier ones on Events.");
});

test("New event starts today; Save adds it, selects it and records the add", async () => {
	await start(happened);
	await event(H, "new-event", {});
	const dialog = tree(H).dialog;
	expect(dialog.id).toBe("event-new");
	expect(dialog.children.at(-1).fields.find((f: any) => f.id === "date").value).toBe("2026-12-19");
	expect((await event(H, "save-event", { dialog: "event-new" })).error).toContain("What happened can't be empty.");
	await event(H, "field", { form: "event-draft", field: "title", value: "Car wash" });
	await event(H, "field", { form: "event-draft", field: "date", value: "2027-01-02" });
	expect((await event(H, "save-event", { dialog: "event-new" })).error).toContain("can't be after today");
	await event(H, "field", { form: "event-draft", field: "date", value: "2026-12-18" });
	await event(H, "field", { form: "event-draft", field: "involved", value: [{ key: "thing", value: "Blue hatchback" }] });
	const result = await event(H, "save-event", { dialog: "event-new" });
	expect(result.error).toBeUndefined();
	expect(result.records).toEqual([{ row: (result.data as any).id, kind: "add" }]);
	expect(titles(H)[0]).toBe("Car wash");
	expect(row(H, "Car wash").cells.involved.text).toBe("Blue hatchback");
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === EVENTS && m.select === (result.data as any).id)).toBe(true);
	// Its first revision holds from the day it happened.
	expect(withWorld((w) => w.store.revisions(Number((result.data as any).id))[0].validFrom)).toBe("2026-12-18");
});

test("Log an event from a thing's drawer involves it, and the person stays with the thing", async () => {
	await start(happened);
	const car = row(T, "Blue hatchback").id;
	await event(T, "log-event", { rowId: car });
	const dialog = tree(T).dialog;
	expect(dialog.id).toBe("event-new");
	expect(dialog.children.at(-1).fields.find((f: any) => f.id === "involved").value).toEqual([{ key: "thing", value: "Blue hatchback" }]);
	await event(T, "field", { form: "event-draft", field: "title", value: "Washed it" });
	const navigations = host!.messages.filter((m: any) => m.type === "navigate").length;
	const result = await event(T, "save-event", { dialog: "event-new" });
	expect(result.error).toBeUndefined();
	expect(host!.messages.filter((m: any) => m.type === "navigate")).toHaveLength(navigations);
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "What happened").children[0].items[0].title).toBe("Washed it");
	expect(tree(T).dialog).toBeUndefined();
});

test("an agent logs an event in its own instance", async () => {
	await start(happened);
	await host!.open(T, AGENT);
	const car = row(T, "Blue hatchback").id;
	await agentEvent(T, "log-event", { rowId: car });
	expect(tree(T).dialog).toBeUndefined();
	expect(tree(T, AGENT).dialog.id).toBe("event-new");
	await agentEvent(T, "field", { form: "event-draft", field: "title", value: "Brake pads replaced" });
	expect((await agentEvent(T, "save-event", { dialog: "event-new" })).error).toBeUndefined();
	expect(withWorld((w) => w.eventsOf(Number(car)).map((h) => h.title))).toContain("Brake pads replaced");
});

test("an event's fields save as they change, and deleting things and events", async () => {
	await start(happened);
	const id = row(H, "Oil change").id;
	const garage = row(T, "Northside Garage").id;
	await event(H, "field", { form: "event", field: "title", value: "Oil and filter change", rowId: id });
	expect((await event(H, "field", { form: "event", field: "title", value: "Oil and filter change", rowId: id })).unchanged).toBe(true);
	await event(H, "field", { form: "event", field: "involved", value: [{ key: "thing", value: "Northside Garage" }], rowId: id });
	expect(row(H, "Oil and filter change").cells.involved.text).toBe("Northside Garage");
	expect((await event(H, "field", { form: "event", field: "date", value: "", rowId: id })).error).toContain("Say when it happened.");
	expect((await event(H, "field", { form: "event", field: "involved", value: [{ key: "thing", value: "Nobody" }], rowId: id })).error).toContain('World has no person or thing called "Nobody".');
	expect((await event(H, "field", { form: "event", field: "involved", value: [{ key: "event", value: "Bought the car" }], rowId: id })).error).toContain("Choose person or thing or arrangement.");
	expect(withWorld((w) => w.store.revisions(Number(id))).length).toBe(3);
	// Deleting the garage takes it out of the events it was in.
	const gone = await event(T, "delete", { rowId: garage });
	expect(gone.records!.filter((r: any) => r.field === "Involved")).toHaveLength(2);
	expect(row(H, "Oil and filter change").cells.involved).toBeNull();
	expect((await event(H, "delete-event", { rowId: id })).records).toEqual([{ row: id, kind: "remove" }]);
	expect(titles(H)).toEqual(["Winter tyres on", "Bought the car"]);
});

test("an event can involve arrangements, picked by name; an arrangement's drawer shows what happened to it", async () => {
	await start((w) => {
		insured(w);
		w.addThing({ name: "Northside Garage", kind: kindId(w, "Organization") });
	});
	const ins = row(A, "Harbor Mutual insures Blue hatchback").id;
	const card = nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "What happened");
	expect(card.actions.map((a: any) => a.id)).toEqual(["log-event"]);
	await event(A, "log-event", { rowId: ins });
	const field = tree(A).dialog.children.at(-1).fields.find((f: any) => f.id === "involved");
	expect(field.value).toEqual([{ key: "arrangement", value: "Harbor Mutual insures Blue hatchback" }]);
	await event(A, "field", { form: "event-draft", field: "title", value: "Windshield claim" });
	await event(A, "field", { form: "event-draft", field: "involved", value: [...field.value, { key: "thing", value: "Northside Garage" }] });
	expect((await event(A, "save-event", { dialog: "event-new" })).error).toBeUndefined();
	expect(nodeIn(row(A, "Harbor Mutual insures Blue hatchback").pane, "card", "What happened").children[0].items.map((i: any) => [i.title, i.subtitle])).toEqual([["Windshield claim", "Northside Garage"]]);
	const claim = row(H, "Windshield claim");
	expect(claim.cells.involved.text).toBe("Harbor Mutual insures Blue hatchback, Northside Garage");
	const involved = nodeIn(claim.pane, "card", "Involved").children[0];
	expect(involved.items.map((i: any) => [i.title, said(i)])).toEqual([
		["Harbor Mutual insures Blue hatchback", "Insurance"],
		["Northside Garage", "Organization"],
	]);
	await event(H, "open-involved", { list: "involved", item: ins, rowId: claim.id });
	expect(host!.messages.some((m: any) => m.type === "navigate" && m.screen === ARRANGEMENTS && m.select === ins)).toBe(true);
	// Deleting the arrangement takes it out, with a record.
	const gone = await event(A, "delete-arrangement", { rowId: ins });
	expect(gone.records).toContainEqual({ row: claim.id, field: "Involved", from: "Harbor Mutual insures Blue hatchback", to: "—" });
	expect(row(H, "Windshield claim").cells.involved.text).toBe("Northside Garage");
});

test("with the rich picker, Involved's values come from catalogs with their icons", async () => {
	await start(insured, { caps: [...CAPS, "ui.rich-tag-picker"] });
	await event(H, "new-event", {});
	const keys = tree(H).dialog.children.at(-1).fields.find((f: any) => f.id === "involved").keys;
	expect(keys.map((k: any) => k.catalog)).toEqual(["things", "arrangements"]);
	const catalogs = tree(H).tagCatalogs;
	expect(catalogs.things.details["Blue hatchback"]).toMatchObject({ icon: "car", tags: [{ text: "Vehicle", color: "sky" }] });
	expect(catalogs.arrangements.details["Harbor Mutual rents to me"]).toMatchObject({ icon: expect.any(String), tags: [{ text: "Lease", color: "teal" }], meta: "Ended" });
});

// ── Measurements and documents ──

test("Add measurement records a reading; the drawer shows the latest of each with its trend", async () => {
	await start((w) => {
		const car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }).id;
		w.addMeasurement({ thing: car, quantity: "Odometer", value: "79,800", unit: "km", date: "2026-06-01" });
		w.addMeasurement({ thing: car, quantity: "Tyre tread", value: 6, unit: "mm", date: "2026-07-01" });
	});
	const car = row(T, "Blue hatchback").id;
	await event(T, "add-measurement", { rowId: car });
	const dialog = tree(T).dialog;
	expect(dialog.id).toBe("measurement-new");
	expect(dialog.children.at(-1).fields.find((f: any) => f.id === "date").value).toBe("2026-12-19");
	// It starts with the thing's latest reading's quantity and unit, the value focused: a quantity picked brings its unit.
	const fields = () => tree(T).dialog.children.at(-1).fields;
	expect(fields().map((f: any) => [f.id, f.type, f.value, !!f.autofocus])).toEqual([
		["quantity", "combobox", "Tyre tread", false],
		["value", "number", null, true],
		["unit", "text", "mm", false],
		["date", "datetime", "2026-12-19", false],
		["notes", "textarea", "", false],
	]);
	expect(fields()[0].options.map((o: any) => o.value)).toEqual(["Odometer", "Tyre tread"]);
	await event(T, "field", { form: "measurement-draft", field: "quantity", value: "odometer" });
	expect(fields().find((f: any) => f.id === "unit").value).toBe("km");
	await event(T, "field", { form: "measurement-draft", field: "value", value: "lots" });
	expect((await event(T, "save-measurement", { dialog: "measurement-new" })).error).toContain("must be a number");
	// The host's number field sends the number, read by the person's region.
	await event(T, "field", { form: "measurement-draft", field: "value", value: 84_200 });
	expect(tree(T).dialog.children.at(-1).fields.find((f: any) => f.id === "value")).toMatchObject({ type: "number", value: 84_200 });
	const result = await event(T, "save-measurement", { dialog: "measurement-new" });
	expect(result.error).toBeUndefined();
	// The quantity keeps its spelling and its unit; the record is on the thing's row.
	expect(result.records).toEqual([{ row: car, field: "Measurement", to: "Odometer: 84,200\u00a0km on 2026-12-19" }]);
	const drawer = row(T, "Blue hatchback");
	const [figures, list] = nodeIn(drawer.pane, "card", "Measurements").children;
	expect(figures.items).toEqual([
		{ label: "Odometer", value: "84,200\u00a0km", hint: "Dec 19, 2026" },
		{ label: "Tyre tread", value: "6\u00a0mm", hint: "Jul 1, 2026" },
	]);
	expect(list.of).toBe("measurements");
	expect(list.items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([
		// What was read and when, the reading on the right where figures line up.
		["Odometer", "Dec 19", "84,200\u00a0km"],
		["Tyre tread", "Jul 1", "6\u00a0mm"],
		["Odometer", "Jun 1, 2026", "79,800\u00a0km"],
	]);
	expect(list.items[0].actions.map((a: any) => a.id)).toEqual(["delete-measurement"]);
	const gone = await event(T, "delete-measurement", { rowId: car, list: "measurements", item: list.items[2].id });
	expect(gone.records).toEqual([{ row: car, field: "Measurement", from: "Odometer: 79,800\u00a0km on 2026-06-01", to: "—" }]);
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Measurements").children[1].items).toHaveLength(2);
	// An item of another row's list is refused.
	expect((await event(T, "delete-measurement", { rowId: row(T, "Me").id, item: list.items[0].id })).error).toContain("no longer here");
});

test("Add document links a file where it is; the drawer says when it expires or is missing", async () => {
	const policy = join(dir, "policy.pdf");
	writeFileSync(policy, "fictional");
	await start((w) => void w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }));
	const car = row(T, "Blue hatchback").id;
	await event(T, "add-document", { rowId: car });
	expect(tree(T).dialog.id).toBe("document-new");
	await event(T, "field", { form: "document-draft", field: "path", value: "policy.pdf" });
	expect((await event(T, "save-document", { dialog: "document-new" })).error).toContain("full path");
	await event(T, "field", { form: "document-draft", field: "path", value: policy });
	await event(T, "field", { form: "document-draft", field: "expires", value: "2027-03-01" });
	const result = await event(T, "save-document", { dialog: "document-new" });
	expect(result.error).toBeUndefined();
	expect(result.records).toEqual([{ row: car, field: "Document", to: `policy.pdf (${policy}, expires 2027-03-01)` }]);
	await event(T, "add-document", { rowId: car });
	await event(T, "field", { form: "document-draft", field: "path", value: join(dir, "gone.pdf") });
	await event(T, "field", { form: "document-draft", field: "title", value: "Old manual" });
	await event(T, "field", { form: "document-draft", field: "expires", value: "2026-01-01" });
	await event(T, "save-document", { dialog: "document-new" });
	const list = nodeIn(row(T, "Blue hatchback").pane, "card", "Documents").children[0];
	expect(list.of).toBe("documents");
	// Its state at a glance as a pill after the title: a missing file, expired, or expiring soon.
	// Below the title, when it expires and the file's name.
	expect(list.items.map((i: any) => [i.title, i.icon, i.suffix?.text, i.subtitle])).toEqual([
		["Old manual", "file-x", "File missing", "Expired Jan 1, 2026 · gone.pdf"],
		["policy.pdf", `file:${policy}`, undefined, "Expires Mar 1 · policy.pdf"],
	]);
	expect(list.items[1].actions.map((a: any) => a.id)).toEqual(["open-document", "reveal-document", "edit-document", "remove-document"]);
	// Opening: the file where it is, never a copy; a missing file says so.
	await event(T, "open-document", { rowId: car, list: "documents", item: list.items[1].id });
	await event(T, "reveal-document", { rowId: car, list: "documents", item: list.items[1].id });
	expect(opened).toEqual([
		[policy, false],
		[policy, true],
	]);
	expect((await event(T, "open-document", { rowId: car, item: list.items[0].id })).error).toContain("isn't at");
	// Edit moves the link to where the file is now.
	await event(T, "edit-document", { rowId: car, list: "documents", item: list.items[0].id });
	const edit = tree(T).dialog;
	expect(edit.id).toBe("document-edit");
	expect(edit.children.at(-1).fields.find((f: any) => f.id === "title").value).toBe("Old manual");
	await event(T, "field", { form: "document-draft", field: "path", value: policy });
	const edited = await event(T, "save-document-edit", { dialog: "document-edit" });
	expect(edited.records[0]).toMatchObject({ row: car, field: "Document", to: `Old manual (${policy}, expires 2026-01-01)` });
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Documents").children[0].items[0].subtitle).toBe("Expired Jan 1, 2026 · policy.pdf");
	// Remove takes the link away; the file stays.
	const removed = await event(T, "remove-document", { rowId: car, list: "documents", item: list.items[0].id });
	expect(removed.records[0]).toMatchObject({ row: car, field: "Document", to: "—" });
	expect(await Bun.file(policy).exists()).toBe(true);
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Documents").children[0].items).toHaveLength(1);
});

test("in a sandboxed profile, opening a document only says what it would do", async () => {
	await start(() => {}, { sandbox: true });
	const car = row(T, "Blue hatchback");
	const doc = nodeIn(car.pane, "card", "Documents").children[0].items.find((i: any) => i.title === "Car insurance policy");
	const result = await event(T, "open-document", { rowId: car.id, list: "documents", item: doc.id });
	expect(result.error).toBeUndefined();
	expect(JSON.stringify(result.toasts)).toContain("Sandbox: World would open");
	expect(opened).toEqual([]);
	// The sample's files are World's own, kept relative to its data folder, which ToolBelt moves.
	expect(withWorld((w) => w.shownPath(w.documentsOf(Number(car.id)).find((d) => d.title === "Car insurance policy")!))).toBe("World data/Sample documents/Car insurance policy.txt");
	expect(withWorld((w) => w.documentsOf(Number(car.id)).map((d) => d.path))).toContain("world-data:Sample documents/Car insurance policy.txt");
	// Editing it without touching its path keeps the path.
	await event(T, "edit-document", { rowId: car.id, list: "documents", item: doc.id });
	expect(tree(T).dialog.children.at(-1).fields.find((f: any) => f.id === "path").value).toBe("World data/Sample documents/Car insurance policy.txt");
	await event(T, "field", { form: "document-draft", field: "title", value: "Policy" });
	expect((await event(T, "save-document-edit", { dialog: "document-edit" })).error).toBeUndefined();
	const after = nodeIn(row(T, "Blue hatchback").pane, "card", "Documents").children[0].items.find((i: any) => i.id === doc.id);
	expect([after.title, after.subtitle]).toEqual(["Policy", doc.subtitle]);
});

test("deleting a thing deletes its measurements and document links, never the files", async () => {
	const policy = join(dir, "policy.pdf");
	writeFileSync(policy, "fictional");
	let car = 0;
	await start((w) => {
		car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle") }).id;
		w.addMeasurement({ thing: car, quantity: "Odometer", value: 1, unit: "km" });
		w.addDocument({ thing: car, path: policy });
	});
	await event(T, "delete", { rowId: String(car) });
	expect(withWorld((w) => [w.measurementsOf(car).length, w.documentsOf(car).length])).toEqual([0, 0]);
	expect(await Bun.file(policy).exists()).toBe(true);
});

// ── everything else ──

test("a sandboxed profile starts with the fictional sample, once", async () => {
	await start(() => {}, { sandbox: true });
	expect(titles()).toHaveLength(SAMPLE.length + 1);
	expect(titles(A)).toHaveLength(SAMPLE_ARRANGEMENTS.length);
	expect(titles(H)).toHaveLength(SAMPLE_EVENTS.length);
	expect(titles(H)[0]).toBe("Oil change");
	// The person's measurement system (US: miles) and currency (dollars), as Money's sandbox has them.
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Measurements").children[0].items[0]).toMatchObject({ label: "Odometer", value: "52,300\u00a0mi" });
	expect(termTexts("Harbor View lease")[0]).toBe("Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2026; $2,100.00 from Mar 1, 2027");
	const docs = nodeIn(row(T, "Blue hatchback").pane, "card", "Documents").children[0].items;
	expect(docs.map((d: any) => [d.suffix?.text, d.subtitle])).toEqual([[undefined, "Expires Mar 1 · Car insurance policy.txt"], ["File missing", "Owner's manual.pdf"]]);
	expect(SAMPLE_MEASUREMENTS.length + SAMPLE_DOCUMENTS.length).toBeGreaterThan(0);
	host!.close();
	host = fakeHost(world({ file }), { sandbox: true });
	await host.hello(CAPS);
	expect(withWorld((w) => w.things().length)).toBe(SAMPLE.length + 1);
});

test("a metric profile's sample is in kilometres and its own currency, written by its region", async () => {
	await start(() => {}, { sandbox: true, preferences: { region: "DE", currency: "EUR", measurement: "metric" } });
	expect(nodeIn(row(T, "Blue hatchback").pane, "card", "Measurements").children[0].items[0]).toMatchObject({ label: "Odometer", value: "84.200\u00a0km" });
	expect(termTexts("Harbor View lease")[0]).toBe("Rent: Tenants pay Landlord 2.000,00\u00a0€ monthly from 1 Jan 2026; 2.100,00\u00a0€ from 1 Mar 2027");
	expect(termTexts("Car servicing")[0]).toMatch(/^Servicing: Car service every 12 months or 15\.000 km, by Provider\. Next due: .* or at 94\.800 km/);
	// The person changes their region: World's own text follows at once.
	host!.preferences({ region: "US" });
	await host!.idle();
	expect(termTexts("Harbor View lease")[0]).toBe("Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,100.00 from Mar 1, 2027");
});

test("without ui.history or ui.list-open the drawers do without them", async () => {
	await start(insured, { caps: CAPS.filter((c) => c !== "ui.history" && c !== "ui.list-open") });
	const car = row(T, "Blue hatchback");
	expect(car.pane.map((n: any) => n.type)).toEqual(["form", "card", "card", "card", "card"]);
	expect(nodeIn(car.pane, "card", "Arrangements").children[0].open).toBeUndefined();
});

test("events that aren't World's, or write nothing, are not handled", async () => {
	await start();
	expect((await event(T, "save", { dialog: "thing-new" })).handled).toBe(false);
	expect((await event(A, "save-arrangement", { dialog: "arrangement-new" })).handled).toBe(false);
	expect((await event(T, "field", { form: "thing-draft", field: "name", value: "x" })).handled).toBe(false);
});

// ── Terms and shares ──

/** A lease of a home: Me the landlord, two tenants. */
function leased(w: World) {
	const robin = w.addThing({ name: "Robin", kind: kindId(w, "Person") }).id;
	const jo = w.addThing({ name: "Jo", kind: kindId(w, "Person") }).id;
	const flat = w.addThing({ name: "Oak flat", kind: kindId(w, "Home") }).id;
	w.addArrangement({ kind: akindId(w, "Lease"), parties: [[w.selfId()], [robin, jo], [flat]], name: "Oak lease", starts: "2027-01-01" });
}
/** The dialog's forms' fields, by id: [label, value]. */
const dialogFields = (s: string = A) =>
	Object.fromEntries(tree(s).dialog.children.filter((n: any) => n.type === "form").flatMap((f: any) => f.fields.map((x: any) => [x.id, [x.label, x.value]])));
/** The box a term's dialog starts with: [the type's name, what it holds, that text's tone]. */
const typeCard = (s: string = A) => {
	const card = tree(s).dialog.children.find((n: any) => n.type === "card" && n.id === "term-type");
	return [card.title, card.children[0].text, card.children[0].tone];
};
const termItems = () => nodeIn(row(A, "Oak lease").pane, "card", "Terms").children[0].items;
/** The Terms card's readings, in full, below its list. */
const termTexts = (title = "Oak lease") => nodeIn(row(A, title).pane, "card", "Terms").children.slice(1).map((n: any) => n.text);

test("Add term: a commitment schedule's fields name the arrangement's roles; Save adds it, reading in words", async () => {
	await start(leased, { caps: [...CAPS, "ui.segmented-field", "ui.card-boxed"] });
	const lease = row(A, "Oak lease");
	const terms = nodeIn(lease.pane, "card", "Terms");
	expect(terms.actions.map((a: any) => a.id)).toEqual(["add-term"]);
	expect(terms.children[0]).toMatchObject({ type: "text", tone: "muted" });
	await event(A, "add-term", { rowId: lease.id });
	const dialog = tree(A).dialog;
	expect(dialog.id).toBe("term-new");
	expect(dialog.facts).toEqual({ mode: "new", termType: "commitment-schedule", kind: "Lease", rateOn: "savings", rateType: "fixed", loanTermBy: "months", repayment: "amortizing", loans: "0" });
	// Tenant pays Landlord, monthly, from the arrangement's start, in the default currency.
	expect(dialogFields()).toEqual({
		type: ["Type", "commitment-schedule"],
		name: ["Name", ""],
		remind: ["Remind me before", null],
		notes: ["Notes", ""],
		pays: ["Pays", "2"],
		receives: ["Receives", "1"],
		variable: ["Fixed or variable", "fixed"],
		amount: ["Amount", null],
		recurrence: ["Repeats", { freq: "monthly", interval: 1 }],
		due: ["First due", "2027-01-01"],
		autopay: ["Paid automatically", false],
		graceDays: ["Late after", null],
		lateFee: ["Late fee", ""],
	});
	const pays = dialog.children.find((n: any) => n.type === "form" && n.fields.some((f: any) => f.id === "pays")).fields[0];
	expect(pays.options).toEqual([
		{ value: "1", label: "Landlord" },
		{ value: "2", label: "Tenant" },
		{ value: "3", label: "Leased" },
	]);
	// The dialog starts with which type of term it is, in a box of its own; until it reads, what the type says.
	// What picks that type comes before it, as the dialog's first field.
	expect(dialog.children[0]).toMatchObject({ type: "form", id: "term-type", fields: [{ id: "type" }] });
	expect(dialog.children[1]).toMatchObject({ type: "card", id: "term-type", title: "Commitment schedule", tone: "info", boxed: true });
	expect(typeCard()).toEqual(["Commitment schedule", "Who pays whom, how much and how often.", "muted"]);
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Give the amount, or mark it variable.");
	// A refusal comes first, then the type.
	expect(tree(A).dialog.children.slice(0, 3).map((n: any) => n.type)).toEqual(["text", "form", "card"]);
	await event(A, "field", { form: "term-head", field: "name", value: "Rent" });
	await event(A, "field", { form: "term-fields", field: "amount", value: { minor: 200_000, currency: "USD" } });
	// How it reads shows under the type's name as it's filled in, and no longer at the end.
	expect(typeCard()).toEqual(["Commitment schedule", "Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027.", undefined]);
	expect(tree(A).dialog.children.at(-1).type).toBe("form");
	const saved = await event(A, "save-term", { dialog: "term-new" });
	expect(saved.error).toBeUndefined();
	expect(saved.records).toEqual([{ row: lease.id, field: "Terms", to: "Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027" }]);
	expect(tree(A).dialog).toBeUndefined();
	expect(termItems().map((i: any) => [i.title, i.subtitle, i.actions.map((a: any) => a.id)])).toEqual([["Rent", "$2,000.00 monthly", ["edit-term", "change-term", "delete-term"]]]);
	expect(termTexts()).toEqual(["Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027"]);
	// With its rent in, the person's Add term starts with what a lease usually also has, most telling first: its deposit.
	await event(A, "add-term", { rowId: lease.id });
	expect(tree(A).dialog.facts.termType).toBe("deposit");
	expect(tree(A).dialog.children.filter((n: any) => n.type === "text").map((n: any) => n.text)).toEqual(["A lease usually also says its deposit, its notice period and how it renews."]);
	// An assistant's starts as a commitment schedule, as it always did: it says the Type, and one that leaves it out means that.
	await host!.open(A, AGENT);
	await agentEvent(A, "add-term", { rowId: lease.id });
	expect(tree(A, AGENT).dialog.facts.termType).toBe("commitment-schedule");
	// A variable one hides Amount and shows Estimate.
	await event(A, "field", { form: "term-type", field: "type", value: "commitment-schedule" });
	const amountKind = dialog.children.flatMap((n: any) => (n.type === "form" ? n.fields : [])).find((f: any) => f.id === "variable");
	expect([amountKind.type, amountKind.appearance, amountKind.options.map((o: any) => o.label)]).toEqual(["select", "segmented", ["Fixed", "Variable"]]);
	await event(A, "field", { form: "term-fields", field: "variable", value: "variable" });
	expect(tree(A).dialog.facts.variable).toBe(true);
	expect(Object.keys(dialogFields())).toEqual(["type", "name", "pays", "receives", "variable", "estimate", "recurrence", "due", "autopay", "graceDays", "lateFee", "remind", "notes"]);
	await event(A, "field", { form: "term-fields", field: "recurrence", value: null });
	await event(A, "field", { form: "term-head", field: "name", value: "Repairs" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(termItems().map((i: any) => i.subtitle)).toEqual(["$2,000.00 monthly", "Variable, once"]);
	expect(termTexts()).toEqual(["Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2027", "Repairs: Tenants pay Landlord a variable amount once on Jan 1, 2027"]);
});

test("a term's short choices are segmented controls; a host without them gets dropdowns with the same values", async () => {
	const segmented = (caps: string[]) => async () => {
		await start(leased, { caps });
		await event(A, "add-term", { rowId: row(A, "Oak lease").id });
		await event(A, "field", { form: "term-type", field: "type", value: "loan" });
		const fields = tree(A).dialog.children.flatMap((n: any) => (n.type === "form" ? n.fields : []));
		const out = Object.fromEntries(fields.filter((f: any) => f.type === "select" && !["lender", "borrower"].includes(f.id)).map((f: any) => [f.id, [f.appearance ?? "dropdown", f.value]]));
		host!.close();
		return out;
	};
	expect(await segmented([...CAPS, "ui.segmented-field"])()).toEqual({ type: ["dropdown", "loan"], loanTermBy: ["segmented", "months"], repayment: ["segmented", "amortizing"] });
	expect(await segmented(CAPS)()).toEqual({ type: ["dropdown", "loan"], loanTermBy: ["dropdown", "months"], repayment: ["dropdown", "amortizing"] });
});

test("a term's Edit corrects the period in effect on a day; Change from a date adds one; Delete removes it", async () => {
	await start((w) => {
		leased(w);
		const a = w.arrangements()[0];
		const [landlord, tenant] = w.roles(a);
		const fields = (amount: number) => ({ debtor: tenant.id, creditor: landlord.id, variable: false, amount, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01" });
		const t = w.addTerm({ arrangement: a.id, type: "commitment-schedule", name: "Rent", fields: fields(200_000) });
		w.changeTermFrom(t.id, "2027-03-01", fields(210_000));
	});
	const lease = row(A, "Oak lease");
	const item = termItems()[0];
	// The list says what holds today; the reading below, the whole timeline.
	expect(item.subtitle).toBe("€2,000.00 monthly");
	expect(termTexts()).toEqual(["Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,100.00 from Mar 1, 2027"]);
	// Edit opens on the period in effect today (Dec 19, 2026): the first.
	await event(A, "edit-term", { rowId: lease.id, item: item.id });
	expect(tree(A).dialog).toMatchObject({ id: "term-edit", title: "Edit Rent", facts: { mode: "edit" } });
	expect(dialogFields()).toMatchObject({ name: ["Name", "Rent"], at: ["Period on", ""], from: ["From", ""], amount: ["Amount", { minor: 200_000, currency: "EUR" }] });
	// Edit and Change from a date say the type too: the title names only the term. A host without
	// `ui.card-boxed` isn't told to box it (it draws a dialog's card as a box anyway).
	expect(tree(A).dialog.children[0]).toMatchObject({ type: "card", id: "term-type", tone: "info" });
	expect(tree(A).dialog.children[0].boxed).toBeUndefined();
	expect(typeCard()).toEqual(["Commitment schedule", "Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,100.00 from Mar 1, 2027.", undefined]);
	expect(tree(A).dialog.children[1].text).toContain("Correcting the period from its start until Mar 1, 2027 (1 of 2)");
	// Another day picks the other period.
	await event(A, "field", { form: "term-head", field: "at", value: "2027-06-01" });
	expect(dialogFields()).toMatchObject({ from: ["From", "2027-03-01"], amount: ["Amount", { minor: 210_000, currency: "EUR" }] });
	await event(A, "field", { form: "term-fields", field: "amount", value: { minor: 215_000, currency: "EUR" } });
	expect(typeCard()[1]).toBe("Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,150.00 from Mar 1, 2027.");
	const edited = await event(A, "save-term-edit", { dialog: "term-edit" });
	expect(edited.error).toBeUndefined();
	expect(edited.records).toEqual([{ row: lease.id, field: "Terms", from: "Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,100.00 from Mar 1, 2027", to: "Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,150.00 from Mar 1, 2027" }]);
	// Change from a date: the fields in effect that day, until one is changed.
	await event(A, "change-term", { rowId: lease.id, item: item.id });
	expect(tree(A).dialog).toMatchObject({ id: "term-change", title: "Change Rent from a date", facts: { mode: "change" } });
	expect(Object.keys(dialogFields())).toEqual(["from", "pays", "receives", "variable", "amount", "recurrence", "due", "autopay", "graceDays", "lateFee"]);
	expect((await event(A, "save-term-change", { dialog: "term-change" })).error).toContain("Say from when it changes.");
	await event(A, "field", { form: "term-head", field: "from", value: "2028-03-01" });
	expect(dialogFields().amount).toEqual(["Amount", { minor: 215_000, currency: "EUR" }]);
	await event(A, "field", { form: "term-fields", field: "amount", value: { minor: 220_000, currency: "EUR" } });
	expect(typeCard()).toEqual(["Commitment schedule", "Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,150.00 from Mar 1, 2027; €2,200.00 from Mar 1, 2028.", undefined]);
	expect((await event(A, "save-term-change", { dialog: "term-change" })).error).toBeUndefined();
	expect(termTexts()).toEqual(["Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,150.00 from Mar 1, 2027; €2,200.00 from Mar 1, 2028"]);
	// An agent's dialog is its own.
	await host!.open(A, AGENT);
	await agentEvent(A, "add-term", { rowId: lease.id });
	expect(tree(A, AGENT).dialog.id).toBe("term-new");
	expect(tree(A).dialog).toBeUndefined();
	const deleted = await event(A, "delete-term", { rowId: lease.id, item: item.id });
	expect(deleted.records).toEqual([{ row: lease.id, field: "Terms", from: "Rent: Tenants pay Landlord €2,000.00 monthly from Jan 1, 2026; €2,150.00 from Mar 1, 2027; €2,200.00 from Mar 1, 2028", to: "—" }]);
	expect(nodeIn(row(A, "Oak lease").pane, "card", "Terms").children[0].type).toBe("text");
	expect((await event(A, "edit-term", { rowId: lease.id, item: item.id })).error).toContain("That term is no longer here.");
});

/** A form field in the open dialog, by id. */
const dialogField = (id: string) => tree(A).dialog.children.filter((n: any) => n.type === "form").flatMap((f: any) => f.fields).find((f: any) => f.id === id);
/** Opens Add term on Oak lease with a type, sets these fields and saves; returns Save's answer. */
async function addTerm(type: string, fields: Record<string, unknown>) {
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: type });
	for (const [field, value] of Object.entries(fields)) await event(A, "field", { form: field === "name" ? "term-head" : "term-fields", field, value });
	return event(A, "save-term", { dialog: "term-new" });
}

// A small model told of "Daniel" and later of "Daniel Reyes" added him twice.
test("an assistant adding a thing named like one of its kind is asked once whether it's the same; the person adds what they like", async () => {
	await start(leased);
	const add = async (as: typeof event, name: string, kind: string, notes?: string) => {
		await as(T, "new-thing", {});
		await as(T, "field", { form: "thing-draft", field: "name", value: name });
		await as(T, "field", { form: "thing-draft", field: "kind", value: kind });
		if (notes) await as(T, "field", { form: "thing-draft", field: "notes", value: notes });
		return as(T, "save", { dialog: "thing-new" });
	};
	await host!.open(T, AGENT);
	const refused = await add(agentEvent, "Robin Vale", "Person");
	expect(refused.error).toBe(`World already has "Robin" (Person), so "Robin Vale" wasn't added. If it is the same one, use that row, and set its name if this one is fuller (row "Robin", values {"Name": "Robin Vale"}). If the person's words don't say whether it is the same, ask them. When it is another one, add it with a note of who or what it is (Notes).`);
	expect(withWorld((w) => w.things().filter((t) => t.name.startsWith("Robin")).length)).toBe(1);
	// Another kind, or a name that only shares a word, is no such question.
	await agentEvent(T, "dialog-close", { dialog: "thing-new" });
	expect((await add(agentEvent, "Robin", "Pet")).error).toBeUndefined();
	expect((await add(agentEvent, "Jo Vale's flat", "Home")).error).toBeUndefined();
	// Said to be another one, by a note or by sending it again, it's added.
	expect((await add(agentEvent, "Dr. Jo", "Person", "The dentist")).error).toBeUndefined();
	expect((await add(agentEvent, "Robin Vale", "Person")).error).toBeUndefined();
	// The same name again is asked about too; the person's own screen never is.
	expect((await add(agentEvent, "oak flat", "Home")).error).toContain(`World already has "Oak flat" (Home), so "oak flat" wasn't added. If it is the same one, use that row. If`);
	await agentEvent(T, "dialog-close", { dialog: "thing-new" });
	expect((await add(event, "Oak flat", "Home")).error).toBeUndefined();
	expect([namedAlike("Subaru Outback", "Gray Subaru Outback"), namedAlike("Dr. Amara Singh", "amara singh"), namedAlike("Daniel Reyes", "Theo Reyes"), namedAlike("Lena", "Lena's school")]).toEqual([true, true, false, false]);
});

// A small model told a policy's dates after adding it added the policy again, with the dates.
test("an assistant's second arrangement of a kind, with the same in every role and the same name, is refused; a name of its own adds it", async () => {
	await start(leased);
	await host!.open(A, AGENT);
	await host!.open(T, AGENT);
	const [me, robin, jo, flat] = ["Me", "Robin", "Jo", "Oak flat"].map((t) => row(T, t).id);
	const lease = async (as: typeof event, name: string, tenants: string[], replaces?: string) => {
		await as(A, "new-arrangement", {});
		await as(A, "field", { form: "arrangement-new-kind-draft", field: "kind", value: "Lease" });
		if (name) await as(A, "field", { form: "arrangement-draft", field: "name", value: name });
		if (replaces) await as(A, "field", { form: "arrangement-draft", field: "replaces", value: replaces });
		await as(A, "field", { form: "arrangement-draft", field: "role1", value: [{ key: me }] });
		await as(A, "field", { form: "arrangement-draft", field: "role2", value: tenants.map((key) => ({ key })) });
		await as(A, "field", { form: "arrangement-draft", field: "role3", value: [{ key: flat }] });
		await as(A, "field", { form: "arrangement-draft", field: "starts", value: "2027-02-01" });
		return as(A, "save-arrangement", { dialog: "arrangement-new" });
	};
	const refused = await lease(agentEvent, "Oak lease", [jo, robin]);
	expect(refused.error).toBe(`World already has this lease: "Oak lease", with the same in every role, so nothing was added. To set its dates or correct it, set that row's fields (row "Oak lease", values such as {"Starts": "2026-06-15"}); a number or a payment goes in with Add term on it. If it is a second one between them (another account at the same bank), give it a Name that tells them apart.`);
	await agentEvent(A, "dialog-close", { dialog: "arrangement-new" });
	// Another name, or others in a role, is another arrangement.
	expect((await lease(agentEvent, "Oak sublease", [jo, robin])).error).toBeUndefined();
	// The person's own screen adds a twin.
	expect((await lease(event, "Oak lease", [robin, jo])).error).toBeUndefined();
});

// A small model told "I switched my car insurance to Harbor Mutual" added the new policy under the
// old one's name and left the old one running: the new premium went to the old policy.
test("an assistant's arrangement named like one of its kind, or replacing one that has no end date, is refused with both said at once", async () => {
	await start(leased);
	await host!.open(A, AGENT);
	await host!.open(T, AGENT);
	const [me, jo, flat] = ["Me", "Jo", "Oak flat"].map((t) => row(T, t).id);
	const old = row(A, "Oak lease").id;
	const lease = async (as: typeof event, name: string, replaces?: string) => {
		await as(A, "new-arrangement", {});
		await as(A, "field", { form: "arrangement-new-kind-draft", field: "kind", value: "Lease" });
		await as(A, "field", { form: "arrangement-draft", field: "name", value: name });
		if (replaces) await as(A, "field", { form: "arrangement-draft", field: "replaces", value: replaces });
		await as(A, "field", { form: "arrangement-draft", field: "role1", value: [{ key: me }] });
		await as(A, "field", { form: "arrangement-draft", field: "role2", value: [{ key: jo }] });
		await as(A, "field", { form: "arrangement-draft", field: "role3", value: [{ key: flat }] });
		await as(A, "field", { form: "arrangement-draft", field: "starts", value: "2027-02-01" });
		return as(A, "save-arrangement", { dialog: "arrangement-new" });
	};
	const NAMED = 'World already has a lease named "Oak lease": give this one a Name that tells them apart, such as who it is with';
	const OPEN = '"Oak lease", the one it replaces, has no end date: set it in a step before this one (row "Oak lease", values {"Ends": "2027-01-31"}), the day before this one starts unless the person said another day';
	expect((await lease(agentEvent, "Oak lease")).error).toBe(`Nothing was added. ${NAMED}. Then send this again.`);
	await agentEvent(A, "dialog-close", { dialog: "arrangement-new" });
	expect((await lease(agentEvent, "Oak lease", old)).error).toBe(`Nothing was added. ${NAMED}; and ${OPEN}. Then send this again.`);
	await agentEvent(A, "dialog-close", { dialog: "arrangement-new" });
	expect((await lease(agentEvent, "Jo's lease", old)).error).toBe(`Nothing was added. ${OPEN}. Then send this again.`);
	await agentEvent(A, "dialog-close", { dialog: "arrangement-new" });
	// The old one ended, and a name of its own: it is added, and replaces the old one.
	expect((await agentEvent(A, "field", { form: "arrangement", field: "ends", value: "2027-01-31", rowId: old })).error).toBeUndefined();
	expect((await lease(agentEvent, "Jo's lease", old)).error).toBeUndefined();
	// The person's own screen is never refused.
	expect((await lease(event, "Oak lease", old)).error).toBeUndefined();
});

test("an assistant's second term of the same name is refused, pointing at the first's Edit; the person may name two alike", async () => {
	await start(leased);
	expect((await addTerm("deposit", { depositAmount: { minor: 400_000, currency: "USD" } })).error).toBeUndefined();
	// The person's own screen: a second Deposit is theirs to make.
	expect((await addTerm("deposit", { depositAmount: { minor: 100_000, currency: "USD" } })).error).toBeUndefined();
	// An assistant's copy: the same name again is a detail of the one there.
	await host!.open(A, AGENT);
	await agentEvent(A, "add-term", { rowId: row(A, "Oak lease").id });
	await agentEvent(A, "field", { form: "term-type", field: "type", value: "deposit" });
	await agentEvent(A, "field", { form: "term-fields", field: "depositAmount", value: { minor: 50_000, currency: "USD" } });
	const refused = await agentEvent(A, "save-term", { dialog: "term-new" });
	expect(refused.error).toContain('It already has a term named Deposit. To add a detail to that one or correct it, use its Edit (item "Deposit")');
	// With a name of its own it's added.
	await agentEvent(A, "field", { form: "term-head", field: "name", value: "Pet deposit" });
	expect((await agentEvent(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A renewal (and a credit line) is one term, whatever a second is named: its details are that term's fields.
	const renewal = async (name: string) => {
		await agentEvent(A, "add-term", { rowId: row(A, "Oak lease").id });
		await agentEvent(A, "field", { form: "term-type", field: "type", value: "renewal" });
		await agentEvent(A, "field", { form: "term-head", field: "name", value: name });
		return agentEvent(A, "save-term", { dialog: "term-new" });
	};
	expect((await renewal("Renewal")).error).toBeUndefined();
	expect((await renewal("Notice to cancel")).error).toContain('It already has its renewal, named Renewal: all of a renewal\'s details are fields of that one term. Set this one with its Edit (item "Renewal")');
});

test("Add term offers every type; a choice or a switch shows the fields that depend on it; each reads in words", async () => {
	await start((w) => {
		leased(w);
		w.addMeasurement({ thing: w.things().find((t) => t.name === "Oak flat")!.id, quantity: "Boiler hours", value: 1200, unit: "h" });
	});
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	expect(nodeIn(tree(A).dialog.children, "form").fields.find((f: any) => f.id === "type")).toMatchObject({ type: "select", value: "commitment-schedule" });
	// A deposit: Landlord holds it, Tenants paid it, refundable, due from the lease's start; its amount's placeholder in the currency's way.
	await event(A, "field", { form: "term-type", field: "type", value: "deposit" });
	expect(dialogFields()).toEqual({
		type: ["Type", "deposit"],
		name: ["Name", ""],
		remind: ["Remind me before", null],
		notes: ["Notes", ""],
		depositHeldBy: ["Held by", "1"],
		depositPaidBy: ["Paid by", "2"],
		depositAmount: ["Amount", null],
		refundable: ["Refundable", true],
		depositDue: ["Due", "2027-01-01"],
		depositReturnDays: ["Returned within", null],
	});
	expect(dialogField("depositAmount")).toMatchObject({ type: "money", placeholder: "4,000", currency: "USD" });
	expect(dialogField("depositAmount").currencies.slice(0, 2)).toEqual(["USD", "AED"]);
	await event(A, "field", { form: "term-fields", field: "depositAmount", value: { minor: 400_000, currency: "USD" } });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A notice period: given by either party unless a role is chosen.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "notice-period" });
	expect(typeCard()).toEqual(["Notice period", "How much notice must be given, by whom, for what and how.", "muted"]);
	expect(dialogField("noticeBy")).toMatchObject({ value: "0", options: [{ value: "0", label: "Either party" }, { value: "1", label: "Landlord" }, { value: "2", label: "Tenant" }, { value: "3", label: "Leased" }] });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Give the notice's length");
	await event(A, "field", { form: "term-fields", field: "noticeLength", value: 60 });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A renewal: its notice shows only while it renews automatically.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "renewal" });
	expect(tree(A).dialog.facts).toMatchObject({ termType: "renewal", autoRenews: true });
	expect(Object.keys(dialogFields())).toEqual(["type", "name", "autoRenews", "renewalMonths", "renewalUnit", "cancelNotice", "cancelNoticeUnit", "remind", "notes"]);
	// It renews for a year to start with: a number with months or years beside it.
	expect([dialogField("renewalMonths").value, dialogField("renewalUnit").value, dialogField("renewalUnit").options.map((o: any) => o.label)]).toEqual([1, "years", ["Months", "Years"]]);
	await event(A, "field", { form: "term-fields", field: "autoRenews", value: false });
	expect(tree(A).dialog.facts.autoRenews).toBeUndefined();
	expect(Object.keys(dialogFields())).toEqual(["type", "name", "autoRenews", "renewalMonths", "renewalUnit", "remind", "notes"]);
	await event(A, "field", { form: "term-fields", field: "autoRenews", value: true });
	await event(A, "field", { form: "term-fields", field: "cancelNotice", value: 60 });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// An interest rate: Index and margin shows only while it's variable.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "interest-rate" });
	await event(A, "field", { form: "term-fields", field: "rateOn", value: "borrowing" });
	expect(tree(A).dialog.facts).toMatchObject({ termType: "interest-rate", rateType: "fixed" });
	expect(dialogField("rateIndex")).toBeUndefined();
	await event(A, "field", { form: "term-fields", field: "rateType", value: "variable" });
	expect(tree(A).dialog.facts.rateType).toBe("variable");
	expect(dialogField("rateIndex")).toMatchObject({ label: "Index and margin", placeholder: "12-month SOFR + 2.25%" });
	await event(A, "field", { form: "term-fields", field: "rate", value: 6.25 });
	await event(A, "field", { form: "term-fields", field: "rateIndex", value: "Prime + 1%" });
	expect(typeCard()).toEqual(["Interest rate", "Tenants pay Landlord 6.25% variable APR (Prime + 1%), compounded monthly.", undefined]);
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A loan: its term in months, or until a date.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "loan" });
	expect(tree(A).dialog.facts.loanTermBy).toBe("months");
	expect([dialogField("loanMonths")?.label, dialogField("maturity")]).toEqual(["Months", undefined]);
	await event(A, "field", { form: "term-fields", field: "loanTermBy", value: "maturity" });
	expect([dialogField("loanMonths"), dialogField("maturity")?.label]).toEqual([undefined, "Matures"]);
	await event(A, "field", { form: "term-fields", field: "principal", value: { minor: 25_000_000, currency: "USD" } });
	await event(A, "field", { form: "term-fields", field: "maturity", value: "2037-01-01" });
	await event(A, "field", { form: "term-fields", field: "lender", value: "1" });
	await event(A, "field", { form: "term-fields", field: "borrower", value: "2" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A billing rate: hourly, invoiced monthly, net 30 to start with.
	expect((await addTerm("billing-rate", { billingAmount: { minor: 9_500, currency: "USD" } })).error).toBeUndefined();
	// A service interval: a reading chosen brings its unit.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "service-interval" });
	expect(dialogField("serviceQuantity")).toMatchObject({ type: "combobox", placeholder: "Odometer", freeform: true, options: [{ value: "Boiler hours", label: "Boiler hours" }] });
	await event(A, "field", { form: "term-fields", field: "serviceWhat", value: "Boiler inspection" });
	await event(A, "field", { form: "term-fields", field: "serviceQuantity", value: "Boiler hours" });
	expect(dialogField("serviceUnit").value).toBe("h");
	await event(A, "field", { form: "term-fields", field: "serviceEvery", value: 2000 });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// Pay: a salary a year, gross and paid monthly to start with; its hours take a half.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "pay" });
	expect(typeCard()).toEqual(["Pay", "What a job pays, as the contract says it. The paycheck is a commitment schedule of its own.", "muted"]);
	expect([dialogField("payPaidBy").label, dialogField("payPaidTo").label, dialogField("payPer").value, dialogField("payQuoted").value]).toEqual(["Paid by", "Paid to", "year", "gross"]);
	expect(dialogField("payHours")).toMatchObject({ decimals: 2, unit: "hours", placeholder: "40" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Give the amount it pays.");
	await event(A, "field", { form: "term-fields", field: "payAmount", value: { minor: 9_600_000, currency: "USD" } });
	await event(A, "field", { form: "term-fields", field: "payHours", value: 37.5 });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// A coverage: named by what it covers, with or without a limit and a deductible.
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	await event(A, "field", { form: "term-type", field: "type", value: "coverage" });
	// An empty one already reads: it covers without a limit, said as a sentence.
	expect(typeCard().slice(0, 2)).toEqual(["Coverage", "Covers without a limit."]);
	expect([dialogField("coverageLimit").placeholder, dialogField("coverageLimitPer").value, dialogField("coverageDeductible").placeholder, dialogField("coverageDeductiblePer").value]).toEqual(["No limit", "claim", "None", "claim"]);
	await event(A, "field", { form: "term-head", field: "name", value: "Collision" });
	await event(A, "field", { form: "term-fields", field: "coverageLimit", value: { minor: 5_000_000, currency: "USD" } });
	await event(A, "field", { form: "term-fields", field: "coverageDeductible", value: { minor: 50_000, currency: "USD" } });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect((await addTerm("coverage", { name: "Liability" })).error).toBeUndefined();
	expect(termItems().map((i: any) => `${i.title}: ${i.subtitle}`)).toEqual([
		"Deposit: $4,000.00, refundable",
		"Notice period: 60 days, either party",
		"Renewal: Automatic, 1 year",
		"Interest rate: 6.25% variable APR (Prime + 1%)",
		"Loan: $250,000.00 until Jan 1, 2037, amortizing",
		"Billing rate: $95.00 an hour, net 30",
		"Service interval: Every 12 months or 2,000 h",
		"Pay: $96,000.00 a year gross",
		"Collision: Up to $50,000.00 per claim, $500.00 deductible",
		"Liability: Without a limit",
	]);
	// Each type has its own icon, so a list of terms is told apart at a glance.
	expect(termItems().map((i: any) => i.icon)).toEqual(["lock-keyhole", "hourglass", "refresh-cw", "percent", "hand-coins", "receipt-text", "wrench", "wallet", "shield-check", "shield-check"]);
	expect(new Set(TERM_TYPES.map((t) => t.icon)).size).toBe(TERM_TYPES.length);
	expect(termTexts()).toEqual([
		"Deposit: Landlord holds a refundable $4,000.00 deposit from Tenants, due Jan 1, 2027",
		"Notice period: 60 days, by either party, to end it",
		"Renewal: Renews automatically for 1 year; cancel with 60 days' notice. Its Renews date says when it next renews.",
		"Interest rate: Tenants pay Landlord 6.25% variable APR (Prime + 1%), compounded monthly",
		"Loan: Landlord lends Tenants $250,000.00 on Jan 1, 2027 until Jan 1, 2037, amortizing",
		"Billing rate: Landlord bills Tenants $95.00 an hour, invoiced monthly, net 30",
		"Service interval: Boiler inspection every 12 months or 2,000 h, by Landlord",
		"Pay: Landlord pays Tenants $96,000.00 a year gross, paid monthly, for 37.5 hours a week",
		"Collision: covers up to $50,000.00 per claim, $500.00 deductible",
		"Liability: covers without a limit",
	]);
});

/** Me banks with Fern Bank (a Bank account) and borrowed from it with Sam (a Loan, serviced by Pine Servicing, secured by a house). */
function banked(w: World) {
	const bank = w.addThing({ name: "Fern Bank", kind: kindId(w, "Organization") }).id;
	const servicer = w.addThing({ name: "Pine Servicing", kind: kindId(w, "Organization") }).id;
	const house = w.addThing({ name: "Birch house", kind: kindId(w, "Home") }).id;
	w.addArrangement({ kind: akindId(w, "Bank account"), parties: [[bank], [w.selfId()]], name: "Everyday account", starts: "2024-03-01" });
	w.addArrangement({ kind: akindId(w, "Loan"), parties: [[bank], [w.selfId()], [servicer], [house]], name: "Birch mortgage", starts: "2027-01-01" });
	w.addArrangement({ kind: akindId(w, "Credit card"), parties: [[bank], [w.selfId()]], name: "Fern card", starts: "2025-06-01" });
}
/** Opens Add term on an arrangement with a type. */
async function openTerm(title: string, type: string) {
	await event(A, "add-term", { rowId: row(A, title).id });
	await event(A, "field", { form: "term-type", field: "type", value: type });
}
const setField = (field: string, value: unknown) => event(A, "field", { form: "term-fields", field, value });
const termsOf = (title: string) => nodeIn(row(A, title).pane, "card", "Terms").children[0].items;

test("an interest rate follows what it's on: Savings offers APY and balances, Borrowing APR; switching resets what depends on it in Add term only", async () => {
	await start(
		(w) => {
			banked(w);
			const card = w.arrangements().find((a) => a.name === "Fern card")!;
			w.addTerm({ arrangement: card.id, type: "credit-line", fields: { grantor: 1, holder: 2, limit: 500_000, cashLimit: null, currency: "USD", statementDay: null, dueDay: null, minimum: "" } });
		},
		{ caps: [...CAPS, "ui.segmented-field"] },
	);
	// Beside a credit line (or a loan) a new rate starts on borrowing: the borrower pays, quoted as APR, compounding monthly.
	await openTerm("Fern card", "interest-rate");
	expect(tree(A).dialog.facts).toMatchObject({ termType: "interest-rate", rateOn: "borrowing", rateType: "fixed" });
	expect(dialogField("rateOn")).toMatchObject({ label: "Interest on", type: "select", appearance: "segmented", options: [{ value: "savings", label: "Savings" }, { value: "borrowing", label: "Borrowing" }] });
	expect(dialogField("quoted").options.map((o: any) => o.label)).toEqual(["APR", "Nominal"]);
	expect([dialogField("quotedSavings"), dialogField("rateBalanceFrom"), dialogField("compounding").value]).toEqual([undefined, undefined, "monthly"]);
	expect([dialogField("pays").value, dialogField("pays").description, dialogField("receives").description]).toEqual(["2", "The borrower or cardholder, who is charged it.", "The lender or the card's issuer."]);
	await event(A, "dialog-close", { dialog: "term-new" });
	// Anywhere else (an account) it starts on savings: the bank pays, quoted as APY, compounding daily, on balances it may name.
	await openTerm("Everyday account", "interest-rate");
	expect(tree(A).dialog.facts.rateOn).toBe("savings");
	expect(dialogField("quoted")).toBeUndefined();
	expect([dialogField("quotedSavings").label, dialogField("quotedSavings").value, dialogField("quotedSavings").options.map((o: any) => o.label)]).toEqual(["Quoted as", "apy", ["APY", "Nominal"]]);
	expect([dialogField("pays").value, dialogField("receives").value, dialogField("compounding").value]).toEqual(["1", "2", "daily"]);
	expect([dialogField("pays").description, dialogField("receives").description]).toEqual(["The bank, which pays the interest.", "The account holder, who earns it."]);
	expect(dialogField("compounding").options.map((o: any) => o.label)).toEqual(["Daily", "Monthly", "Quarterly", "Annually", "Simple"]);
	expect([dialogField("rateBalanceFrom").label, dialogField("rateBalanceTo").label, dialogField("rateBalanceFrom").placeholder]).toEqual(["On balances from", "Up to", "Optional"]);
	await setField("rate", 4);
	await setField("rateType", "variable");
	await setField("rateBalanceFrom", { minor: 1_000_000, currency: "USD" });
	expect(typeCard()[1]).toBe("Bank pays Account holder 4% variable APY on balances from $10,000.00, compounded daily.");
	await setField("rateBalanceTo", { minor: 500_000, currency: "USD" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Up to is more than On balances from.");
	await setField("rateBalanceTo", { minor: 5_000_000, currency: "USD" });
	// Switching back and forth starts each kind from its own: nothing of the other's is kept.
	await setField("rateOn", "borrowing");
	expect([dialogField("quoted").value, dialogField("compounding").value, dialogField("pays").value]).toEqual(["apr", "monthly", "2"]);
	await setField("rateOn", "savings");
	expect([dialogField("quotedSavings").value, dialogField("rateBalanceFrom").value, dialogField("rateBalanceTo").value]).toEqual(["apy", null, null]);
	await setField("rateBalanceFrom", { minor: 1_000_000, currency: "USD" });
	await setField("compounding", "none");
	await event(A, "field", { form: "term-head", field: "name", value: "Interest" });
	const saved = await event(A, "save-term", { dialog: "term-new" });
	expect(saved.error).toBeUndefined();
	expect(termTexts("Everyday account")).toEqual(["Interest: Bank pays Account holder 4% variable APY on balances from $10,000.00, simple interest"]);
	expect(withWorld((w) => w.terms().find((t) => t.name === "Interest")!.timeline[0].fields)).toEqual({ debtor: 1, creditor: 2, on: "savings", rate: "4", rateType: "variable", index: "", quoted: "apy", compounding: "none", currency: "USD", balanceFrom: 1_000_000, balanceTo: null });
	// Edit only shows and hides: on borrowing the balances go, Quoted as takes that kind's first, the rest stays.
	await event(A, "edit-term", { rowId: row(A, "Everyday account").id, item: termsOf("Everyday account")[0].id });
	await setField("rateOn", "borrowing");
	expect([dialogField("quoted").value, dialogField("compounding").value, dialogField("pays").value, dialogField("rateBalanceFrom")]).toEqual(["apr", "none", "1", undefined]);
	await setField("rateOn", "savings");
	expect([dialogField("quotedSavings").value, dialogField("rateBalanceFrom").value]).toEqual(["apy", { minor: 1_000_000, currency: "USD" }]);
	await event(A, "dialog-close", { dialog: "term-edit" });
	// A rate kept before Interest on existed is on borrowing.
	withWorld((w) => {
		const card = w.arrangements().find((a) => a.name === "Fern card")!;
		const t = w.addTerm({ arrangement: card.id, type: "interest-rate", name: "Purchases", fields: { debtor: 2, creditor: 1, rate: "21.99", rateType: "fixed", index: "", quoted: "apr", compounding: "daily" } });
		expect(t.timeline[0].fields.on).toBe("borrowing");
	});
});

test("a schedule repays the arrangement's loan: a switch for one, a choice among several; Add term works out the payment and fills Amount", async () => {
	await start((w) => {
		banked(w);
		const a = w.arrangements().find((x) => x.name === "Birch mortgage")!;
		w.addTerm({ arrangement: a.id, type: "loan", name: "Loan", fields: { lender: 1, borrower: 2, principal: 32_000_000, currency: "USD", disbursed: "2027-01-01", termBy: "months", months: 300, maturity: "", repayment: "amortizing", balloon: null } });
	});
	// Without a loan to repay, nothing asks.
	await openTerm("Everyday account", "commitment-schedule");
	expect([tree(A).dialog.facts.loans, dialogField("repaysOne"), dialogField("escrow")]).toEqual(["0", undefined, undefined]);
	await event(A, "dialog-close", { dialog: "term-new" });
	// With one, a switch named after it; escrow shows with it.
	await openTerm("Birch mortgage", "commitment-schedule");
	expect(tree(A).dialog.facts).toMatchObject({ loans: "1" });
	expect(dialogField("repaysOne")).toMatchObject({ type: "switch", label: "Repays Loan", value: false });
	expect(dialogField("escrow")).toBeUndefined();
	expect([dialogField("pays").value, dialogField("receives").value]).toEqual(["2", "1"]);
	await setField("repaysOne", true);
	expect(tree(A).dialog.facts.repays).toBe(true);
	// A loan's payments go to its servicer when the arrangement has one; without Repays, to the lender again.
	expect(dialogField("receives").value).toBe("3");
	await setField("repaysOne", false);
	expect(dialogField("receives").value).toBe("1");
	await setField("repaysOne", true);
	expect(dialogField("escrow")).toMatchObject({ type: "money", label: "Escrow included", placeholder: "Optional", description: "The part of each payment kept for taxes and insurance." });
	// No rate yet: nothing to work out.
	expect([dialogField("amount").value, dialogField("amount").description]).toEqual([null, undefined]);
	await event(A, "dialog-close", { dialog: "term-new" });
	withWorld((w) => {
		const a = w.arrangements().find((x) => x.name === "Birch mortgage")!;
		w.addTerm({ arrangement: a.id, type: "interest-rate", name: "Interest", fields: { debtor: 2, creditor: 1, on: "borrowing", rate: "4.6", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly" } });
	});
	await openTerm("Birch mortgage", "commitment-schedule");
	await setField("repaysOne", true);
	expect(dialogField("receives").value).toBe("3");
	// $320,000 over 25 years at 4.6%: said under Amount, and put in it while it's empty.
	expect([dialogField("amount").value, dialogField("amount").description]).toEqual([{ minor: 179_688, currency: "USD" }, "Principal and interest come to about $1,796.88 a month."]);
	// Escrow goes on top, while the amount is still the one worked out.
	await setField("escrow", { minor: 45_000, currency: "USD" });
	expect(dialogField("amount").value).toEqual({ minor: 224_688, currency: "USD" });
	// One the person typed stays theirs.
	await setField("amount", { minor: 230_000, currency: "USD" });
	await setField("escrow", { minor: 50_000, currency: "USD" });
	expect(dialogField("amount").value).toEqual({ minor: 230_000, currency: "USD" });
	// Only monthly payments are worked out.
	await setField("recurrence", { freq: "weekly", interval: 2 });
	expect(dialogField("amount").description).toBeUndefined();
	await setField("recurrence", { freq: "monthly", interval: 1 });
	await setField("escrow", { minor: 240_000, currency: "USD" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Escrow is part of each payment: less than the amount.");
	await setField("escrow", { minor: 45_000, currency: "USD" });
	await setField("autopay", true);
	await setField("graceDays", 15);
	await setField("lateFee", "5% of the payment");
	await event(A, "field", { form: "term-head", field: "name", value: "Payment" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(termTexts("Birch mortgage")[2]).toBe("Payment: Borrower pays Servicer $2,300.00 monthly from Jan 1, 2027, repaying Loan ($450.00 of it escrow), paid automatically, late after 15 days (late fee: 5% of the payment)");
	const loan = withWorld((w) => w.terms().find((t) => t.name === "Loan")!.id);
	expect(withWorld((w) => w.terms().find((t) => t.name === "Payment")!.timeline[0].fields)).toMatchObject({ repays: loan, escrow: 45_000, autopay: true, graceDays: 15, lateFee: "5% of the payment" });
	// Edit shows it on; it isn't worked out again there.
	const payment = () => termsOf("Birch mortgage").find((i: any) => i.title === "Payment");
	await event(A, "edit-term", { rowId: row(A, "Birch mortgage").id, item: payment().id });
	expect([dialogField("repaysOne").value, dialogField("escrow").value, dialogField("amount").description]).toEqual([true, { minor: 45_000, currency: "USD" }, undefined]);
	await event(A, "dialog-close", { dialog: "term-edit" });
	// A second loan: which one is a choice, by name.
	withWorld((w) => {
		const a = w.arrangements().find((x) => x.name === "Birch mortgage")!;
		w.addTerm({ arrangement: a.id, type: "loan", name: "Top-up", fields: { lender: 1, borrower: 2, principal: 2_000_000, currency: "USD", disbursed: "2028-01-01", termBy: "months", months: 60, maturity: "", repayment: "interest-only", balloon: null } });
	});
	await event(A, "edit-term", { rowId: row(A, "Birch mortgage").id, item: payment().id });
	expect(tree(A).dialog.facts).toMatchObject({ loans: "2", repays: true });
	expect(dialogField("repaysOne")).toBeUndefined();
	expect(dialogField("repays2")).toMatchObject({ type: "select", label: "Repays", value: "1", options: [{ value: "0", label: "No loan" }, { value: "1", label: "Loan" }, { value: "2", label: "Top-up" }] });
	await event(A, "dialog-close", { dialog: "term-edit" });
	// Interest only: the principal times the monthly rate.
	await openTerm("Birch mortgage", "commitment-schedule");
	await setField("repays2", "2");
	expect(dialogField("amount")).toMatchObject({ value: { minor: 7_667, currency: "USD" }, description: "Principal and interest come to about $76.67 a month." });
	await event(A, "dialog-close", { dialog: "term-new" });
	// Loans that share a name are told apart by what they hold.
	withWorld((w) => {
		const a = w.arrangements().find((x) => x.name === "Birch mortgage")!;
		w.addTerm({ arrangement: a.id, type: "loan", name: "loan", fields: { lender: 1, borrower: 2, principal: 6_000_000, currency: "USD", disbursed: "2028-01-01", termBy: "months", months: 84, maturity: "", repayment: "balloon", balloon: 2_500_000 } });
	});
	await openTerm("Birch mortgage", "commitment-schedule");
	expect(dialogField("repays3").options.map((o: any) => o.label)).toEqual(["No loan", "Loan ($320,000.00 over 25 years, amortizing)", "Top-up", "loan ($60,000.00 over 7 years, with a balloon payment of $25,000.00)"]);
	await event(A, "dialog-close", { dialog: "term-new" });
	// Deleting the loan clears it from the schedule that repaid it, with its escrow, as a change of its own in History.
	const deleted = await event(A, "delete-term", { rowId: row(A, "Birch mortgage").id, item: termsOf("Birch mortgage").find((i: any) => i.title === "Loan").id });
	expect(deleted.records.map((r: any) => [r.field, r.to])).toEqual([
		["Terms", "—"],
		["Terms", "Payment: Borrower pays Servicer $2,300.00 monthly from Jan 1, 2027, paid automatically, late after 15 days (late fee: 5% of the payment)"],
	]);
	expect(withWorld((w) => w.terms().find((t) => t.name === "Payment")!.timeline[0].fields)).toMatchObject({ repays: null, escrow: null, amount: 230_000 });
});

test("a loan with a balloon says how much; a credit line reads with its days and makes no payments of its own", async () => {
	await start(banked);
	await openTerm("Birch mortgage", "loan");
	expect(dialogField("loanBalloon")).toBeUndefined();
	await setField("repayment", "balloon");
	expect(tree(A).dialog.facts.repayment).toBe("balloon");
	expect(dialogField("loanBalloon")).toMatchObject({ type: "money", label: "Balloon amount" });
	await setField("principal", { minor: 10_000_000, currency: "USD" });
	await setField("loanMonths", 84);
	await setField("loanBalloon", { minor: 6_000_000, currency: "USD" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(termTexts("Birch mortgage")).toEqual(["Loan: Lender lends Borrower $100,000.00 on Jan 1, 2027 over 7 years (until Jan 1, 2034), with a balloon payment of $60,000.00"]);
	// A credit line: the issuer grants it to the cardholder.
	await openTerm("Fern card", "credit-line");
	expect(typeCard()).toEqual(["Credit line", "A limit to borrow up to. Its payments are a variable commitment schedule of their own.", "muted"]);
	expect(dialogFields()).toEqual({
		type: ["Type", "credit-line"],
		name: ["Name", ""],
		notes: ["Notes", ""],
		grantedBy: ["Granted by", "1"],
		creditHeldBy: ["Held by", "2"],
		creditLimit: ["Limit", null],
		cashLimit: ["Cash advance limit", null],
		statementDay: ["Statement closes on day", null],
		creditDueDay: ["Payment due on day", null],
		minimumPayment: ["Minimum payment", ""],
	});
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Give the limit");
	await setField("creditLimit", { minor: 1_000_000, currency: "USD" });
	await setField("cashLimit", { minor: 2_000_000, currency: "USD" });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("cash advance limit");
	await setField("cashLimit", null);
	await setField("statementDay", 25);
	await setField("creditDueDay", 31);
	expect(typeCard()[1]).toBe("Issuer grants Cardholder a $10,000.00 credit line; statement closes on the 25th, payment due on the 31st.");
	await setField("creditDueDay", 20);
	await setField("minimumPayment", "1% of the balance plus interest, at least $40");
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(termsOf("Fern card").map((i: any) => [i.title, i.subtitle, i.icon])).toEqual([["Credit line", "$10,000.00 limit", "credit-card"]]);
	expect(termTexts("Fern card")).toEqual(["Credit line: Issuer grants Cardholder a $10,000.00 credit line; statement closes on the 25th, payment due on the 20th, minimum payment: 1% of the balance plus interest, at least $40"]);
	// Nothing is due from it: no Payments, no reminder.
	expect(nodeIn(row(A, "Fern card").pane, "card", "Payments")).toBeUndefined();
	expect(nodeIn(row(A, "Fern card").pane, "card", "Reminders")).toBeUndefined();
});

test("a number or ID: common names one step away; a hidden one reads by its last four; Show, Hide and Copy are the person's", async () => {
	await start(banked);
	await openTerm("Everyday account", "identifier");
	// Its name is picked from the common ones, or typed.
	expect(dialogField("name")).toBeUndefined();
	expect(dialogField("idName")).toMatchObject({ type: "combobox", label: "Name", freeform: true, placeholder: "Account number", autofocus: true });
	expect(dialogField("idName").options.map((o: any) => o.label)).toEqual(["Account number", "Routing number", "Policy number", "Loan number", "Member ID", "Customer number", "Contract number"]);
	expect(dialogFields()).toMatchObject({ idValue: ["Number or ID", ""], idHidden: ["Hide on screen", true] });
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toContain("Give the number or ID.");
	await event(A, "field", { form: "term-head", field: "idName", value: "Account number" });
	await setField("idValue", "  4417 2290 6031 ");
	// The dialog's own reading never shows a hidden one in full.
	expect(typeCard()[1]).toBe("··6031.");
	const saved = await event(A, "save-term", { dialog: "term-new" });
	expect(saved.error).toBeUndefined();
	expect(saved.records).toEqual([{ row: row(A, "Everyday account").id, field: "Terms", to: "Account number: ··6031", sensitive: true }]);
	expect(withWorld((w) => w.terms()[0].timeline[0].fields)).toEqual({ value: "4417 2290 6031", hidden: true });
	const item = () => termsOf("Everyday account")[0];
	expect([item().title, item().subtitle, item().icon, item().actions.map((a: any) => a.id)]).toEqual(["Account number", "··6031", "hash", ["show-term", "copy-term", "edit-term", "change-term", "delete-term"]]);
	expect(termTexts("Everyday account")).toEqual(["Account number: ··6031"]);
	const account = row(A, "Everyday account").id;
	// Copy puts the whole number on the clipboard, without showing it.
	const copied = await event(A, "copy-term", { rowId: account, item: item().id });
	expect([copied.clipboard, copied.toasts.map((t: any) => t.message ?? t.text)]).toEqual([["4417 2290 6031"], ["Copied Account number"]]);
	// Show reveals it on this screen until Hide (or the screen closes); nothing is stored.
	await event(A, "show-term", { rowId: account, item: item().id });
	expect([item().subtitle, item().actions.map((a: any) => a.id).slice(0, 2), termTexts("Everyday account")]).toEqual(["4417 2290 6031", ["hide-term", "copy-term"], ["Account number: 4417 2290 6031"]]);
	// An agent's screen keeps the mask, and can neither show nor copy it.
	await host!.open(A, AGENT);
	const agentItem = nodeIn(table(A, AGENT).rows.find((r: any) => r.cells.title.text === "Everyday account").pane, "card", "Terms").children[0].items[0];
	expect([agentItem.subtitle, agentItem.actions.map((a: any) => a.id)]).toEqual(["··6031", ["edit-term", "change-term", "delete-term"]]);
	expect((await agentEvent(A, "show-term", { rowId: account, item: item().id })).error).toContain("Only the person can show a number they hide");
	const refused = await agentEvent(A, "copy-term", { rowId: account, item: item().id });
	expect([refused.error, refused.clipboard]).toEqual([expect.stringContaining("Only the person can copy"), []]);
	// An agent's Edit starts from the mask; leaving it keeps the number, a new one replaces it.
	await agentEvent(A, "edit-term", { rowId: account, item: item().id });
	const agentField = (id: string) => tree(A, AGENT).dialog.children.filter((n: any) => n.type === "form").flatMap((f: any) => f.fields).find((f: any) => f.id === id);
	expect(agentField("idValue").value).toBe("··6031");
	await agentEvent(A, "field", { form: "term-notes", field: "notes", value: "Joint account" });
	expect((await agentEvent(A, "save-term-edit", { dialog: "term-edit" })).error).toBeUndefined();
	expect(withWorld((w) => w.terms()[0].timeline[0].fields.value)).toBe("4417 2290 6031");
	// The person's Edit, while shown, has the number itself.
	await event(A, "edit-term", { rowId: account, item: item().id });
	expect(dialogField("idValue").value).toBe("4417 2290 6031");
	await event(A, "dialog-close", { dialog: "term-edit" });
	await event(A, "hide-term", { rowId: account, item: item().id });
	expect([item().subtitle, item().actions[0].id]).toEqual(["··6031", "show-term"]);
	await event(A, "edit-term", { rowId: account, item: item().id });
	expect(dialogField("idValue").value).toBe("··6031");
	await event(A, "dialog-close", { dialog: "term-edit" });
	// A reissued number is Change from a date: its record is sensitive, before and after by their last four.
	await event(A, "change-term", { rowId: account, item: item().id });
	await event(A, "field", { form: "term-head", field: "from", value: "2027-02-01" });
	await setField("idValue", "5520 1188 7342");
	const changed = await event(A, "save-term-change", { dialog: "term-change" });
	expect(changed.records).toEqual([{ row: account, field: "Terms", from: "Account number: ··6031", to: "Account number: ··6031; ··7342 from Feb 1, 2027", sensitive: true }]);
	// One that isn't hidden reads in full, with Copy and nothing to show; four characters or fewer hide whole.
	await openTerm("Everyday account", "identifier");
	await event(A, "field", { form: "term-head", field: "idName", value: "Branch code" });
	await setField("idValue", "0042");
	expect(typeCard()[1]).toBe("····.");
	await setField("idHidden", false);
	const open = await event(A, "save-term", { dialog: "term-new" });
	expect(open.records).toEqual([{ row: account, field: "Terms", to: "Branch code: 0042" }]);
	expect(termsOf("Everyday account").map((i: any) => [i.title, i.subtitle, i.actions[0].id])).toEqual([
		["Account number", "··6031", "show-term"],
		["Branch code", "0042", "copy-term"],
	]);
	// Left unnamed, it's an account number, as the field's placeholder says.
	await openTerm("Everyday account", "identifier");
	await setField("idValue", "7780 1142");
	await event(A, "save-term", { dialog: "term-new" });
	expect(termsOf("Everyday account").map((i: any) => [i.title, i.subtitle])[2]).toEqual(["Account number", "··1142"]);
});

test("a deposit's return, how notice is given and by when, a renewal in years, a yearly rate and a service counted from a day", async () => {
	await start((w) => {
		leased(w);
		w.changeArrangement(w.arrangements()[0].id, { ends: "2028-12-31", renews: "2027-12-31" });
	});
	// A refundable deposit says how long after the end it comes back.
	await openTerm("Oak lease", "deposit");
	expect(dialogField("depositReturnDays")).toMatchObject({ type: "number", label: "Returned within", unit: "days", placeholder: "Optional", indent: true, description: "Counted from the day the arrangement ends." });
	await setField("refundable", false);
	expect(dialogField("depositReturnDays")).toBeUndefined();
	await setField("refundable", true);
	await setField("depositAmount", { minor: 400_000, currency: "USD" });
	await setField("depositReturnDays", 30);
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// Notice to end it: how it's given, and the last day to give it, from the lease's end.
	await openTerm("Oak lease", "notice-period");
	await setField("noticeLength", 2);
	await setField("noticeUnit", "months");
	expect(dialogField("noticeHow")).toMatchObject({ label: "How", placeholder: "in writing, by certified mail" });
	await setField("noticeHow", "in writing, by certified mail");
	expect(dialogField("noticePurpose").options.map((o: any) => o.label)).toEqual(["Ending it", "Not renewing it", "A price change"]);
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// Notice of a price change has no day World can work out.
	expect((await addTerm("notice-period", { name: "Price change", noticeLength: 30, noticeBy: "1", noticePurpose: "rent-change" })).error).toBeUndefined();
	// A renewal counts in years or months; months are what's kept.
	await openTerm("Oak lease", "renewal");
	await setField("renewalMonths", 2);
	expect(typeCard()[1]).toBe("Renews automatically for 2 years.");
	await setField("renewalUnit", "months");
	await setField("renewalMonths", 18);
	await setField("cancelNotice", 60);
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(withWorld((w) => w.terms().find((t) => t.type === "renewal")!.timeline[0].fields)).toEqual({ auto: true, months: 18, notice: 60, noticeUnit: "days" });
	// Edit opens it in the unit it reads in: 18 months, and 24 as 2 years.
	const renewal = () => termItems().find((i: any) => i.title === "Renewal");
	await event(A, "edit-term", { rowId: row(A, "Oak lease").id, item: renewal().id });
	expect([dialogField("renewalMonths").value, dialogField("renewalUnit").value]).toEqual([18, "months"]);
	await setField("renewalMonths", 24);
	expect((await event(A, "save-term-edit", { dialog: "term-edit" })).error).toBeUndefined();
	await event(A, "edit-term", { rowId: row(A, "Oak lease").id, item: renewal().id });
	expect([dialogField("renewalMonths").value, dialogField("renewalUnit").value]).toEqual([2, "years"]);
	await event(A, "dialog-close", { dialog: "term-edit" });
	expect(withWorld((w) => w.terms().find((t) => t.type === "renewal")!.timeline[0].fields.months)).toBe(24);
	// A rate by the year.
	expect((await addTerm("billing-rate", { name: "Retainer", billingAmount: { minor: 12_000_000, currency: "USD" }, per: "year" })).error).toBeUndefined();
	// A service never done yet counts from a day: its first is due a period later.
	await openTerm("Oak lease", "service-interval");
	expect(dialogField("serviceFrom")).toMatchObject({ type: "datetime", time: false, label: "Count from", description: "Until one is logged: the purchase, or the last time it was done." });
	await setField("serviceWhat", "Chimney sweep");
	await setField("serviceFrom", "2026-03-01");
	expect((await event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(termItems().map((i: any) => `${i.title}: ${i.subtitle}`)).toEqual([
		"Deposit: $4,000.00, refundable",
		"Notice period: 2 months, either party",
		"Price change: 30 days, one party",
		"Renewal: Automatic, 2 years",
		"Retainer: $120,000.00 a year, net 30",
		"Service interval: Every 12 months",
	]);
	expect(termTexts()).toEqual([
		"Deposit: Landlord holds a refundable $4,000.00 deposit from Tenants, due Jan 1, 2027, returned within 30 days of its end",
		"Notice period: 2 months, by either party, to end it (in writing, by certified mail). Give notice by Oct 31, 2028.",
		"Price change: 30 days, by Landlord, before the price changes",
		"Renewal: Renews automatically for 2 years; cancel with 60 days' notice. Next renewal Dec 31, 2027; last day to cancel Nov 1, 2027.",
		"Retainer: Landlord bills Tenants $120,000.00 a year, invoiced monthly, net 30",
		"Service interval: Chimney sweep every 12 months, by Landlord. Next due: Mar 1, 2027 (counted from Mar 1, 2026).",
	]);
	// Notice not to renew: the renewal's own last day to cancel stands, and nothing is said twice.
	expect((await addTerm("notice-period", { name: "Not renewing", noticeLength: 90, noticePurpose: "non-renewal" })).error).toBeUndefined();
	expect(termTexts().at(-1)).toBe("Not renewing: 90 days, by either party, not to renew");
});

test("a new type's Edit and Change from a date work as a schedule's: by its own form fields", async () => {
	await start((w) => {
		leased(w);
		const a = w.arrangements()[0];
		const [landlord, tenant] = w.roles(a);
		w.addTerm({ arrangement: a.id, type: "deposit", name: "Deposit", fields: { holder: landlord.id, payer: tenant.id, amount: 400_000, currency: "EUR", refundable: true, due: "2027-01-01" } });
	});
	const item = termItems()[0];
	await event(A, "edit-term", { rowId: row(A, "Oak lease").id, item: item.id });
	expect(dialogFields()).toMatchObject({ depositHeldBy: ["Held by", "1"], depositPaidBy: ["Paid by", "2"], depositAmount: ["Amount", { minor: 400_000, currency: "EUR" }] });
	// The amount's field carries its currency: the term's, offered first.
	expect(dialogField("depositAmount")).toMatchObject({ type: "money", currency: "EUR", placeholder: "4,000" });
	expect(dialogField("depositAmount").currencies[0]).toBe("EUR");
	expect(dialogFields().depositCurrency).toBeUndefined();
	// Text (an agent's) names its currency, or keeps the term's; one World doesn't know is refused.
	await event(A, "field", { form: "term-fields", field: "depositAmount", value: "4100.50 XYZ" });
	expect((await event(A, "save-term-edit", { dialog: "term-edit" })).error).toContain("isn't a currency World knows");
	await event(A, "field", { form: "term-fields", field: "depositAmount", value: "4100.50" });
	expect((await event(A, "save-term-edit", { dialog: "term-edit" })).error).toBeUndefined();
	expect(termTexts()).toEqual(["Deposit: Landlord holds a refundable €4,100.50 deposit from Tenants, due Jan 1, 2027"]);
	await event(A, "change-term", { rowId: row(A, "Oak lease").id, item: item.id });
	await event(A, "field", { form: "term-head", field: "from", value: "2028-01-01" });
	expect(dialogFields().depositAmount).toEqual(["Amount", { minor: 410_050, currency: "EUR" }]);
	// Picking another currency in the field changes the term's.
	await event(A, "field", { form: "term-fields", field: "depositAmount", value: { minor: 350_000, currency: "GBP" } });
	await event(A, "field", { form: "term-fields", field: "refundable", value: false });
	expect((await event(A, "save-term-change", { dialog: "term-change" })).error).toBeUndefined();
	expect(termTexts()).toEqual(["Deposit: Landlord holds a refundable €4,100.50 deposit from Tenants, due Jan 1, 2027; a non-refundable £3,500.00 deposit, due Jan 1, 2027 from Jan 1, 2028"]);
});

test("a new term's currency: the newest term's, else the person's preferred one; the amount's placeholder in their region's way", async () => {
	for (const [region, currency, placeholder] of [["GB", "GBP", "2,000"], ["DE", "EUR", "2.000"], ["CH", "CHF", "2’000"], ["US", "JPY", "2,000"]]) {
		await start(leased, { preferences: { region, currency } });
		await event(A, "add-term", { rowId: row(A, "Oak lease").id });
		expect([region, dialogField("amount").currency, dialogField("amount").placeholder]).toEqual([region, currency, placeholder]);
		host!.close();
		host = undefined;
		for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
	}
	// Once a term counts in a currency, the next starts with it, whatever the preference.
	await start((w) => {
		leased(w);
		const a = w.arrangements()[0];
		const [landlord, tenant] = w.roles(a);
		w.addTerm({ arrangement: a.id, type: "deposit", fields: { holder: landlord.id, payer: tenant.id, amount: 100_000, currency: "JPY", refundable: true, due: "" } });
		w.addTerm({ arrangement: a.id, type: "notice-period", fields: { length: 30, unit: "days", by: null, purpose: "termination" } });
	}, { preferences: { region: "GB", currency: "GBP" } });
	await event(A, "add-term", { rowId: row(A, "Oak lease").id });
	expect(dialogField("amount").currency).toBe("JPY");
});

test("a role that carries shares shows each one's share on its pills; changing one keeps the old share in Dates & history", async () => {
	await start((w) => {
		const sam = w.addThing({ name: "Sam", kind: kindId(w, "Person") }).id;
		const house = w.addThing({ name: "Oak house", kind: kindId(w, "Home") }).id;
		w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[{ thing: w.selfId(), share: 5000 }, sam], [house]] });
	});
	const own = () => row(A, "Sam and I own Oak house");
	expect(own().facts).toMatchObject({ role1: true, role2: true, shares1: true });
	const form = () => nodeIn(own().pane, "form");
	const me = String(withWorld((w) => w.selfId()));
	const sam = String(withWorld((w) => w.things().find((t) => t.name === "Sam")!.id));
	expect(form().fields.filter((f: any) => /^(role|share)\d$/.test(f.id)).map((f: any) => [f.id, f.label, f.value])).toEqual([
		["share1", "Owner", [{ key: me, value: "50%" }, { key: sam }]],
		["role2", "Owned", [{ key: String(withWorld((w) => w.things().find((t) => t.name === "Oak house")!.id)) }]],
	]);
	expect(form().fields.find((f: any) => f.id === "share1").keys[0]).toMatchObject({ freeform: true });
	// Too much is refused.
	expect((await event(A, "field", { form: "arrangement", field: "share1", value: [{ key: me, value: "60%" }, { key: sam, value: "50" }], rowId: own().id })).error).toContain("add up to 110%");
	expect((await event(A, "field", { form: "arrangement", field: "share1", value: [{ key: me, value: "lots" }], rowId: own().id })).error).toContain("A share is a percentage");
	// The arrangement is new today: a change is a correction, made in place.
	clock += 3 * 86_400_000;
	expect((await event(A, "field", { form: "arrangement", field: "share1", value: [{ key: me, value: "60%" }, { key: sam, value: "40" }], rowId: own().id })).error).toBeUndefined();
	const dates = nodeIn(own().pane, "card", "Dates & history").children[0].items;
	expect(dates.map((i: any) => [i.title, said(i), i.meta ?? ""])).toEqual([
		["Sam", "Owner · 40%", ""],
		["Me", "Owner · 60%", "Since Dec 22"],
		["Oak house", "Owned", ""],
		["Me", "Owner · 50%", "Until Dec 21"],
	]);
	// Edit dates and share corrects one.
	const samItem = dates.find((i: any) => i.title === "Sam");
	await event(A, "edit-assignment", { rowId: own().id, item: samItem.id });
	expect(tree(A).dialog).toMatchObject({ id: "assignment-edit", title: "Edit dates and share", facts: { shares: true } });
	expect(dialogFields()).toEqual({ from: ["From", ""], to: ["Until", ""], share: ["Share", 40] });
	expect(dialogField("share")).toMatchObject({ type: "number", unit: "%", decimals: 2, max: 100 });
	await event(A, "field", { form: "assignment-draft", field: "share", value: 35 });
	const saved = await event(A, "save-assignment", { dialog: "assignment-edit" });
	expect(saved.records).toEqual([{ row: own().id, field: "Sam", to: "start – still, 35%" }]);
	// A thing's drawer says its share too.
	expect(said(nodeIn(row(T, "Sam").pane, "card", "Arrangements").children[0].items[0])).toBe("Owner 35%");
	// A role without shares has no share field in Edit dates.
	const house = dates.find((i: any) => i.title === "Oak house");
	await event(A, "edit-assignment", { rowId: own().id, item: house.id });
	expect(tree(A).dialog).toMatchObject({ title: "Edit dates", facts: {} });
	expect(Object.keys(dialogFields())).toEqual(["from", "to"]);
});

test("Settings: a role holds shares and owns the subject, each a switch of its own", async () => {
	await start((w) => {
		w.addArrangement({ kind: akindId(w, "Lease"), parties: [[w.selfId()], [w.addThing({ name: "Robin", kind: kindId(w, "Person") }).id]] });
		plain(w, "Lease");
	});
	await host!.open(S);
	const lease = row(AK, "Lease");
	expect(lease.cells.roles.tags.map((t: any) => t.tooltip)).toEqual(["Party · takes any kind", "Party · takes any kind", "Subject, what it's about · takes any kind"]);
	expect(row(AK, "Ownership").cells.roles.tags[0].tooltip).toBe("The owner · Party · takes any kind · holds shares, owning the subject");
	await event(AK, "edit-arrangement-kind", { rowId: lease.id });
	const roles = () => tree(S).dialog.children.find((n: any) => n.type === "form" && n.id === "arrangement-kind-roles");
	const ids = () => roles().fields.map((f: any) => f.id);
	expect(ids()).toEqual(["roles", "place1", "takes1", "shares1", "place2", "takes2", "shares2", "place3", "takes3", "shares3"]);
	await event(AK, "field", { form: "arrangement-kind-roles", field: "shares1", value: true });
	expect(tree(S).dialog.facts).toMatchObject({ shares1: true, subject3: true });
	expect(ids()).toContain("owns1");
	await event(AK, "field", { form: "arrangement-kind-roles", field: "owns1", value: true });
	// The subject can hold shares, but can't own itself.
	await event(AK, "field", { form: "arrangement-kind-roles", field: "shares3", value: true });
	expect(ids()).not.toContain("owns3");
	const saved = await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" });
	expect(saved.error).toBeUndefined();
	expect(saved.records).toEqual([{ row: lease.id, field: "Roles", from: "Landlord, Tenant, Leased (subject)", to: "Landlord (shares, owns), Tenant, Leased (subject) (shares)" }]);
	expect(withWorld((w) => w.arrangementKindNamed("Lease")!.roles.map((r) => [r.shares, r.owns]))).toEqual([
		[true, true],
		[false, false],
		[true, false],
	]);
	// Turning shares off turns owning off too.
	await event(AK, "edit-arrangement-kind", { rowId: lease.id });
	await event(AK, "field", { form: "arrangement-kind-roles", field: "shares1", value: false });
	expect((await event(AK, "save-arrangement-kind", { dialog: "arrangement-kind" })).error).toBeUndefined();
	expect(withWorld((w) => w.arrangementKindNamed("Lease")!.roles[0])).toMatchObject({ shares: false, owns: false });
});

test("the sandbox's sample shares and terms", async () => {
	await start(() => {}, { sandbox: true });
	const lease = row(A, "Harbor View lease");
	// A lease: rent and utilities, its deposit, notice and renewal (with the next renewal, from the lease's Renews date).
	expect(nodeIn(lease.pane, "card", "Terms").children[0].items.map((i: any) => `${i.title}: ${i.subtitle}`)).toEqual([
		"Rent: $2,000.00 monthly",
		"Utilities: About $150.00 monthly",
		"Deposit: $4,000.00, refundable",
		"Notice: 2 months, either party",
		"Renewal: Automatic, 1 year",
	]);
	// The deposit comes back 30 days after the lease ends; the notice says its last day, from that end.
	expect(termTexts("Harbor View lease")).toEqual([
		"Rent: Tenants pay Landlord $2,000.00 monthly from Jan 1, 2026; $2,100.00 from Mar 1, 2027",
		"Utilities: Tenants pay Landlord a variable amount (about $150.00) monthly from Jan 15, 2026",
		"Deposit: Landlord holds a refundable $4,000.00 deposit from Tenants, due Jan 1, 2026, returned within 30 days of its end",
		"Notice: 2 months, by either party, to end it (in writing). Give notice by Oct 31, 2028.",
		"Renewal: Renews automatically for 1 year; cancel with 60 days' notice. Next renewal Dec 31, 2027; last day to cancel Nov 1, 2027.",
	]);
	const payments = (title: string) => nodeIn(row(A, title).pane, "card", "Payments").children[0].items.map((i: any) => `${i.title}: ${i.subtitle}, ${i.meta}`);
	expect(payments("Harbor View lease").filter((p: string) => p.startsWith("Deposit"))).toEqual(["Deposit: Due Jan 1, 2026, $4,000.00", "Deposit return: Due Jan 30, 2029, $4,000.00"]);
	expect(termTexts("Car insurance")).toEqual(["Premium: Policyholder pays Insurer $84.00 monthly from Mar 1, 2026"]);
	// A mortgage: the loan, its payments (to the servicer, with escrow, what the loan and today's rate come to) and its rate, which changed in 2023.
	expect(termTexts("Maple Street mortgage")).toEqual([
		"Loan: Lender lends Borrowers $320,000.00 on Sep 1, 2018 over 25 years (until Sep 1, 2043), amortizing",
		"Payment: Borrowers pay Servicer $2,246.88 monthly from Oct 1, 2018, repaying Loan ($450.00 of it escrow), paid automatically, late after 15 days (late fee: 5% of the payment)",
		"Interest: Borrowers pay Lender 3.85% fixed APR, compounded monthly; 4.6% variable APR (12-month Euribor + 1.2%) from Sep 1, 2023",
	]);
	expect(withWorld((w) => w.loanPayment(w.terms().find((t) => t.name === "Loan")!.id))).toEqual({ payment: 179_688, currency: "USD" });
	expect(nodeIn(row(A, "Maple Street mortgage").pane, "card", "Dates & history").children[0].items.map((i: any) => `${i.title}: ${said(i)}`)).toEqual(["Cedar Bank: Lender", "Me: Borrower", "Sam Rivera: Borrower", "Summit Loan Servicing: Servicer", "Maple Street house: Secured by"]);
	// The car's service: next due from the last Car service (130 days ago) and the odometer then, in miles for a US profile.
	// Its timing belt has never been done: it counts from the day the car was bought.
	expect(termTexts("Car servicing")).toEqual([
		"Servicing: Car service every 12 months or 10,000 mi, by Provider. Next due: Aug 11, 2027 or at 59,600 mi, whichever comes first (last Aug 11, 2026; now 52,300 mi).",
		"Timing belt: Timing belt every 96 months or 100,000 mi, by Provider. Next due: May 14, 2029 or at 100,000 mi, whichever comes first (counted from May 14, 2021; now 52,300 mi).",
	]);
	// A checking account, of the built-in kind: what it earns, and its numbers (the hidden one by its last four).
	expect(row(A, "Checking account").cells.kind).toBe("Bank account");
	expect(termTexts("Checking account")).toEqual(["Interest: Bank pays Account holder 1.5% variable APY on balances from $1,000.00, compounded daily", "Account number: ··6031", "Routing number: 000111222"]);
	expect(nodeIn(row(A, "Checking account").pane, "card", "Payments")).toBeUndefined();
	// A credit card: its line, its two rates and what's paid each month.
	expect(row(A, "Harbor Rewards card").cells.kind).toBe("Credit card");
	expect(termTexts("Harbor Rewards card")).toEqual([
		"Credit line: Issuer grants Cardholder a $10,000.00 credit line ($2,000.00 for cash advances); statement closes on the 25th, payment due on the 20th, minimum payment: 2% of the balance",
		"Purchases: Cardholder pays Issuer 21.99% variable APR (Prime + 13.49%), compounded daily",
		"Cash advances: Cardholder pays Issuer 26.99% variable APR (Prime + 18.49%), compounded daily",
		"Payment: Cardholder pays Issuer a variable amount (about $450.00) monthly from Mar 20, 2022",
	]);
	expect(payments("Harbor Rewards card")).toEqual(["Payment: Due Tue, Oct 20, ≈ $450.00", "Payment: Due Fri, Nov 20, ≈ $450.00", "Payment: Due Sun, Dec 20, ≈ $450.00"]);
	const house = row(A, "Sam Rivera and I own Maple Street house");
	expect(nodeIn(house.pane, "form").fields.find((f: any) => f.id === "share1").value.map((t: any) => t.value)).toEqual(["50%", "50%"]);
	expect(nodeIn(house.pane, "card", "Dates & history").children[0].items.map((i: any) => `${i.title} ${said(i)} ${i.meta ?? ""}`.trim())).toEqual([
		"Me Owner · 50% Since Jan 1, 2023",
		"Sam Rivera Owner · 50% Since Jan 1, 2023",
		"Maple Street house Owned",
		"Me Owner · 100% Until Dec 31, 2022",
	]);
});

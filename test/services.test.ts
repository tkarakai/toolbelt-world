// World's services on the SDK's fake host: `subjects` as other plugins call it, and OnTrack's
// `tasks` as World uses it, from a fake provider.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, ServiceCallError, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, HAPPENINGS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { world } from "../src/plugin";
import type { Task } from "../src/services";
import { Store } from "../src/store";

/** A kind's or an arrangement kind's id by its name. */
const kindId = (w: World, name: string) => w.kindNamed(name)!.id;
const akindId = (w: World, name: string) => w.arrangementKindNamed(name)!.id;


const CAPS = ["ui.core", "agent.declared-map", "ui.tag-multiple", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "navigate", "ui.list-open", "ui.cell-suffix", "services"];
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);
const H = surface(HAPPENINGS);

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-services-"));
	file = join(dir, "world.sqlite");
	clock = Date.parse("2026-12-19T12:00:00");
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

/** A car insured by Harbor Mutual, owned by Me, with a policy that expires. */
const ids = { me: 0, car: 0, insurer: 0, pepper: 0, insurance: 0, claim: 0 };
function seed(w: World) {
	ids.me = w.selfId();
	ids.car = w.addThing({ name: "Blue hatchback", kind: kindId(w, "Vehicle"), notes: "Oil every 8,000 km." }).id;
	ids.insurer = w.addThing({ name: "Harbor Mutual", kind: kindId(w, "Organization") }).id;
	ids.pepper = w.addThing({ name: "Pepper", kind: kindId(w, "Pet"), archived: true }).id;
	w.addArrangement({ kind: akindId(w, "Ownership"), parties: [[ids.me], [ids.car]] });
	ids.insurance = w.addArrangement({ kind: akindId(w, "Insurance"), parties: [[ids.insurer], [ids.car]], name: "Car insurance", renews: "2027-03-01" }).id;
	w.addArrangement({ kind: akindId(w, "Lease"), parties: [[ids.insurer], [ids.me]], ends: "2025-01-31" });
	w.addDocument({ thing: ids.car, path: "/tmp/World test/policy.pdf", title: "Policy", expires: "2027-02-01" });
	ids.claim = w.addHappening({ title: "Windshield claim", date: "2026-11-02", involved: [ids.car, ids.insurance] }).id;
}

async function start(services: Record<string, FakeService> = {}, caps = CAPS) {
	const w = new World(new Store(file), () => clock);
	seed(w);
	w.store.close();
	host = fakeHost(world({ file, now: () => ++clock, open: () => {} }), { services });
	await host.hello(caps);
	await host.open(T);
	await host.open(A);
	await host.open(H);
	return host;
}

const tree = (s: string, instance = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === s && m.instance === instance).at(-1) as any)?.tree;
const row = (s: string, title: string) => tree(s).children[0].rows.find((r: any) => (s === T ? r.cells.name.text : r.cells.title.text) === title);
const card = (r: any, title: string) => r.pane.find((n: any) => n.type === "card" && n.title === title);

// ── subjects, as World provides it ──

function withWorldKinds() {
	const w = new World(new Store(file));
	try {
		return Object.fromEntries(["Person", "Organization", "Vehicle", "Pet"].map((n) => [n.toLowerCase(), String(kindId(w, n))]));
	} finally {
		w.store.close();
	}
}

test("subjects.list answers the people and things in the screen's order, searched and limited", async () => {
	await start();
	const all = await host!.call("subjects", "list");
	expect(all.ok).toBe(true);
	const answer = (all as any).data;
	expect(answer.total).toBe(3);
	// A kind is named by its id: the person can rename it.
	const kinds = withWorldKinds();
	expect(answer.subjects).toEqual([
		{ id: String(ids.me), type: "thing", typeLabel: "Person or thing", name: "Me", label: "Me", kind: kinds.person, kindLabel: "Person", icon: "user", archived: false, self: true, screen: "things" },
		{ id: String(ids.insurer), type: "thing", typeLabel: "Person or thing", name: "Harbor Mutual", label: "Harbor Mutual", kind: kinds.organization, kindLabel: "Organization", icon: "building-2", archived: false, self: false, screen: "things" },
		{ id: String(ids.car), type: "thing", typeLabel: "Person or thing", name: "Blue hatchback", label: "Blue hatchback", kind: kinds.vehicle, kindLabel: "Vehicle", icon: "car", archived: false, self: false, screen: "things" },
	]);
	expect(((await host!.call("subjects", "list", { query: "8,000" })) as any).data.subjects.map((s: any) => s.name)).toEqual(["Blue hatchback"]);
	expect(((await host!.call("subjects", "list", { archived: true, limit: 1 })) as any).data).toMatchObject({ total: 4, subjects: [{ name: "Me" }] });
	const refused = await host!.call("subjects", "list", { limit: 0 });
	expect(refused).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "list", "everything")).toMatchObject({ ok: false, error: { code: "invalid" } });
});

test("subjects 1.1 lists arrangements and happenings too, by type, when asked", async () => {
	await start();
	const answer = ((await host!.call("subjects", "list", { types: ["arrangement", "happening"] })) as any).data;
	// Ended ones are left out unless archived is asked for, as archived things are.
	expect(answer.subjects.map((s: any) => [s.type, s.name, s.kindLabel])).toEqual([
		["arrangement", "Me owns Blue hatchback", "Ownership"],
		["arrangement", "Car insurance", "Insurance"],
		["happening", "Windshield claim", "Happening"],
	]);
	expect(answer.subjects[1]).toMatchObject({ id: String(ids.insurance), typeLabel: "Arrangement", label: "Car insurance", archived: false, self: false });
	// 1.2: each says which World screen shows it, where its id selects it.
	expect(answer.subjects.map((s: any) => s.screen)).toEqual(["arrangements", "arrangements", "happenings"]);
	expect(answer.subjects[2]).toMatchObject({ typeLabel: "Happening", kind: "", date: "2026-11-02", label: "Windshield claim, Nov 2, 2026" });
	const all = ((await host!.call("subjects", "list", { types: ["thing", "arrangement"], archived: true, query: "harbor" })) as any).data;
	expect(all.subjects.map((s: any) => s.name)).toEqual(["Harbor Mutual", "Car insurance", "Harbor Mutual rents to Me"]);
	expect(await host!.call("subjects", "list", { types: ["task"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "list", { types: [] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	// get answers any of the three; an arrangement's dates are its own.
	const got = ((await host!.call("subjects", "get", { ids: [String(ids.insurance), String(ids.claim)] })) as any).data.subjects;
	expect(got.map((s: any) => [s.type, s.name, s.dates])).toEqual([
		["arrangement", "Car insurance", [{ what: "Car insurance renews", date: "2027-03-01" }]],
		["happening", "Windshield claim", []],
	]);
});

test("subjects.get answers each id it knows, with what's coming up about it", async () => {
	await start();
	const answer = (await host!.call("subjects", "get", { ids: [String(ids.car), "9999"] })) as any;
	expect(answer.data.subjects).toHaveLength(1);
	expect(answer.data.subjects[0]).toMatchObject({ name: "Blue hatchback" });
	expect(answer.data.subjects[0].dates).toEqual([
		{ what: "Policy expires", date: "2027-02-01" },
		{ what: "Car insurance renews", date: "2027-03-01" },
	]);
	// Past dates aren't coming up: Me's ended lease isn't listed.
	expect(((await host!.call("subjects", "get", { ids: [String(ids.me)] })) as any).data.subjects[0].dates).toEqual([]);
	expect(await host!.call("subjects", "get", { ids: [12] })).toMatchObject({ ok: false, error: { code: "invalid" } });
});

test("subjects.recordHappening records what happened, refusing what World would refuse", async () => {
	await start();
	const made = (await host!.call("subjects", "recordHappening", { title: "Car insurance renewed", date: "2026-12-18", subjects: [String(ids.car), String(ids.insurer)], notes: "From OnTrack #42." })) as any;
	expect(made.ok).toBe(true);
	// 1.1: it can involve arrangements too.
	const claim = (await host!.call("subjects", "recordHappening", { title: "Claim paid", subjects: [String(ids.insurance)] })) as any;
	const w = new World(new Store(file), () => clock);
	expect(w.happening(Number(made.data.id))).toMatchObject({ title: "Car insurance renewed", date: "2026-12-18", involved: [ids.car, ids.insurer] });
	expect(w.happening(Number(claim.data.id))!.involved).toEqual([ids.insurance]);
	w.store.close();
	expect(await host!.call("subjects", "recordHappening", { title: "Twice", subjects: [String(ids.claim)] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "recordHappening", { title: "Later", date: "2027-01-01" })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("can't be after today") } });
	expect(await host!.call("subjects", "recordHappening", { subjects: [] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.forget("subjects")).toEqual({ ok: true });
});

// ── OnTrack's tasks, as World uses them ──

const TASKS: Task[] = [
	{ id: "t42", number: 42, title: "Renew the car insurance", state: "todo", stateLabel: "To do", done: false, due: "2027-02-15", subjects: [] },
	{ id: "t7", number: 7, title: "Book the vet", state: "inbox", stateLabel: "Inbox", done: false, due: "", subjects: [] },
	{ id: "t9", number: 9, title: "Send the repair receipt", state: "todo", stateLabel: "To do", done: false, due: "", subjects: [] },
];
/** OnTrack 1.1: each task says the screen that shows it. */
function shown(service: FakeService): FakeService {
	const about = service.methods!.about as (...a: unknown[]) => { tasks: Task[] };
	return { ...service, methods: { ...service.methods, about: (...a: unknown[]) => ({ tasks: about(...a).tasks.map((t) => ({ ...t, screen: "tasks" })) }) } };
}
function ontrack(made: unknown[] = []): FakeService {
	return {
		methods: {
			about: () => ({ tasks: [{ ...TASKS[0], subjects: [String(ids.car), String(ids.insurance)] }, { ...TASKS[1], subjects: [String(ids.pepper)] }, { ...TASKS[2], subjects: [String(ids.claim)] }] }),
			create: (params: any) => {
				if (!params.title) throw new ServiceCallError("invalid", "A task needs a name.");
				made.push(params);
				return { id: "t43", number: 43 };
			},
		},
	};
}

test("a thing's drawer lists OnTrack's tasks about it, and Make a task makes one there", async () => {
	const made: any[] = [];
	await start({ tasks: ontrack(made) });
	const car = row(T, "Blue hatchback");
	expect(car.facts).toMatchObject({ tasks: true });
	const tasks = card(car, "Tasks");
	expect(tasks.actions.map((a: any) => a.id)).toEqual(["make-task"]);
	expect(tasks.children[0].items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([["#42 Renew the car insurance", "To do", "Due Feb 15, 2027"]]);
	expect(card(row(T, "Me"), "Tasks").children[0].text).toBe("No open tasks about it.");
	expect(host!.serviceCalls.filter((c) => c.method === "about")).toEqual([{ service: "tasks", method: "about", params: { open: true } }]);

	await host!.event(T, "make-task", { rowId: car.id });
	const dialog = tree(T).dialog;
	expect(dialog.id).toBe("task-new");
	const about = dialog.children.at(-1).fields.find((f: any) => f.id === "about");
	expect(about.value).toEqual([{ key: "thing", value: "Blue hatchback" }]);
	expect(about.keys.map((k: any) => k.key)).toEqual(["thing", "arrangement", "happening"]);
	expect((await host!.event(T, "save-task", { dialog: "task-new" })).error).toContain("Say what the task is.");
	await host!.event(T, "field", { form: "task-draft", field: "title", value: "Wash the car" });
	await host!.event(T, "field", { form: "task-draft", field: "due", value: "2026-12-24" });
	const saved = await host!.event(T, "save-task", { dialog: "task-new" });
	expect(saved.error).toBeUndefined();
	expect(made).toEqual([{ title: "Wash the car", subjects: [car.id], due: "2026-12-24" }]);
	expect(JSON.stringify(saved.toasts)).toContain("Made #43 Wash the car in OnTrack");
	expect(tree(T).dialog).toBeUndefined();
	// World keeps no task: nothing is recorded in its history.
	expect(saved.records).toEqual([]);
});

test("a task opens in OnTrack, on the screen its provider says shows it (tasks 1.1)", async () => {
	const service = shown(ontrack());
	await start({ tasks: service }, [...CAPS, "navigate.plugins"]);
	const list = card(row(T, "Blue hatchback"), "Tasks").children[0];
	expect(list.open).toMatchObject({ id: "open-task" });
	const opened = await host!.event(T, "open-task", { rowId: row(T, "Blue hatchback").id, item: "t42" });
	expect(opened.error).toBeUndefined();
	// The provider is whoever serves `tasks` now (the fake host's stands in for OnTrack).
	expect(opened.navigations).toEqual([{ screen: "tasks", select: "t42", plugin: "fake-provider" }]);
});

test("without navigate.plugins, or from a provider that doesn't say where it shows a task, tasks aren't links", async () => {
	await start({ tasks: ontrack() }, [...CAPS, "navigate.plugins"]);
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].open).toBeUndefined();
	expect((await host!.event(T, "open-task", { rowId: row(T, "Blue hatchback").id, item: "t42" })).error).toContain("can't show that task");
	const service = shown(ontrack());
	await start({ tasks: service });
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].open).toBeUndefined();
});

test("an arrangement's tasks are those about it; Make a renewal task is due when it renews and about it", async () => {
	const made: any[] = [];
	await start({ tasks: ontrack(made) });
	const insurance = row(A, "Car insurance");
	expect(insurance.facts).toEqual({ tasks: true, dated: true, role1: true, role2: true, role3: true });
	const tasks = card(insurance, "Tasks");
	expect(tasks.actions.map((a: any) => a.id)).toEqual(["make-task", "make-renewal-task"]);
	expect(tasks.children[0].items[0].title).toBe("#42 Renew the car insurance");
	// Without a date, there's nothing to renew by.
	const owned = row(A, "Me owns Blue hatchback");
	expect(owned.facts).toEqual({ tasks: true, role1: true, role2: true });
	expect(card(owned, "Tasks").actions.map((a: any) => a.id)).toEqual(["make-task"]);

	await host!.event(A, "make-renewal-task", { rowId: insurance.id });
	const values = Object.fromEntries(tree(A).dialog.children.at(-1).fields.map((f: any) => [f.id, f.value]));
	expect(values).toMatchObject({ title: "Renew Car insurance", due: "2027-03-01", about: [{ key: "arrangement", value: "Car insurance" }] });
	await host!.event(A, "save-task", { dialog: "task-new" });
	expect(made[0]).toEqual({ title: "Renew Car insurance", subjects: [String(ids.insurance)], due: "2027-03-01" });
});

test("a happening's drawer lists the tasks about it, with Make a task", async () => {
	const made: any[] = [];
	await start({ tasks: ontrack(made) });
	const claim = row(H, "Windshield claim");
	expect(claim.facts).toEqual({ tasks: true });
	const tasks = card(claim, "Tasks");
	expect(tasks.children[0].items.map((i: any) => i.title)).toEqual(["#9 Send the repair receipt"]);
	await host!.event(H, "make-task", { rowId: claim.id });
	expect(tree(H).dialog.children.at(-1).fields.find((f: any) => f.id === "about").value).toEqual([{ key: "happening", value: "Windshield claim, Nov 2, 2026" }]);
	await host!.event(H, "field", { form: "task-draft", field: "title", value: "Ask about the excess" });
	await host!.event(H, "field", { form: "task-draft", field: "about", value: [{ key: "happening", value: "Windshield claim, Nov 2, 2026" }, { key: "arrangement", value: "Car insurance" }] });
	expect((await host!.event(H, "save-task", { dialog: "task-new" })).error).toBeUndefined();
	expect(made[0].subjects).toEqual([String(ids.claim), String(ids.insurance)]);
});

test("OnTrack's refusal shows in the dialog; a failed list says why in the drawer", async () => {
	await start({
		tasks: {
			methods: {
				about: () => {
					throw new ServiceCallError("failed", "broken");
				},
				create: () => {
					throw new ServiceCallError("invalid", "Due must be a date.");
				},
			},
		},
	});
	const car = row(T, "Blue hatchback");
	expect(card(car, "Tasks").children[0].text).toBe("OnTrack couldn't list its tasks (failed).");
	await host!.event(T, "make-task", { rowId: car.id });
	await host!.event(T, "field", { form: "task-draft", field: "title", value: "Wash it" });
	expect((await host!.event(T, "save-task", { dialog: "task-new" })).error).toBe("Due must be a date.");
	expect(tree(T).dialog.children[0]).toMatchObject({ type: "text", text: "Due must be a date.", tone: "danger" });
});

test("not allowed yet, the drawer says how; without OnTrack, or on older hosts, there's no Tasks card", async () => {
	await start({ tasks: { ...ontrack(), state: { state: "unauthorized", reason: "Allow World to use tasks from OnTrack in Settings → Plugins.", provider: { id: "ontrack", name: "OnTrack", version: "0.43.0", api: "1.0.0" } } } });
	const car = row(T, "Blue hatchback");
	expect(car.facts.tasks).toBeUndefined();
	expect(card(car, "Tasks")).toEqual({ type: "card", title: "Tasks", children: [{ type: "text", text: "Allow World to use tasks from OnTrack in Settings → Plugins.", tone: "muted" }] });
	expect(host!.serviceCalls).toEqual([]);
	// The person allows it: the drawer asks OnTrack and shows its tasks.
	await host!.serviceState("tasks", { state: "available", provider: { id: "ontrack", name: "OnTrack", version: "0.43.0", api: "1.0.0" } });
	await host!.idle();
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].items).toHaveLength(1);
	host!.close();

	host = fakeHost(world({ file, now: () => ++clock }), { services: { tasks: { state: { state: "unavailable", reason: "No installed plugin provides tasks." } } } });
	await host.hello(CAPS);
	await host.open(T);
	expect(card(row(T, "Blue hatchback"), "Tasks")).toBeUndefined();
	host.close();

	host = fakeHost(world({ file, now: () => ++clock }));
	await host.hello(CAPS.filter((c) => c !== "services"));
	await host.open(T);
	expect(card(row(T, "Blue hatchback"), "Tasks")).toBeUndefined();
});

test("a slow OnTrack doesn't hold the screen: it draws without the tasks, then with them", async () => {
	let answer: () => void = () => {};
	const slow: FakeService = {
		methods: {
			about: () =>
				new Promise((resolve) => {
					answer = () => resolve({ tasks: [{ ...TASKS[0], subjects: [String(ids.car)] }] });
				}),
		},
	};
	const w = new World(new Store(file), () => clock);
	seed(w);
	w.store.close();
	host = fakeHost(world({ file, now: () => ++clock }), { services: { tasks: slow } });
	await host.hello(CAPS);
	const opening = host.open(T);
	await Bun.sleep(1700);
	await opening;
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].text).toBe("Asking OnTrack…");
	answer();
	await Bun.sleep(50);
	await host.idle();
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].items[0].title).toBe("#42 Renew the car insurance");
});

test("while a World screen is in view, World asks OnTrack again and draws what changed there", async () => {
	let tasks = [{ ...TASKS[0], subjects: [String(ids.car)] }];
	const w = new World(new Store(file), () => clock);
	seed(w);
	w.store.close();
	host = fakeHost(world({ file, now: () => ++clock, pollMs: 40 }), { services: { tasks: { methods: { about: () => ({ tasks }) } } } });
	await host.hello([...CAPS, "in-view"]);
	await host.open(T);
	const titles = (name: string) => card(row(T, name), "Tasks").children[0].items?.map((i: any) => i.title) ?? [];
	expect(titles("Blue hatchback")).toEqual(["#42 Renew the car insurance"]);

	// The task moved to Harbor Mutual in OnTrack: nothing tells World, but a screen coming into view asks.
	tasks = [{ ...TASKS[0], subjects: [String(ids.insurer)] }];
	await host.inView({ plugin: "world", screen: "things" });
	await Bun.sleep(10);
	await host.idle();
	expect(titles("Blue hatchback")).toEqual([]);
	expect(titles("Harbor Mutual")).toEqual(["#42 Renew the car insurance"]);

	// While it stays in view, World asks every so often, drawing again only when the answer changed.
	const renders = () => host!.messages.filter((m) => m.type === "render" && m.surface === T).length;
	const before = renders();
	await Bun.sleep(100);
	await host.idle();
	expect(renders()).toBe(before);
	tasks = [];
	await Bun.sleep(100);
	await host.idle();
	expect(titles("Harbor Mutual")).toEqual([]);

	// Out of view (another plugin's screen, or none), it stops asking.
	await host.inView({ plugin: "ontrack", screen: "tasks" });
	const asked = host.serviceCalls.length;
	await Bun.sleep(120);
	expect(host.serviceCalls.length).toBe(asked);
});

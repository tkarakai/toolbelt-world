// World's services on the SDK's fake host: `subjects` as other plugins call it, and OnTrack's
// `tasks` as World uses it, from a fake provider.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERSON, ServiceCallError } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, EVENTS, SETTINGS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { world } from "../src/plugin";
import type { Task } from "../src/services";
import { Store } from "../src/store";

/** A kind's or an arrangement kind's id by its name. */
const kindId = (w: World, name: string) => w.kindNamed(name)!.id;
const akindId = (w: World, name: string) => w.arrangementKindNamed(name)!.id;


const CAPS = ["ui.core", "ui.typed-values", "preferences", "agent.declared-map", "ui.tag-multiple", "ui.recurrence-field", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "navigate", "ui.list-open", "ui.cell-suffix", "services"];
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);
const H = surface(EVENTS);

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
	ids.claim = w.addEvent({ title: "Windshield claim", date: "2026-11-02", involved: [ids.car, ids.insurance] }).id;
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
	// As the person reads it: typed values formatted by the preferences (US English).
	host!.shown(s, instance) as any;
const row = (s: string, title: string) => tree(s).children[0].rows.find((r: any) => (s === T ? r.cells.name.text : r.cells.title.text) === title);
const card = (r: any, title: string) => r.pane.find((n: any) => n.type === "card" && n.title === title);

// ── subjects, as World provides it ──

/** Runs `fn` over World's database beside the running plugin. */
function withWorld<T>(fn: (w: World) => T): T {
	const w = new World(new Store(file));
	try {
		return fn(w);
	} finally {
		w.store.close();
	}
}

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
		{ id: String(ids.me), type: "thing", typeLabel: "Person or thing", name: "Me", label: "Me", kind: kinds.person, kindLabel: "Person", icon: "user", archived: false, self: true, screen: "things", facets: { existence: "active" } },
		{ id: String(ids.insurer), type: "thing", typeLabel: "Person or thing", name: "Harbor Mutual", label: "Harbor Mutual", kind: kinds.organization, kindLabel: "Organization", icon: "building-2", archived: false, self: false, screen: "things", facets: { existence: "active" } },
		{ id: String(ids.car), type: "thing", typeLabel: "Person or thing", name: "Blue hatchback", label: "Blue hatchback", kind: kinds.vehicle, kindLabel: "Vehicle", icon: "car", archived: false, self: false, screen: "things", facets: { existence: "active", dates: [{ id: expect.stringMatching(/^doc-\d+-expires$/), label: "Policy expires", date: "2027-02-01", kind: "expires" }] } },
	]);
	expect(((await host!.call("subjects", "list", { query: "8,000" })) as any).data.subjects.map((s: any) => s.name)).toEqual(["Blue hatchback"]);
	expect(((await host!.call("subjects", "list", { archived: true, limit: 1 })) as any).data).toMatchObject({ total: 4, subjects: [{ name: "Me" }] });
	const refused = await host!.call("subjects", "list", { limit: 0 });
	expect(refused).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "list", "everything")).toMatchObject({ ok: false, error: { code: "invalid" } });
});

test("subjects 1.1 lists arrangements and events too, by type, when asked", async () => {
	await start();
	const answer = ((await host!.call("subjects", "list", { types: ["arrangement", "event"] })) as any).data;
	// Ended ones are left out unless archived is asked for, as archived things are.
	expect(answer.subjects.map((s: any) => [s.type, s.name, s.kindLabel])).toEqual([
		["arrangement", "I own Blue hatchback", "Ownership"],
		["arrangement", "Car insurance", "Insurance"],
		["event", "Windshield claim", "Event"],
	]);
	expect(answer.subjects[1]).toMatchObject({ id: String(ids.insurance), typeLabel: "Arrangement", label: "Car insurance", archived: false, self: false });
	// 1.2: each says which World screen shows it, where its id selects it.
	expect(answer.subjects.map((s: any) => s.screen)).toEqual(["arrangements", "arrangements", "events"]);
	expect(answer.subjects[2]).toMatchObject({ typeLabel: "Event", kind: "", date: "2026-11-02", label: "Windshield claim, Nov 2, 2026" });
	const all = ((await host!.call("subjects", "list", { types: ["thing", "arrangement"], archived: true, query: "harbor" })) as any).data;
	expect(all.subjects.map((s: any) => s.name)).toEqual(["Harbor Mutual", "Car insurance", "Harbor Mutual rents to me"]);
	expect(await host!.call("subjects", "list", { types: ["task"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "list", { types: [] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	// get answers any of the three; an arrangement's dates are its own.
	const got = ((await host!.call("subjects", "get", { ids: [String(ids.insurance), String(ids.claim)] })) as any).data.subjects;
	expect(got.map((s: any) => [s.type, s.name, s.dates])).toEqual([
		["arrangement", "Car insurance", [{ what: "Car insurance renews", date: "2027-03-01" }]],
		["event", "Windshield claim", []],
	]);
});

test("callers written before 1.6 still ask for happenings: they get the events, typed event", async () => {
	await start();
	// OnTrack 0.45 and 0.46 ask with the types 1.1–1.5 named.
	const old = ((await host!.call("subjects", "list", { limit: 500, types: ["thing", "arrangement", "happening"] })) as any).data;
	const now = ((await host!.call("subjects", "list", { limit: 500, types: ["thing", "arrangement", "event"] })) as any).data;
	expect(old).toEqual(now);
	expect(old.subjects.filter((s: any) => s.type === "event").map((s: any) => [s.id, s.typeLabel, s.screen])).toEqual([[String(ids.claim), "Event", "events"]]);
	expect(((await host!.call("subjects", "list", { types: ["happening"] })) as any).data.subjects.map((s: any) => s.type)).toEqual(["event"]);
});

test("recordHappening, recordEvent's name before 1.6, still records; events among its subjects are left out", async () => {
	await start();
	// An old OnTrack sees World's events typed `event`, a type it doesn't leave out, so it may send them.
	const made = (await host!.call("subjects", "recordHappening", { title: "Glass replaced", subjects: [String(ids.car), String(ids.claim)], notes: "From OnTrack #7." })) as any;
	expect(made.ok).toBe(true);
	const w = new World(new Store(file), () => clock);
	expect(w.event(Number(made.data.id))).toMatchObject({ title: "Glass replaced", involved: [ids.car], notes: "From OnTrack #7." });
	w.store.close();
	expect(await host!.call("subjects", "recordHappening", { title: "Only an event", subjects: [String(ids.claim)] })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("events only") } });
	expect(await host!.call("subjects", "recordHappening", { title: "Later", date: "2027-01-01" })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("can't be after today") } });
	// recordEvent refuses an event among its subjects, as New event does.
	expect(await host!.call("subjects", "recordEvent", { title: "Glass replaced", subjects: [String(ids.car), String(ids.claim)] })).toMatchObject({ ok: false, error: { code: "invalid" } });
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

test("subjects.recordEvent records what happened, refusing what World would refuse", async () => {
	await start();
	const made = (await host!.call("subjects", "recordEvent", { title: "Car insurance renewed", date: "2026-12-18", subjects: [String(ids.car), String(ids.insurer)], notes: "From OnTrack #42." })) as any;
	expect(made.ok).toBe(true);
	// 1.1: it can involve arrangements too.
	const claim = (await host!.call("subjects", "recordEvent", { title: "Claim paid", subjects: [String(ids.insurance)] })) as any;
	const w = new World(new Store(file), () => clock);
	expect(w.event(Number(made.data.id))).toMatchObject({ title: "Car insurance renewed", date: "2026-12-18", involved: [ids.car, ids.insurer] });
	expect(w.event(Number(claim.data.id))!.involved).toEqual([ids.insurance]);
	w.store.close();
	expect(await host!.call("subjects", "recordEvent", { title: "Twice", subjects: [String(ids.claim)] })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("subjects", "recordEvent", { title: "Later", date: "2027-01-01" })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("can't be after today") } });
	expect(await host!.call("subjects", "recordEvent", { subjects: [] })).toMatchObject({ ok: false, error: { code: "invalid" } });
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
	expect(tasks.children[0].items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([["#42 Renew the car insurance", "To do", "Due Mon, Feb 15"]]);
	expect(card(row(T, "Me"), "Tasks").children[0].text).toBe("No open tasks about it.");
	expect(host!.serviceCalls.filter((c) => c.method === "about")).toEqual([{ service: "tasks", method: "about", params: { open: true } }]);

	await host!.event(T, "make-task", { rowId: car.id });
	const dialog = tree(T).dialog;
	expect(dialog.id).toBe("task-new");
	const about = dialog.children.at(-1).fields.find((f: any) => f.id === "about");
	expect(about.value).toEqual([{ key: "thing", value: "Blue hatchback" }]);
	expect(about.keys.map((k: any) => k.key)).toEqual(["thing", "arrangement", "event"]);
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
	const owned = row(A, "I own Blue hatchback");
	expect(owned.facts).toEqual({ tasks: true, role1: true, role2: true, shares1: true });
	expect(card(owned, "Tasks").actions.map((a: any) => a.id)).toEqual(["make-task"]);

	await host!.event(A, "make-renewal-task", { rowId: insurance.id });
	const values = Object.fromEntries(tree(A).dialog.children.at(-1).fields.map((f: any) => [f.id, f.value]));
	expect(values).toMatchObject({ title: "Renew Car insurance", due: "2027-03-01", about: [{ key: "arrangement", value: "Car insurance" }] });
	await host!.event(A, "save-task", { dialog: "task-new" });
	expect(made[0]).toEqual({ title: "Renew Car insurance", subjects: [String(ids.insurance)], due: "2027-03-01" });
});

test("an event's drawer lists the tasks about it, with Make a task", async () => {
	const made: any[] = [];
	await start({ tasks: ontrack(made) });
	const claim = row(H, "Windshield claim");
	expect(claim.facts).toEqual({ tasks: true });
	const tasks = card(claim, "Tasks");
	expect(tasks.children[0].items.map((i: any) => i.title)).toEqual(["#9 Send the repair receipt"]);
	await host!.event(H, "make-task", { rowId: claim.id });
	expect(tree(H).dialog.children.at(-1).fields.find((f: any) => f.id === "about").value).toEqual([{ key: "event", value: "Windshield claim, Nov 2, 2026" }]);
	await host!.event(H, "field", { form: "task-draft", field: "title", value: "Ask about the excess" });
	await host!.event(H, "field", { form: "task-draft", field: "about", value: [{ key: "event", value: "Windshield claim, Nov 2, 2026" }, { key: "arrangement", value: "Car insurance" }] });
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

// ── Change signals (capability `services.changes`) ──

const SIGNALS = [...CAPS, "in-view", "services.changes"];
const S = surface(SETTINGS);
/** The signals World sent as `subjects`' provider, their ids sorted. */
const notified = () => host!.serviceNotifies.map(({ service, ids, answering }) => ({ service, ...(ids && { ids: [...ids].sort() }), ...(answering && { answering: answering.plugin }) }));
const sorted = (...xs: number[]) => xs.map(String).sort();

test("a change to a thing, an arrangement or an event tells subjects' consumers its id, once it's written", async () => {
	await start({}, SIGNALS);
	expect(notified()).toEqual([]);
	await host!.event(T, "field", { form: "thing", field: "notes", value: "Oil every 10,000 km.", rowId: String(ids.car) });
	expect(notified()).toEqual([{ service: "subjects", ids: [String(ids.car)] }]);
	// Renaming a thing renames the arrangements it's in that have no name of their own, and the
	// words `list` finds the named ones by.
	const owns = withWorld((w) => w.arrangementsOf(ids.car).find((a) => !a.name)!.id);
	await host!.event(T, "field", { form: "thing", field: "name", value: "Blue Civic", rowId: String(ids.car) });
	expect(notified()[1]).toEqual({ service: "subjects", ids: sorted(ids.car, owns, ids.insurance) });
	await host!.event(A, "field", { form: "arrangement", field: "renews", value: "2027-04-01", rowId: String(ids.insurance) });
	// The insurer's and the car's dates are the insurance's renewal too.
	expect(notified()[2]).toEqual({ service: "subjects", ids: sorted(ids.car, ids.insurer, ids.insurance) });
	await host!.event(H, "field", { form: "event", field: "title", value: "Windshield replaced", rowId: String(ids.claim) });
	expect(notified()[3]).toEqual({ service: "subjects", ids: [String(ids.claim)] });
	// An edit that changes nothing writes nothing and says nothing.
	await host!.event(H, "field", { form: "event", field: "title", value: "Windshield replaced", rowId: String(ids.claim) });
	// A measurement isn't in a subject's answer.
	await host!.event(T, "add-measurement", { rowId: String(ids.car) });
	await host!.event(T, "field", { form: "measurement-draft", field: "quantity", value: "Odometer" });
	await host!.event(T, "field", { form: "measurement-draft", field: "value", value: "84,200" });
	expect((await host!.event(T, "save-measurement", { dialog: "measurement-new" })).error).toBeUndefined();
	expect(notified()).toHaveLength(4);
	// Deleting a thing: it, and the arrangements it leaves.
	await host!.event(T, "delete", { rowId: String(ids.car) });
	expect(notified()[4].ids).toEqual(expect.arrayContaining([String(ids.car), String(ids.insurance), String(ids.claim)]));
});

test("a change to a kind says anything may have changed", async () => {
	await start({}, SIGNALS);
	await host!.open(S);
	const kinds = withWorldKinds();
	await host!.event(S, "move-up", { rowId: kinds.vehicle });
	expect(notified()).toEqual([{ service: "subjects" }]);
});

test("an event recorded answering a consumer's call reaches that consumer as its own", async () => {
	await start({}, SIGNALS);
	const answer = await host!.call("subjects", "recordEvent", { title: "Oil change", subjects: [String(ids.car)] }, { caller: { plugin: "ontrack" } });
	expect(answer.ok).toBe(true);
	await host!.idle();
	expect(notified()).toEqual([{ service: "subjects", ids: [(answer as any).data.id], answering: "ontrack" }]);
	// The person's own change isn't anyone's call.
	await host!.event(T, "archive", { rowId: String(ids.insurer) });
	expect(notified()[1]).toEqual({ service: "subjects", ids: [String(ids.insurer)] });
});

test("without services.changes World sends no signals and works as before", async () => {
	await start({}, [...CAPS, "in-view"]);
	await host!.event(T, "field", { form: "thing", field: "name", value: "Blue Civic", rowId: String(ids.car) });
	expect((await host!.call("subjects", "recordEvent", { title: "Oil change" })).ok).toBe(true);
	await host!.idle();
	expect(host!.serviceNotifies).toEqual([]);
	expect(host!.invalid).toEqual([]);
	expect(((await host!.call("subjects", "get", { ids: [String(ids.car)] })) as any).data.subjects[0].name).toBe("Blue Civic");
});

/** OnTrack from `tasks` 1.2, which says when its tasks change. */
const signalling = (service: FakeService): FakeService => ({ ...service, state: { state: "available", provider: { id: "ontrack", name: "OnTrack", version: "0.9.0", api: "1.2.0" } } });

test("OnTrack says its tasks changed: World asks again and draws again only when they differ", async () => {
	let tasks = [{ ...TASKS[0], subjects: [String(ids.car)] }];
	await start({ tasks: signalling({ methods: { about: () => ({ tasks }) } }) }, SIGNALS);
	const titles = (name: string) => card(row(T, name), "Tasks").children[0].items?.map((i: any) => i.title) ?? [];
	expect(titles("Blue hatchback")).toEqual(["#42 Renew the car insurance"]);
	const asked = () => host!.serviceCalls.filter((c) => c.method === "about").length;
	const renders = () => host!.messages.filter((m) => m.type === "render" && m.surface === T).length;

	// The same tasks: asked, not drawn again.
	clock += 10_000;
	let before = { asked: asked(), renders: renders() };
	await host!.serviceChange("tasks", { ids: ["t42"] });
	await host!.idle();
	expect(asked()).toBe(before.asked + 1);
	expect(renders()).toBe(before.renders);

	// The task moved to Harbor Mutual: drawn again.
	tasks = [{ ...TASKS[0], subjects: [String(ids.insurer)] }];
	before = { asked: asked(), renders: renders() };
	await host!.serviceChange("tasks", { all: true });
	await Bun.sleep(10);
	await host!.idle();
	expect(asked()).toBe(before.asked + 1);
	expect(titles("Blue hatchback")).toEqual([]);
	expect(titles("Harbor Mutual")).toEqual(["#42 Renew the car insurance"]);

	// World's own change is checked too: the answer says whether anything differs.
	await host!.serviceChange("tasks", { ids: ["t42"], yours: true });
	await host!.idle();
	expect(asked()).toBe(before.asked + 2);
	// Other services' changes aren't World's concern.
	await host!.serviceChange("people", { all: true });
	expect(asked()).toBe(before.asked + 2);
});

test("a change while an answer is on its way asks once more after it", async () => {
	let answer: (() => void)[] = [];
	let tasks: Task[] = [];
	const slow = signalling({ methods: { about: () => new Promise((resolve) => answer.push(() => resolve({ tasks }))) } });
	const w = new World(new Store(file), () => clock);
	seed(w);
	w.store.close();
	host = fakeHost(world({ file, now: () => ++clock }), { services: { tasks: slow } });
	await host.hello(SIGNALS);
	await host.inView({ plugin: "world", screen: "things" });
	expect(answer).toHaveLength(1);
	// OnTrack changed a task after it was asked: the answer on its way may not have it.
	tasks = [{ ...TASKS[0], subjects: [String(ids.car)] }];
	await host.serviceChange("tasks", { ids: ["t42"] });
	answer.shift()!();
	await Bun.sleep(10);
	expect(answer).toHaveLength(1);
	answer.shift()!();
	await Bun.sleep(10);
	await host.open(T);
	expect(card(row(T, "Blue hatchback"), "Tasks").children[0].items.map((i: any) => i.title)).toEqual(["#42 Renew the car insurance"]);
});

test("with change signals World doesn't ask on a timer; without them, or from an older OnTrack, it does", async () => {
	const about = () => ({ tasks: [] });
	const seeded = () => {
		const w = new World(new Store(file), () => clock);
		seed(w);
		w.store.close();
	};
	const asking = async (service: FakeService, caps: string[]) => {
		host?.close();
		host = fakeHost(world({ file, now: () => ++clock, pollMs: 30 }), { services: { tasks: service } });
		await host.hello(caps);
		await host.inView({ plugin: "world", screen: "things" });
		await Bun.sleep(10);
		const asked = host.serviceCalls.length;
		// A screen in view asks once when it comes into view.
		expect(asked).toBe(1);
		await Bun.sleep(150);
		return host.serviceCalls.length > asked;
	};
	seeded();
	expect(await asking(signalling({ methods: { about } }), SIGNALS)).toBe(false);
	expect(await asking(signalling({ methods: { about } }), [...CAPS, "in-view"])).toBe(true);
	expect(await asking({ methods: { about } }, SIGNALS)).toBe(true);

	// OnTrack stops and starts again as an older version: World asks on a timer again.
	host!.close();
	host = fakeHost(world({ file, now: () => ++clock, pollMs: 30 }), { services: { tasks: signalling({ methods: { about } }) } });
	await host.hello(SIGNALS);
	await host.inView({ plugin: "world", screen: "things" });
	await host.serviceState("tasks", { state: "available", provider: { id: "ontrack", name: "OnTrack", version: "0.8.0", api: "1.1.0" } });
	const asked = host.serviceCalls.length;
	await Bun.sleep(150);
	expect(host.serviceCalls.length).toBeGreaterThan(asked);
});

// ── subjects 1.4: arrangements, their shares and terms ──

const premium = (w: World, amount: number) => {
	const [insurer, insured] = w.roles(w.arrangement(ids.insurance)!);
	return { debtor: insured.id, creditor: insurer.id, variable: false, amount, estimate: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2026-03-01" };
};

test("subjects.arrangements answers roles with their flags and dated shares, and terms with roles resolved", async () => {
	const termId = { premium: 0 };
	await start();
	const sam = withWorld((w) => {
		const sam = w.addThing({ name: "Sam", kind: kindId(w, "Person") }).id;
		const own = w.arrangementsOf(ids.car).find((a) => w.arrangementKindOf(a).name === "Ownership")!;
		w.setRole(own.id, w.roles(own)[0].id, [{ thing: ids.me, share: 6000 }, { thing: sam, share: 4000 }]);
		const t = w.addTerm({ arrangement: ids.insurance, type: "commitment-schedule", name: "Premium", fields: premium(w, 8400) });
		w.changeTermFrom(t.id, "2027-03-01", premium(w, 9000));
		termId.premium = t.id;
		return sam;
	});
	const answer = (await host!.call("subjects", "arrangements", { ids: [String(ids.insurance)] })) as any;
	expect(answer.ok).toBe(true);
	const [insurance] = answer.data.arrangements;
	const [insurer, insured] = withWorld((w) => w.roles(w.arrangement(ids.insurance)!).map((r) => String(r.id)));
	expect(insurance).toMatchObject({ id: String(ids.insurance), name: "Car insurance", label: "Car insurance", kindLabel: "Insurance", renews: "2027-03-01", ended: false, screen: ARRANGEMENTS });
	expect(insurance.roles.map((r: any) => [r.name, r.participation, r.shares, r.owns, r.things])).toEqual([
		["Insurer", "participant", false, false, [String(ids.insurer)]],
		["Insured", "subject", false, false, [String(ids.car)]],
		["Policyholder", "participant", false, false, []],
	]);
	expect(insurance.terms).toEqual([
		{
			id: String(termId.premium),
			type: "commitment-schedule",
			typeLabel: "Commitment schedule",
			name: "Premium",
			notes: "",
			reads: "Insured pays Insurer €84.00 monthly from Mar 1, 2026; €90.00 from Mar 1, 2027",
			timeline: [
				{ from: "", until: "2027-03-01", fields: { debtor: { role: insured, roleLabel: "Insured", things: [String(ids.car)] }, creditor: { role: insurer, roleLabel: "Insurer", things: [String(ids.insurer)] }, repays: null, variable: false, amount: 8400, estimate: null, escrow: null, currency: "EUR", recurrence: { freq: "monthly", interval: 1 }, due: "2026-03-01", autopay: false, graceDays: null, lateFee: "" } },
				{ from: "2027-03-01", until: "", fields: expect.objectContaining({ amount: 9000 }) },
			],
		},
	]);
	// Every arrangement, ended too, in the screen's order of kinds, when no ids are given.
	const all = ((await host!.call("subjects", "arrangements", {})) as any).data.arrangements;
	expect(all.map((a: any) => [a.kindLabel, a.ended])).toEqual([
		["Ownership", false],
		["Insurance", false],
		["Lease", true],
	]);
	const owner = all[0].roles[0];
	expect(owner).toMatchObject({ name: "Owner", shares: true, owns: true, things: [String(ids.me), String(sam)] });
	// 1.9: what each kind is understood as, the day that holds from ("": always) and the part each role plays.
	expect(all.map((a: any) => [a.means, a.meansFrom, a.roles.map((r: any) => r.part)])).toEqual([
		["ownership", "", ["owner", "owned"]],
		["insurance", "", ["insurer", "insured", "policyholder"]],
		["lease", "", ["lessor", "lessee", "leased"]],
	]);
	// A kind of the person's own answers null for both; one that became something on a day says the day.
	host!.close();
	host = undefined;
	const w = new World(new Store(file), () => clock);
	const lease = w.arrangementKindNamed("Lease")!;
	w.setRoles(lease.id, lease.roles, { means: undefined });
	const own = w.arrangementKindNamed("Ownership")!;
	w.setRoles(own.id, own.roles, { means: undefined });
	w.setRoles(own.id, own.roles, { means: "ownership", from: "2026-05-01" });
	w.store.close();
	host = fakeHost(world({ file, now: () => clock }));
	await host.hello(CAPS);
	const again = ((await host.call("subjects", "arrangements", {})) as any).data.arrangements;
	expect(again.map((a: any) => [a.kindLabel, a.means, a.meansFrom, a.roles.map((r: any) => r.part)])).toEqual([
		["Ownership", "ownership", "2026-05-01", ["owner", "owned"]],
		["Insurance", "insurance", "", ["insurer", "insured", "policyholder"]],
		["Lease", null, "", [null, null, null]],
	]);
	// Sam joined when the share was set: from that day.
	expect(owner.assignments.map((s: any) => [s.thingLabel, s.from, s.to, s.share])).toEqual([
		["Me", "", "", 6000],
		["Sam", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "", 4000],
	]);
	expect(all[0].roles[1].assignments[0].share).toBeNull();
	// Only some types of term: only arrangements with one.
	const priced = ((await host!.call("subjects", "arrangements", { termTypes: ["commitment-schedule"] })) as any).data.arrangements;
	expect(priced.map((a: any) => a.id)).toEqual([String(ids.insurance)]);
	expect(((await host!.call("subjects", "arrangements", { termTypes: ["salary"] })) as any).data.arrangements).toEqual([]);
	// Unknown ids are left out; malformed params are refused.
	expect(((await host!.call("subjects", "arrangements", { ids: [String(ids.car), "99999"] })) as any).data.arrangements).toEqual([]);
	for (const params of [{ ids: [7] }, { termTypes: "commitment-schedule" }, { termTypes: [1] }]) {
		const bad = (await host!.call("subjects", "arrangements", params)) as any;
		expect(bad.ok).toBe(false);
		expect(bad.error.code).toBe("invalid");
	}
	// get still answers as it did.
	const got = ((await host!.call("subjects", "get", { ids: [String(ids.insurance)] })) as any).data.subjects[0];
	expect(got.terms).toBeUndefined();
	expect(got.roles).toBeUndefined();
});

test("subjects.arrangements answers every type's fields as World keeps them, roles resolved and none as null (1.5)", async () => {
	await start();
	const [insurer, insured, holder] = withWorld((w) => {
		const a = w.arrangement(ids.insurance)!;
		const [insurer, insured, holder] = w.roles(a);
		w.addTerm({ arrangement: a.id, type: "interest-rate", name: "Rate", fields: { debtor: holder.id, creditor: insurer.id, rate: "6.25", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly" } });
		w.addTerm({ arrangement: a.id, type: "notice-period", fields: { length: 30, unit: "days", by: null, purpose: "termination" } });
		w.addTerm({ arrangement: a.id, type: "renewal", fields: { auto: true, months: 12, notice: 30, noticeUnit: "days" } });
		w.addTerm({ arrangement: a.id, type: "service-interval", fields: { what: "Inspection", recurrence: { freq: "yearly", interval: 1 }, quantity: "", every: null, unit: "", responsible: insured.id } });
		return [insurer, insured, holder].map((r) => String(r.id));
	});
	const answer = ((await host!.call("subjects", "arrangements", { ids: [String(ids.insurance)], termTypes: ["interest-rate", "notice-period", "renewal", "service-interval"] })) as any).data.arrangements[0];
	expect(answer.terms.map((t: any) => [t.type, t.typeLabel, t.name, t.timeline[0].fields])).toEqual([
		["interest-rate", "Interest rate", "Rate", { debtor: { role: holder, roleLabel: "Policyholder", things: [] }, creditor: { role: insurer, roleLabel: "Insurer", things: [String(ids.insurer)] }, on: "borrowing", rate: "6.25", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly", currency: "", balanceFrom: null, balanceTo: null }],
		["notice-period", "Notice period", "Notice period", { length: 30, unit: "days", by: null, purpose: "termination", how: "" }],
		["renewal", "Renewal", "Renewal", { auto: true, months: 12, notice: 30, noticeUnit: "days" }],
		["service-interval", "Service interval", "Service interval", { what: "Inspection", recurrence: { freq: "yearly", interval: 1 }, quantity: "", every: null, unit: "", from: "", responsible: { role: insured, roleLabel: "Insured", things: [String(ids.car)] } }],
	]);
	expect(answer.terms.map((t: any) => t.reads)).toEqual(["Policyholder pays Insurer 6.25% fixed APR, compounded monthly", "30 days, by either party, to end it", "Renews automatically for 1 year; cancel with 30 days' notice", "Inspection yearly, by Insured"]);
});

test("subjects 1.10: pay answers who pays whom and its hours as exact text; a coverage its limit and deductible, with no role", async () => {
	await start();
	const [insurer, holder] = withWorld((w) => {
		const a = w.arrangement(ids.insurance)!;
		const [insurer, , holder] = w.roles(a);
		w.addTerm({ arrangement: a.id, type: "coverage", name: "Collision", fields: { limit: 5_000_000, limitPer: "claim", deductible: 50_000, deductiblePer: "year", currency: "USD", conditions: "Named drivers only" } });
		w.addTerm({ arrangement: a.id, type: "coverage", name: "Liability", fields: { limit: null, limitPer: "claim", deductible: null, deductiblePer: "claim", currency: "USD", conditions: "" } });
		w.addTerm({ arrangement: a.id, type: "pay", fields: { payer: insurer.id, payee: holder.id, amount: 9_600_000, currency: "USD", per: "year", quoted: "gross", hours: "37.5", paid: { freq: "monthly", interval: 1 }, extras: "13th month" } });
		return [insurer, holder].map((r) => String(r.id));
	});
	const answer = ((await host!.call("subjects", "arrangements", { ids: [String(ids.insurance)], termTypes: ["coverage", "pay"] })) as any).data.arrangements[0];
	expect(answer.terms.map((t: any) => [t.type, t.typeLabel, t.name, t.timeline[0].fields])).toEqual([
		["coverage", "Coverage", "Collision", { limit: 5_000_000, limitPer: "claim", deductible: 50_000, deductiblePer: "year", currency: "USD", conditions: "Named drivers only" }],
		["coverage", "Coverage", "Liability", { limit: null, limitPer: "", deductible: null, deductiblePer: "", currency: "", conditions: "" }],
		["pay", "Pay", "Pay", { payer: { role: insurer, roleLabel: "Insurer", things: [String(ids.insurer)] }, payee: { role: holder, roleLabel: "Policyholder", things: [] }, amount: 9_600_000, currency: "USD", per: "year", quoted: "gross", hours: "37.5", paid: { freq: "monthly", interval: 1 }, extras: "13th month" }],
	]);
	expect(answer.terms.map((t: any) => t.reads)).toEqual(["covers up to $50,000.00 per claim, $500.00 deductible per year (Named drivers only)", "covers without a limit", "Insurer pays Policyholder $96,000.00 a year gross, paid monthly, for 37.5 hours a week; also 13th month"]);
});

test("subjects 1.8: a hidden number never leaves in full; a schedule names the loan it repays; a deposit answers its flows; the last day to give notice is a date", async () => {
	await start();
	const made = withWorld((w) => {
		const car = w.addArrangement({ kind: akindId(w, "Loan"), parties: [[ids.insurer], [ids.me]], name: "Car loan", starts: "2026-01-01" });
		const loan = w.addTerm({ arrangement: car.id, type: "loan", name: "Loan", fields: { lender: 1, borrower: 2, principal: 2_400_000, currency: "USD", disbursed: "2026-01-01", termBy: "months", months: 48, maturity: "", repayment: "balloon", balloon: 600_000 } });
		w.addTerm({ arrangement: car.id, type: "commitment-schedule", name: "Payment", fields: { debtor: 2, creditor: 1, variable: false, amount: 45_000, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2026-02-01", repays: loan.id, escrow: 5_000, autopay: true, graceDays: 10, lateFee: "$25" } });
		w.addTerm({ arrangement: car.id, type: "identifier", name: "Loan number", fields: { value: "LN-2026-004417", hidden: true } });
		w.addTerm({ arrangement: car.id, type: "identifier", name: "Branch", fields: { value: "Harbor 0042", hidden: false } });
		w.addTerm({ arrangement: car.id, type: "credit-line", name: "Overdraft", fields: { grantor: 1, holder: 2, limit: 100_000, cashLimit: null, currency: "USD", statementDay: 31, dueDay: null, minimum: "" } });
		const lease = w.addArrangement({ kind: akindId(w, "Lease"), parties: [[ids.insurer], [ids.me]], name: "Elm lease", starts: "2026-01-01", ends: "2027-06-30" });
		w.addTerm({ arrangement: lease.id, type: "deposit", name: "Deposit", fields: { holder: 1, payer: 2, amount: 300_000, currency: "USD", refundable: true, due: "2026-01-01", returnDays: 21 } });
		w.addTerm({ arrangement: lease.id, type: "notice-period", name: "Notice", fields: { length: 30, unit: "days", by: null, purpose: "termination", how: "in writing" } });
		return { car: String(car.id), loan: String(loan.id), lease: String(lease.id) };
	});
	const call = async (params: unknown) => (await host!.call("subjects", "arrangements", params)) as any;
	const whole = await call({ ids: [made.car, made.lease] });
	const [car, lease] = whole.data.arrangements;
	const fields = (a: any, name: string) => a.terms.find((t: any) => t.name === name).timeline[0].fields;
	const lender = { role: "1", roleLabel: "Lender", things: [String(ids.insurer)] };
	const borrower = { role: "2", roleLabel: "Borrower", things: [String(ids.me)] };
	expect(fields(car, "Payment")).toEqual({ debtor: borrower, creditor: lender, repays: { term: made.loan, name: "Loan" }, variable: false, amount: 45_000, estimate: null, escrow: 5_000, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2026-02-01", autopay: true, graceDays: 10, lateFee: "$25" });
	expect(fields(car, "Loan")).toMatchObject({ repayment: "balloon", balloon: 600_000 });
	expect(fields(car, "Overdraft")).toEqual({ grantor: lender, holder: borrower, limit: 100_000, cashLimit: null, currency: "USD", statementDay: 31, dueDay: null, minimum: "" });
	// A hidden number answers its mask and no value; one that isn't hidden, both.
	expect(fields(car, "Loan number")).toEqual({ masked: "··4417", hidden: true, value: null });
	expect(fields(car, "Branch")).toEqual({ masked: "··0042", hidden: false, value: "Harbor 0042" });
	expect(car.terms.filter((t: any) => t.type === "identifier").map((t: any) => t.reads)).toEqual(["··4417", "Harbor 0042"]);
	// Nothing a service answers holds it: arrangements, get, list, a search for it.
	const everywhere = [whole, await host!.call("subjects", "get", { ids: [made.car] }), await host!.call("subjects", "list", { types: ["arrangement", "occurrence"] }), await host!.call("subjects", "list", { types: ["arrangement"], query: "004417" })];
	expect(JSON.stringify(everywhere)).not.toContain("004417");
	expect(JSON.stringify(everywhere)).toContain("Harbor 0042");
	// Only number and ID terms, as any type is asked for.
	expect((await call({ termTypes: ["identifier", "credit-line"] })).data.arrangements.map((a: any) => [a.name, a.terms.map((t: any) => t.typeLabel)])).toEqual([["Car loan", ["Number or ID", "Number or ID", "Credit line"]]]);
	// A deposit's money, worked out: paid on its due date, back 21 days after the lease ends.
	const landlord = { role: "1", roleLabel: "Landlord", things: [String(ids.insurer)] };
	const tenant = { role: "2", roleLabel: "Tenant", things: [String(ids.me)] };
	const deposit = lease.terms.find((t: any) => t.name === "Deposit");
	expect(deposit.timeline[0].fields).toEqual({ holder: landlord, payer: tenant, amount: 300_000, currency: "USD", refundable: true, due: "2026-01-01", returnDays: 21 });
	expect(deposit.flows).toEqual([
		{ date: "2026-01-01", from: tenant, to: landlord, amount: 300_000, currency: "USD", name: "Deposit" },
		{ date: "2027-07-21", from: landlord, to: tenant, amount: 300_000, currency: "USD", name: "Deposit return" },
	]);
	expect(car.terms.every((t: any) => t.flows === undefined)).toBe(true);
	expect(fields(lease, "Notice")).toEqual({ length: 30, unit: "days", by: null, purpose: "termination", how: "in writing" });
	// get's dates: the last day to give notice, between the lease's start and its end.
	const got = ((await host!.call("subjects", "get", { ids: [made.lease] })) as any).data.subjects[0];
	expect(got.facets.dates).toEqual([
		{ id: "starts", label: "Starts", date: "2026-01-01", kind: "starts" },
		{ id: "notice-by", label: "Give notice by", date: "2027-05-31", kind: "deadline" },
		{ id: "ends", label: "Ends", date: "2027-06-30", kind: "ends" },
	]);
	// Its occurrences are the deposit's flows, under the ids a schedule's would have.
	const return_ = ((await host!.call("subjects", "get", { ids: [`o${deposit.id}-20270721`] })) as any).data.subjects[0];
	expect(return_).toMatchObject({ type: "occurrence", name: "Deposit return", date: "2027-07-21", term: deposit.id, arrangement: made.lease });
});

test("a term added, changed or deleted, or a share changed, tells subjects' consumers the arrangement's id", async () => {
	await start({}, SIGNALS);
	const lease = String(ids.insurance);
	await host!.event(A, "add-term", { rowId: lease });
	await host!.event(A, "field", { form: "term-head", field: "name", value: "Premium" });
	await host!.event(A, "field", { form: "term-fields", field: "amount", value: "84" });
	expect((await host!.event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	// The arrangement, and the premium's occurrences in subjects.list's window (1.7).
	const occurrences = (n: number) => notified()[n].ids!.filter((id: string) => id !== lease);
	expect(notified()[0].ids![0]).toBe(lease);
	expect(occurrences(0).length).toBeGreaterThan(0);
	expect(occurrences(0).every((id: string) => /^o\d+-\d{8}$/.test(id))).toBe(true);
	const term = String(withWorld((w) => w.termsOf(ids.insurance)[0].id));
	await host!.event(A, "change-term", { rowId: lease, item: term });
	await host!.event(A, "field", { form: "term-head", field: "from", value: "2027-03-01" });
	await host!.event(A, "field", { form: "term-fields", field: "amount", value: "90" });
	expect((await host!.event(A, "save-term-change", { dialog: "term-change" })).error).toBeUndefined();
	// A change from Mar 1 changes the arrangement; its occurrences' dates stay, so none of them.
	expect(notified()[1]).toEqual({ service: "subjects", ids: [lease] });
	await host!.event(A, "delete-term", { rowId: lease, item: term });
	expect(notified()[2].ids![0]).toBe(lease);
	expect(occurrences(2).sort()).toEqual(occurrences(0).sort());
	// A share: the ownership's id.
	const own = withWorld((w) => w.arrangementsOf(ids.car).find((a) => w.arrangementKindOf(a).name === "Ownership")!.id);
	await host!.event(A, "field", { form: "arrangement", field: "share1", value: [{ key: String(ids.me), value: "100" }], rowId: String(own) });
	expect(notified()[3]).toEqual({ service: "subjects", ids: [String(own)] });
	expect(notified()).toHaveLength(4);
});

// ── attributions, as World uses Money's ──

/** Money's `attributions` (1.0): this year's totals per id, with lines, from what `books` holds. */
type Books = Record<string, { spent: number; earned: number; lines: { date: string; amount: number; counterparty: string; account: string; entry: number }[] }>;
function money(books: { subject: Books; context: Books }, calls: any[] = []): FakeService {
	return {
		methods: {
			about: (params: any) => {
				calls.push(params);
				const kept = books[params.as as "subject" | "context"];
				return {
					as: params.as,
					from: params.from,
					to: params.to,
					items: params.ids.map((id: string) => {
						const b = kept[id] ?? { spent: 0, earned: 0, lines: [] };
						return { id, currency: "EUR", decimals: 2, spent: b.spent, earned: b.earned, portions: b.lines.length, lines: b.lines.slice(0, params.lines).map((l) => ({ ...l, chart: "Personal", screen: "transactions", select: String(l.entry) })) };
					}),
				};
			},
		},
	};
}
const fuel = { date: "2026-12-04", amount: -6_000, counterparty: "Northside Garage", account: "Transport: Fuel", entry: 31 };
const repair = { date: "2026-11-02", amount: -118_000, counterparty: "", account: "Transport: Car upkeep", entry: 12 };

test("what an arrangement tells Money isn't said without Money", async () => {
	await start();
	await host!.open(A);
	expect(tree(A).children[0].rows.flatMap((r: any) => r.pane.filter((n: any) => n.id === "tells-money"))).toEqual([]);
});

test("what an arrangement tells Money: who plays each part and which usual terms it says and lacks, with Add term", async () => {
	await start({ attributions: money({ subject: {}, context: {} }) }, [...CAPS, "services.changes"]);
	await host!.open(A);
	const tells = (title: string) => row(A, title).pane.find((n: any) => n.id === "tells-money");
	const says = (title: string) => tells(title).children.map((n: any) => (n.tone ? `${n.text} [${n.tone}]` : n.text));
	// Ownership is who owns what: it has no usual terms, so nothing to add.
	expect([tells("I own Blue hatchback").title, tells("I own Blue hatchback").actions]).toEqual(["What this ownership tells Money", undefined]);
	expect(says("I own Blue hatchback")).toEqual(["Money reads it as ownership, whatever its kind and roles are named. [muted]", "The owner: Me", "What is owned: Blue hatchback"]);
	// Insurance: nobody is the policyholder, which is optional and so not said; none of its usual terms is in yet.
	expect([tells("Car insurance").title, tells("Car insurance").actions.map((a: any) => a.id)]).toEqual(["What this insurance tells Money", ["add-term"]]);
	expect(says("Car insurance")).toEqual([
		"Money reads it as insurance, whatever its kind and roles are named. [muted]",
		"The insurer: Harbor Mutual",
		"Who or what is insured: Blue hatchback",
		"It doesn't say the premium, what it covers, how it renews, its notice period or its policy number yet. [warning]",
	]);
	// With a coverage and its number in, it says those; a needed part nobody is in is named with the role to fill.
	withWorld((w) => {
		const a = w.arrangement(ids.insurance)!;
		w.addTerm({ arrangement: a.id, type: "coverage", name: "Collision", fields: { limit: 5_000_000, limitPer: "claim", deductible: null, deductiblePer: "", currency: "USD", conditions: "" } });
		w.addTerm({ arrangement: a.id, type: "identifier", name: "Policy number", fields: { value: "HM-2231-B", hidden: false } });
		const s = a.assignments.find((x) => x.thing === ids.insurer)!;
		w.changeAssignment(a.id, s.id, { from: "", to: "2026-01-01" });
	});
	await host!.idle();
	await host!.open(A);
	expect(says("Car insurance").slice(1)).toEqual([
		"The insurer: nobody yet. Add them to Insurer. [warning]",
		"Who or what is insured: Blue hatchback",
		"It says what it covers and its policy number.",
		"It doesn't say the premium, how it renews or its notice period yet. [warning]",
	]);
	// The lease has ended: the past needn't be filled in.
	expect(tells("Harbor Mutual rents to me")).toBeUndefined();
	// A kind that is only the person's tells Money nothing by its meaning.
	withWorld((w) => w.saveArrangementKind(w.arrangementKindNamed("Insurance")!.id, {}, w.arrangementKindNamed("Insurance")!.roles.map((r) => ({ id: r.id, name: r.name, participation: r.participation, kinds: r.kinds ?? [], shares: r.shares, owns: r.owns })), { means: undefined }));
	await host!.idle();
	await host!.open(A);
	expect(tells("Car insurance")).toBeUndefined();
});

test("Money's card: spent and earned this year for a thing (as subject), an arrangement and an event (as context); lines open in Money", async () => {
	const calls: any[] = [];
	const books = { subject: {} as Books, context: {} as Books };
	await start({ attributions: money(books, calls) }, [...CAPS, "navigate.plugins", "services.changes"]);
	books.subject[String(ids.car)] = { spent: 124_000, earned: 0, lines: [fuel, repair] };
	books.context[String(ids.insurance)] = { spent: 8_400, earned: 0, lines: [{ ...fuel, amount: -8_400, counterparty: "Harbor Mutual", account: "Home: Insurance" }] };
	books.context[String(ids.claim)] = { spent: 0, earned: 25_050, lines: [{ ...fuel, amount: 25_050, counterparty: "Harbor Mutual", account: "Other income" }] };
	// Each screen asked once for its own subjects, this year, as what money was for or part of.
	expect(calls.map((c) => [c.as, c.from, c.to, c.lines])).toEqual([
		["subject", "2026-01-01", "2026-12-31", 3],
		["context", "2026-01-01", "2026-12-31", 3],
		["context", "2026-01-01", "2026-12-31", 3],
	]);
	expect(calls[0].ids).toContain(String(ids.car));
	// They were empty then; Money says they changed, and the drawers show what it says now.
	await host!.serviceChange("attributions", { ids: [String(ids.car), String(ids.insurance), String(ids.claim)] });
	await host!.idle();
	await host!.open(T);
	await host!.open(A);
	await host!.open(H);
	const car = card(row(T, "Blue hatchback"), "Money");
	const figures = (c: any) => c.children[0].items.map((i: any) => [i.label, i.value]);
	expect(figures(car)).toEqual([["Spent this year", "€1,240.00"], ["Earned this year", "€0.00"]]);
	expect(car.children[1].items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([
		["Northside Garage", "Transport: Fuel · Dec 4", "-€60.00"],
		["Transport: Car upkeep", "Nov 2", "-€1,180.00"],
	]);
	expect(car.children[1].open).toMatchObject({ id: "open-money-line" });
	expect(card(row(T, "Me"), "Money").children[0].text).toBe("Nothing in Money for it this year.");
	expect(figures(card(row(A, "Car insurance"), "Money"))).toEqual([["Spent this year", "€84.00"], ["Earned this year", "€0.00"]]);
	expect(figures(card(row(H, "Windshield claim"), "Money"))).toEqual([["Spent this year", "€0.00"], ["Earned this year", "€250.50"]]);
	expect(card(row(H, "Windshield claim"), "Money").children[1].items[0].meta).toBe("+€250.50");
	// A line opens its entry where Money shows it; the provider is whoever serves `attributions` now.
	const opened = await host!.event(T, "open-money-line", { rowId: String(ids.car), item: car.children[1].items[1].id });
	expect(opened.error).toBeUndefined();
	expect(opened.navigations).toEqual([{ screen: "transactions", select: "12", plugin: "fake-provider" }]);
	expect((await host!.event(T, "open-money-line", { rowId: String(ids.car), item: "subject:9" })).error).toContain("Money can't show that");
});

test("Money's card asks again only for what Money says changed, and hides when Money can't be used", async () => {
	const calls: any[] = [];
	const books = { subject: {} as Books, context: {} as Books };
	await start({ attributions: money(books, calls) }, [...CAPS, "services.changes"]);
	const before = calls.length;
	// Renders without a change don't ask again.
	await host!.open(T);
	expect(calls.length).toBe(before);
	books.subject[String(ids.car)] = { spent: 6_000, earned: 0, lines: [fuel] };
	await host!.serviceChange("attributions", { ids: [String(ids.car)] });
	await host!.idle();
	expect(calls.slice(before).map((c) => c.ids)).toEqual([[String(ids.car)]]);
	expect(card(row(T, "Blue hatchback"), "Money").children[0].items[0].value).toBe("€60.00");
	// Without links (no navigate.plugins), lines are only text.
	expect(card(row(T, "Blue hatchback"), "Money").children[1].open).toBeUndefined();
	// Not allowed: the drawer says how to allow it; gone: no card.
	host!.serviceState("attributions", { state: "unauthorized", reason: "Allow World to use Money's attributions in Settings → Plugins.", provider: { id: "money", name: "Money", version: "0.0.0", api: "1.0.0" } });
	await host!.idle();
	await host!.open(T);
	expect(card(row(T, "Blue hatchback"), "Money").children[0].text).toContain("Allow World to use Money");
	host!.serviceState("attributions", { state: "unavailable", reason: "Money isn't installed." });
	await host!.idle();
	await host!.open(T);
	expect(card(row(T, "Blue hatchback"), "Money")).toBeUndefined();
});

// ── accounts, as World uses Money's ──

/** Money's `accounts` (1.0): the financial accounts linked to each arrangement id, from what `linked` holds. */
function accounts(linked: Record<string, any[]>, calls: any[] = []): FakeService {
	return {
		methods: {
			linked: (params: any) => {
				calls.push(params);
				return { items: params.arrangements.map((arrangement: string) => ({ arrangement, accounts: linked[arrangement] ?? [] })) };
			},
		},
	};
}
const account = (id: number, name: string, kind: string, balance: number, cleared = balance) => ({ id, name, kind, type: kind === "credit" || kind === "loan" ? "liability" : "asset", chart: "Personal", currency: "EUR", decimals: 2, balance, cleared, opened: "2026-01-01", archived: false, screen: "accounts", select: String(id) });

test("Balance card: the accounts linked to an arrangement in Money with their balances, first in its drawer; one opens in Money; Money's changes show", async () => {
	const calls: any[] = [];
	const linked: Record<string, any[]> = {};
	await start({ accounts: accounts(linked, calls) }, [...CAPS, "navigate.plugins", "services.changes", "ui.card-icon"]);
	// Arrangements asked once for all its arrangements; nothing was linked then.
	expect(calls).toHaveLength(1);
	expect(calls[0].arrangements).toContain(String(ids.insurance));
	expect(card(row(A, "Car insurance"), "Balance")).toBeUndefined();
	// The checking account is linked in Money: it says the arrangement changed.
	linked[String(ids.insurance)] = [account(7, "Everyday checking", "checking", 398_701, 300_000)];
	await host!.serviceChange("accounts", { ids: [String(ids.insurance)] });
	await host!.idle();
	await host!.open(A);
	const insurance = row(A, "Car insurance");
	const balance = card(insurance, "Balance");
	expect(insurance.pane.findIndex((n: any) => n === balance)).toBe(1);
	// One account: its balance as one figure, what's cleared under it; the card names the account.
	expect([balance.icon, balance.description]).toEqual(["landmark", "Everyday checking"]);
	expect(balance.children[0]).toEqual({ type: "stats", items: [{ label: "", value: "€3,987.01", hint: "Cleared €3,000.00 · Checking · Personal" }] });
	// An arrangement nothing is linked to has no card.
	expect(tree(A).children[0].rows.filter((r: any) => r.pane.some((n: any) => n.id === "balances")).map((r: any) => r.cells.title.text)).toEqual(["Car insurance"]);
	// The card's button opens it where Money shows it; the provider is whoever serves `accounts` now.
	expect(balance.actions).toMatchObject([{ id: "open-money-account" }]);
	const opened = await host!.event(A, "open-money-account", { rowId: String(ids.insurance) });
	expect(opened.error).toBeUndefined();
	expect(opened.navigations).toEqual([{ screen: "accounts", select: "7", plugin: "fake-provider" }]);
	expect((await host!.event(A, "open-money-account", { rowId: String(ids.insurance), item: "3" })).error).toContain("Money can't show that account");
	// A card linked too, and a new entry: Money says the arrangement changed; only it is asked again.
	linked[String(ids.insurance)] = [account(7, "Everyday checking", "checking", 396_701), account(8, "Visa card", "credit", -24_520, -20_000)];
	await host!.serviceChange("accounts", { ids: [String(ids.insurance)] });
	await host!.idle();
	await host!.open(A);
	expect(calls.at(-1)).toEqual({ arrangements: [String(ids.insurance)] });
	const both = card(row(A, "Car insurance"), "Balances");
	expect(both.description).toBe("2 linked accounts");
	expect(both.children[0].items.map((i: any) => [i.title, i.subtitle, i.meta])).toEqual([
		["Everyday checking", "Checking · Personal", "€3,967.01"],
		["Visa card", "Credit card · Cleared -€200.00 · Personal", "-€245.20"],
	]);
	// Never added up, and each line opens its own account.
	expect(both.children.map((c: any) => c.type)).toEqual(["list"]);
	expect(both.actions).toBeUndefined();
	expect(both.children[0].open).toMatchObject({ id: "open-money-account" });
	expect((await host!.event(A, "open-money-account", { rowId: String(ids.insurance), item: "1" })).navigations).toEqual([{ screen: "accounts", select: "8", plugin: "fake-provider" }]);
	// Renders without a change don't ask again.
	const asked = calls.length;
	await host!.open(A);
	expect(calls).toHaveLength(asked);
	// An account named as the arrangement is: the drawer's title already says it.
	linked[String(ids.insurance)] = [account(7, "car  Insurance", "checking", 396_701)];
	await host!.serviceChange("accounts", { ids: [String(ids.insurance)] });
	await host!.idle();
	await host!.open(A);
	expect(card(row(A, "Car insurance"), "Balance").description).toBeUndefined();
	// The card unlinked: one account again, all of it cleared.
	linked[String(ids.insurance)] = [account(7, "Everyday checking", "checking", 396_701)];
	await host!.serviceChange("accounts", { ids: [String(ids.insurance)] });
	await host!.idle();
	await host!.open(A);
	expect(card(row(A, "Car insurance"), "Balance").children[0].items).toEqual([{ label: "", value: "€3,967.01", hint: "All cleared · Checking · Personal" }]);
});

test("Balance card: not allowed, the Money card says how to allow it; without Money or when it fails, no card", async () => {
	await start({ accounts: { methods: { linked: () => { throw new ServiceCallError("failed", "broken"); } } } });
	expect(card(row(A, "Car insurance"), "Balance")).toBeUndefined();
	host!.serviceState("accounts", { state: "unauthorized", reason: "Allow World to use Money's accounts in Settings → Plugins.", provider: { id: "money", name: "Money", version: "0.0.0", api: "1.0.0" } });
	await host!.idle();
	await host!.open(A);
	expect(card(row(A, "Car insurance"), "Balance")).toBeUndefined();
	expect(card(row(A, "Car insurance"), "Money").children.map((c: any) => c.text)).toEqual(["Allow World to use Money's accounts in Settings → Plugins."]);
	// Things' drawers aren't arrangements: nothing there.
	expect(card(row(T, "Blue hatchback"), "Money")).toBeUndefined();
	await start();
	expect(card(row(A, "Car insurance"), "Balance")).toBeUndefined();
	expect(card(row(A, "Car insurance"), "Money")).toBeUndefined();
});

test("Money's card says why when Money fails, and isn't there without Money", async () => {
	await start({ attributions: { methods: { about: () => { throw new ServiceCallError("failed", "broken"); } } } });
	expect(card(row(T, "Blue hatchback"), "Money").children[0].text).toBe("Money couldn't say (failed).");
	await start();
	expect(card(row(T, "Blue hatchback"), "Money")).toBeUndefined();
	expect(card(row(A, "Car insurance"), "Money")).toBeUndefined();
});

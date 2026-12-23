// World as the coordinator of what comes from an arrangement's terms (docs/architecture.md,
// "Occurrences" and "Reminders"): record facets on every subject type, occurrences with their status
// from Money's `obligations` (or from events, for a service interval), and Remind me's tasks in
// OnTrack, made once each, across restarts too.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { facetsProblem, PERSON, reconcile, ServiceCallError, type LinkedItem, type LinkMemory, type LinkPolicy, type RecordFacets, type RecordStatusFacet } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { ARRANGEMENTS, surface, THINGS } from "../src/declared";
import { World } from "../src/model";
import { fromMoneyKey, moneyKey, occurrenceId, parseOccurrenceId } from "../src/occurrences";
import { world } from "../src/plugin";
import { REMINDER, reminderOf, setReminder, type ReminderState } from "../src/reminders";
import { Store } from "../src/store";

const CAPS = ["ui.core", "ui.typed-values", "preferences", "agent.declared-map", "ui.tag-multiple", "ui.recurrence-field", "ui.rich-fields", "ui.row-pane", "ui.action-key", "agent.lists", "event.unchanged", "ui.history", "navigate", "navigate.plugins", "ui.list-open", "ui.cell-suffix", "services", "in-view", "services.changes", "ui.card-segments", "ui.collapsible-cards", "ui.date-styles", "ui.segmented-field"];
const T = surface(THINGS);
const A = surface(ARRANGEMENTS);

let dir: string;
let file: string;
let clock = Date.parse("2026-12-19T12:00:00");
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-coordination-"));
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

/**
 * Me rents Harbor View from Jordan Lee ($2,000 on the 1st, from Jan 1, 2026, to the end of 2027),
 * owns a car serviced every year (last on Aug 11, 2026) and insures it with Harbor Mutual (renews
 * Mar 1, 2027, 30 days' notice); the car's policy document expires Feb 1, 2027.
 */
const ids = { me: 0, jordan: 0, car: 0, insurer: 0, lease: 0, rent: 0, own: 0, service: 0, insurance: 0, serviced: 0, policy: 0, pepper: 0 };
function seed(w: World) {
	const kind = (n: string) => w.kindNamed(n)!.id;
	const akind = (n: string) => w.arrangementKindNamed(n)!.id;
	ids.me = w.selfId();
	ids.jordan = w.addThing({ name: "Jordan Lee", kind: kind("Person") }).id;
	ids.car = w.addThing({ name: "Blue hatchback", kind: kind("Vehicle") }).id;
	ids.insurer = w.addThing({ name: "Harbor Mutual", kind: kind("Organization") }).id;
	ids.pepper = w.addThing({ name: "Pepper", kind: kind("Pet"), archived: true }).id;
	const lease = w.addArrangement({ kind: akind("Lease"), parties: [[ids.jordan], [ids.me]], name: "Harbor View lease", starts: "2026-01-01", ends: "2027-12-31" });
	ids.lease = lease.id;
	const [landlord, tenant] = w.roles(lease);
	ids.rent = w.addTerm({ arrangement: lease.id, type: "commitment-schedule", name: "Rent", fields: { debtor: tenant.id, creditor: landlord.id, variable: false, amount: 200_000, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01" } }).id;
	const own = w.addArrangement({ kind: akind("Ownership"), parties: [[ids.me], [ids.car]] });
	ids.own = own.id;
	ids.service = w.addTerm({ arrangement: own.id, type: "service-interval", name: "Car service", fields: { what: "Car service", recurrence: { freq: "yearly", interval: 1 }, quantity: "", every: null, unit: "", responsible: w.roles(own)[0].id } }).id;
	ids.serviced = w.addEvent({ title: "Car service", date: "2026-08-11", involved: [ids.car] }).id;
	const insurance = w.addArrangement({ kind: akind("Insurance"), parties: [[ids.insurer], [ids.car], [ids.me]], name: "Car insurance", renews: "2027-03-01" });
	ids.insurance = insurance.id;
	w.addTerm({ arrangement: insurance.id, type: "renewal", fields: { auto: true, months: 12, notice: 30, noticeUnit: "days" } });
	ids.policy = w.addDocument({ thing: ids.car, path: "/tmp/World test/policy.pdf", title: "Policy", expires: "2027-02-01" }).id;
}

/** Money's `obligations` (1.0): each key's status from `books`; unknown keys are left out. */
type Book = { state: RecordStatusFacet["state"]; outstanding: number; reason?: string; since?: string };
function money(books: Record<string, Book>, calls: string[][] = []): FakeService {
	return {
		methods: {
			status: (params: any) => {
				calls.push(params.keys);
				return {
					items: params.keys.flatMap((key: string) => {
						const b = books[key];
						if (!b) return [];
						return [{ key, status: { state: b.state, ...(b.reason && { reason: b.reason }), ...(b.since && { since: b.since }) }, amount: 200_000, outstanding: b.outstanding, currency: "USD", decimals: 2, due: key.split(":")[2], ...(b.since && { settledOn: b.since }), screen: "obligations", select: `ob-${key.split(":")[2]}` }];
					}),
				};
			},
		},
		state: { state: "available", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } },
	};
}

/** OnTrack's `tasks` at an api version: create keeps what it's asked, about answers the tasks made about a subject. */
type Made = { title: string; subjects: unknown[]; due?: string; notes?: string; id: string; number: number };
function ontrack(made: Made[], api = "1.3.0", fail?: () => ServiceCallError | undefined): FakeService {
	return {
		methods: {
			create: (params: any) => {
				const refused = fail?.();
				if (refused) throw refused;
				const number = 140 + made.length + 2;
				made.push({ ...params, id: `t${number}`, number });
				return { id: `t${number}`, number };
			},
			about: (params: any) => {
				// Every open task about World's subjects, as a Tasks card asks.
				if (!params.subjects) return { tasks: made.map((m) => ({ id: m.id, number: m.number, title: m.title, state: "todo", stateLabel: "To do", done: false, due: m.due ?? "", subjects: m.subjects.map((s) => (typeof s === "string" ? s : (s as { id: string }).id)) })) };
				const id = params.subjects[0];
				return { tasks: made.filter((m) => m.subjects.some((s) => (typeof s === "string" ? s : (s as { id: string }).id) === id)).map((m) => ({ id: m.id, number: m.number, title: m.title, state: "todo", stateLabel: "To do", done: false, due: m.due ?? "", subjects: [id] })) };
			},
		},
		state: { state: "available", provider: { id: "ontrack", name: "OnTrack", version: "0.50.0", api } },
	};
}

/** `moneyStart`: how long World waits for Money to start (none by default: Money is there or not). */
async function start(services: Record<string, FakeService> = {}, opts: { seed?: boolean; moneyStart?: number; caps?: string[] } = {}) {
	if (opts.seed !== false) {
		const w = new World(new Store(file), () => clock);
		seed(w);
		w.store.close();
	}
	host = fakeHost(world({ file, now: () => ++clock, open: () => {}, moneyStartMs: opts.moneyStart ?? 0 }), { services });
	await host.hello(opts.caps ?? CAPS);
	await settled();
	return host;
}
/** Waits for World's background work (reminder runs, Money's answers) to finish. */
async function settled() {
	for (let i = 0; i < 12; i++) {
		await host!.idle();
		await Bun.sleep(2);
	}
}
/** Seeds World's database and runs `fn` over it before World starts. */
function withWorldSeeded<R>(fn: (w: World) => R): R {
	const w = new World(new Store(file), () => clock);
	try {
		seed(w);
		return fn(w);
	} finally {
		w.store.close();
	}
}
/** Runs `fn` over World's database beside the running plugin. */
function withWorld<R>(fn: (w: World) => R): R {
	const w = new World(new Store(file), () => clock);
	try {
		return fn(w);
	} finally {
		w.store.close();
	}
}

const tree = (s: string, instance = PERSON): any =>
	// As the person reads it: typed values formatted by the preferences (US English).
	host!.shown(s, instance) as any;
const row = (s: string, title: string) => tree(s).children[0].rows.find((r: any) => (s === T ? r.cells.name.text : r.cells.title.text) === title);
const card = (r: any, title: string) => r.pane.find((n: any) => n.type === "card" && n.title === title);
const list = (c: any, id: string) => c.children.find((n: any) => n.type === "list" && n.id === id);
const subjects = async (method: string, params: unknown) => {
	const r = (await host!.call("subjects", method, params)) as any;
	expect(r.ok).toBe(true);
	return r.data.subjects as any[];
};
const id = (term: number, date: string) => occurrenceId(term, date);

// ── facets ──

test("each subject type carries record facets that hold to the SDK's limits", async () => {
	await start();
	const all = await subjects("list", { types: ["thing", "arrangement", "event"], archived: true });
	for (const s of all) expect(facetsProblem(s.facets)).toBeUndefined();
	const by = (name: string) => all.find((s) => s.name === name);
	// A thing: archived or active, and its documents' expiry dates.
	expect(by("Pepper").facets).toEqual({ existence: "archived" });
	expect(by("Blue hatchback").facets).toEqual({ existence: "active", dates: [{ id: `doc-${ids.policy}-expires`, label: "Policy expires", date: "2027-02-01", kind: "expires" }] });
	// An arrangement: its phase from its start and end, and its dates, the last day to cancel from its renewal term.
	expect(by("Harbor View lease").facets).toEqual({
		existence: "active",
		phase: { state: "active", starts: "2026-01-01", ends: "2027-12-31" },
		dates: [
			{ id: "starts", label: "Starts", date: "2026-01-01", kind: "starts" },
			{ id: "ends", label: "Ends", date: "2027-12-31", kind: "ends" },
		],
	});
	expect(by("Car insurance").facets).toEqual({
		existence: "active",
		phase: { state: "active" },
		dates: [
			{ id: "renews", label: "Renews", date: "2027-03-01", kind: "renews" },
			{ id: "cancel-by", label: "Last day to cancel", date: "2027-01-30", kind: "cancel-by" },
		],
	});
	// An event: what it says in a line.
	expect(by("Car service").facets).toEqual({ existence: "active", summary: "Happened on Aug 11, 2026" });
	// Upcoming and ended phases; get and arrangements carry the same facets.
	withWorld((w) => {
		w.changeArrangement(ids.insurance, { starts: "2027-01-15" });
		w.changeArrangement(ids.lease, { ends: "2026-12-01" });
	});
	const [insurance, lease] = await subjects("get", { ids: [String(ids.insurance), String(ids.lease)] });
	expect(insurance.facets.phase).toEqual({ state: "upcoming", starts: "2027-01-15" });
	expect(lease.facets.phase).toEqual({ state: "ended", starts: "2026-01-01", ends: "2026-12-01" });
	const detail = ((await host!.call("subjects", "arrangements", { ids: [String(ids.lease)] })) as any).data.arrangements[0];
	expect(detail.facets).toEqual(lease.facets);
});

// ── occurrences ──

test("an occurrence's id maps one to one to Money's key", () => {
	expect(occurrenceId(12, "2027-01-01")).toBe("o12-20270101");
	expect(parseOccurrenceId("o12-20270101")).toEqual({ term: 12, date: "2027-01-01" });
	expect(moneyKey(12, "2027-01-01")).toBe("world:12:2027-01-01");
	expect(fromMoneyKey("world:12:2027-01-01")).toBe("o12-20270101");
	for (const bad of ["12", "o12-2027011", "o-20270101", "o12-20271301", "x12-20270101"]) expect(parseOccurrenceId(bad)).toBeUndefined();
	for (const bad of ["world:12", "world:a:2027-01-01", "money:12:2027-01-01", "world:12:2027-02-30"]) expect(fromMoneyKey(bad)).toBeUndefined();
});

test("subjects lists occurrences due within its horizon, each with its status from Money", async () => {
	const calls: string[][] = [];
	await start({ obligations: money({ [moneyKey(0, "")]: { state: "open", outstanding: 0 } }, calls) });
	// Money's books, now that the rent's term id is known.
	const books: Record<string, Book> = {
		[moneyKey(ids.rent, "2026-11-01")]: { state: "succeeded", outstanding: 0, reason: "Paid on Nov 2, 2026", since: "2026-11-02" },
		[moneyKey(ids.rent, "2026-12-01")]: { state: "open", outstanding: 150_000, reason: "$500.00 paid, $1,500.00 outstanding" },
		[moneyKey(ids.rent, "2027-01-01")]: { state: "open", outstanding: 200_000, reason: "Expected, not due yet" },
		[moneyKey(ids.rent, "2027-02-01")]: { state: "canceled", outstanding: 0, reason: "No longer scheduled" },
	};
	host!.close();
	host = undefined;
	await start({ obligations: money(books, calls) }, { seed: false });
	const all = await subjects("list", { types: ["occurrence"] });
	// Dec 19, 2026: from 60 days back to 90 ahead, and the car's open service due point.
	// An occurrence carries its term's type's icon, for a consumer's pickers.
	expect(all.map((s) => s.icon)).toEqual(["calendar-clock", "calendar-clock", "calendar-clock", "calendar-clock", "calendar-clock", "wrench"]);
	expect(all.map((s) => [s.id, s.name, s.kindLabel, s.date])).toEqual([
		[id(ids.rent, "2026-11-01"), "Rent, Nov 2026", "Payment due", "2026-11-01"],
		[id(ids.rent, "2026-12-01"), "Rent, Dec 2026", "Payment due", "2026-12-01"],
		[id(ids.rent, "2027-01-01"), "Rent, Jan 2027", "Payment due", "2027-01-01"],
		[id(ids.rent, "2027-02-01"), "Rent, Feb 2027", "Payment due", "2027-02-01"],
		[id(ids.rent, "2027-03-01"), "Rent, Mar 2027", "Payment due", "2027-03-01"],
		[id(ids.service, "2027-08-11"), "Car service 2027", "Service due", "2027-08-11"],
	]);
	for (const s of all) expect(facetsProblem(s.facets)).toBeUndefined();
	const [nov, dec, jan, feb, mar, service] = all;
	expect(nov).toMatchObject({ type: "occurrence", typeLabel: expect.any(String), label: "Rent, Nov 2026 (Harbor View lease)", screen: "arrangements", select: String(ids.lease), arrangement: String(ids.lease), term: String(ids.rent), archived: false });
	expect(nov.facets).toEqual({ existence: "active", status: { state: "succeeded", reason: "Paid on Nov 2, 2026", since: "2026-11-02" }, dates: [{ id: "due", label: "Due", date: "2026-11-01", kind: "due" }], progress: { value: 200_000, target: 200_000, unit: "USD", text: "$2,000.00 of $2,000.00 paid" }, summary: "Paid on Nov 2, 2026" });
	// Open and overdue: the consumer works out overdue from the due date; the summary says it.
	expect(dec.facets).toMatchObject({ status: { state: "open" }, progress: { value: 50_000, target: 200_000 }, summary: "Overdue since Dec 1, 2026 · $500.00 of $2,000.00 paid" });
	expect(jan.facets).toMatchObject({ status: { state: "open", reason: "Expected, not due yet" }, summary: "Due in 13 days" });
	expect(feb.facets.status).toEqual({ state: "canceled", reason: "No longer scheduled" });
	// A key Money keeps nothing for is open, and says so.
	expect(mar.facets).toMatchObject({ status: { state: "open", reason: "Not in Money's books" }, summary: "Due Mar 1, 2027 · Not in Money's books" });
	expect(service.facets).toMatchObject({ status: { state: "open" }, summary: "Due Aug 11, 2027" });
	// One call for every key it answered, Money's keys only for schedules.
	expect(calls.at(-1)!.sort()).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"].map((d) => moneyKey(ids.rent, d)));
	// Searched and limited as other types are.
	expect((await subjects("list", { types: ["occurrence"], query: "car service" })).map((s) => s.name)).toEqual(["Car service 2027"]);
	expect(((await host!.call("subjects", "list", { types: ["occurrence"], limit: 2 })) as any).data).toMatchObject({ total: 6, subjects: [{ name: "Rent, Nov 2026" }, { name: "Rent, Dec 2026" }] });
});

test("subjects.get answers any occurrence still due on its day, and leaves out unknown and deleted ones", async () => {
	await start({ obligations: money({}) });
	const old = id(ids.rent, "2026-02-01");
	const answer = await subjects("get", { ids: [old, id(ids.rent, "2026-02-02"), id(ids.rent, "2028-01-01"), "o99999-20270101", String(ids.car)] });
	// Feb 2026 is long past the horizon but still the rent's; Feb 2 isn't a due date; 2028 is after the lease ends.
	expect(answer.map((s) => s.id)).toEqual([old, String(ids.car)]);
	expect(answer[0]).toMatchObject({ name: "Rent, Feb 2026", dates: [], facets: { status: { state: "open", reason: "Not in Money's books" } } });
	// The term deleted: its occurrences are gone.
	withWorld((w) => w.deleteTerm(ids.rent));
	expect(await subjects("get", { ids: [old] })).toEqual([]);
	expect(await host!.call("subjects", "get", { ids: ["o12"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
});

test("without an answer from Money a schedule's occurrence has no status, never a guessed one, and its summary says why", async () => {
	await start();
	const [nov] = await subjects("get", { ids: [id(ids.rent, "2026-11-01")] });
	expect(nov.facets).toEqual({ existence: "active", dates: [{ id: "due", label: "Due", date: "2026-11-01", kind: "due" }], summary: "Overdue since Nov 1, 2026 · Money isn't available" });
	// Money there but not allowed: says that instead.
	await host!.serviceState("obligations", { state: "unauthorized", reason: "Allow World to use obligations from Money.", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } });
	const [again] = await subjects("get", { ids: [id(ids.rent, "2026-11-01")] });
	expect(again.facets.summary).toBe("Overdue since Nov 1, 2026 · World isn't allowed to ask Money yet");
	// Money failing a call: open, with what went wrong.
	await host!.serviceState("obligations", { state: "available", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } });
	host!.close();
	host = undefined;
	await start({ obligations: { methods: { status: () => { throw new ServiceCallError("failed", "Books are locked."); } }, state: { state: "available", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } } } }, { seed: false });
	const [failing] = await subjects("get", { ids: [id(ids.rent, "2026-11-01")] });
	expect(failing.facets.status).toBeUndefined();
	expect(failing.facets.summary).toBe("Overdue since Nov 1, 2026 · Money couldn't say (failed)");
});

/** OnTrack following an occurrence, as it does: reconciles each answer of World's and keeps what the policy did. */
function follower(due: string) {
	const policy: LinkPolicy = { outcomes: ["succeeded", "failed", "canceled"], cancelWhen: ["archived", "deleted", "ended"], due: { date: "due", daysBefore: 0 }, mirror: true };
	let memory: LinkMemory = {};
	let item: LinkedItem = { outcome: "open", due };
	const updates: string[] = [];
	return {
		updates,
		get item() {
			return item;
		},
		see(facets: RecordFacets) {
			expect(facetsProblem(facets)).toBeUndefined();
			const r = reconcile(facets, policy, memory, item, { title: "Rent, Dec 2026", source: "World", today: "2026-12-19" });
			if (r.outcome) updates.push(r.outcome.reason);
			if (r.due) updates.push(r.due.reason);
			updates.push(...r.notes);
			item = { outcome: r.outcome?.to ?? item.outcome, due: r.due?.to ?? item.due };
			memory = r.memory;
		},
	};
}

test("a cold start with Money ready late changes no task: an occurrence's status is unknown, not open, until Money answers", async () => {
	const books: Record<string, Book> = { [moneyKey(ids.rent, "2026-12-01")]: { state: "succeeded", outstanding: 0, reason: "Paid on Dec 2, 2026", since: "2026-12-02" } };
	const dec = id(ids.rent, "2026-12-01");
	const task = follower("2026-12-01");
	// Money answering: the reminder task about Dec's rent settles.
	await start({ obligations: money(books) });
	task.see((await subjects("get", { ids: [dec] }))[0].facets);
	expect(task.item.outcome).toBe("succeeded");
	const settledWith = [...task.updates];
	const stopping = () => {
		host!.close();
		host = undefined;
	};
	// Cold start: Money isn't running yet when World answers.
	for (let restart = 0; restart < 2; restart++) {
		stopping();
		const starting = { ...money(books), state: { state: "unavailable" as const, reason: "The plugin allowed to provide obligations isn't running." } };
		await start({ obligations: starting }, { seed: false, moneyStart: 60_000 });
		const early = (await subjects("get", { ids: [dec] }))[0].facets;
		expect(early.status).toBeUndefined();
		expect(early.summary).toBe("Overdue since Dec 1, 2026");
		task.see(early);
		// Nothing on screen says Money isn't there while it starts: a past payment is being checked.
		await host!.open(A);
		await settled();
		expect(JSON.stringify(tree(A))).not.toContain("isn't available");
		const payments = list(card(row(A, "Harbor View lease"), "Payments"), "occurrences").items;
		expect(payments.slice(0, 2).map((i: any) => [i.suffix.text, i.icon])).toEqual([
			["Checking", "calendar-clock"],
			["Checking", "calendar-clock"],
		]);
		// Money comes: World tells its consumers, who read the real answer.
		const before = host!.serviceNotifies.length;
		await host!.serviceState("obligations", { state: "available", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } });
		await settled();
		expect(host!.serviceNotifies.slice(before).flatMap((n) => n.ids ?? [])).toContain(dec);
		task.see((await subjects("get", { ids: [dec] }))[0].facets);
	}
	// Money slow to answer once running: the answer on its way is unknown too, and its consumers hear when it comes.
	stopping();
	const slow = money(books);
	const status = slow.methods!.status!;
	slow.methods!.status = async (params: any, ...rest: any[]) => {
		await Bun.sleep(1700);
		return (status as any)(params, ...rest);
	};
	await start({ obligations: slow }, { seed: false });
	const before = host!.serviceNotifies.length;
	const waiting = (await subjects("get", { ids: [dec] }))[0].facets;
	expect(waiting.status).toBeUndefined();
	task.see(waiting);
	await Bun.sleep(400);
	await settled();
	expect(host!.serviceNotifies.slice(before).flatMap((n) => n.ids ?? [])).toContain(dec);
	task.see((await subjects("get", { ids: [dec] }))[0].facets);
	// The task was settled once and never reopened.
	expect(task.updates).toEqual(settledWith);
	expect(task.item.outcome).toBe("succeeded");
});

test("Money gone for good after World's start: a past payment is Not confirmed, and its status stays unknown", async () => {
	await start({ obligations: { ...money({}), state: { state: "unavailable", reason: "No installed plugin provides obligations." } } }, { moneyStart: 30 });
	await Bun.sleep(60);
	await settled();
	await host!.open(A);
	await settled();
	const payments = list(card(row(A, "Harbor View lease"), "Payments"), "occurrences").items;
	expect(payments[0].suffix).toMatchObject({ text: "Not confirmed", tooltip: "Money isn't available, so World can't tell whether it was paid" });
	expect((await subjects("get", { ids: [id(ids.rent, "2026-12-01")] }))[0].facets.status).toBeUndefined();
});

test("a rent occurrence turns succeeded when Money says it's settled, and its consumers hear its id", async () => {
	const books: Record<string, Book> = {};
	await start({ obligations: money(books) });
	const jan = id(ids.rent, "2027-01-01");
	books[moneyKey(ids.rent, "2027-01-01")] = { state: "open", outstanding: 200_000 };
	expect((await subjects("get", { ids: [jan] }))[0].facets.status.state).toBe("open");
	// Money settles it and signals the key: World asks again and tells its own consumers the occurrence's id.
	books[moneyKey(ids.rent, "2027-01-01")] = { state: "succeeded", outstanding: 0, reason: "Paid on Dec 20, 2026", since: "2026-12-20" };
	const before = host!.serviceNotifies.length;
	await host!.serviceChange("obligations", { ids: [moneyKey(ids.rent, "2027-01-01"), "not-a-world-key"] });
	await settled();
	expect(host!.serviceNotifies.slice(before).map((n) => [n.service, n.ids])).toEqual([["subjects", [jan]]]);
	expect((await subjects("get", { ids: [jan] }))[0].facets).toMatchObject({ status: { state: "succeeded", since: "2026-12-20" }, summary: "Paid on Dec 20, 2026" });
	// Anything may have changed: the schedule occurrences World answers.
	const at = host!.serviceNotifies.length;
	await host!.serviceChange("obligations", { all: true });
	await settled();
	expect(host!.serviceNotifies.slice(at)[0].ids).toEqual(expect.arrayContaining([jan, id(ids.rent, "2026-12-01")]));
});

test("a service interval's due point succeeds when a matching event is logged, and reopens when it's deleted", async () => {
	await start();
	const due = id(ids.service, "2027-08-11");
	expect((await subjects("get", { ids: [due] }))[0].facets.status).toEqual({ state: "open" });
	// Logged early, through OnTrack's recordEvent about the occurrence: it stands for its arrangement.
	const before = host!.serviceNotifies.length;
	const logged = (await host!.call("subjects", "recordEvent", { title: "Car service at Northside Garage", date: "2026-12-19", subjects: [due] }, { caller: { plugin: "ontrack" } })) as any;
	expect(logged.error).toBeUndefined();
	await settled();
	const event = Number(logged.data.id);
	expect(withWorld((w) => w.event(event)!.involved)).toEqual([ids.own]);
	const [done] = await subjects("get", { ids: [due] });
	expect(done.facets).toMatchObject({ status: { state: "succeeded", reason: "Logged on Dec 19, 2026", since: "2026-12-19" }, summary: "Logged on Dec 19, 2026" });
	// Consumers hear the occurrence's id, and the next due point's.
	const told = host!.serviceNotifies.slice(before).flatMap((n) => n.ids ?? []);
	expect(told).toEqual(expect.arrayContaining([due, id(ids.service, "2027-12-19")]));
	expect((await subjects("list", { types: ["occurrence"], query: "car service" })).map((s) => s.name)).toEqual(["Car service 2027"]);
	// The drawer shows it done, and the next due point a year after the event.
	await host!.open(A);
	expect(list(card(row(A, "I own Blue hatchback"), "Services"), "occurrences").items.map((i: any) => [i.id, i.subtitle])).toEqual([
		[due, "Logged on Dec 19, 2026"],
		[id(ids.service, "2027-12-19"), "Due Dec 19, 2027"],
	]);
	expect(list(card(row(A, "I own Blue hatchback"), "Services"), "occurrences").items.map((i: any) => i.suffix.text)).toEqual(["Done", "Upcoming"]);
	// It opens the event that completed it.
	const opened = await host!.event(A, "open-occurrence", { rowId: String(ids.own), item: due });
	expect(opened.navigations).toEqual([{ screen: "events", select: String(event) }]);
	// Deleted: open again; the next due point is gone.
	withWorld((w) => w.deleteEvent(event));
	expect((await subjects("get", { ids: [due, id(ids.service, "2027-12-19")] })).map((s) => [s.id, s.facets.status.state])).toEqual([[due, "open"]]);
});

test("the arrangement drawer shows each occurrence's status, and opens a payment in Money", async () => {
	const books: Record<string, Book> = {};
	await start({ obligations: money(books) });
	Object.assign(books, {
		[moneyKey(ids.rent, "2026-11-01")]: { state: "succeeded", outstanding: 0, reason: "Paid on Nov 2, 2026", since: "2026-11-02" },
		[moneyKey(ids.rent, "2026-12-01")]: { state: "open", outstanding: 150_000, reason: "$500.00 paid, $1,500.00 outstanding" },
		[moneyKey(ids.rent, "2027-01-01")]: { state: "open", outstanding: 200_000 },
	});
	await host!.open(A);
	await settled();
	const terms = card(row(A, "Harbor View lease"), "Payments");
	// Its header sums them up: one overdue, the next due date.
	expect([terms.description, terms.descriptionTone, terms.segments]).toEqual(["1 overdue · next Jan 1, 2027", "danger", [{ color: "green" }, { color: "red" }, { color: "blue" }]]);
	const items = list(terms, "occurrences").items;
	// The terms list each in a few words; "In words", folded away, has them in full.
	expect(list(card(row(A, "Harbor View lease"), "Terms"), "terms").items.map((i: any) => i.subtitle)).toEqual(["$2,000.00 monthly"]);
	expect(card(row(A, "Harbor View lease"), "In words")).toMatchObject({ collapsible: true, children: [{ type: "text", text: expect.stringContaining("Rent: ") }] });
	// Each one's status at a glance as a pill, when it was due and what's paid below, the amount on the right.
	expect(items.map((i: any) => [i.title, i.suffix?.text, i.suffix?.color, i.subtitle, i.meta, i.icon])).toEqual([
		["Rent", "Settled", "success", "Paid on Nov 2, 2026", "$2,000.00", "calendar-clock"],
		["Rent", "Overdue", "danger", "Due Tue, Dec 1 · $500.00 of $2,000.00 paid", "$2,000.00", "calendar-clock"],
		// Nothing paid yet: no "$0 of".
		["Rent", "Due in 13 days", "info", "Due Fri, Jan 1", "$2,000.00", "calendar-clock"],
	]);
	expect(list(terms, "occurrences").open).toBeDefined();
	const opened = await host!.event(A, "open-occurrence", { rowId: String(ids.lease), item: id(ids.rent, "2026-12-01") });
	expect(opened.error).toBeUndefined();
	expect(opened.navigations).toEqual([{ screen: "obligations", select: "ob-2026-12-01", plugin: "money" }]);
	// The car's service: last done (none since Aug) and the next due point.
	const service = list(card(row(A, "I own Blue hatchback"), "Services"), "occurrences").items;
	expect(service.map((i: any) => [i.title, i.subtitle, i.icon])).toEqual([["Car service", "Due Aug 11, 2027", "wrench"]]);
	const refused = await host!.event(A, "open-occurrence", { rowId: String(ids.own), item: id(ids.service, "2027-08-11") });
	expect(refused.error).toContain("isn't done yet");
});

test("on a host without pills, a payment's icon is its status and a reminder's a bell: nothing else would say", async () => {
	await start({}, { caps: CAPS.filter((c) => c !== "ui.cell-suffix") });
	await host!.open(A);
	await settled();
	const lease = row(A, "Harbor View lease");
	expect(list(card(lease, "Payments"), "occurrences").items.map((i: any) => [i.suffix, i.icon])).toEqual([
		[undefined, "circle-help"],
		[undefined, "circle-help"],
		[undefined, "circle-dashed"],
	]);
	expect(list(card(lease, "Reminders"), "reminders").items.map((i: any) => [i.suffix, i.icon])).toEqual([
		[undefined, "bell-off"],
		[undefined, "bell-off"],
	]);
	// The Terms list has no pill to lean on: its icon is the type's on every host.
	expect(list(card(lease, "Terms"), "terms").items.map((i: any) => i.icon)).toEqual(["calendar-clock"]);
});

test("a past payment Money's books don't have is Not in Money, not overdue: it was due before they start, or deleted there", async () => {
	await start({ obligations: money({}) });
	await host!.open(A);
	await settled();
	const payments = card(row(A, "Harbor View lease"), "Payments");
	expect(list(payments, "occurrences").items.map((i: any) => [i.suffix.text, i.suffix.color])).toEqual([
		["Not in Money", "muted"],
		["Not in Money", "muted"],
		["Due in 13 days", "info"],
	]);
	expect(list(payments, "occurrences").items[0].suffix.tooltip).toBe("Money's books don't have this payment, so World can't tell whether it was paid");
	// Nothing says it's unpaid, so the card counts none overdue.
	expect([payments.description, payments.descriptionTone]).toEqual(["next Jan 1, 2027", undefined]);
});

test("without Money, a past payment is Not confirmed, not overdue: nothing can say whether it was paid", async () => {
	await start();
	await host!.open(A);
	await settled();
	const payments = card(row(A, "Harbor View lease"), "Payments");
	expect(list(payments, "occurrences").items.map((i: any) => [i.suffix.text, i.suffix.color, i.icon])).toEqual([
		["Not confirmed", "muted", "calendar-clock"],
		["Not confirmed", "muted", "calendar-clock"],
		["Due in 13 days", "info", "calendar-clock"],
	]);
	expect(list(payments, "occurrences").items[0].suffix.tooltip).toBe("Money isn't available, so World can't tell whether it was paid");
	expect([payments.description, payments.descriptionTone]).toEqual(["next Jan 1, 2027", undefined]);
});

// ── reminders ──

const occurrenceKeys = (made: Made[]) => made.map((m) => (m.subjects[0] as { id?: string }).id ?? m.subjects[0]);

test("Remind me before each rent makes one task per due date in OnTrack, with a link policy, never twice", async () => {
	const made: Made[] = [];
	await start({ obligations: money({}), tasks: ontrack(made) });
	await host!.open(A);
	const lease = String(ids.lease);
	await host!.event(A, "remind", { rowId: lease, item: `term:${ids.rent}` });
	expect(tree(A).dialog.id).toBe("reminder");
	// 5 days before each due date by default.
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	await settled();
	// Dec 19: Jan 1 is 13 days off; Dec 1 is overdue by 18, past the grace and before the reminder was on.
	expect(made).toEqual([]);
	const r = withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!;
	expect(r).toMatchObject({ days: 5, active: true, since: "2026-12-19", tasks: [] });
	// A longer lead: Jan 1's task now.
	await host!.event(A, "remind", { rowId: lease, item: `term:${ids.rent}` });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "20" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	await settled();
	const jan = id(ids.rent, "2027-01-01");
	expect(made).toEqual([
		{
			title: "Pay Rent, Jan 2027",
			subjects: [{ id: jan, policy: { outcomes: ["succeeded", "failed", "canceled"], cancelWhen: ["archived", "deleted", "ended"], due: { date: "due", daysBefore: 0 }, mirror: true } }],
			due: "2027-01-01",
			notes: "From World: Rent, Jan 2027 (Harbor View lease).",
			id: "t142",
			number: 142,
		},
	]);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks).toEqual([{ key: jan, due: "2027-01-01", title: "Pay Rent, Jan 2027", asked: expect.any(Number), policy: true, task: "t142", number: 142 }]);
	// The drawer says so.
	const reminders = card(row(A, "Harbor View lease"), "Reminders");
	expect(list(reminders, "reminders").items[0]).toMatchObject({ id: `term:${ids.rent}`, title: "Rent", subtitle: "20 days before each due date · next: Rent, Jan 2027 → OnTrack #142", icon: "calendar-clock", suffix: { text: "On", icon: "bell-ring" } });
	expect(reminders.children.filter((n: any) => n.type === "text")).toEqual([]);
	// Its period is a typed month, which ToolBelt writes and agents read with its date.
	const raw = (host!.tree(A) as any).children[0].rows.find((r: any) => r.cells.title.text === "Harbor View lease");
	expect(list(card(raw, "Reminders"), "reminders").items[0].subtitle.parts).toContainEqual({ typed: "date", date: "2027-01-01", style: "month" });
	// Runs again (a change, the hourly check, a restart): nothing more.
	withWorld((w) => w.addThing({ name: "Sam", kind: w.kindNamed("Person")!.id }));
	await host!.event(A, "remind", { rowId: lease, item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	host!.close();
	host = undefined;
	await start({ obligations: money({}), tasks: ontrack(made) }, { seed: false });
	expect(made).toHaveLength(1);
	// Days pass: Feb 1 comes within 20 days on Jan 12, and gets its own task.
	clock = Date.parse("2027-01-12T09:00:00");
	host!.close();
	host = undefined;
	await start({ obligations: money({}), tasks: ontrack(made) }, { seed: false });
	expect(occurrenceKeys(made)).toEqual([jan, id(ids.rent, "2027-02-01")]);
});

test("a paid occurrence gets no reminder, and one turned off makes no more tasks and leaves those made", async () => {
	const made: Made[] = [];
	const books: Record<string, Book> = {};
	await start({ obligations: money(books), tasks: ontrack(made) });
	books[moneyKey(ids.rent, "2027-01-01")] = { state: "succeeded", outstanding: 0, reason: "Paid on Dec 18, 2026", since: "2026-12-18" };
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "45" });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	// Jan is paid; Feb 1 is within 45 days.
	expect(occurrenceKeys(made)).toEqual([id(ids.rent, "2027-02-01")]);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "field", { form: "reminder-draft", field: "active", value: false });
	const off = await host!.event(A, "save-reminder", { dialog: "reminder" });
	expect(off.toasts.map((t) => t.text)).toEqual(["Reminder off: Remind me before each Rent"]);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))).toMatchObject({ active: false, tasks: [{ task: "t142" }] });
	expect(list(card(row(A, "Harbor View lease"), "Reminders"), "reminders").items[0]).toMatchObject({ subtitle: "No reminder", suffix: { text: "Off" }, icon: "calendar-clock" });
	clock = Date.parse("2027-02-20T09:00:00");
	host!.close();
	host = undefined;
	await start({ obligations: money(books), tasks: ontrack(made) }, { seed: false });
	expect(made).toHaveLength(1);
	// Turning off one that was never on changes nothing.
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: "ends" });
	await host!.event(A, "field", { form: "reminder-draft", field: "active", value: false });
	expect(await host!.event(A, "save-reminder", { dialog: "reminder" })).toMatchObject({ unchanged: true });
	expect(withWorld((w) => reminderOf(w, ids.lease, "ends"))).toBeUndefined();
});

test("turning a reminder on also reminds about overdue occurrences Money says are unpaid, one task each, and the lease's Tasks card shows them", async () => {
	const made: Made[] = [];
	const books: Record<string, Book> = {
		[moneyKey(ids.rent, "2026-10-01")]: { state: "open", outstanding: 200_000 },
		[moneyKey(ids.rent, "2026-11-01")]: { state: "succeeded", outstanding: 0, reason: "Paid on Nov 3, 2026", since: "2026-11-03" },
		[moneyKey(ids.rent, "2026-12-01")]: { state: "open", outstanding: 50_000 },
	};
	await start({ obligations: money(books), tasks: ontrack(made) });
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	// Dec 19, 5 days before: Dec is unpaid; Nov is paid; Oct 1 is more than 60 days back. Jan isn't within 5 days yet.
	expect(made.map((m) => [occurrenceKeys([m])[0], m.title, m.due])).toEqual([[id(ids.rent, "2026-12-01"), "Pay Rent, Dec 2026", "2026-12-01"]]);
	// The lease's Tasks card lists its occurrences' tasks.
	await host!.open(A);
	await settled();
	const tasks = list(card(row(A, "Harbor View lease"), "Tasks"), "tasks");
	expect(tasks.items.map((i: any) => i.title)).toEqual(["#142 Pay Rent, Dec 2026"]);
	// Another run makes nothing more.
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	expect(made).toHaveLength(1);
});

test("while Money starts, a reminder waits for its answer rather than remind about a payment already made", async () => {
	const made: Made[] = [];
	const books: Record<string, Book> = { [moneyKey(ids.rent, "2027-01-01")]: { state: "succeeded", outstanding: 0, reason: "Paid on Dec 18, 2026", since: "2026-12-18" } };
	withWorldSeeded((w) => setReminder(w, ids.rent, "occurrences", true, 20));
	await start({ obligations: { ...money(books), state: { state: "unavailable", reason: "The plugin allowed to provide obligations isn't running." } }, tasks: ontrack(made) }, { seed: false, moneyStart: 60_000 });
	expect(made).toEqual([]);
	await host!.serviceState("obligations", { state: "available", provider: { id: "money", name: "Money", version: "0.1.0", api: "1.0.0" } });
	await settled();
	// Jan is paid: no task, ever.
	expect(made).toEqual([]);
	// Money there but its books don't know Feb: once Feb is within 20 days, it gets its task.
	clock = Date.parse("2027-01-15T09:00:00");
	host!.close();
	host = undefined;
	await start({ obligations: money(books), tasks: ontrack(made) }, { seed: false });
	expect(occurrenceKeys(made)).toEqual([id(ids.rent, "2027-02-01")]);
});

test("a task asked for but not kept (World stopped) is found in OnTrack, not made again", async () => {
	const made: Made[] = [];
	const jan = id(ids.rent, "2027-01-01");
	// World asked OnTrack, which made it, and stopped before keeping the answer.
	withWorld((w) => {
		seed(w);
		const r = setReminder(w, ids.rent, "occurrences", true, 20);
		w.store.change<ReminderState>(REMINDER, r.id, { tasks: [{ key: jan, due: "2027-01-01", title: "Pay Rent, Jan 2027", asked: clock, pending: true, policy: true }] }, clock);
	});
	made.push({ title: "Pay Rent, Jan 2027", subjects: [{ id: jan }], id: "t77", number: 77 });
	await start({ tasks: ontrack(made) }, { seed: false });
	expect(made).toHaveLength(1);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks).toEqual([{ key: jan, due: "2027-01-01", title: "Pay Rent, Jan 2027", asked: expect.any(Number), policy: true, task: "t77", number: 77 }]);
	// One OnTrack never made is made now.
	made.length = 0;
	withWorld((w) => {
		const r = reminderOf(w, ids.rent, "occurrences")!;
		w.store.change<ReminderState>(REMINDER, r.id, { tasks: [{ key: jan, due: "2027-01-01", title: "Pay Rent, Jan 2027", asked: clock, pending: true }] }, clock);
	});
	host!.close();
	host = undefined;
	await start({ tasks: ontrack(made) }, { seed: false });
	expect(occurrenceKeys(made)).toEqual([jan]);
});

test("OnTrack refusing or not answering: refused ones are tried again, unanswered ones looked for first", async () => {
	const made: Made[] = [];
	let fail: ServiceCallError | undefined = new ServiceCallError("invalid", "subjects[0].policy: unknown date id");
	await start({ tasks: ontrack(made, "1.3.0", () => fail) });
	withWorld((w) => setReminder(w, ids.rent, "occurrences", true, 20));
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	expect(made).toEqual([]);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks).toEqual([]);
	await host!.open(A);
	const reminders = card(row(A, "Harbor View lease"), "Reminders");
	expect(reminders.children.find((n: any) => n.tone === "danger")?.text).toBe("OnTrack didn't make “Pay Rent, Jan 2027”: subjects[0].policy: unknown date id");
	// No answer in time: kept pending, so the next run looks for it before making it.
	fail = new ServiceCallError("timeout", "No answer.");
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks).toMatchObject([{ pending: true }]);
	fail = undefined;
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	expect(made).toHaveLength(1);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks).toMatchObject([{ task: "t142", number: 142 }]);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks[0].pending).toBeUndefined();
});

test("an older OnTrack (tasks before 1.3) gets reminder tasks without a link policy, and the drawer says so", async () => {
	const made: Made[] = [];
	await start({ obligations: money({}), tasks: ontrack(made, "1.2.0") });
	withWorld((w) => setReminder(w, ids.rent, "occurrences", true, 20));
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(ids.lease), item: `term:${ids.rent}` });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	await settled();
	expect(made.map((m) => m.subjects)).toEqual([[id(ids.rent, "2027-01-01")]]);
	expect(withWorld((w) => reminderOf(w, ids.rent, "occurrences"))!.tasks[0].policy).toBe(false);
	const reminders = card(row(A, "Harbor View lease"), "Reminders");
	expect(reminders.children[0]).toMatchObject({ type: "text", tone: "muted", text: expect.stringContaining("without a link") });
});

test("Remind me before is set in the step that adds a term, an arrangement or a document: no second change", async () => {
	const made: Made[] = [];
	await start({ tasks: ontrack(made) });
	await host!.open(A);
	await host!.open(T);
	const fields = (s: string) => tree(s).dialog.children.filter((n: any) => n.type === "form").flatMap((f: any) => f.fields);
	const remind = (s: string) => fields(s).find((f: any) => f.id === "remind");
	// A term with due dates: parking, $50 on the 1st, reminded 20 days before each.
	await host!.event(A, "add-term", { rowId: String(ids.lease) });
	// The lease has its rent, so the person's Add term starts with what a lease usually also has: this is another payment.
	await host!.event(A, "field", { form: "term-type", field: "type", value: "commitment-schedule" });
	expect(remind(A)).toMatchObject({ label: "Remind me before", type: "number", value: null, placeholder: "No reminder", unit: "days", description: "Makes a task in OnTrack that many days before each time it's due." });
	await host!.event(A, "field", { form: "term-head", field: "name", value: "Parking" });
	await host!.event(A, "field", { form: "term-fields", field: "amount", value: { minor: 5_000, currency: "USD" } });
	await host!.event(A, "field", { form: "term-fields", field: "due", value: "2027-01-01" });
	await host!.event(A, "field", { form: "term-notes", field: "remind", value: 400 });
	expect((await host!.event(A, "save-term", { dialog: "term-new" })).error).toContain("Remind me before: a whole number of days from 0 to 366, or empty for no reminder.");
	expect(withWorld((w) => w.terms().map((t) => t.name))).not.toContain("Parking");
	// An agent's number may come as text.
	await host!.event(A, "field", { form: "term-notes", field: "remind", value: "20" });
	const parking = Number(((await host!.event(A, "save-term", { dialog: "term-new" })) as any).data.id);
	expect(withWorld((w) => reminderOf(w, parking, "occurrences"))).toMatchObject({ days: 20, active: true });
	// A type with nothing to be reminded of has no such field; a renewal's is its arrangement's last day to cancel.
	await host!.event(A, "add-term", { rowId: String(ids.lease) });
	await host!.event(A, "field", { form: "term-type", field: "type", value: "identifier" });
	expect(remind(A)).toBeUndefined();
	await host!.event(A, "field", { form: "term-type", field: "type", value: "notice-period" });
	expect(remind(A).description).toBe("Makes a task in OnTrack that many days before the last day to give notice.");
	await host!.event(A, "field", { form: "term-fields", field: "noticeLength", value: 60 });
	await host!.event(A, "field", { form: "term-notes", field: "remind", value: 10 });
	expect((await host!.event(A, "save-term", { dialog: "term-new" })).error).toBeUndefined();
	expect(withWorld((w) => reminderOf(w, ids.lease, "notice-by"))).toMatchObject({ days: 10, active: true });
	// A new arrangement that ends: reminded before its end; without Ends there's nothing to count back from.
	await host!.event(A, "new-arrangement", {});
	await host!.event(A, "field", { form: "arrangement-new-kind-draft", field: "kind", value: "Membership" });
	await host!.event(A, "field", { form: "arrangement-draft", field: "name", value: "Gym membership" });
	await host!.event(A, "field", { form: "arrangement-draft", field: "role1", value: [{ key: String(ids.me) }] });
	await host!.event(A, "field", { form: "arrangement-draft", field: "role2", value: [{ key: String(ids.insurer) }] });
	await host!.event(A, "field", { form: "arrangement-draft", field: "remind", value: 5 });
	expect((await host!.event(A, "save-arrangement", { dialog: "arrangement-new" })).error).toContain("A reminder counts back from Ends");
	expect(withWorld((w) => w.arrangements().length)).toBe(3);
	await host!.event(A, "field", { form: "arrangement-draft", field: "ends", value: "2026-12-22" });
	const membership = Number(((await host!.event(A, "save-arrangement", { dialog: "arrangement-new" })) as any).data.id);
	expect(withWorld((w) => reminderOf(w, membership, "ends"))).toMatchObject({ days: 5, active: true });
	// A document that expires, as it's added; Edit shows the days, and emptying them turns the reminder off.
	await host!.event(T, "add-document", { rowId: String(ids.car) });
	await host!.event(T, "field", { form: "document-draft", field: "path", value: "/tmp/World test/registration.pdf" });
	await host!.event(T, "field", { form: "document-draft", field: "title", value: "Registration" });
	await host!.event(T, "field", { form: "document-draft", field: "remind", value: 30 });
	expect((await host!.event(T, "save-document", { dialog: "document-new" })).error).toContain("A reminder counts back from Expires");
	await host!.event(T, "field", { form: "document-draft", field: "expires", value: "2027-01-10" });
	const registration = Number(((await host!.event(T, "save-document", { dialog: "document-new" })) as any).data.id);
	expect(withWorld((w) => reminderOf(w, registration, "expires"))).toMatchObject({ days: 30, active: true });
	await settled();
	// Each made its task where one was due: the rent-like schedule's first date, the membership's end, the registration's expiry.
	expect(made.map((m) => [m.title, m.due])).toEqual([
		["Pay Parking, Jan 2027", "2027-01-01"],
		["Gym membership ends", "2026-12-22"],
		["Renew Registration", "2027-01-10"],
	]);
	await host!.event(T, "edit-document", { rowId: String(ids.car), list: "documents", item: String(registration) });
	expect(remind(T).value).toBe(30);
	// Saved as it was, nothing changes.
	expect(await host!.event(T, "save-document-edit", { dialog: "document-edit" })).toMatchObject({ unchanged: true });
	await host!.event(T, "edit-document", { rowId: String(ids.car), list: "documents", item: String(registration) });
	await host!.event(T, "field", { form: "document-draft", field: "remind", value: null });
	expect((await host!.event(T, "save-document-edit", { dialog: "document-edit" })).error).toBeUndefined();
	expect(withWorld((w) => reminderOf(w, registration, "expires"))).toMatchObject({ days: 30, active: false });
	// The policy had none: Edit turns one on.
	await host!.event(T, "edit-document", { rowId: String(ids.car), list: "documents", item: String(ids.policy) });
	expect(remind(T).value).toBeNull();
	await host!.event(T, "field", { form: "document-draft", field: "remind", value: 7 });
	await host!.event(T, "save-document-edit", { dialog: "document-edit" });
	expect(withWorld((w) => reminderOf(w, ids.policy, "expires"))).toMatchObject({ days: 7, active: true });
});

test("a service interval, a last day to cancel, an end and a document's expiry each remind as set", async () => {
	const made: Made[] = [];
	await start({ tasks: ontrack(made) });
	await host!.open(A);
	await host!.open(T);
	// The car's service: due Aug 11, 2027; 240 days before is today's window.
	await host!.event(A, "remind", { rowId: String(ids.own), item: `term:${ids.service}` });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "240" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	// The insurance's last day to cancel (Jan 30, 2027), 14 days before by default: not yet; 45: now.
	await host!.event(A, "remind", { rowId: String(ids.insurance), item: "cancel-by" });
	expect(tree(A).dialog).toMatchObject({ id: "reminder", title: "Remind me before the last day to cancel" });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "45" });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	// The lease's end (Dec 31, 2027): 30 days before by default, nothing yet.
	await host!.event(A, "remind", { rowId: String(ids.lease), item: "ends" });
	await host!.event(A, "save-reminder", { dialog: "reminder" });
	// The policy's expiry (Feb 1, 2027): 60 days before.
	await host!.event(T, "remind", { rowId: String(ids.car), item: `expires:${ids.policy}` });
	await host!.event(T, "field", { form: "reminder-draft", field: "days", value: "60" });
	await host!.event(T, "save-reminder", { dialog: "reminder" });
	await settled();
	// An occurrence's task settles with its outcome; an arrangement's or a thing's has no status to follow.
	const policy = (date: string) => ({ ...(date === "due" && { outcomes: ["succeeded", "failed", "canceled"] }), cancelWhen: ["archived", "deleted", "ended"], due: { date, daysBefore: 0 }, mirror: true });
	expect(made.map((m) => [m.title, m.subjects, m.due])).toEqual([
		["Car service 2027", [{ id: id(ids.service, "2027-08-11"), policy: policy("due") }], "2027-08-11"],
		["Cancel Car insurance or let it renew", [{ id: String(ids.insurance), policy: policy("cancel-by") }], "2027-01-30"],
		["Renew Policy", [{ id: String(ids.car), policy: policy(`doc-${ids.policy}-expires`) }], "2027-02-01"],
	]);
	expect(withWorld((w) => reminderOf(w, ids.lease, "ends"))).toMatchObject({ days: 30, active: true, tasks: [] });
	// The thing's drawer says it.
	const expiry = card(row(T, "Blue hatchback"), "Reminders");
	expect(list(expiry, "expiry-reminders").items).toEqual([expect.objectContaining({ id: `expires:${ids.policy}`, title: "Policy expires", suffix: { text: "On", color: "success", icon: "bell-ring" }, meta: "Feb 1", subtitle: "60 days before it expires · next: Policy expires → OnTrack #144", icon: "bell-ring" })]);
	const insurance = list(card(row(A, "Car insurance"), "Reminders"), "reminders").items;
	// The last day to cancel comes from the renewal term: its icon; an end has its own. The pill says On or Off.
	expect(insurance.map((i: any) => [i.id, i.subtitle, i.icon])).toEqual([["cancel-by", "45 days before the last day to cancel · next: Last day to cancel → OnTrack #143", "refresh-cw"]]);
	expect(list(card(row(A, "Harbor View lease"), "Reminders"), "reminders").items.map((i: any) => [i.id, i.icon])).toContainEqual(["ends", "calendar-x"]);
	expect(list(card(row(A, "Harbor View lease"), "Reminders"), "reminders").items.map((i: any) => [i.id, i.subtitle])).toEqual([
		[`term:${ids.rent}`, "No reminder"],
		["ends", "30 days before it ends · next: Ends, task on Dec 1, 2027"],
	]);
	// Days out of range are refused, in the dialog.
	await host!.event(A, "remind", { rowId: String(ids.lease), item: "ends" });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "400" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toContain("0 to 366");
	expect(withWorld((w) => reminderOf(w, ids.lease, "ends"))!.days).toBe(30);
});

test("reminders are kept through an upgrade's data schema, one record per target and kind", async () => {
	await start();
	const r = withWorld((w) => {
		setReminder(w, ids.rent, "occurrences", true, 5);
		setReminder(w, ids.rent, "occurrences", false, 5);
		const again = setReminder(w, ids.rent, "occurrences", true, 7);
		expect(() => setReminder(w, ids.lease, "occurrences", true, 5)).toThrow();
		expect(() => setReminder(w, ids.car, "expires", true, 5)).toThrow();
		expect(() => setReminder(w, ids.rent, "occurrences", true, -1)).toThrow();
		return again;
	});
	expect(r).toMatchObject({ target: ids.rent, for: "occurrences", days: 7, active: true });
	expect(withWorld((w) => w.store.all(REMINDER))).toHaveLength(1);
});

// ── a deposit's money, days of grace, automatic payments and the last day to give notice ──

/**
 * Me rents Elm Court from Robin Vale until Jan 31, 2027: a $3,000 deposit due Dec 28, 2026 and back
 * within 14 days of the end; 30 days' notice to end it, in writing; parking on the 15th, paid by
 * itself and late after 10 days.
 */
const elm = { lease: 0, deposit: 0, notice: 0, parking: 0 };
function seedElm(w: World) {
	const robin = w.addThing({ name: "Robin Vale", kind: w.kindNamed("Person")!.id }).id;
	const lease = w.addArrangement({ kind: w.arrangementKindNamed("Lease")!.id, parties: [[robin], [w.selfId()]], name: "Elm Court lease", starts: "2026-01-01", ends: "2027-01-31" });
	const [landlord, tenant] = w.roles(lease);
	elm.lease = lease.id;
	elm.deposit = w.addTerm({ arrangement: lease.id, type: "deposit", name: "Deposit", fields: { holder: landlord.id, payer: tenant.id, amount: 300_000, currency: "USD", refundable: true, due: "2026-12-28", returnDays: 14 } }).id;
	elm.notice = w.addTerm({ arrangement: lease.id, type: "notice-period", name: "Notice", fields: { length: 30, unit: "days", by: null, purpose: "termination", how: "in writing" } }).id;
	elm.parking = w.addTerm({ arrangement: lease.id, type: "commitment-schedule", name: "Parking", fields: { debtor: tenant.id, creditor: landlord.id, variable: false, amount: 9_000, estimate: null, currency: "USD", recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-15", autopay: true, graceDays: 10, lateFee: "$15" } }).id;
}

test("a deposit's payment and its return are occurrences: in Payments with Money's status, each reminded about by who Me is in it", async () => {
	const made: Made[] = [];
	const books: Record<string, Book> = {};
	withWorldSeeded(seedElm);
	books[moneyKey(elm.deposit, "2026-12-28")] = { state: "open", outstanding: 300_000 };
	await start({ obligations: money(books), tasks: ontrack(made) }, { seed: false });
	// Both within the horizon: the payment on its due date, the return 14 days after the lease ends.
	const all = (await subjects("list", { types: ["occurrence"] })).filter((s) => s.term === String(elm.deposit));
	expect(all.map((s) => [s.id, s.name, s.kindLabel, s.date, s.icon])).toEqual([
		[id(elm.deposit, "2026-12-28"), "Deposit", "Payment due", "2026-12-28", "lock-keyhole"],
		[id(elm.deposit, "2027-02-14"), "Deposit return", "Payment due", "2027-02-14", "lock-keyhole"],
	]);
	for (const s of all) expect(facetsProblem(s.facets)).toBeUndefined();
	expect(all[0].facets).toMatchObject({ status: { state: "open" }, dates: [{ id: "due", date: "2026-12-28", kind: "due" }], summary: "Due in 9 days" });
	// Money is asked by the same keys as a schedule's.
	expect(all[1].facets).toMatchObject({ status: { state: "open", reason: "Not in Money's books" } });
	expect((await subjects("get", { ids: [id(elm.deposit, "2027-02-14"), id(elm.deposit, "2027-02-15")] })).map((s) => s.name)).toEqual(["Deposit return"]);
	await host!.open(A);
	await settled();
	const payments = list(card(row(A, "Elm Court lease"), "Payments"), "occurrences").items.filter((i: any) => i.title.startsWith("Deposit"));
	expect(payments.map((i: any) => [i.title, i.suffix?.text, i.subtitle, i.meta, i.icon])).toEqual([
		["Deposit", "Due in 9 days", "Due Mon, Dec 28", "$3,000.00", "lock-keyhole"],
		["Deposit return", "Upcoming", "Due Sun, Feb 14", "$3,000.00", "lock-keyhole"],
	]);
	// Remind me: Me pays the deposit and is paid its return.
	await host!.event(A, "remind", { rowId: String(elm.lease), item: `term:${elm.deposit}` });
	expect(tree(A).dialog).toMatchObject({ id: "reminder", title: "Remind me before Deposit is due" });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "60" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	await settled();
	expect(made.map((m) => [m.title, (m.subjects[0] as { id: string }).id, m.due])).toEqual([
		["Pay Deposit", id(elm.deposit, "2026-12-28"), "2026-12-28"],
		["Check Deposit return is paid", id(elm.deposit, "2027-02-14"), "2027-02-14"],
	]);
	// Not refundable, or no end to count from: only its payment.
	withWorld((w) => w.changeArrangement(elm.lease, { ends: "" }));
	expect((await subjects("get", { ids: all.map((s) => s.id) })).map((s) => s.name)).toEqual(["Deposit"]);
});

test("within its days of grace a payment is due, not overdue: its pill, the card's header and its summary say until when", async () => {
	const books: Record<string, Book> = {};
	withWorldSeeded(seedElm);
	// Dec 15's parking isn't paid: late after Dec 25, and today is Dec 19. Nov 15's is long late.
	// (The fake Money counts every amount as $2,000: nothing of it paid.)
	books[moneyKey(elm.parking, "2026-11-15")] = { state: "open", outstanding: 200_000 };
	books[moneyKey(elm.parking, "2026-12-15")] = { state: "open", outstanding: 200_000 };
	await start({ obligations: money(books) }, { seed: false });
	await host!.open(A);
	await settled();
	const payments = card(row(A, "Elm Court lease"), "Payments");
	const parking = () => list(card(row(A, "Elm Court lease"), "Payments"), "occurrences").items.filter((i: any) => i.title === "Parking");
	expect(parking().map((i: any) => [i.suffix?.text, i.suffix?.color, i.subtitle])).toEqual([
		["Overdue", "danger", "Due Sun, Nov 15"],
		["Due, late after Dec 25", "warning", "Due Tue, Dec 15"],
		["Due in 27 days", "info", "Due Fri, Jan 15"],
	]);
	expect([payments.description, payments.descriptionTone]).toEqual(["1 overdue · 1 due now · next Dec 28, 2026", "danger"]);
	const [, dec] = (await subjects("list", { types: ["occurrence"] })).filter((s) => s.term === String(elm.parking));
	expect(dec.facets.summary).toBe("Due, late after Dec 25, 2026");
	// The day after its grace it's late.
	host!.close();
	host = undefined;
	clock += 7 * 86_400_000;
	await start({ obligations: money(books) }, { seed: false });
	await host!.open(A);
	await settled();
	expect(parking().map((i: any) => i.suffix?.text).slice(0, 2)).toEqual(["Overdue", "Overdue"]);
	// Overdue since the day after its grace, not since it was due.
	const [nov, late] = (await subjects("list", { types: ["occurrence"] })).filter((s) => s.term === String(elm.parking));
	expect([nov.facets.summary, late.facets.summary]).toEqual(["Overdue since Nov 26, 2026", "Overdue since Dec 26, 2026"]);
});

test("a payment made automatically is checked, not paid: its reminder's task says so", async () => {
	const made: Made[] = [];
	withWorldSeeded(seedElm);
	await start({ obligations: money({}), tasks: ontrack(made) }, { seed: false });
	await host!.open(A);
	await host!.event(A, "remind", { rowId: String(elm.lease), item: `term:${elm.parking}` });
	await host!.event(A, "field", { form: "reminder-draft", field: "days", value: "30" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	await settled();
	expect(made.map((m) => [m.title, m.due])).toEqual([["Check Parking, Jan 2027 was paid", "2027-01-15"]]);
});

test("a notice period's last day to give notice is a date of its arrangement, and reminds 14 days before", async () => {
	const made: Made[] = [];
	withWorldSeeded(seedElm);
	await start({ tasks: ontrack(made) }, { seed: false });
	// The lease ends Jan 31, 2027: 30 days' notice is given by Jan 1.
	const [lease] = await subjects("get", { ids: [String(elm.lease)] });
	expect(lease.facets.dates).toContainEqual({ id: "notice-by", label: "Give notice by", date: "2027-01-01", kind: "deadline" });
	expect(facetsProblem(lease.facets)).toBeUndefined();
	await host!.open(A);
	const reminders = () => list(card(row(A, "Elm Court lease"), "Reminders"), "reminders").items;
	expect(reminders().map((i: any) => [i.id, i.title, i.meta, i.icon])).toContainEqual(["notice-by", "Give notice by", "Jan 1", "hourglass"]);
	await host!.event(A, "remind", { rowId: String(elm.lease), item: "notice-by" });
	expect(tree(A).dialog).toMatchObject({ id: "reminder", title: "Remind me before the last day to give notice" });
	expect((await host!.event(A, "save-reminder", { dialog: "reminder" })).error).toBeUndefined();
	await settled();
	// 13 days ahead: within the 14 it's set to by default.
	expect(made.map((m) => [m.title, m.subjects, m.due])).toEqual([["Give notice on Elm Court lease", [{ id: String(elm.lease), policy: { cancelWhen: ["archived", "deleted", "ended"], due: { date: "notice-by", daysBefore: 0 }, mirror: true } }], "2027-01-01"]]);
	expect(withWorld((w) => reminderOf(w, elm.lease, "notice-by"))).toMatchObject({ days: 14, active: true });
	expect(reminders().find((i: any) => i.id === "notice-by").subtitle).toBe("14 days before the last day to give notice · next: Give notice by → OnTrack #142");
	// Without an end there is no last day: nothing to remind about.
	withWorld((w) => w.changeArrangement(elm.lease, { ends: "" }));
	expect((await host!.event(A, "remind", { rowId: String(elm.lease), item: "notice-by" })).error).toContain("no last day to give notice");
});

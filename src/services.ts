// World's services. It provides `subjects` (the people, things and places, and since 1.1 the
// arrangements and happenings, for other plugins to say what something is about, and to record
// what happened) and uses `tasks` (OnTrack's tasks about
// them). Both contracts are public and versioned: README "For plugin authors" and
// docs/architecture.md "Services".
import { InvalidInput, ServiceCallError, type Context, type ServiceDefinition } from "@toolbelt/sdk";
import { ARRANGEMENTS, HAPPENINGS, SUBJECT_TYPES, THINGS } from "./declared";
import { DATES, localDate, type Arrangement, type Happening, type SubjectType, type Thing, type World } from "./model";
import { Invalid } from "./store";
import { matches } from "./ui";

/** The API World provides `subjects` at. */
export const SUBJECTS_API = "1.2.0";
export const SUBJECTS_LIMIT = 500;
/** The types a subject can be (1.1); 1.0 callers only ever see things. */
export const TYPES = ["thing", "arrangement", "happening"] as const satisfies readonly SubjectType[];

/**
 * A subject as `subjects` answers it. A thing: `kind` is its kind's id in World, `kindLabel` its
 * name. An arrangement (1.1): its kind of arrangement's, and `archived` once it has ended. A
 * happening (1.1): `kind` "", `kindLabel` "Happening" and its `date`. `screen` (1.2): the World screen
 * that shows it, where `id` selects it (`ctx.navigate(screen, { plugin: "world", select: id })`).
 */
export type Subject = { id: string; type: SubjectType; typeLabel: string; name: string; label: string; kind: string; kindLabel: string; icon: string; archived: boolean; self: boolean; date?: string; screen: string };
/** What's coming up about a subject: an arrangement's renewal or end, a document's expiry. */
export type SubjectDate = { what: string; date: string };

const object = (params: unknown): Record<string, unknown> => {
	if (params !== undefined && (typeof params !== "object" || params === null || Array.isArray(params))) throw new InvalidInput("Params must be an object.");
	return (params ?? {}) as Record<string, unknown>;
};
const ids = (v: unknown, field: string): number[] => {
	if (!Array.isArray(v) || v.length > SUBJECTS_LIMIT || !v.every((x) => typeof x === "string" && /^\d+$/.test(x))) throw new InvalidInput(`${field} must be a list of at most ${SUBJECTS_LIMIT} subject ids.`);
	return v.map(Number);
};
const text = (v: unknown, field: string, required = false): string => {
	if (v === undefined && !required) return "";
	if (typeof v !== "string") throw new InvalidInput(`${field} must be text.`);
	return v;
};
const types = (v: unknown): SubjectType[] => {
	if (v === undefined) return ["thing"];
	if (!Array.isArray(v) || !v.length || !v.every((x) => (TYPES as readonly string[]).includes(x))) throw new InvalidInput(`types must be a list of ${TYPES.join(", ")}.`);
	return TYPES.filter((t) => v.includes(t));
};

/** The subjects service, over the running plugin's World. */
export function subjectsService(w: () => World): ServiceDefinition {
	const thingSubject = (t: Thing, labels: Map<number, string>): Subject => ({
		id: String(t.id),
		type: "thing",
		typeLabel: SUBJECT_TYPES.thing,
		name: t.name,
		label: labels.get(t.id) ?? t.name,
		kind: String(t.kind),
		kindLabel: w().kindOf(t).name,
		icon: w().kindOf(t).icon,
		archived: t.archived,
		self: w().isSelf(t),
		screen: THINGS,
	});
	const arrangementSubject = (a: Arrangement, labels: Map<number, string>, arrangements: Map<number, string>): Subject => ({
		id: String(a.id),
		type: "arrangement",
		typeLabel: SUBJECT_TYPES.arrangement,
		name: w().title(a, labels),
		label: arrangements.get(a.id) ?? w().title(a, labels),
		kind: String(a.kind),
		kindLabel: w().arrangementKindOf(a).name,
		icon: w().arrangementKindOf(a).icon,
		archived: w().ended(a),
		self: false,
		screen: ARRANGEMENTS,
	});
	const happeningSubject = (h: Happening, happenings: Map<number, string>): Subject => ({
		id: String(h.id),
		type: "happening",
		typeLabel: SUBJECT_TYPES.happening,
		name: h.title,
		label: happenings.get(h.id) ?? h.title,
		kind: "",
		kindLabel: "Happening",
		icon: "history",
		archived: false,
		self: false,
		date: h.date,
		screen: HAPPENINGS,
	});
	/** What's coming up, soonest first: renewals and ends of the arrangements, expiries of the documents. */
	const dates = (arrangements: Arrangement[], documents: { title: string; expires: string }[], labels: Map<number, string>): SubjectDate[] => {
		const today = localDate(w().now());
		const out: SubjectDate[] = [];
		for (const a of arrangements) {
			const title = w().title(a, labels);
			for (const d of DATES) if (d !== "starts" && a[d] && a[d] >= today) out.push({ what: `${title} ${d === "renews" ? "renews" : "ends"}`, date: a[d] });
		}
		for (const d of documents) if (d.expires && d.expires >= today) out.push({ what: `${d.title} expires`, date: d.expires });
		return out.sort((x, y) => x.date.localeCompare(y.date) || x.what.localeCompare(y.what));
	};
	return {
		methods: {
			list(params) {
				const p = object(params);
				const query = text(p.query, "query");
				const limit = p.limit === undefined ? 200 : p.limit;
				if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > SUBJECTS_LIMIT) throw new InvalidInput(`limit must be a whole number from 1 to ${SUBJECTS_LIMIT}.`);
				if (p.archived !== undefined && typeof p.archived !== "boolean") throw new InvalidInput("archived must be true or false.");
				const wanted = types(p.types);
				const world = w();
				const { thing: labels, arrangement: arrangementLabels, happening: happeningLabels } = world.subjectLabels();
				const found: Subject[] = [];
				if (wanted.includes("thing")) {
					const self = world.selfId();
					const order = new Map(world.kinds().map((k, i) => [k.id, i]));
					const at = (t: Thing) => order.get(t.kind) ?? order.size;
					const things = world
						.things()
						.filter((t) => (p.archived || !t.archived) && matches(t, world.kindOf(t).name, query, t.id === self))
						.sort((a, b) => at(a) - at(b) || Number(b.id === self) - Number(a.id === self) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
					found.push(...things.map((t) => thingSubject(t, labels)));
				}
				if (wanted.includes("arrangement")) {
					const order = new Map(world.arrangementKinds().map((k, i) => [k.id, i]));
					const at = (a: Arrangement) => order.get(a.kind) ?? order.size;
					const all = world
						.arrangements()
						.filter((a) => (p.archived || !world.ended(a)) && hasWords(`${arrangementLabels.get(a.id)}\n${world.arrangementKindOf(a).name}\n${a.assignments.map((x) => labels.get(x.thing) ?? "").join("\n")}\n${a.notes}`, query))
						.sort((x, y) => at(x) - at(y) || (arrangementLabels.get(x.id) ?? "").localeCompare(arrangementLabels.get(y.id) ?? "") || x.id - y.id);
					found.push(...all.map((a) => arrangementSubject(a, labels, arrangementLabels)));
				}
				if (wanted.includes("happening")) {
					const all = world.happenings().filter((h) => hasWords(`${h.title}\n${h.notes}`, query));
					found.push(...all.map((h) => happeningSubject(h, happeningLabels)));
				}
				return { subjects: found.slice(0, limit), total: found.length };
			},
			get(params) {
				const p = object(params);
				const world = w();
				const { thing: labels, arrangement: arrangementLabels, happening: happeningLabels } = world.subjectLabels();
				return {
					subjects: ids(p.ids, "ids").flatMap((id) => {
						const t = world.thing(id);
						if (t) return [{ ...thingSubject(t, labels), dates: dates(world.arrangementsOf(t.id), world.documentsOf(t.id), labels) }];
						const a = world.arrangement(id);
						if (a) return [{ ...arrangementSubject(a, labels, arrangementLabels), dates: dates([a], [], labels) }];
						const h = world.happening(id);
						if (h) return [{ ...happeningSubject(h, happeningLabels), dates: [] }];
						return [];
					}),
				};
			},
			recordHappening(params, _call, ctx) {
				const p = object(params);
				try {
					const h = w().addHappening({ title: text(p.title, "title", true), ...(p.date !== undefined && { date: text(p.date, "date") }), involved: ids(p.subjects ?? [], "subjects"), notes: text(p.notes, "notes") });
					ctx.invalidate();
					return { id: String(h.id) };
				} catch (e) {
					if (e instanceof Invalid) throw new InvalidInput(e.message);
					throw e;
				}
			},
		},
		// World keeps nothing for a caller: a happening one recorded is the person's, like any other.
		forget: () => {},
	};
}

/** Whether every word of `query` is in `text`, ignoring case. */
const hasWords = (text: string, query: string) => {
	const lower = text.toLowerCase();
	return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => lower.includes(w));
};

// ── OnTrack's tasks ─────────────────────────────────────────────────────

/**
 * A task about World's subjects, as `tasks` answers it. `screen` (1.1): the provider's screen that
 * shows it, where `id` selects it; older providers leave it out, and their tasks aren't links.
 */
export type Task = { id: string; number: number; title: string; state: string; stateLabel: string; done: boolean; due: string; subjects: string[]; screen?: string };

/** How long a render waits for the tasks before drawing without them (it draws again when they come). */
export const TASKS_WAIT_MS = 1500;
/** How long an answer is fresh: renders within it don't ask again. */
export const TASKS_FRESH_MS = 2000;
/** How often World asks again while one of its screens is in view: OnTrack doesn't say when its tasks change. */
export const TASKS_POLL_MS = 30_000;

/**
 * The open tasks about World's people and things, asked of the `tasks` provider when a screen
 * draws and kept a moment, so a burst of renders asks once. Never in the way: a slow answer draws
 * when it comes, a failed one says why.
 */
export class Tasks {
	private answer: { at: number; tasks: Task[] } | { at: number; error: string } | undefined;
	private asking: Promise<void> | undefined;

	constructor(
		private readonly now: () => number,
		private readonly invalidate: () => void,
	) {}

	/** Whether World can use `tasks` now; the reason to show when it can't but could. */
	static status(ctx: Context): { available: true } | { available: false; reason?: string } {
		if (!ctx.capabilities.has("services")) return { available: false };
		const s = ctx.services.state("tasks");
		if (s.state === "available") return { available: true };
		return { available: false, ...(s.state === "unauthorized" && { reason: s.reason }) };
	}

	/** A task from the last answer, by its id, to open it where its provider shows it. */
	task(id: string): Task | undefined {
		return this.answer && "tasks" in this.answer ? this.answer.tasks.find((t) => t.id === id) : undefined;
	}

	/** Forget the last answer (the provider changed, or World just made a task). */
	stale() {
		this.answer = undefined;
	}

	/**
	 * Asks again now and draws again if the answer differs from the last one: for when a screen
	 * comes into view and while it stays there, as OnTrack doesn't say when its tasks change.
	 */
	async check(ctx: Context): Promise<void> {
		if (!Tasks.status(ctx).available || this.asking) return;
		const before = JSON.stringify(this.answer && ("tasks" in this.answer ? this.answer.tasks : this.answer.error));
		this.asking = this.ask(ctx).finally(() => (this.asking = undefined));
		await this.asking;
		const after = JSON.stringify(this.answer && ("tasks" in this.answer ? this.answer.tasks : this.answer.error));
		if (after !== before) this.invalidate();
	}

	/** The tasks to draw: asks when the last answer isn't fresh, waiting at most `TASKS_WAIT_MS`. */
	async current(ctx: Context): Promise<{ tasks: Task[] } | { error: string } | undefined> {
		if (!Tasks.status(ctx).available) return undefined;
		if (!this.answer || this.now() - this.answer.at > TASKS_FRESH_MS) {
			const before = this.answer;
			this.asking ??= this.ask(ctx).finally(() => (this.asking = undefined));
			const asked = this.asking.then(() => true);
			const waited = await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), TASKS_WAIT_MS))]);
			// Too slow: draw what there was, and again when the answer comes.
			if (!waited) {
				void asked.then(() => this.invalidate());
				return before && ("tasks" in before ? { tasks: before.tasks } : { error: before.error });
			}
		}
		const a = this.answer;
		return a && ("tasks" in a ? { tasks: a.tasks } : { error: a.error });
	}

	private async ask(ctx: Context) {
		try {
			const r = await ctx.services.call<{ tasks?: unknown }>("tasks", "about", { open: true });
			// A `screen` that isn't text is left out: that task just isn't a link.
			this.answer = { at: this.now(), tasks: Array.isArray(r?.tasks) ? r.tasks.filter(isTask).map(({ screen, ...t }) => ({ ...t, ...(typeof screen === "string" && screen && { screen }) })) : [] };
		} catch (e) {
			const code = e instanceof ServiceCallError ? e.code : "failed";
			this.answer = { at: this.now(), error: code === "timeout" || code === "busy" ? "OnTrack didn't answer in time." : `OnTrack couldn't list its tasks (${code}).` };
		}
	}

	/** Makes a task in OnTrack about some of World's subjects. */
	async create(ctx: Context, task: { title: string; subjects: number[]; due: string; notes: string }): Promise<{ number: number; title: string }> {
		try {
			const r = await ctx.services.call<{ id?: unknown; number?: unknown }>("tasks", "create", { title: task.title, subjects: task.subjects.map(String), ...(task.due && { due: task.due }), ...(task.notes && { notes: task.notes }) });
			this.stale();
			return { number: typeof r?.number === "number" ? r.number : 0, title: task.title };
		} catch (e) {
			if (!(e instanceof ServiceCallError)) throw e;
			const why = e.code === "invalid" ? e.message : e.code === "unauthorized" ? "World isn't allowed to use OnTrack's tasks: allow it in Settings → Plugins → Services." : e.code === "unavailable" ? "OnTrack isn't running." : `OnTrack didn't make it (${e.code}).`;
			throw new InvalidInput(why);
		}
	}
}

const isTask = (t: unknown): t is Task => {
	const x = t as Task;
	return !!x && typeof x.id === "string" && typeof x.number === "number" && typeof x.title === "string" && typeof x.stateLabel === "string" && typeof x.due === "string" && Array.isArray(x.subjects);
};

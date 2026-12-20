// World's services. It provides `subjects` (the people, things and places, for other plugins to say
// what something is about, and to record what happened) and uses `tasks` (OnTrack's tasks about
// them). Both contracts are public and versioned: README "For plugin authors" and
// docs/architecture.md "Services".
import { InvalidInput, ServiceCallError, type Context, type ServiceDefinition } from "@toolbelt/sdk";
import { DATES, localDate, type Thing, type World } from "./model";
import { Invalid } from "./store";
import { matches } from "./ui";

/** The API World provides `subjects` at. */
export const SUBJECTS_API = "1.0.0";
export const SUBJECTS_LIMIT = 500;

/** A person, thing or place as `subjects` answers it; `kind` is its kind's id in World, `kindLabel` its name. */
export type Subject = { id: string; name: string; label: string; kind: string; kindLabel: string; archived: boolean; self: boolean };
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

/** The subjects service, over the running plugin's World. */
export function subjectsService(w: () => World): ServiceDefinition {
	const subject = (t: Thing, labels: Map<number, string>): Subject => ({
		id: String(t.id),
		name: t.name,
		label: labels.get(t.id) ?? t.name,
		kind: String(t.kind),
		kindLabel: w().kindOf(t).name,
		archived: t.archived,
		self: w().isSelf(t),
	});
	/** What's coming up about a thing, soonest first: its arrangements' renewals and ends, its documents' expiries. */
	const dates = (t: Thing, labels: Map<number, string>): SubjectDate[] => {
		const today = localDate(w().now());
		const out: SubjectDate[] = [];
		for (const a of w().arrangementsOf(t.id)) {
			const title = w().title(a, labels);
			for (const d of DATES) if (d !== "starts" && a[d] && a[d] >= today) out.push({ what: `${title} ${d === "renews" ? "renews" : "ends"}`, date: a[d] });
		}
		for (const d of w().documentsOf(t.id)) if (d.expires && d.expires >= today) out.push({ what: `${d.title} expires`, date: d.expires });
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
				const world = w();
				const self = world.selfId();
				const labels = world.labels();
				const order = new Map(world.kinds().map((k, i) => [k.id, i]));
				const at = (t: Thing) => order.get(t.kind) ?? order.size;
				const found = world
					.things()
					.filter((t) => (p.archived || !t.archived) && matches(t, world.kindOf(t).name, query, t.id === self))
					.sort((a, b) => at(a) - at(b) || Number(b.id === self) - Number(a.id === self) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id);
				return { subjects: found.slice(0, limit).map((t) => subject(t, labels)), total: found.length };
			},
			get(params) {
				const p = object(params);
				const world = w();
				const labels = world.labels();
				return {
					subjects: ids(p.ids, "ids").flatMap((id) => {
						const t = world.thing(id);
						return t ? [{ ...subject(t, labels), dates: dates(t, labels) }] : [];
					}),
				};
			},
			recordHappening(params, _call, ctx) {
				const p = object(params);
				try {
					const h = w().addHappening({ title: text(p.title, "title", true), ...(p.date !== undefined && { date: text(p.date, "date") }), things: ids(p.subjects ?? [], "subjects"), notes: text(p.notes, "notes") });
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

// ── OnTrack's tasks ─────────────────────────────────────────────────────

/** A task about World's subjects, as `tasks` 1.0 answers it. */
export type Task = { id: string; number: number; title: string; state: string; stateLabel: string; done: boolean; due: string; subjects: string[] };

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
			this.answer = { at: this.now(), tasks: Array.isArray(r?.tasks) ? r.tasks.filter(isTask) : [] };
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

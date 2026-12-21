// Whether a commitment schedule's occurrence is paid, through Money's `obligations` service
// (optional: docs/architecture.md "Services"). World asks for the keys of the occurrences it answers
// or reminds about, keeps the answers until Money says they changed (or 30 s without its signals),
// and never waits long. An answer stays World's last known one while Money is starting, away or
// slow: only a new answer replaces it. A key World holds no answer for is unknown, never open.
import { ServiceCallError, type Context, type RecordStatusFacet } from "@toolbelt/sdk";

export const OBLIGATIONS = "obligations";
/** How many keys one call names (the service's limit). */
export const OBLIGATIONS_BATCH = 200;
/** How long World waits for Money before answering without it. */
export const OBLIGATIONS_WAIT_MS = 1500;
/** How long an answer is fresh without Money's change signals. */
export const OBLIGATIONS_FRESH_MS = 30_000;
/** How long after World starts it waits for Money to start too before saying Money isn't available. */
export const MONEY_START_MS = 20_000;

/** One occurrence as Money's `status` answers it (Money's docs/architecture.md, "The obligations service"). */
export type Paid = { key: string; status: RecordStatusFacet; amount: number | null; outstanding: number | null; currency: string; decimals: number; due: string; settledOn?: string; screen: string; select: string };

/**
 * What World knows from Money: its last answers (`paid`), the keys it said it keeps nothing for
 * (`absent`), and, when it can't ask now, why (`reason`; `waiting` while World is starting and Money
 * may still come). A key in neither is unknown: nothing says whether it's paid.
 */
export type PaidView = { available: boolean; reason?: string; waiting?: boolean; paid: Map<string, Paid>; absent: Set<string>; error?: string };
/** Nothing known: no Money on this ToolBelt. */
export const NO_PAID: PaidView = { available: false, reason: "Money isn't available", paid: new Map(), absent: new Set() };

const STATES = ["open", "succeeded", "failed", "canceled"];
const isPaid = (x: unknown): x is Paid => {
	const p = x as Paid;
	const amount = (v: unknown) => v === null || Number.isSafeInteger(v);
	return !!p && typeof p.key === "string" && !!p.status && STATES.includes(p.status.state) && amount(p.amount) && amount(p.outstanding) && typeof p.currency === "string" && Number.isInteger(p.decimals) && typeof p.due === "string" && typeof p.screen === "string" && typeof p.select === "string";
};

export class Obligations {
	/** Money's last answer per key, kept while it can't be asked: only a new answer replaces it. */
	private answers = new Map<string, Paid>();
	/** Keys asked for that Money left out: it keeps nothing for them. */
	private unknown = new Set<string>();
	private dirty = new Set<string>();
	private at = new Map<string, number>();
	private error: string | undefined;
	/** World is starting and Money hasn't been there yet: until it comes or the wait ends (`waited`), it's waited for. */
	private waiting = false;

	/** `late`: an answer came after World stopped waiting for it, for these keys. */
	constructor(
		private readonly now: () => number,
		private readonly late: (keys: string[]) => void = () => {},
	) {}

	/** World started: Money starting beside it is waited for, not reported missing, until it comes or `waited`. */
	begin() {
		this.waiting = true;
	}

	/** World stopped waiting for Money to start (`MONEY_START_MS` after starting): from now on, Money not there isn't available. */
	waited() {
		this.waiting = false;
	}

	/** Whether World can ask Money now; the words to say when it can't, and whether it's still waiting for Money to start. */
	status(ctx: Context): { available: true } | { available: false; reason: string; waiting?: boolean } {
		if (!ctx.capabilities.has("services")) return { available: false, reason: "Money isn't available on this ToolBelt" };
		const s = ctx.services.state(OBLIGATIONS);
		if (s.state === "available") {
			this.waiting = false;
			return { available: true };
		}
		if (s.state === "unauthorized") return { available: false, reason: "World isn't allowed to ask Money yet" };
		return { available: false, reason: "Money isn't available", ...(this.waiting && { waiting: true }) };
	}

	/** Money came, went or changed: every answer is asked again, and kept until then. */
	stale() {
		for (const k of [...this.answers.keys(), ...this.unknown]) this.dirty.add(k);
		this.error = undefined;
	}

	/** Money says these keys' answers changed (all without keys): asked again next time. */
	changed(keys: string[] | undefined) {
		for (const k of keys ?? [...this.answers.keys(), ...this.unknown]) this.dirty.add(k);
	}

	private view(status: ReturnType<Obligations["status"]>, keys?: string[]): PaidView {
		const pick = <T>(m: Map<string, T>) => (keys ? new Map(keys.flatMap((k) => (m.has(k) ? [[k, m.get(k)!] as const] : []))) : new Map(m));
		const absent = keys ? new Set(keys.filter((k) => this.unknown.has(k))) : new Set(this.unknown);
		if (!status.available) return { available: false, reason: status.reason, ...(status.waiting && { waiting: true }), paid: pick(this.answers), absent };
		return { available: true, paid: pick(this.answers), absent, ...(this.error && { error: this.error }) };
	}

	/** What Money last said, without asking: for drawing, never in the way. */
	known(ctx: Context): PaidView {
		return this.view(this.status(ctx));
	}

	/** Money's answers for `keys`: asks for those missing, changed or stale, waiting at most `OBLIGATIONS_WAIT_MS`. */
	async paid(ctx: Context, keys: string[]): Promise<PaidView> {
		const status = this.status(ctx);
		if (!status.available) return this.view(status, keys);
		const fresh = (k: string) => ctx.capabilities.has("services.changes") || this.now() - (this.at.get(k) ?? 0) <= OBLIGATIONS_FRESH_MS;
		const need = [...new Set(keys)].filter((k) => this.dirty.has(k) || (!this.answers.has(k) && !this.unknown.has(k)) || !fresh(k));
		if (need.length) {
			const asked = this.ask(ctx, need).then(() => true);
			const waited = await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), OBLIGATIONS_WAIT_MS))]);
			// Too slow: answer with what was known, and say which keys have news once it comes.
			if (!waited) void asked.then(() => this.late(need));
		}
		return this.view(this.status(ctx), keys);
	}

	private async ask(ctx: Context, keys: string[]) {
		for (const k of keys) this.dirty.delete(k);
		try {
			for (let i = 0; i < keys.length; i += OBLIGATIONS_BATCH) {
				const batch = keys.slice(i, i + OBLIGATIONS_BATCH);
				const r = await ctx.services.call<{ items?: unknown }>(OBLIGATIONS, "status", { keys: batch });
				const items = Array.isArray(r?.items) ? r.items.filter(isPaid) : [];
				const at = this.now();
				for (const k of batch) {
					const item = items.find((x) => x.key === k);
					if (item) {
						this.answers.set(k, item);
						this.unknown.delete(k);
					} else {
						this.answers.delete(k);
						this.unknown.add(k);
					}
					this.at.set(k, at);
				}
			}
			this.error = undefined;
		} catch (e) {
			// No answer says nothing about the keys: what was known stays known.
			const code = e instanceof ServiceCallError ? e.code : "failed";
			for (const k of keys) this.dirty.add(k);
			this.error = code === "timeout" || code === "busy" ? "Money didn't answer in time" : `Money couldn't say (${code})`;
		}
	}
}

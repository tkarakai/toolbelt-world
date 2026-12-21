// Whether a commitment schedule's occurrence is paid, through Money's `obligations` service
// (optional: docs/architecture.md "Services"). World asks for the keys of the occurrences it answers
// or reminds about, keeps the answers until Money says they changed (or 30 s without its signals),
// and never waits long: without an answer an occurrence's status is open, saying why.
import { ServiceCallError, type Context, type RecordStatusFacet } from "@toolbelt/sdk";

export const OBLIGATIONS = "obligations";
/** How many keys one call names (the service's limit). */
export const OBLIGATIONS_BATCH = 200;
/** How long World waits for Money before answering without it. */
export const OBLIGATIONS_WAIT_MS = 1500;
/** How long an answer is fresh without Money's change signals. */
export const OBLIGATIONS_FRESH_MS = 30_000;

/** One occurrence as Money's `status` answers it (Money's docs/architecture.md, "The obligations service"). */
export type Paid = { key: string; status: RecordStatusFacet; amount: number | null; outstanding: number | null; currency: string; decimals: number; due: string; settledOn?: string; screen: string; select: string };

/** What World knows from Money: why not when it can't ask, else the answers it has (a key left out: Money keeps nothing for it). */
export type PaidView = { available: false; reason: string } | { available: true; paid: Map<string, Paid>; error?: string };

const STATES = ["open", "succeeded", "failed", "canceled"];
const isPaid = (x: unknown): x is Paid => {
	const p = x as Paid;
	const amount = (v: unknown) => v === null || Number.isSafeInteger(v);
	return !!p && typeof p.key === "string" && !!p.status && STATES.includes(p.status.state) && amount(p.amount) && amount(p.outstanding) && typeof p.currency === "string" && Number.isInteger(p.decimals) && typeof p.due === "string" && typeof p.screen === "string" && typeof p.select === "string";
};

export class Obligations {
	private answers = new Map<string, Paid>();
	/** Keys asked for that Money left out: it keeps nothing for them. */
	private unknown = new Set<string>();
	private dirty = new Set<string>();
	private at = new Map<string, number>();
	private error: string | undefined;

	constructor(private readonly now: () => number) {}

	/** Whether World can ask Money now; the words to say when it can't. */
	static status(ctx: Context): { available: true } | { available: false; reason: string } {
		if (!ctx.capabilities.has("services")) return { available: false, reason: "Money isn't available on this ToolBelt" };
		const s = ctx.services.state(OBLIGATIONS);
		if (s.state === "available") return { available: true };
		if (s.state === "unauthorized") return { available: false, reason: "World isn't allowed to ask Money yet" };
		return { available: false, reason: "Money isn't available" };
	}

	/** Forget every answer (Money came, went or changed). */
	stale() {
		this.answers.clear();
		this.unknown.clear();
		this.dirty.clear();
		this.at.clear();
		this.error = undefined;
	}

	/** Money says these keys' answers changed (all without keys): asked again next time. */
	changed(keys: string[] | undefined) {
		for (const k of keys ?? [...this.answers.keys(), ...this.unknown]) this.dirty.add(k);
	}

	/** What Money last said, without asking: for drawing, never in the way. */
	known(ctx: Context): PaidView {
		const status = Obligations.status(ctx);
		if (!status.available) return status;
		return { available: true, paid: new Map(this.answers), ...(this.error && { error: this.error }) };
	}

	/** Money's answers for `keys`: asks for those missing, changed or stale, waiting at most `OBLIGATIONS_WAIT_MS`. */
	async paid(ctx: Context, keys: string[]): Promise<PaidView> {
		const status = Obligations.status(ctx);
		if (!status.available) return status;
		const fresh = (k: string) => ctx.capabilities.has("services.changes") || this.now() - (this.at.get(k) ?? 0) <= OBLIGATIONS_FRESH_MS;
		const need = [...new Set(keys)].filter((k) => this.dirty.has(k) || (!this.answers.has(k) && !this.unknown.has(k)) || !fresh(k));
		if (need.length) {
			const asked = this.ask(ctx, need).then(() => true);
			await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), OBLIGATIONS_WAIT_MS))]);
		}
		return { available: true, paid: new Map(keys.flatMap((k) => (this.answers.has(k) ? [[k, this.answers.get(k)!] as const] : []))), ...(this.error && { error: this.error }) };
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
			const code = e instanceof ServiceCallError ? e.code : "failed";
			for (const k of keys) this.dirty.add(k);
			this.error = code === "timeout" || code === "busy" ? "Money didn't answer in time" : `Money couldn't say (${code})`;
		}
	}
}

// The balances of the financial accounts linked to World's arrangements in Money, through Money's
// `accounts` service (optional: docs/architecture.md "Services"). Asked when the arrangements
// screen draws, kept until Money says they changed, never in the way.
import { ServiceCallError, type Context } from "@toolbelt/sdk";
import { MONEY_FRESH_MS, MONEY_WAIT_MS } from "./money";

export const ACCOUNTS = "accounts";
/** How many arrangement ids one call names (the service's limit). */
export const ACCOUNTS_BATCH = 100;

/**
 * A linked account as `accounts.linked` answers it: its balances in minor units of `currency`,
 * signed as Money shows them (what a card or a loan owes reads below zero), and where Money shows it.
 */
export type LinkedAccount = { id: number; name: string; kind: string; type: string; chart: string; currency: string; decimals: number; balance: number; cleared: number; archived: boolean; screen: string; select: string };
/** What a screen shows of the linked accounts: nothing when the service can't be used (unless the person could allow it), else the answers it has. */
export type BalancesView = { available: false; reason?: string } | { available: true; linked: Map<string, LinkedAccount[]>; error?: string };
export const NO_BALANCES: BalancesView = { available: false };

const isAccount = (a: unknown): a is LinkedAccount => {
	const x = a as LinkedAccount;
	return !!x && typeof x.name === "string" && typeof x.kind === "string" && typeof x.chart === "string" && typeof x.currency === "string" && Number.isInteger(x.decimals) && Number.isSafeInteger(x.balance) && Number.isSafeInteger(x.cleared) && typeof x.archived === "boolean" && typeof x.screen === "string" && typeof x.select === "string";
};

export class Balances {
	/** Answers by arrangement id; the ids Money said changed since they were asked. */
	private answers = new Map<string, LinkedAccount[]>();
	private dirty = new Set<string>();
	/** The ids being asked now: a change to one while it's on its way asks it again. */
	private pending = new Set<string>();
	private at = 0;
	private error: string | undefined;
	private asking: Promise<void> | undefined;

	constructor(
		private readonly now: () => number,
		private readonly invalidate: () => void,
	) {}

	/** Whether World can use `accounts` now; the reason to show when it can't but could. */
	static status(ctx: Context): { available: true } | { available: false; reason?: string } {
		if (!ctx.capabilities.has("services")) return { available: false };
		const s = ctx.services.state(ACCOUNTS);
		if (s.state === "available") return { available: true };
		return { available: false, ...(s.state === "unauthorized" && { reason: s.reason }) };
	}

	/** A linked account from a kept answer, to open it where Money shows it. */
	account(arrangement: string, index: number): LinkedAccount | undefined {
		return this.answers.get(arrangement)?.[index];
	}

	/** Forget every answer (the provider changed or came back): the next render asks again. */
	stale() {
		this.answers.clear();
		this.dirty.clear();
		this.error = undefined;
	}

	/** Money said some arrangements' answers changed (all of them without ids): asked again, shown as they were until then. */
	changed(ids: string[] | undefined) {
		for (const id of [...this.answers.keys(), ...this.pending]) if (!ids || ids.includes(id)) this.dirty.add(id);
		this.invalidate();
	}

	/** The linked accounts of `ids`: asks for those missing, changed or stale, waiting at most `MONEY_WAIT_MS`. */
	async current(ctx: Context, ids: string[]): Promise<BalancesView> {
		const status = Balances.status(ctx);
		if (!status.available) return status;
		const old = !ctx.capabilities.has("services.changes") && this.now() - this.at > MONEY_FRESH_MS;
		const need = ids.filter((id) => old || !this.answers.has(id) || this.dirty.has(id));
		if (need.length) {
			const asked = this.start(ctx, need).then(() => true);
			const waited = await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), MONEY_WAIT_MS))]);
			// Too slow: draw what there was, and again when the answer comes.
			if (!waited) void asked.then(() => this.invalidate());
		}
		const linked = new Map(ids.flatMap((id) => (this.answers.has(id) ? [[id, this.answers.get(id)!] as const] : [])));
		return { available: true, linked, ...(this.error && { error: this.error }) };
	}

	/** One ask at a time: a render while one is on its way waits for it, then asks for what is still missing. */
	private start(ctx: Context, ids: string[]): Promise<void> {
		const run = async () => {
			if (this.asking) await this.asking;
			const left = ids.filter((id) => !this.answers.has(id) || this.dirty.has(id) || this.now() - this.at > MONEY_FRESH_MS);
			if (left.length) await this.ask(ctx, left);
		};
		const p = run().finally(() => {
			if (this.asking === p) this.asking = undefined;
		});
		this.asking = p;
		return p;
	}

	private async ask(ctx: Context, ids: string[]) {
		// Changes Money reports while this is on its way are asked again next time.
		for (const id of ids) {
			this.dirty.delete(id);
			this.pending.add(id);
		}
		try {
			for (let i = 0; i < ids.length; i += ACCOUNTS_BATCH) {
				const r = await ctx.services.call<{ items?: unknown }>(ACCOUNTS, "linked", { arrangements: ids.slice(i, i + ACCOUNTS_BATCH) });
				for (const item of Array.isArray(r?.items) ? r.items : []) {
					const { arrangement, accounts } = (item ?? {}) as { arrangement?: unknown; accounts?: unknown };
					if (typeof arrangement === "string" && Array.isArray(accounts)) this.answers.set(arrangement, accounts.filter(isAccount));
				}
			}
			this.at = this.now();
			this.error = undefined;
		} catch (e) {
			const code = e instanceof ServiceCallError ? e.code : "failed";
			for (const id of ids) this.dirty.add(id);
			this.error = code === "timeout" || code === "busy" ? "Money didn't answer in time." : `Money couldn't say (${code}).`;
		} finally {
			for (const id of ids) this.pending.delete(id);
		}
	}
}

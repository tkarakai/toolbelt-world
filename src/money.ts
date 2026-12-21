// What Money's books say about World's subjects, through Money's `attributions` service (optional:
// docs/architecture.md "Services"): what was spent on and earned from each thing (as what money was
// for) and each arrangement and happening (as what it was part of) this year, with the latest
// lines. Asked when a screen draws, kept until Money says they changed, never in the way.
import { ServiceCallError, type Context } from "@toolbelt/sdk";
import { localDate } from "./model";

export const ATTRIBUTIONS = "attributions";
/** How many ids one call names (the service's limit). */
export const ATTRIBUTIONS_BATCH = 100;
/** How many of the latest lines a drawer shows. */
export const MONEY_LINES = 3;
/** How long a render waits for Money before drawing without it (it draws again when it comes). */
export const MONEY_WAIT_MS = 1500;
/** How long an answer is fresh without Money's change signals: renders within it don't ask again. */
export const MONEY_FRESH_MS = 30_000;

/** Things count as what money was for; arrangements and happenings as what it was part of. */
export type As = "subject" | "context";
/** A line as `attributions.about` answers it: money in (+) or out (−), and where Money shows its entry. */
export type MoneyLine = { entry: number; date: string; amount: number; counterparty: string; account: string; chart: string; screen: string; select: string };
export type MoneyAbout = { id: string; currency: string; decimals: number; spent: number; earned: number; portions: number; lines: MoneyLine[] };
/** What a screen shows of Money: nothing when it can't be used (unless the person could allow it), else the answers it has. */
export type MoneyView = { available: false; reason?: string } | { available: true; about: Map<string, MoneyAbout>; error?: string };
export const NO_MONEY: MoneyView = { available: false };

const key = (as: As, id: string) => `${as}:${id}`;

const isLine = (l: unknown): l is MoneyLine => {
	const x = l as MoneyLine;
	return !!x && typeof x.date === "string" && Number.isSafeInteger(x.amount) && typeof x.counterparty === "string" && typeof x.account === "string" && typeof x.screen === "string" && typeof x.select === "string";
};
const isAbout = (a: unknown): a is MoneyAbout => {
	const x = a as MoneyAbout;
	return !!x && typeof x.id === "string" && typeof x.currency === "string" && Number.isInteger(x.decimals) && Number.isSafeInteger(x.spent) && Number.isSafeInteger(x.earned) && Number.isInteger(x.portions) && Array.isArray(x.lines);
};

export class Money {
	/** Answers by "as:id", for this year; the ids Money said changed since they were asked. */
	private answers = new Map<string, MoneyAbout>();
	private dirty = new Set<string>();
	/** The "as:id"s being asked now: a change to one while it's on its way asks it again. */
	private pending = new Set<string>();
	private year = "";
	private at = 0;
	private error: string | undefined;
	private asking: Promise<void> | undefined;

	constructor(
		private readonly now: () => number,
		private readonly invalidate: () => void,
	) {}

	/** Whether World can use `attributions` now; the reason to show when it can't but could. */
	static status(ctx: Context): { available: true } | { available: false; reason?: string } {
		if (!ctx.capabilities.has("services")) return { available: false };
		const s = ctx.services.state(ATTRIBUTIONS);
		if (s.state === "available") return { available: true };
		return { available: false, ...(s.state === "unauthorized" && { reason: s.reason }) };
	}

	/** Whether Money says when its answers change, so a kept answer stays good until it does. */
	private static signals(ctx: Context): boolean {
		return ctx.capabilities.has("services.changes");
	}

	/** A line from a kept answer, to open it where Money shows it. */
	line(as: As, id: string, index: number): MoneyLine | undefined {
		return this.answers.get(key(as, id))?.lines[index];
	}

	/** Forget every answer (the provider changed or came back): the next render asks again. */
	stale() {
		this.answers.clear();
		this.dirty.clear();
		this.error = undefined;
	}

	/**
	 * Money said its answers for some ids changed (all of them without ids): they're asked again,
	 * shown as they were until the new answer comes, and the screens draw again.
	 */
	changed(ids: string[] | undefined) {
		for (const k of [...this.answers.keys(), ...this.pending]) if (!ids || ids.includes(k.slice(k.indexOf(":") + 1))) this.dirty.add(k);
		this.invalidate();
	}

	/** This year's answers for `ids` (as `as`): asks for those missing, changed or stale, waiting at most `MONEY_WAIT_MS`. */
	async current(ctx: Context, as: As, ids: string[]): Promise<MoneyView> {
		const status = Money.status(ctx);
		if (!status.available) return status;
		const today = localDate(this.now());
		if (today.slice(0, 4) !== this.year) {
			this.stale();
			this.year = today.slice(0, 4);
		}
		const old = !Money.signals(ctx) && this.now() - this.at > MONEY_FRESH_MS;
		const need = ids.filter((id) => old || !this.answers.has(key(as, id)) || this.dirty.has(key(as, id)));
		if (need.length) {
			const asked = this.start(ctx, as, need).then(() => true);
			const waited = await Promise.race([asked, new Promise<false>((r) => setTimeout(() => r(false), MONEY_WAIT_MS))]);
			// Too slow: draw what there was, and again when the answer comes.
			if (!waited) void asked.then(() => this.invalidate());
		}
		const about = new Map(ids.flatMap((id) => (this.answers.has(key(as, id)) ? [[id, this.answers.get(key(as, id))!] as const] : [])));
		return { available: true, about, ...(this.error && { error: this.error }) };
	}

	/** One ask at a time: a render while one is on its way waits for it, then asks for what is still missing. */
	private start(ctx: Context, as: As, ids: string[]): Promise<void> {
		const run = async () => {
			if (this.asking) await this.asking;
			const left = ids.filter((id) => !this.answers.has(key(as, id)) || this.dirty.has(key(as, id)) || this.now() - this.at > MONEY_FRESH_MS);
			if (left.length) await this.ask(ctx, as, left);
		};
		const p = run().finally(() => {
			if (this.asking === p) this.asking = undefined;
		});
		this.asking = p;
		return p;
	}

	private async ask(ctx: Context, as: As, ids: string[]) {
		const year = this.year;
		// Changes Money reports while this is on its way are asked again next time.
		for (const id of ids) {
			this.dirty.delete(key(as, id));
			this.pending.add(key(as, id));
		}
		try {
			for (let i = 0; i < ids.length; i += ATTRIBUTIONS_BATCH) {
				const r = await ctx.services.call<{ items?: unknown }>(ATTRIBUTIONS, "about", { ids: ids.slice(i, i + ATTRIBUTIONS_BATCH), as, from: `${year}-01-01`, to: `${year}-12-31`, lines: MONEY_LINES });
				if (year !== this.year) return;
				for (const a of Array.isArray(r?.items) ? r.items.filter(isAbout) : []) this.answers.set(key(as, a.id), { ...a, lines: a.lines.filter(isLine) });
			}
			this.at = this.now();
			this.error = undefined;
		} catch (e) {
			const code = e instanceof ServiceCallError ? e.code : "failed";
			for (const id of ids) this.dirty.add(key(as, id));
			this.error = code === "timeout" || code === "busy" ? "Money didn't answer in time." : `Money couldn't say (${code}).`;
		} finally {
			for (const id of ids) this.pending.delete(key(as, id));
		}
	}
}

/** An amount in minor units as money ("€1,240", "€12.50"), without cents when there are none. */
export function moneyWords(minor: number, currency: string, decimals: number): string {
	const value = minor / 10 ** decimals;
	const whole = minor % 10 ** decimals === 0;
	try {
		return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: whole ? 0 : decimals, maximumFractionDigits: whole ? 0 : decimals }).format(value);
	} catch {
		return `${value.toFixed(whole ? 0 : decimals)} ${currency}`;
	}
}

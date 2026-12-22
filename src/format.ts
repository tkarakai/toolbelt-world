// How World writes amounts, dates, numbers and quantities in text it writes itself (term readings,
// reason lines, facet summaries, toasts, refusals, task notes, agents' answers): the SDK's format
// functions with the person's preferences (docs/plugins.md in ToolBelt, "Language & region").
// Screens show typed values instead, which ToolBelt formats. The rule is ToolBelt's: the person's
// region decides how numbers and dates look; a currency gives only its symbol and decimals.
//
// World runs for one person, so the preferences are the plugin's: plugin.ts sets them from
// `ctx.preferences` when it starts and whenever they change (`onPreferences`). Until then, and on
// hosts without the capability, they are the SDK's defaults (US English).
import {
	CURRENCY_CODES,
	currencyOf,
	DEFAULT_PREFERENCES,
	formatDate,
	formatMonth,
	formatMoney,
	formatNumber,
	formatQuantity,
	localToday,
	parseMoney as readMoney,
	parseNumber as sdkParseNumber,
	type DateStyle,
	type Measurement,
	type Money,
	type Preferences,
} from "@toolbelt/sdk";
import { Invalid } from "./store";

let current: Preferences = DEFAULT_PREFERENCES;
/** The person's preferences, as World writes text by them. */
export const preferences = (): Preferences => current;
/** Sets them (plugin.ts, from `ctx.preferences`); tests set their own. */
export function setPreferences(p: Preferences) {
	current = p;
}

/**
 * The day a moment falls on in the person's time zone (`preferences.timeZone`), as `YYYY-MM-DD`:
 * the SDK's `localToday`. World's "today" is this for its clock's now (`World.today`), so overdue,
 * upcoming, reminders and a term's period in effect follow the zone the person picked in Settings.
 */
export const localDate = (at: number) => localToday(current, at);

/** Whole days from `from` to `to` (`YYYY-MM-DD`). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Whether a `YYYY-MM-DD` is a day the calendar has (not Feb 30). */
export function realDate(date: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	const [y, m, d] = date.split("-").map(Number);
	const at = new Date(Date.UTC(y, m - 1, d));
	return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** A local date (`YYYY-MM-DD`) as the person's region writes it: "Mar 3, 2027", "3 Mar 2027". */
export const dateWords = (date: string) => formatDate(date, current);

/**
 * How a date near today reads: without its year when it's within half a year of today, so a date
 * without a year is always the nearest such day (next January's, in December). `weekday` adds the
 * day of the week, for what's coming up ("Mon, Dec 28"); otherwise "day" ("Dec 28", "28 Dec"). Any
 * other date keeps its year ("medium").
 */
export function nearStyle(date: string, today: string, weekday = false): DateStyle {
	return Math.abs(daysBetween(today, date)) <= 182 ? (weekday ? "weekday" : "day") : "medium";
}

/** A date near today in words, without its year ("Dec 16"); any other with it ("Mar 3, 2028"). */
export const nearDateWords = (date: string, today: string) => formatDate(date, current, nearStyle(date, today));

/** A month and its year, a group of events: "December 2026". */
export const monthWords = (date: string) => formatMonth({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) }, true);

/** A currency World can count in: any ISO 4217 code the SDK's table has, by its code (any case). */
export const knownCurrency = (code: unknown): string | undefined => {
	const c = typeof code === "string" ? code.trim().toUpperCase() : "";
	return currencyOf(c) ? c : undefined;
};
/** Every currency a money field offers, `first` first: the SDK's table has at most 200. */
export const currencyChoices = (first: string): string[] => [first, ...CURRENCY_CODES.filter((c) => c !== first)];

/** Minor units as money, by the person's region with the currency's symbol and decimals: "$2,000.00", "2 000,00 USD". */
export const moneyWords = (minor: number, currency: string) => formatMoney({ minor, currency }, current);

/** A number by the person's region: "10,000", "10 000". `decimals` fixes the digits after the mark. */
export const numberWords = (n: number, decimals?: number) => formatNumber(n, current, decimals);

/** How many decimals a number was written with (at most 6): a reading keeps its own precision. */
export const decimalsOf = (n: number) => Math.min(6, (String(n).split(".")[1] ?? "").length);

/**
 * A reading with its unit as it was recorded, its number by the person's region: "84,200 km",
 * "84 200 km". A reading keeps its own unit (an odometer in km reads km wherever the person lives);
 * what World suggests for new ones follows their measurement system (`suggestedUnits`).
 */
export const quantityWords = (value: number, unit: string) => (unit ? formatQuantity({ value, unit, decimals: decimalsOf(value), fixed: true }, current) : numberWords(value));

/** A share in basis points, by the region: 6000 → "60%", 3333 → "33.33%" ("33,33%" in Hungary). */
export const shareWords = (bp: number) => `${formatNumber(bp / 100, current)}%`;

/**
 * An amount as a money field sends it (`{ minor, currency }`), as an agent may give it (digits,
 * "2000.50 EUR", a number), or as people type it in the person's region ("2,000.50", "2.000,50"),
 * in its currency's minor units. Empty is null. A negative amount, an unknown currency, and text
 * that isn't an amount are refused, saying how one is written.
 */
export function readAmount(v: unknown, currency: string, label = "An amount"): { minor: number; currency: string } | null {
	if (v === null || v === undefined || v === "") return null;
	if (typeof v === "object" && v && "minor" in v) {
		const m = v as Money;
		const code = knownCurrency(m.currency);
		if (!code) throw new Invalid(`"${String(m.currency)}" isn't a currency World knows.`);
		if (!Number.isSafeInteger(m.minor)) throw new Invalid(`${label} must be a whole number of ${code}'s smallest unit.`);
		if (m.minor < 0) throw new Invalid(`${label} must be a positive amount.`);
		return { minor: m.minor, currency: code };
	}
	const code = knownCurrency(currency);
	if (!code) throw new Invalid(`"${currency}" isn't a currency World knows.`);
	const written = typeof v === "number" ? String(v) : String(v).trim();
	if (!written) return null;
	// A trailing or leading code names its currency ("2000.50 EUR").
	const named = /^([A-Za-z]{3})\s+(.+)$|^(.+?)\s+([A-Za-z]{3})$/.exec(written);
	const other = named ? knownCurrency(named[1] ?? named[4]) : undefined;
	if (named && !other && /^[A-Z]{3}$/.test(named[1] ?? named[4])) throw new Invalid(`"${named[1] ?? named[4]}" isn't a currency World knows.`);
	const text = other ? (named![2] ?? named![3]) : written;
	const inCode = other ?? code;
	const inDecimals = currencyOf(inCode)!.decimals;
	// An agent's digits ("2000.5") read the same in every region; then the person's own way.
	const plain = /^[+-]?\d+(\.\d+)?$/.test(text) ? readMoney(text, inCode, DEFAULT_PREFERENCES) : null;
	const minor = plain ?? readMoney(text, inCode, current);
	if (minor === null) {
		const example = formatNumber(1234.56, current, inDecimals);
		throw new Invalid(`${label} must be an amount, written as ${example}${inDecimals ? ` (at most ${inDecimals} decimals in ${inCode})` : ` (a whole number in ${inCode})`}: "${written}".`);
	}
	if (minor < 0) throw new Invalid(`${label} must be a positive amount: "${written}".`);
	return { minor, currency: inCode };
}

/** A number as a number field sends it, or as people type it in their region ("84,900", "1 250,5"). Empty is null. */
export function readNumber(v: unknown, label = "A value", decimals?: number): number | null {
	if (v === null || v === undefined || v === "") return null;
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new Invalid(`${label} must be a number.`);
		return v;
	}
	const text = String(v).trim();
	if (!text) return null;
	// An agent's digits ("1250.5") read the same in every region; then the person's own way.
	const plain = /^[+-]?\d+(\.\d+)?$/.test(text) ? sdkParseNumber(text, DEFAULT_PREFERENCES, decimals) : null;
	const n = plain ?? sdkParseNumber(text, current, decimals);
	if (n === null) throw new Invalid(`${label} must be a number, written as ${formatNumber(1234.5, current, decimals ?? 1)}: "${text}".`);
	return n;
}

/** The units World suggests by the person's measurement system: a distance and a weight. */
export const suggestedUnits = (m: Measurement = current.measurement) => (m === "metric" ? { distance: "km", weight: "kg" } : m === "uk" ? { distance: "mi", weight: "kg" } : { distance: "mi", weight: "lb" });

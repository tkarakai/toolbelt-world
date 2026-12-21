// Currencies: the ones World lists, how many decimals each has, and how each is written and read by
// its own conventions (its usual locale): "$2,000.50", "2.000,50 €", "CHF 2'000.50", "2000,50 Ft".
//
// Money (toolbelt-money) keeps an identical copy of CURRENCY_LOCALES and REGION_CURRENCY in its own
// currency module, so an amount reads the same in both plugins: change both copies together.
import { Invalid } from "./store";

/** A supported currency (ISO 4217): its code, its name and its minor units' scale (2: cents). */
export type Currency = { code: string; label: string; scale: number };
export const CURRENCIES: Currency[] = (
	[
		["USD", "US dollar", 2], ["EUR", "Euro", 2], ["GBP", "British pound", 2], ["CAD", "Canadian dollar", 2], ["AUD", "Australian dollar", 2], ["NZD", "New Zealand dollar", 2],
		["CHF", "Swiss franc", 2], ["JPY", "Japanese yen", 0], ["CNY", "Chinese yuan", 2], ["HKD", "Hong Kong dollar", 2], ["SGD", "Singapore dollar", 2], ["KRW", "South Korean won", 0],
		["INR", "Indian rupee", 2], ["SEK", "Swedish krona", 2], ["NOK", "Norwegian krone", 2], ["DKK", "Danish krone", 2], ["ISK", "Icelandic króna", 0], ["PLN", "Polish złoty", 2],
		["CZK", "Czech koruna", 2], ["HUF", "Hungarian forint", 2], ["RON", "Romanian leu", 2], ["BGN", "Bulgarian lev", 2], ["TRY", "Turkish lira", 2], ["UAH", "Ukrainian hryvnia", 2],
		["ILS", "Israeli new shekel", 2], ["AED", "UAE dirham", 2], ["SAR", "Saudi riyal", 2], ["KWD", "Kuwaiti dinar", 3], ["BHD", "Bahraini dinar", 3], ["ZAR", "South African rand", 2],
		["NGN", "Nigerian naira", 2], ["KES", "Kenyan shilling", 2], ["EGP", "Egyptian pound", 2], ["MXN", "Mexican peso", 2], ["BRL", "Brazilian real", 2], ["ARS", "Argentine peso", 2],
		["CLP", "Chilean peso", 0], ["COP", "Colombian peso", 2], ["THB", "Thai baht", 2], ["MYR", "Malaysian ringgit", 2], ["IDR", "Indonesian rupiah", 2], ["PHP", "Philippine peso", 2],
		["VND", "Vietnamese dong", 0], ["TWD", "New Taiwan dollar", 2],
	] as [string, string, number][]
).map(([code, label, scale]) => ({ code, label, scale }));
export const currency = (code: string) => CURRENCIES.find((c) => c.code === code);

/**
 * The locale whose conventions each currency is written by: its symbol and where it goes, its
 * decimal mark and how it groups thousands. Arabic-script locales keep Latin digits (`-u-nu-latn`).
 * A currency not listed is written by the Mac's locale. Money keeps an identical copy.
 */
export const CURRENCY_LOCALES: Record<string, string> = {
	USD: "en-US", EUR: "de-DE", GBP: "en-GB", CAD: "en-CA", AUD: "en-AU", NZD: "en-NZ", CHF: "de-CH", JPY: "ja-JP", CNY: "zh-CN", HKD: "zh-HK", SGD: "en-SG",
	KRW: "ko-KR", INR: "en-IN", SEK: "sv-SE", NOK: "nb-NO", DKK: "da-DK", ISK: "is-IS", PLN: "pl-PL", CZK: "cs-CZ", HUF: "hu-HU", RON: "ro-RO", BGN: "bg-BG",
	TRY: "tr-TR", UAH: "uk-UA", ILS: "he-IL", AED: "ar-AE-u-nu-latn", SAR: "ar-SA-u-nu-latn", KWD: "ar-KW-u-nu-latn", BHD: "ar-BH-u-nu-latn", ZAR: "en-ZA",
	NGN: "en-NG", KES: "en-KE", EGP: "ar-EG-u-nu-latn", MXN: "es-MX", BRL: "pt-BR", ARS: "es-AR", CLP: "es-CL", COP: "es-CO", THB: "th-TH", MYR: "ms-MY",
	IDR: "id-ID", PHP: "en-PH", VND: "vi-VN", TWD: "zh-TW",
};

/** The currency of the region a locale names ("en-GB": GBP), for the currency a new term starts with. Money keeps an identical copy. */
export const REGION_CURRENCY: Record<string, string> = {
	US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", LI: "CHF", JP: "JPY", CN: "CNY", HK: "HKD", SG: "SGD", KR: "KRW", IN: "INR", SE: "SEK", NO: "NOK", DK: "DKK",
	IS: "ISK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", TR: "TRY", UA: "UAH", IL: "ILS", AE: "AED", SA: "SAR", KW: "KWD", ZA: "ZAR", NG: "NGN", KE: "KES", EG: "EGP",
	MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", TH: "THB", MY: "MYR", ID: "IDR", PH: "PHP", VN: "VND", TW: "TWD",
	AT: "EUR", BE: "EUR", CY: "EUR", DE: "EUR", EE: "EUR", ES: "EUR", FI: "EUR", FR: "EUR", GR: "EUR", HR: "EUR", IE: "EUR", IT: "EUR", LT: "EUR", LU: "EUR", LV: "EUR", MT: "EUR", NL: "EUR", PT: "EUR", SI: "EUR", SK: "EUR",
};
/** The currency when nothing says another: no term has one yet and the Mac's region has none World lists. */
export const DEFAULT_CURRENCY = "USD";

/** The listed currency of a locale's region ("en-HU": HUF), or undefined. */
export function regionCurrency(locale: string | undefined): string | undefined {
	if (!locale) return undefined;
	try {
		const code = REGION_CURRENCY[new Intl.Locale(locale).maximize().region ?? ""];
		return code && currency(code) ? code : undefined;
	} catch {
		return undefined;
	}
}

/** The Mac's locale, for currencies CURRENCY_LOCALES doesn't list; the process's until the plugin says (`setMacLocale`). */
let macLocale = Intl.DateTimeFormat().resolvedOptions().locale;
export function setMacLocale(locale: string | undefined) {
	if (!locale) return;
	try {
		macLocale = new Intl.Locale(locale).toString();
	} catch {}
}
/** The locale a currency is written by. */
export const currencyLocale = (code: string) => CURRENCY_LOCALES[code] ?? macLocale;

const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
	const key = `${locale}\n${JSON.stringify(options)}`;
	let f = formats.get(key);
	if (!f) {
		try {
			f = new Intl.NumberFormat(locale, options);
		} catch {
			f = new Intl.NumberFormat("en-US", options);
		}
		formats.set(key, f);
	}
	return f;
}

/** A currency's decimal mark and thousands separator, by its locale: USD "." and ",", EUR "," and ".", CHF "." and "'". */
export function separators(code: string): { decimal: string; group: string } {
	const parts = numberFormat(currencyLocale(code), { useGrouping: true }).formatToParts(1234567.5);
	return { decimal: parts.find((p) => p.type === "decimal")?.value ?? ".", group: parts.find((p) => p.type === "group")?.value ?? "," };
}

/**
 * Minor units as money, by the currency's own conventions: "$2,000", "2.000 €", "CHF 84.50",
 * "¥1,200"; without cents when there are none. `scale` is its decimals (the listed scale, else 2).
 */
export function moneyWords(minor: number, code: string, scale = currency(code)?.scale ?? 2): string {
	const whole = minor % 10 ** scale === 0;
	const value = minor / 10 ** scale;
	try {
		return numberFormat(currencyLocale(code), { style: "currency", currency: code, minimumFractionDigits: whole ? 0 : scale, maximumFractionDigits: whole ? 0 : scale }).format(value);
	} catch {
		return `${value.toFixed(whole ? 0 : scale)} ${code}`;
	}
}

/** A number in a currency's way of writing it, without its symbol: an amount field's placeholder ("2,000" in USD, "2.000" in EUR). */
export const numberWords = (value: number, code: string) => numberFormat(currencyLocale(code), { maximumFractionDigits: 6 }).format(value);

/** Minor units as an amount field shows them to edit, with the currency's decimal mark and no grouping: "2000", "2000.50", "2000,50". */
export function moneyText(minor: number, code: string): string {
	const scale = currency(code)?.scale ?? 2;
	if (!scale) return String(minor);
	const whole = Math.trunc(minor / 10 ** scale);
	const part = minor % 10 ** scale;
	return part ? `${whole}${separators(code).decimal}${String(part).padStart(scale, "0")}` : String(whole);
}

/**
 * An amount as people write it in a currency, read by that currency's conventions, in its minor
 * units, exactly: no floating point, no more decimals than the currency has. In USD "2,000.50",
 * in EUR "2.000,50", in CHF "2'000.50"; spaces and apostrophes group thousands anywhere; a
 * currency's sign or code on either side is fine ("€84", "84 EUR"). The currency's thousands
 * separator must group three digits (two in India's lakhs), so a decimal written the other way
 * ("84.50" in EUR) is refused with how to write it, never read as 8,450. A number (from an agent)
 * is read as it is. Empty is null.
 */
export function parseMoney(v: unknown, code: string, label = "An amount"): number | null {
	const c = currency(code);
	if (!c) throw new Invalid(`"${code}" isn't one of the currencies World knows.`);
	const { decimal, group } = separators(code);
	const written = typeof v === "number" ? String(v) : String(v ?? "").trim();
	if (/[-−]/.test(written)) throw new Invalid(`${label} must be a positive number: "${written}".`);
	// A currency's sign, code or name on either side ("€84", "84 EUR", "2000 Ft").
	let text = written.replace(/[\s\u00a0\u202f'’_]/g, "").replace(/^[^\d.,٫٬]+|[^\d.,٫٬]+$/g, "").replace(/٫/g, ".").replace(/٬/g, ",");
	if (!text) {
		if (!written) return null;
		throw new Invalid(`${label} must be a positive number: "${written}".`);
	}
	// A number keeps its "." as the decimal mark; text follows the currency's.
	const mark = typeof v === "number" ? "." : decimal === "٫" ? "." : decimal;
	const grouping = typeof v === "number" ? "" : group === "٬" ? "," : /[.,]/.test(group) ? group : "";
	const example = moneyText(c.scale ? 84 * 10 ** c.scale + 5 * 10 ** (c.scale - 1) : 2084, code);
	const how = c.scale ? ` In ${c.code} decimals follow "${mark}": write ${example}.` : "";
	if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) throw new Invalid(`${label} must be a positive number: "${written}".`);
	const [whole, ...fraction] = text.split(mark);
	if (fraction.length > 1) throw new Invalid(`${label} must be a number: "${written}".${how}`);
	if (fraction.length && /[^\d]/.test(fraction[0])) throw new Invalid(`${label} must be a number: "${written}".${how}`);
	let digits = whole;
	if (grouping && whole.includes(grouping)) {
		const groups = whole.split(grouping);
		const ok = groups[0].length >= 1 && groups[0].length <= 3 && groups.slice(1).every((g, i, all) => /^\d+$/.test(g) && (g.length === 3 || (code === "INR" && g.length === 2 && i < all.length - 1)));
		if (!ok) throw new Invalid(`${label} must be a number: "${written}".${how}`);
		digits = groups.join("");
	}
	if (!/^\d*$/.test(digits)) throw new Invalid(`${label} must be a number: "${written}".${how}`);
	const decimals = fraction[0] ?? "";
	if (!digits && !decimals) throw new Invalid(`${label} must be a positive number: "${written}".`);
	if (decimals.length > c.scale) throw new Invalid(c.scale ? `${label} has at most ${c.scale} decimals in ${c.code}: "${written}".${how}` : `${label} is a whole number in ${c.code}: "${written}".`);
	const minor = Number(`${digits || "0"}${decimals.padEnd(c.scale, "0")}`);
	if (!Number.isSafeInteger(minor)) throw new Invalid(`${label} is too large.`);
	return minor;
}

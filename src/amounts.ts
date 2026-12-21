// World's amounts: its terms' money in each currency's own way, over currency.ts, the file World
// and Money share byte for byte. Here are World's choices: it lists only currency.ts's currencies,
// refuses negative amounts, writes whole amounts without cents ("$2,000") and an amount field's
// text without grouping ("2000,50"), and turns currency.ts's `AmountError` into its own `Invalid`.
import { AmountError, currencyOf, formatMinor, listedCurrency, readAmount, usableLocale, type Currency } from "./currency";
import { Invalid } from "./store";

export { CURRENCIES, DEFAULT_CURRENCY, regionCurrency } from "./currency";

/** A currency World lists (currency.ts's `CURRENCIES`), by its code. */
export const currency = (code: string): Currency | undefined => listedCurrency(code);

/** The Mac's locale, for currencies currency.ts doesn't list; the process's until the plugin says (`setMacLocale`). */
let macLocale = usableLocale(undefined);
export function setMacLocale(locale: string | undefined) {
	if (locale) macLocale = usableLocale(locale);
}

/** A currency to write an amount in: a listed one, else any code (Money answers in any) in the Mac's locale, with `digits` when given. */
function writtenIn(code: string, digits?: number): Currency {
	const c = currencyOf(code, macLocale) ?? { code, name: code, digits: 2, locale: macLocale };
	return digits === undefined ? c : { ...c, digits };
}

/**
 * Minor units as money, by the currency's own conventions: "$2,000", "2.000 €", "CHF 84.50",
 * "￥1,200"; without cents when there are none. `digits` is its decimals (the listed ones, else the
 * platform's for the code).
 */
export const moneyWords = (minor: number, code: string, digits?: number): string => formatMinor(minor, writtenIn(code, digits), { whole: true });

/** A whole number in a currency's way of writing it, without its symbol: an amount field's placeholder ("2,000" in USD, "2.000" in EUR). */
export const numberWords = (value: number, code: string): string => {
	const c = writtenIn(code);
	return formatMinor(value * 10 ** c.digits, c, { symbol: false, whole: true });
};

/** Minor units as an amount field shows them to edit, with the currency's decimal mark and no grouping: "2000", "2000.50", "2000,50". */
export const moneyText = (minor: number, code: string): string => formatMinor(minor, writtenIn(code), { symbol: false, whole: true, grouping: false });

/**
 * An amount as people write it in a currency, in its minor units, exactly (currency.ts's
 * `readAmount`, as Money reads them): in EUR "2.000,50" and "84,50", and "84.50" is 84.50 too, a
 * single mark of the other kind that can't group being the decimal mark; in USD "2,000.50"; spaces
 * and apostrophes group anywhere; a currency's sign or code on either side is fine. A number (an
 * agent's) is read as it is. Empty is null; a negative amount and a currency World doesn't list are
 * refused.
 */
export function parseMoney(v: unknown, code: string, label = "An amount"): number | null {
	const c = currency(code);
	if (!c) throw new Invalid(`"${code}" isn't one of the currencies World knows.`);
	let read: ReturnType<typeof readAmount>;
	try {
		read = readAmount(v, c, label);
	} catch (e) {
		if (e instanceof AmountError) throw new Invalid(e.message);
		throw e;
	}
	if (!read) return null;
	if (read.sign < 0) throw new Invalid(`${label} must be a positive number: "${String(v).trim()}".`);
	return read.minor;
}

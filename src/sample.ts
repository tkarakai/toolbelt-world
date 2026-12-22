// Fictional people and things a sandboxed profile starts with (ToolBelt's sandbox mode), so a
// developer or a demo sees full screens. Never the person's own data. Amounts are in the person's
// currency and distances and weights in their measurement system, as they were when it was made
// (`sampleFor`): a US profile gets dollars and miles, so Money's sandbox (in dollars) finds the
// sample rent.
import type { Measurement } from "@toolbelt/sdk";

/** Where the sample's amounts say CURRENCY, `sampleFor` puts the person's currency. */
const CURRENCY = "{currency}";

/** People and things, their kinds by name. */
export const SAMPLE: { name: string; kind: string; notes: string }[] = [
	{ name: "Dr. Mira Okafor", kind: "Person", notes: "Family doctor at Lakeside Clinic. Annual checkup in spring." },
	{ name: "Sam Rivera", kind: "Person", notes: "Neighbor; has a spare key." },
	{ name: "Lakeside Clinic", kind: "Organization", notes: "Front desk: 555-0142." },
	{ name: "Harbor Mutual Insurance", kind: "Organization", notes: "Home and car policies." },
	{ name: "Northside Garage", kind: "Organization", notes: "Ask for Theo." },
	{ name: "Cedar Bank", kind: "Organization", notes: "Mortgage lender (fictional)." },
	{ name: "Summit Loan Servicing", kind: "Organization", notes: "Collects the mortgage payments for Cedar Bank (fictional)." },
	{ name: "Harbor Bank", kind: "Organization", notes: "Checking account and credit card (fictional)." },
	{ name: "Maple Street house", kind: "Home", notes: "Furnace serviced every fall. Roof replaced 2019." },
	{ name: "Blue hatchback", kind: "Vehicle", notes: "Oil change every 8,000 {km}. Winter tyres in the garage." },
	{ name: "Pepper", kind: "Pet", notes: "Cat. Vaccinations at Northside Vet." },
		{ name: "Work laptop", kind: "Device", notes: "Warranty until March." },
		{ name: "Harbor View flat", kind: "Home", notes: "Two bedrooms, third floor. Let since 2026." },
		{ name: "Jordan Lee", kind: "Person", notes: "Tenant at Harbor View." },
		{ name: "Priya Shah", kind: "Person", notes: "Tenant at Harbor View." },
	];

	/** Someone in a role: by name, or with a share (percent) and the days it held. */
	export type SampleParty = string | { name: string; share?: number; from?: string; to?: string };

/** Arrangements between them: their kinds by name, and who is in each role by position ("Me" is the person). */
export const SAMPLE_ARRANGEMENTS: { kind: string; parties: SampleParty[][]; name?: string; starts?: string; renews?: string; ends?: string; notes?: string; replaces?: string }[] = [
	{ kind: "Ownership", parties: [[{ name: "Me", share: 100 }], ["Blue hatchback"]], starts: "2021-05-14" },
	{
		kind: "Ownership",
		parties: [
			[
				{ name: "Me", share: 100, to: "2022-12-31" },
				{ name: "Me", share: 50, from: "2023-01-01" },
				{ name: "Sam Rivera", share: 50, from: "2023-01-01" },
			],
			["Maple Street house"],
		],
		starts: "2018-09-01",
		notes: "Sam owns half since 2023 (fictional).",
	},
	{ kind: "Ownership", parties: [[{ name: "Me", share: 100 }], ["Harbor View flat"]], starts: "2019-04-01" },
	{ kind: "Lease", parties: [["Me"], ["Jordan Lee", "Priya Shah"], ["Harbor View flat"]], name: "Harbor View lease", starts: "2026-01-01", renews: "2027-12-31", ends: "2028-12-31", notes: "Two-year lease that can renew for one more year; rent reviewed each March (fictional)." },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Blue hatchback"], ["Me"]], name: "Car insurance 2025", starts: "2025-03-01", ends: "2026-02-28", notes: "Policy HM-2231-A, last year's." },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Blue hatchback"], ["Me"]], name: "Car insurance", starts: "2026-03-01", renews: "2027-03-01", notes: "Policy HM-2231-B.", replaces: "Car insurance 2025" },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Maple Street house"], ["Me", "Sam Rivera"]], name: "Home insurance", renews: "2027-09-01" },
	{ kind: "Care", parties: [["Dr. Mira Okafor", "Lakeside Clinic"], ["Me"]], starts: "2020-01-10" },
	// Family: who Sam is to the person.
	{ kind: "Partnership", parties: [["Me", "Sam Rivera"]], starts: "2022-06-18" },
	{ kind: "Service", parties: [["Northside Garage"], ["Blue hatchback"]], name: "Car servicing", starts: "2021-05-14" },
	// A mortgage: the bank that lent, the two who borrowed, the company that collects the payments, and the house that secures it.
	{ kind: "Loan", parties: [["Cedar Bank"], ["Me", "Sam Rivera"], ["Summit Loan Servicing"], ["Maple Street house"]], name: "Maple Street mortgage", starts: "2018-09-01", ends: "2043-09-01", notes: "Refinanced to a variable rate in 2023 (fictional)." },
	{ kind: "Bank account", parties: [["Harbor Bank"], ["Me"]], name: "Checking account", starts: "2019-06-03" },
	{ kind: "Credit card", parties: [["Harbor Bank"], ["Me"]], name: "Harbor Rewards card", starts: "2022-02-10" },
];

/**
 * Terms of the arrangements, by the arrangement's name: role fields by the role's name (null for
 * none), a field that names another term by that term's name (a payment's loan), amounts in minor
 * units, and each change of its timeline with the day it holds from.
 */
export const SAMPLE_TERMS: { arrangement: string; name: string; type: string; timeline: { from: string; fields: Record<string, unknown> }[] }[] = [
	// A lease: its rent (rising on Mar 1, 2027) and utilities, its deposit, notice and renewal.
	{
		arrangement: "Harbor View lease",
		name: "Rent",
		type: "commitment-schedule",
		timeline: [
			{ from: "", fields: { debtor: "Tenant", creditor: "Landlord", variable: false, amount: 200_000, estimate: null, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01" } },
			{ from: "2027-03-01", fields: { debtor: "Tenant", creditor: "Landlord", variable: false, amount: 210_000, estimate: null, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-01" } },
		],
	},
	{ arrangement: "Harbor View lease", name: "Utilities", type: "commitment-schedule", timeline: [{ from: "", fields: { debtor: "Tenant", creditor: "Landlord", variable: true, amount: null, estimate: 15_000, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2026-01-15" } }] },
	// The deposit comes back within 30 days of the lease's end: its payment and its return are both payments.
	{ arrangement: "Harbor View lease", name: "Deposit", type: "deposit", timeline: [{ from: "", fields: { holder: "Landlord", payer: "Tenant", amount: 400_000, currency: CURRENCY, refundable: true, returnDays: 30, due: "2026-01-01" } }] },
	{ arrangement: "Harbor View lease", name: "Notice", type: "notice-period", timeline: [{ from: "", fields: { length: 2, unit: "months", by: null, purpose: "termination", how: "in writing" } }] },
	{ arrangement: "Harbor View lease", name: "Renewal", type: "renewal", timeline: [{ from: "", fields: { auto: true, months: 12, notice: 60, noticeUnit: "days" } }] },
	{ arrangement: "Car insurance", name: "Premium", type: "commitment-schedule", timeline: [{ from: "", fields: { debtor: "Policyholder", creditor: "Insurer", variable: false, amount: 8_400, estimate: null, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2026-03-01" } }] },
	// A mortgage: the loan, its payment (paid by itself to the servicer, part of it escrow, late after 15 days), and its
	// rate, fixed until a 2023 refinance made it variable.
	{ arrangement: "Maple Street mortgage", name: "Loan", type: "loan", timeline: [{ from: "", fields: { lender: "Lender", borrower: "Borrower", principal: 32_000_000, currency: CURRENCY, disbursed: "2018-09-01", termBy: "months", months: 300, maturity: "", repayment: "amortizing", balloon: null } }] },
	{
		arrangement: "Maple Street mortgage",
		name: "Payment",
		type: "commitment-schedule",
		timeline: [{ from: "", fields: { debtor: "Borrower", creditor: "Servicer", repays: "Loan", variable: false, amount: 224_688, estimate: null, escrow: 45_000, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2018-10-01", autopay: true, graceDays: 15, lateFee: "5% of the payment" } }],
	},
	{
		arrangement: "Maple Street mortgage",
		name: "Interest",
		type: "interest-rate",
		timeline: [
			{ from: "", fields: { on: "borrowing", debtor: "Borrower", creditor: "Lender", rate: "3.85", rateType: "fixed", index: "", quoted: "apr", compounding: "monthly" } },
			{ from: "2023-09-01", fields: { on: "borrowing", debtor: "Borrower", creditor: "Lender", rate: "4.6", rateType: "variable", index: "12-month Euribor + 1.2%", quoted: "apr", compounding: "monthly" } },
		],
	},
	// The car's service, every 12 months or 15,000 km (10,000 mi): its next due point counts from the last Car service.
	{ arrangement: "Car servicing", name: "Servicing", type: "service-interval", timeline: [{ from: "", fields: { what: "Car service", recurrence: { freq: "monthly", interval: 12 }, quantity: "Odometer", every: 15_000, unit: "km", from: "", responsible: "Provider" } }] },
	// The timing belt was never changed: until it is, its interval counts from the day the car was bought.
	{ arrangement: "Car servicing", name: "Timing belt", type: "service-interval", timeline: [{ from: "", fields: { what: "Timing belt", recurrence: { freq: "monthly", interval: 96 }, quantity: "Odometer", every: 150_000, unit: "km", from: "2021-05-14", responsible: "Provider" } }] },
	// A checking account: what the bank pays on its balance, and its numbers (the account number hidden, the routing number not).
	{
		arrangement: "Checking account",
		name: "Interest",
		type: "interest-rate",
		timeline: [{ from: "", fields: { on: "savings", debtor: "Bank", creditor: "Account holder", rate: "1.5", rateType: "variable", index: "", quoted: "apy", compounding: "daily", balanceFrom: 100_000, balanceTo: null, currency: CURRENCY } }],
	},
	{ arrangement: "Checking account", name: "Account number", type: "identifier", timeline: [{ from: "", fields: { value: "4417 2290 6031", hidden: true } }] },
	{ arrangement: "Checking account", name: "Routing number", type: "identifier", timeline: [{ from: "", fields: { value: "000111222", hidden: false } }] },
	// A credit card: its line, its two rates, and its payment, which changes every month.
	{ arrangement: "Harbor Rewards card", name: "Credit line", type: "credit-line", timeline: [{ from: "", fields: { grantor: "Issuer", holder: "Cardholder", limit: 1_000_000, cashLimit: 200_000, currency: CURRENCY, statementDay: 25, dueDay: 20, minimum: "2% of the balance" } }] },
	{ arrangement: "Harbor Rewards card", name: "Purchases", type: "interest-rate", timeline: [{ from: "", fields: { on: "borrowing", debtor: "Cardholder", creditor: "Issuer", rate: "21.99", rateType: "variable", index: "Prime + 13.49%", quoted: "apr", compounding: "daily" } }] },
	{ arrangement: "Harbor Rewards card", name: "Cash advances", type: "interest-rate", timeline: [{ from: "", fields: { on: "borrowing", debtor: "Cardholder", creditor: "Issuer", rate: "26.99", rateType: "variable", index: "Prime + 18.49%", quoted: "apr", compounding: "daily" } }] },
	{ arrangement: "Harbor Rewards card", name: "Payment", type: "commitment-schedule", timeline: [{ from: "", fields: { debtor: "Cardholder", creditor: "Issuer", variable: true, amount: null, estimate: 45_000, currency: CURRENCY, recurrence: { freq: "monthly", interval: 1 }, due: "2022-03-20" } }] },
];

/** What happened to them, by how many days ago and who was involved, by name. */
export const SAMPLE_EVENTS: { title: string; daysAgo: number; things: string[]; arrangements?: string[]; notes?: string }[] = [
	{ title: "Oil change", daysAgo: 12, things: ["Blue hatchback", "Northside Garage"], notes: "At 84,200 {km}. Next one around 92,000 {km}." },
	{ title: "Annual checkup", daysAgo: 40, things: ["Me", "Dr. Mira Okafor", "Lakeside Clinic"], notes: "All fine; bloodwork next year." },
	{ title: "Rabies vaccination", daysAgo: 75, things: ["Pepper"], notes: "Valid three years." },
	{ title: "Furnace serviced", daysAgo: 70, things: ["Maple Street house"] },
	{ title: "Winter tyres on", daysAgo: 30, things: ["Blue hatchback", "Northside Garage"] },
	{ title: "Car service", daysAgo: 130, things: ["Blue hatchback", "Northside Garage"], arrangements: ["Car servicing"], notes: "Full service at 79,800 {km}." },
	{ title: "Windshield claim", daysAgo: 95, things: ["Blue hatchback"], arrangements: ["Car insurance"], notes: "Chip repaired; no excess." },
	{ title: "Bought the work laptop", daysAgo: 280, things: ["Work laptop"], notes: "Receipt in the laptop folder." },
];

/** Readings, by how many days ago. */
export const SAMPLE_MEASUREMENTS: { thing: string; quantity: string; value: number; unit: string; daysAgo: number }[] = [
	{ thing: "Blue hatchback", quantity: "Odometer", value: 76_100, unit: "km", daysAgo: 200 },
	{ thing: "Blue hatchback", quantity: "Odometer", value: 79_800, unit: "km", daysAgo: 130 },
	{ thing: "Blue hatchback", quantity: "Odometer", value: 82_500, unit: "km", daysAgo: 60 },
	{ thing: "Blue hatchback", quantity: "Odometer", value: 84_200, unit: "km", daysAgo: 12 },
	{ thing: "Pepper", quantity: "Weight", value: 4.6, unit: "kg", daysAgo: 400 },
	{ thing: "Pepper", quantity: "Weight", value: 4.3, unit: "kg", daysAgo: 75 },
	{ thing: "Me", quantity: "Weight", value: 72.4, unit: "kg", daysAgo: 40 },
];

/**
 * Document links. With `text`, the file is written into World's own data folder so the link
 * works; without it, the link shows its file as missing.
 */
export const SAMPLE_DOCUMENTS: { thing: string; title: string; file: string; text?: string; expires?: string }[] = [
	{ thing: "Blue hatchback", title: "Car insurance policy", file: "Car insurance policy.txt", text: "Sample policy HM-2231-A (fictional).\n", expires: "2027-03-01" },
	{ thing: "Blue hatchback", title: "Owner's manual", file: "Owner's manual.pdf" },
	{ thing: "Pepper", title: "Vaccination certificate", file: "Pepper vaccinations.txt", text: "Rabies: valid three years (fictional).\n", expires: "2029-10-05" },
];

/** The car's intervals in miles, as people write them: 15,000 km is 10,000 mi. */
const INTERVAL_MILES: Record<number, number> = { 15_000: 10_000, 150_000: 100_000 };
/** Kilometres in a mile, and pounds in a kilogram, for a sample in miles and pounds. */
const KM_PER_MI = 1.609344;
const LB_PER_KG = 2.2046226;

/**
 * The sample as a profile with these preferences gets it: amounts in `currency` (the same numbers:
 * 2,000 a month is rent in dollars, euros or pounds alike), distances in miles where the person's
 * measurement system uses them (the odometer's readings and the car's service, rounded as people
 * write them: 15,000 km is 10,000 mi, 150,000 km is 100,000 mi), weights in pounds in the US.
 */
export function sampleFor(currency: string, measurement: Measurement) {
	const miles = measurement !== "metric";
	const pounds = measurement === "us";
	const km = miles ? "mi" : "km";
	/** A distance in the person's unit, rounded to the nearest hundred in miles. */
	const distance = (v: number) => (miles ? Math.round(v / KM_PER_MI / 100) * 100 : v);
	const words = (text: string) => text.replace(/([\d,]+) \{km\}/g, (_, n: string) => `${distance(Number(n.replace(/,/g, ""))).toLocaleString("en-US")} ${km}`);
	return {
		things: SAMPLE.map((t) => ({ ...t, notes: words(t.notes) })),
		arrangements: SAMPLE_ARRANGEMENTS,
		terms: SAMPLE_TERMS.map((t) => ({
			...t,
			timeline: t.timeline.map((seg) => ({
				...seg,
				fields: {
					...seg.fields,
					...(seg.fields.currency === CURRENCY && { currency }),
					...(seg.fields.unit === "km" && { unit: km, every: miles ? (INTERVAL_MILES[Number(seg.fields.every)] ?? seg.fields.every) : seg.fields.every }),
				},
			})),
		})),
		events: SAMPLE_EVENTS.map((h) => ({ ...h, ...(h.notes && { notes: words(h.notes) }) })),
		measurements: SAMPLE_MEASUREMENTS.map((m) =>
			m.unit === "km" ? { ...m, value: distance(m.value), unit: km } : m.unit === "kg" && pounds ? { ...m, value: Math.round(m.value * LB_PER_KG * 10) / 10, unit: "lb" } : m,
		),
		documents: SAMPLE_DOCUMENTS,
	};
}

// Fictional people and things a sandboxed profile starts with (ToolBelt's sandbox mode), so a
// developer or a demo sees full screens. Never the person's own data.

/** People and things, their kinds by name. */
export const SAMPLE: { name: string; kind: string; notes: string }[] = [
	{ name: "Dr. Mira Okafor", kind: "Person", notes: "Family doctor at Lakeside Clinic. Annual checkup in spring." },
	{ name: "Sam Rivera", kind: "Person", notes: "Neighbor; has a spare key." },
	{ name: "Lakeside Clinic", kind: "Organization", notes: "Front desk: 555-0142." },
	{ name: "Harbor Mutual Insurance", kind: "Organization", notes: "Home and car policies." },
	{ name: "Northside Garage", kind: "Organization", notes: "Ask for Theo." },
	{ name: "Maple Street house", kind: "Home", notes: "Furnace serviced every fall. Roof replaced 2019." },
	{ name: "Blue hatchback", kind: "Vehicle", notes: "Oil change every 8,000 km. Winter tyres in the garage." },
	{ name: "Pepper", kind: "Pet", notes: "Cat. Vaccinations at Northside Vet." },
	{ name: "Work laptop", kind: "Device", notes: "Warranty until March." },
];

/** Arrangements between them: their kinds by name, and who is in each role by position ("Me" is the person). */
export const SAMPLE_ARRANGEMENTS: { kind: string; parties: string[][]; name?: string; starts?: string; renews?: string; ends?: string; notes?: string; replaces?: string }[] = [
	{ kind: "Ownership", parties: [["Me"], ["Blue hatchback"]], starts: "2021-05-14" },
	{ kind: "Ownership", parties: [["Me", "Sam Rivera"], ["Maple Street house"]], starts: "2018-09-01", notes: "Sam owns half since 2023 (fictional)." },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Blue hatchback"], ["Me"]], name: "Car insurance 2025", starts: "2025-03-01", ends: "2026-02-28", notes: "Policy HM-2231-A, last year's." },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Blue hatchback"], ["Me"]], name: "Car insurance", starts: "2026-03-01", renews: "2027-03-01", notes: "Policy HM-2231-B.", replaces: "Car insurance 2025" },
	{ kind: "Insurance", parties: [["Harbor Mutual Insurance"], ["Maple Street house"], ["Me", "Sam Rivera"]], name: "Home insurance", renews: "2027-09-01" },
	{ kind: "Care", parties: [["Dr. Mira Okafor", "Lakeside Clinic"], ["Me"]], starts: "2020-01-10" },
	{ kind: "Service", parties: [["Northside Garage"], ["Blue hatchback"]] },
];

/** What happened to them, by how many days ago and who was involved, by name. */
export const SAMPLE_HAPPENINGS: { title: string; daysAgo: number; things: string[]; arrangements?: string[]; notes?: string }[] = [
	{ title: "Oil change", daysAgo: 12, things: ["Blue hatchback", "Northside Garage"], notes: "At 84,200 km. Next one around 92,000 km." },
	{ title: "Annual checkup", daysAgo: 40, things: ["Me", "Dr. Mira Okafor", "Lakeside Clinic"], notes: "All fine; bloodwork next year." },
	{ title: "Rabies vaccination", daysAgo: 75, things: ["Pepper"], notes: "Valid three years." },
	{ title: "Furnace serviced", daysAgo: 70, things: ["Maple Street house"] },
	{ title: "Winter tyres on", daysAgo: 30, things: ["Blue hatchback", "Northside Garage"] },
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

// Fictional people and things a sandboxed profile starts with (ToolBelt's sandbox mode), so a
// developer or a demo sees full screens. Never the person's own data.
import type { ArrangementType, Kind } from "./model";

export const SAMPLE: { name: string; kind: Kind; notes: string }[] = [
	{ name: "Dr. Mira Okafor", kind: "person", notes: "Family doctor at Lakeside Clinic. Annual checkup in spring." },
	{ name: "Sam Rivera", kind: "person", notes: "Neighbor; has a spare key." },
	{ name: "Lakeside Clinic", kind: "organization", notes: "Front desk: 555-0142." },
	{ name: "Harbor Mutual Insurance", kind: "organization", notes: "Home and car policies." },
	{ name: "Northside Garage", kind: "organization", notes: "Ask for Theo." },
	{ name: "Maple Street house", kind: "home", notes: "Furnace serviced every fall. Roof replaced 2019." },
	{ name: "Blue hatchback", kind: "vehicle", notes: "Oil change every 8,000 km. Winter tyres in the garage." },
	{ name: "Pepper", kind: "pet", notes: "Cat. Vaccinations at Northside Vet." },
	{ name: "Work laptop", kind: "device", notes: "Warranty until March." },
];

/** Arrangements between them, by name ("Me" is the person). */
export const SAMPLE_ARRANGEMENTS: { type: ArrangementType; a: string; b: string; name?: string; starts?: string; renews?: string; ends?: string; notes?: string }[] = [
	{ type: "ownership", a: "Me", b: "Blue hatchback", starts: "2021-05-14" },
	{ type: "ownership", a: "Me", b: "Maple Street house", starts: "2018-09-01" },
	{ type: "insurance", a: "Harbor Mutual Insurance", b: "Blue hatchback", name: "Car insurance", renews: "2027-03-01", notes: "Policy HM-2231-A." },
	{ type: "insurance", a: "Harbor Mutual Insurance", b: "Maple Street house", name: "Home insurance", renews: "2027-09-01" },
	{ type: "care", a: "Dr. Mira Okafor", b: "Me", starts: "2020-01-10" },
	{ type: "service", a: "Northside Garage", b: "Blue hatchback" },
];

/** What happened to them, by how many days ago and who was involved, by name. */
export const SAMPLE_HAPPENINGS: { title: string; daysAgo: number; things: string[]; notes?: string }[] = [
	{ title: "Oil change", daysAgo: 12, things: ["Blue hatchback", "Northside Garage"], notes: "At 84,200 km. Next one around 92,000 km." },
	{ title: "Annual checkup", daysAgo: 40, things: ["Me", "Dr. Mira Okafor", "Lakeside Clinic"], notes: "All fine; bloodwork next year." },
	{ title: "Rabies vaccination", daysAgo: 75, things: ["Pepper"], notes: "Valid three years." },
	{ title: "Furnace serviced", daysAgo: 70, things: ["Maple Street house"] },
	{ title: "Winter tyres on", daysAgo: 30, things: ["Blue hatchback", "Northside Garage"] },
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

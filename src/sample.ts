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

// Fictional people and things a sandboxed profile starts with (ToolBelt's sandbox mode), so a
// developer or a demo sees a full screen. Never the person's own data.
import type { Kind } from "./store";

export const SAMPLE: { name: string; kind: Kind; notes: string }[] = [
	{ name: "Dr. Mira Okafor", kind: "person", notes: "Family doctor at Lakeside Clinic. Annual checkup in spring." },
	{ name: "Sam Rivera", kind: "person", notes: "Neighbor; has a spare key." },
	{ name: "Lakeside Clinic", kind: "organization", notes: "Front desk: 555-0142." },
	{ name: "Harbor Mutual Insurance", kind: "organization", notes: "Home and car policies." },
	{ name: "Maple Street house", kind: "home", notes: "Furnace serviced every fall. Roof replaced 2019." },
	{ name: "Blue hatchback", kind: "vehicle", notes: "Oil change every 8,000 km. Winter tyres in the garage." },
	{ name: "Pepper", kind: "pet", notes: "Cat. Vaccinations at Northside Vet." },
	{ name: "Work laptop", kind: "device", notes: "Warranty until March." },
];

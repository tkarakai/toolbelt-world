// Everything World's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes World's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A thing's fields are set in its drawer, which saves as it changes.
import { declarePlugin, type Facts } from "@toolbelt/sdk";
import { KINDS, type Thing } from "./store";

/** The screen's id in the manifest, and its surface. */
export const SCREEN_ID = "things";
export const SCREEN = `screen:${SCREEN_ID}`;
export const TABLE = "things";
/** The Archive filter's one option. */
export const ARCHIVED = "yes";

export const KIND_CHOICES = KINDS.map((k) => ({ value: k.value, label: k.label }));

/** What a new thing is, for agents: what World keeps, and what goes to OnTrack instead. */
const NAMES = "Its name in the person's words: a person (Dr. Kim), an organization (Acme Insurance), a home (Lake house), a vehicle (Blue Civic), a pet, a device or a place. Something to do about it is a task in OnTrack, not a thing here.";

/** A thing's facts, which its row's actions depend on. A true-or-false fact left out is false. */
export const thingFacts = (t: Pick<Thing, "archived">): Facts => (t.archived ? { archived: true } : {});

export const ui = declarePlugin({
	purpose: "The people, things and places in your life (your car, your home, your doctor, your insurer), each with notes. Tasks about them live in OnTrack.",
	surfaces: {
		[SCREEN]: {
			purpose: "Every person, thing and place, grouped by kind; one's drawer edits its name, kind and notes.",
			filters: {
				kind: { label: "Kind", options: KIND_CHOICES },
				archived: { label: "Archive", options: [{ value: ARCHIVED, label: "Archived" }] },
			},
			tables: {
				[TABLE]: {
					row: "A person, thing or place, titled by its name.",
					facts: { archived: { describe: "Archived: kept, out of the way. The Archive filter shows archived ones only." } },
					forms: ["thing"],
				},
			},
		},
	},
	actions: {
		"new-thing": { effect: "view", label: "New", on: `toolbar:${SCREEN_ID}`, opens: "thing-new", icon: "plus", primary: true, key: "n", describe: "Adds a person, thing or place. It opens the New dialog, whose Save adds it." },
		archive: { effect: "write", label: "Archive", on: `rows:${TABLE}`, when: { archived: false }, icon: "archive", key: "a", revertible: true, describe: "Keeps it, out of the way: it shows only under the Archive filter." },
		unarchive: { effect: "write", label: "Unarchive", on: `rows:${TABLE}`, when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		delete: { effect: "destructive", label: "Delete", on: `rows:${TABLE}`, confirm: "Delete it for good, with its notes and its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good with every revision World kept of it. Archive keeps it instead." },
		save: { effect: "write", describe: "The New dialog's Save: adds the person, thing or place." },
	},
	dialogs: {
		"thing-new": { title: "New", forms: ["thing-draft"], submit: "save" },
	},
	forms: {
		// The drawer's fields, each saved as it changes; ToolBelt records and reverts them.
		thing: {
			effect: "write",
			fields: {
				name: { label: "Name", type: "text" },
				kind: { label: "Kind", type: "select", options: KIND_CHOICES },
				notes: { label: "Notes", type: "textarea", describe: "Markdown notes: what to remember about it." },
			},
		},
		// The New dialog's draft, until Save.
		"thing-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: NAMES },
				kind: { label: "Kind", type: "select", options: KIND_CHOICES, describe: "What it is: person, organization, home, vehicle, pet, device, place or other." },
				notes: { label: "Notes", type: "textarea" },
			},
		},
	},
});

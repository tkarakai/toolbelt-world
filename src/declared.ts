// Everything World's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes World's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
// Things, arrangements and happenings each have a screen.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { ARRANGEMENT_TYPES, KINDS, type Arrangement, type Thing } from "./model";

/** The screens, by manifest id, and their surfaces. */
export const THINGS = "things";
export const ARRANGEMENTS = "arrangements";
export const HAPPENINGS = "happenings";
export const surface = (screen: string) => `screen:${screen}`;
/** The Archive filter's one option. */
export const ARCHIVED = "yes";

export const KIND_CHOICES = KINDS.map((k) => ({ value: k.value, label: k.label }));
export const TYPE_CHOICES = ARRANGEMENT_TYPES.map((t) => ({ value: t.value, label: t.label }));

/** What a new thing is, for agents: what World keeps, and what goes to OnTrack instead. */
const NAMES = "Its name in the person's words: a person (Dr. Kim), an organization (Acme Insurance), a home (Lake house), a vehicle (Blue Civic), a pet, a device or a place. Something to do about it is a task in OnTrack, not a thing here.";
/** The two parties' roles, by kind of arrangement, for agents. */
const ROLES = `Its kind; each names the two parties' roles, first and second: ${ARRANGEMENT_TYPES.map((t) => `${t.value} (${t.a}, ${t.b})`).join(", ")}.`;
const PARTY = (which: "first" | "second") =>
	`The ${which} party, a person or thing in World named by the person's words for it; its role depends on Type (${ARRANGEMENT_TYPES.filter((t) => t.value !== "other").map((t) => `${t.label}: ${which === "first" ? t.a : t.b}`).join(", ")}). The person themselves is Me.`;

/** A thing's facts, which its row's actions depend on. A true-or-false fact left out is false. */
export const thingFacts = (t: Pick<Thing, "archived">, self: boolean, tasks = false): Facts => ({ ...(t.archived && { archived: true }), ...(self && { self: true }), ...(tasks && { tasks: true }) });
/** An arrangement's facts: whether OnTrack's tasks can be used, and whether it has a date to renew by. */
export const arrangementFacts = (a: Pick<Arrangement, "renews" | "ends">, tasks: boolean): Facts => ({ ...(tasks && { tasks: true }), ...((a.renews || a.ends) && { dated: true }) });
/** What the tasks facts say, for agents. */
const TASKS_FACT = "World can use OnTrack's tasks (the person allowed it): its drawer lists the tasks about it and offers Make a task.";

/** What happened, for agents: a past fact, not a plan. */
const HAPPENED = "What happened, in a few words (Oil change, Rabies vaccination, Bought a new laptop). Only something that happened: something to do later is a task in OnTrack.";
const INVOLVED = "The people and things it happened to or involved, each by the person's words for it; the person themselves is Me.";

let things: () => VocabularyEntry[] = () => [];
/** Whose things the vocabularies list: the running plugin's (plugin.ts binds it when it starts). */
export const bindThings = (read: () => VocabularyEntry[]) => void (things = read);

export const ui = declarePlugin({
	purpose: "The people, things and places in your life (your car, your home, your doctor), with notes, the arrangements between them and what happened to them. Tasks live in OnTrack.",
	surfaces: {
		[surface(THINGS)]: {
			purpose: "Every person, thing and place, grouped by kind; one's drawer edits its name, kind and notes and lists its arrangements, documents, measurements and what happened to it.",
			filters: {
				kind: { label: "Kind", options: KIND_CHOICES },
				archived: { label: "Archive", options: [{ value: ARCHIVED, label: "Archived" }] },
			},
			tables: {
				things: {
					row: "A person, thing or place, titled by its name. Me is the person.",
					facts: {
						archived: { describe: "Archived: kept, out of the way. The Archive filter shows archived ones only." },
						self: { describe: "It is Me, the person: it can't be archived or deleted." },
						tasks: { describe: TASKS_FACT },
					},
					forms: ["thing"],
					lists: {
						measurements: { label: "Measurements", item: "A reading: what was measured, its value with its unit, and the day", describe: "Newest first. The drawer's Add measurement adds one." },
						documents: { label: "Documents", item: "A link to one of the person's files: its title, path and expiry", describe: "World links to files where they are and never copies, moves or changes them. The drawer's Add document adds one." },
					},
				},
			},
		},
		[surface(ARRANGEMENTS)]: {
			purpose: "Arrangements: continuing relationships between two people or things (who insures, owns, employs or cares for what), with their dates.",
			filters: { type: { label: "Kind", options: TYPE_CHOICES } },
			tables: {
				arrangements: {
					row: "An arrangement, titled by its own name or how it reads (Harbor Mutual insures Blue hatchback).",
					facts: { tasks: { describe: TASKS_FACT }, dated: { describe: "It has a renewal or end date." } },
					forms: ["arrangement"],
				},
			},
		},
		[surface(HAPPENINGS)]: {
			purpose: "Happenings: what happened and when (an oil change, a vaccination, a purchase), newest first, grouped by month, with who and what it involved.",
			tables: {
				happenings: { row: "Something that happened, titled by what happened.", forms: ["happening"] },
			},
		},
	},
	actions: {
		// ── People & things ──
		"new-thing": { effect: "view", label: "New", on: `toolbar:${THINGS}`, opens: "thing-new", icon: "plus", primary: true, key: "n", describe: "Adds a person, thing or place. It opens the New dialog, whose Save adds it." },
		archive: { effect: "write", label: "Archive", on: "rows:things", when: { archived: false, self: false }, icon: "archive", key: "a", revertible: true, describe: "Keeps it, out of the way: it shows only under the Archive filter." },
		unarchive: { effect: "write", label: "Unarchive", on: "rows:things", when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		delete: { effect: "destructive", label: "Delete", on: "rows:things", when: { self: false }, confirm: "Delete it for good, with its notes, measurements, document links and history? The files stay where they are. Arrangements and happenings it is part of lose it.", icon: "trash-2", tone: "destructive", describe: "Deletes it for good with every revision World kept of it, its measurements and its document links (the files stay); arrangements and happenings it is part of lose it. Archive keeps it instead." },
		save: { effect: "write", describe: "The New dialog's Save: adds the person, thing or place." },
		// Following an arrangement in a thing's drawer: the person's way around their screens.
		"open-arrangement": { effect: "view", agent: false, label: "Open", on: "details:things", icon: "arrow-up-right" },
		"add-measurement": { effect: "view", label: "Add measurement", on: "details:things", opens: "measurement-new", icon: "ruler", describe: "Records a reading of something about it: an odometer, a weight, a meter. It opens the Add measurement dialog, whose Save adds it." },
		"save-measurement": { effect: "write", describe: "The Add measurement dialog's Save: adds the reading." },
		"delete-measurement": { effect: "destructive", label: "Delete", on: "items:measurements", confirm: "Delete this measurement for good?", icon: "trash-2", tone: "destructive" },
		"add-document": { effect: "view", label: "Add document", on: "details:things", opens: "document-new", icon: "file-plus", describe: "Links one of the person's files to it (a policy, a manual, a receipt), where the file is. It opens the Add document dialog, whose Save adds the link." },
		"save-document": { effect: "write", describe: "The Add document dialog's Save: adds the link." },
		"open-document": { effect: "external", label: "Open", on: "items:documents", icon: "external-link", describe: "Opens the file in its app on the person's Mac." },
		"reveal-document": { effect: "external", label: "Show in Finder", on: "items:documents", icon: "folder-open", describe: "Shows the file in Finder." },
		"edit-document": { effect: "view", label: "Edit", on: "items:documents", opens: "document-edit", icon: "pencil", describe: "Changes the link's path, title, expiry or notes. It opens the Edit document dialog, whose Save changes it." },
		"save-document-edit": { effect: "write", describe: "The Edit document dialog's Save: changes the link." },
		"remove-document": { effect: "destructive", label: "Remove", on: "items:documents", confirm: "Remove this link? The file stays where it is.", icon: "unlink", tone: "destructive", describe: "Removes the link; the file stays where it is." },
		"make-task": { effect: "view", label: "Make a task", on: "details:things", when: { tasks: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task about it in OnTrack (World keeps no tasks of its own). It opens the Make a task dialog, whose Save makes it." },
		"save-task": { effect: "external", describe: "The Make a task dialog's Save: makes the task in OnTrack, about the people and things in About." },
		// ── Arrangements ──
		"new-arrangement": { effect: "view", label: "New arrangement", on: `toolbar:${ARRANGEMENTS}`, opens: "arrangement-new", icon: "plus", primary: true, key: "n", describe: "Adds an arrangement between two people or things. It opens the New arrangement dialog, whose Save adds it." },
		"delete-arrangement": { effect: "destructive", label: "Delete", on: "rows:arrangements", confirm: "Delete this arrangement for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good. An arrangement that has ended can keep its end date instead." },
		"save-arrangement": { effect: "write", describe: "The New arrangement dialog's Save: adds the arrangement." },
		"open-party": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"make-renewal-task": { effect: "view", label: "Make a renewal task", on: "details:arrangements", when: { tasks: true, dated: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task in OnTrack to renew it, due when it renews (or ends), about its parties. It opens the Make a task dialog, filled in, whose Save makes it." },
		// ── Happenings ──
		"new-happening": { effect: "view", label: "New happening", on: `toolbar:${HAPPENINGS}`, opens: "happening-new", icon: "plus", primary: true, key: "n", describe: "Records something that happened. It opens the New happening dialog, whose Save adds it." },
		"log-happening": { effect: "view", label: "Log a happening", on: "details:things", opens: "happening-new", icon: "plus", describe: "Records something that happened to this person or thing (an oil change, a checkup). It opens the New happening dialog with it in Involved, whose Save adds it. A value for Involved replaces that list, so name this one there too." },
		"delete-happening": { effect: "destructive", label: "Delete", on: "rows:happenings", confirm: "Delete this happening for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good." },
		"save-happening": { effect: "write", describe: "The New happening dialog's Save: adds the happening." },
		"open-happening": { effect: "view", agent: false, label: "Open", on: "details:things", icon: "arrow-up-right" },
		"open-involved": { effect: "view", agent: false, label: "Open", on: "details:happenings", icon: "arrow-up-right" },
	},
	dialogs: {
		"thing-new": { title: "New", forms: ["thing-draft"], submit: "save" },
		"arrangement-new": { title: "New arrangement", forms: ["arrangement-draft"], submit: "save-arrangement" },
		"happening-new": { title: "New happening", forms: ["happening-draft"], submit: "save-happening" },
		"measurement-new": { title: "Add measurement", forms: ["measurement-draft"], submit: "save-measurement" },
		"document-new": { title: "Add document", forms: ["document-draft"], submit: "save-document" },
		"document-edit": { title: "Edit document", forms: ["document-draft"], submit: "save-document-edit" },
		"task-new": { title: "Make a task", forms: ["task-draft"], submit: "save-task" },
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
		arrangement: {
			effect: "write",
			fields: {
				// The drawer's heading: how it reads when it has no name of its own.
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231); without one it reads as its kind says." },
				type: { label: "Kind", type: "select", options: TYPE_CHOICES, describe: ROLES },
				// Labeled by the kind's roles ("Insurer", "Insured").
				a: { label: "{a}", type: "combobox", options: { vocabulary: "things" }, describe: PARTY("first") },
				b: { label: "{b}", type: "combobox", options: { vocabulary: "things" }, describe: PARTY("second") },
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false, describe: "When it next renews or comes up for renewal." },
				ends: { label: "Ends", type: "datetime", time: false, describe: "When it ends or ended; after that it shows under Ended." },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"arrangement-draft": {
			effect: "view",
			fields: {
				type: { label: "Kind", type: "select", options: TYPE_CHOICES, describe: ROLES },
				a: { label: "{a}", type: "combobox", options: { vocabulary: "things" }, describe: PARTY("first") },
				b: { label: "{b}", type: "combobox", options: { vocabulary: "things" }, describe: PARTY("second") },
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231)." },
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false },
				ends: { label: "Ends", type: "datetime", time: false },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		happening: {
			effect: "write",
			fields: {
				title: { label: "What happened", type: "text", describe: HAPPENED },
				date: { label: "When", type: "datetime", time: false, describe: "The day it happened: today or earlier." },
				things: { label: "Involved", type: "tags", keys: { vocabulary: "involved" }, describe: INVOLVED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"happening-draft": {
			effect: "view",
			fields: {
				title: { label: "What happened", type: "text", describe: HAPPENED },
				date: { label: "When", type: "datetime", time: false, describe: "The day it happened: today or earlier. Today unless set." },
				things: { label: "Involved", type: "tags", keys: { vocabulary: "involved" }, describe: INVOLVED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"measurement-draft": {
			effect: "view",
			fields: {
				quantity: { label: "What was measured", type: "text", describe: "What the reading is of, in the person's words: Odometer, Weight, Tyre tread, Electricity meter. One it has had before keeps its spelling and unit." },
				value: { label: "Value", type: "text", describe: "The number read: 84,900 or 4.2." },
				unit: { label: "Unit", type: "text", describe: "Its unit (km, kg, mm, kWh); left empty, the unit it had last." },
				date: { label: "When", type: "datetime", time: false, describe: "The day it was read: today or earlier. Today unless set." },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"document-draft": {
			effect: "view",
			fields: {
				path: { label: "File", type: "text", describe: "The file's full path on the person's Mac (/Users/…/policy.pdf or ~/Documents/policy.pdf). World links to it where it is and never copies it." },
				title: { label: "Title", type: "text", describe: "What to call it (Car insurance policy); the file's name unless set." },
				expires: { label: "Expires", type: "datetime", time: false, describe: "When what it proves runs out (a passport, a policy, a warranty), if it does." },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"task-draft": {
			effect: "view",
			fields: {
				title: { label: "Task", type: "text", describe: "What to do, in a few words (Renew the car insurance)." },
				due: { label: "Due", type: "datetime", time: false, describe: "When it's due, if it is." },
				about: { label: "About", type: "tags", keys: { vocabulary: "involved" }, describe: "The people and things it's about; OnTrack shows them on the task." },
				notes: { label: "Notes", type: "textarea", describe: "Becomes the task's description." },
			},
		},
	},
	vocabularies: {
		things: { describe: "The people, things and places in World, by name; Me is the person", entries: () => things() },
		involved: { describe: "The people, things and places a happening can involve, by name; Me is the person", entries: () => things().map((e) => ({ ...e, flag: true })) },
	},
});

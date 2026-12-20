// Everything World's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes World's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
// Things, arrangements and happenings each have a screen.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { MAX_ROLES, PARTICIPATIONS, type Arrangement, type Thing } from "./model";

/** The screens, by manifest id, and their surfaces. */
export const THINGS = "things";
export const ARRANGEMENTS = "arrangements";
export const HAPPENINGS = "happenings";
/** The settings screens: the kinds of things, and of arrangement. */
export const KINDS = "kinds";
export const ARRANGEMENT_KINDS = "arrangement-kinds";
export const surface = (screen: string) => `screen:${screen}`;
/** The Archive filter's one option. */
export const ARCHIVED = "yes";

/** An arrangement's role slots: its roles' pill fields, `role1` to `role6`, each shown while it has that many roles. */
export const ROLE_SLOTS = Array.from({ length: MAX_ROLES }, (_, i) => `role${i + 1}`);

/** What a new thing is, for agents: what World keeps, and what goes to OnTrack instead. */
const NAMES = "Its name in the person's words: a person (Dr. Kim), an organization (Acme Insurance), a home (Lake house), a vehicle (Blue Civic), a pet, a device or a place. Something to do about it is a task in OnTrack, not a thing here.";
const KIND = 'What it is, as the "kind" tag: one of the person\'s kinds (Vocabulary "kind-tag"), or a new kind\'s name, which adds that kind.';
const ARRANGEMENT_KIND = 'Its kind, as the "kind" tag: one of the person\'s kinds of arrangement (Vocabulary "arrangement-kind-tag"), or a new one\'s name, which adds it without roles. Changing it later keeps the arrangement\'s own roles.';
const ROLE = (n: number) =>
	`Who or what is in its ${["first", "second", "third", "fourth", "fifth", "sixth"][n]} role, labelled with the role's name (Insurer, Insured, Owner…; the row's map line shows them), as tags of people and things in World by the person's words for them; the person themselves is Me. Setting it says who is in that role now: one taken out has ended (or is deleted when added today), one added starts today.`;
const LINK = (what: string) => `${what}, by the person's words for it (Vocabulary "arrangements"), or "" for none.`;

/** A thing's facts, which its row's actions depend on. A true-or-false fact left out is false. */
export const thingFacts = (t: Pick<Thing, "archived">, self: boolean, tasks = false): Facts => ({ ...(t.archived && { archived: true }), ...(self && { self: true }), ...(tasks && { tasks: true }) });
/** How many role slots show: role1 … roleN true. */
export const roleFacts = (roles: number): Facts => Object.fromEntries(ROLE_SLOTS.slice(0, Math.min(roles, MAX_ROLES)).map((r) => [r, true]));
/** An arrangement's facts: OnTrack's tasks, a date to renew by, its role slots, and whether it can take another role. */
export const arrangementFacts = (a: Pick<Arrangement, "renews" | "ends" | "roles">, tasks: boolean): Facts => ({
	...(tasks && { tasks: true }),
	...((a.renews || a.ends) && { dated: true }),
	...roleFacts(a.roles.length),
	...(a.roles.length >= MAX_ROLES && { full: true }),
});
/** A kind's or kind of arrangement's facts: whether anything is of it, and where it is in the order. */
export const kindFacts = (used: boolean, first: boolean, last: boolean, full = false): Facts => ({ ...(used && { used: true }), ...(first && { first: true }), ...(last && { last: true }), ...(full && { full: true }) });
/** What the tasks facts say, for agents. */
const TASKS_FACT = "World can use OnTrack's tasks (the person allowed it): its drawer lists the tasks about it and offers Make a task.";
const ROLE_FACTS = Object.fromEntries(ROLE_SLOTS.map((r, i) => [r, { describe: `It has a ${["first", "second", "third", "fourth", "fifth", "sixth"][i]} role: field ${r} shows.` }]));

/** What happened, for agents: a past fact, not a plan. */
const HAPPENED = "What happened, in a few words (Oil change, Rabies vaccination, Bought a new laptop). Only something that happened: something to do later is a task in OnTrack.";
const INVOLVED = "The people, things and arrangements it happened to or involved, as tags: key thing for a person or thing, key arrangement for an arrangement, each by its name in Vocabulary; the person themselves is Me. A value replaces the whole list.";
/** What a task's About is, for agents. */
const ABOUT = "What the task is about, as tags: key thing for a person or thing, arrangement for an arrangement, happening for something that happened, each by its name in Vocabulary; the person is Me. OnTrack shows them on the task.";

/** What the vocabularies read from the running plugin's data (plugin.ts binds them when it starts). */
export type Lists = {
	things: () => VocabularyEntry[];
	kinds: () => VocabularyEntry[];
	arrangementKinds: () => VocabularyEntry[];
	arrangements: () => VocabularyEntry[];
	happenings: () => VocabularyEntry[];
};
let lists: Lists = { things: () => [], kinds: () => [], arrangementKinds: () => [], arrangements: () => [], happenings: () => [] };
/** The keys of a field that takes things and arrangements (and happenings, for About): a key per type, each by its labels. */
export const SUBJECT_TYPES = { thing: "Person or thing", arrangement: "Arrangement", happening: "Happening" } as const;
const typeEntry = (type: keyof typeof SUBJECT_TYPES, entries: VocabularyEntry[]): VocabularyEntry => ({ id: type, label: SUBJECT_TYPES[type], values: entries.map((e) => e.label) });
export const bindLists = (read: Lists) => void (lists = read);
/** The icons' tag entry. */
let iconValues: string[] = [];
export const bindIcons = (icons: string[]) => void (iconValues = icons);

const ROLE_FIELDS = Object.fromEntries(ROLE_SLOTS.map((r, i) => [r, { label: `{${r}}`, type: "tags" as const, keys: { vocabulary: "involved" }, when: { [r]: true }, describe: ROLE(i) }]));
const KIND_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The kind's name (Vehicle), as a thing's Kind reads." },
	plural: { label: "Group", type: "text" as const, describe: "What People & things calls a group of them (Vehicles); the name when empty." },
	color: { label: "Color", type: "color" as const },
	icon: { label: "Icon", type: "tags" as const, keys: { vocabulary: "icon-tag" }, describe: 'Its icon, as the "icon" tag: one of the icons in Vocabulary "icon-tag".' },
};
const ARRANGEMENT_KIND_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The kind's name (Insurance)." },
	verb: { label: "Reads as", type: "text" as const, describe: 'How an arrangement of it reads between its first and second roles\' people and things, a verb ("insures": Harbor Mutual insures Blue hatchback). Empty: it reads as its kind and its parties.' },
	color: { label: "Color", type: "color" as const },
	icon: KIND_FIELDS.icon,
};
const TEMPLATE_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The role's name (Insurer, Tenant, Guarantor)." },
	participation: { label: "Place", type: "select" as const, options: PARTICIPATIONS, describe: "Participant: one of its parties (an insurer, a tenant). Subject: what it's about (the car insured, the house leased)." },
	kinds: { label: "Takes", type: "tags" as const, keys: { vocabulary: "kind-flags" }, describe: "The kinds of thing it takes; any when empty." },
};

export const ui = declarePlugin({
	purpose: "The people, things and places in your life (your car, your home, your doctor), with notes, the arrangements between them and what happened to them. Tasks live in OnTrack.",
	surfaces: {
		[surface(THINGS)]: {
			purpose: "Every person, thing and place, grouped by kind; one's drawer edits its name, kind and notes and lists its arrangements, documents, measurements and what happened to it.",
			filters: {
				kind: { label: "Kind", options: { vocabulary: "kinds" } },
				archived: { label: "Archive", options: [{ value: ARCHIVED, label: "Archived" }] },
			},
			tables: {
				things: {
					row: "A person, thing or place, titled by its name. Me is the person (found by \"me\" too).",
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
			purpose: "Arrangements: continuing relationships between people and things (who insures, owns, employs or cares for what), each with its roles and who is in them, its dates, and what it replaces or is part of.",
			filters: { kind: { label: "Kind", options: { vocabulary: "arrangement-kinds" } } },
			tables: {
				arrangements: {
					row: "An arrangement, titled by its own name or how it reads (Harbor Mutual insures Blue hatchback).",
					facts: { tasks: { describe: TASKS_FACT }, dated: { describe: "It has a renewal or end date." }, ...ROLE_FACTS, full: { describe: `It has ${MAX_ROLES} roles, the most.` } },
					forms: ["arrangement"],
					lists: {
						roles: { label: "Roles", item: "A role: its name, and whether a participant or the subject", describe: "Its own roles, copied from its kind when it was made; Add role adds one. A role someone is or was in can't be removed." },
						assignments: { label: "People & things", item: "<role>: <person or thing>, from and until", describe: "Who or what is or was in each role, with its dates (empty: from the arrangement's start, and still). The role fields set who is in them now; Edit dates corrects when." },
					},
				},
			},
		},
		[surface(HAPPENINGS)]: {
			purpose: "Happenings: what happened and when (an oil change, a vaccination, a purchase), newest first, grouped by month, with who and what it involved.",
			tables: {
				happenings: { row: "Something that happened, titled by what happened.", facts: { tasks: { describe: TASKS_FACT } }, forms: ["happening"] },
			},
		},
		[surface(KINDS)]: {
			purpose: "Settings: the kinds of people, things and places (Person, Vehicle), each with a color and an icon, in the order People & things groups them.",
			tables: {
				kinds: {
					row: "A kind of person, thing or place, titled by its name.",
					facts: { used: { describe: "Some things are of it: deleting it moves them to another kind." }, first: { describe: "It is first." }, last: { describe: "It is last." } },
					forms: ["kind"],
				},
			},
		},
		[surface(ARRANGEMENT_KINDS)]: {
			purpose: "Settings: the kinds of arrangement (Insurance, Lease), how each reads and the roles a new one starts with.",
			tables: {
				"arrangement-kinds": {
					row: "A kind of arrangement, titled by its name.",
					facts: {
						used: { describe: "Some arrangements are of it: deleting it moves them to another kind." },
						first: { describe: "It is first." },
						last: { describe: "It is last." },
						full: { describe: `It has ${MAX_ROLES} roles, the most.` },
					},
					forms: ["arrangement-kind"],
					lists: { templates: { label: "Roles", item: "A role new arrangements of this kind start with: its name, place and the kinds it takes", describe: "In order: an arrangement reads between its first and second roles. Existing arrangements keep their own roles." } },
				},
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
		"make-task": { effect: "view", label: "Make a task", on: ["details:things", "details:arrangements", "details:happenings"], when: { tasks: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task about it in OnTrack (World keeps no tasks of its own). It opens the Make a task dialog, whose Save makes it." },
		"save-task": { effect: "external", describe: "The Make a task dialog's Save: makes the task in OnTrack, about what is in About." },
		// ── Arrangements ──
		"new-arrangement": { effect: "view", label: "New arrangement", on: `toolbar:${ARRANGEMENTS}`, opens: "arrangement-new", icon: "plus", primary: true, key: "n", describe: "Adds an arrangement. It opens the New arrangement dialog, whose Save adds it: choose its kind first, as the role fields follow the kind's roles." },
		"delete-arrangement": { effect: "destructive", label: "Delete", on: "rows:arrangements", confirm: "Delete this arrangement for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good. An arrangement that has ended can keep its end date instead; one that replaced it or was part of it stops saying so." },
		"save-arrangement": { effect: "write", describe: "The New arrangement dialog's Save: adds the arrangement." },
		"open-party": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"open-linked": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"add-role": { effect: "view", label: "Add role", on: "details:arrangements", when: { full: false }, opens: "role-new", icon: "plus", describe: "Adds a role of its own (a guarantor, a beneficiary). It opens the Add role dialog, whose Save adds it." },
		"save-role": { effect: "write", describe: "The Add role dialog's Save: adds the role." },
		"edit-role": { effect: "view", label: "Edit", on: "items:roles", opens: "role-edit", icon: "pencil", describe: "Renames a role or changes its place. It opens the Edit role dialog, whose Save changes it." },
		"save-role-edit": { effect: "write", describe: "The Edit role dialog's Save: changes the role." },
		"remove-role": { effect: "destructive", label: "Remove", on: "items:roles", confirm: "Remove this role?", icon: "trash-2", tone: "destructive", describe: "Removes a role nobody is or was in." },
		"edit-assignment": { effect: "view", label: "Edit dates", on: "items:assignments", opens: "assignment-edit", icon: "calendar", describe: "Corrects when someone or something was in a role. It opens the Edit dates dialog, whose Save changes them." },
		"save-assignment": { effect: "write", describe: "The Edit dates dialog's Save: changes the dates." },
		"delete-assignment": { effect: "destructive", label: "Delete", on: "items:assignments", confirm: "Delete this for good, as a mistake? To say it ended, set its Until date instead.", icon: "trash-2", tone: "destructive", describe: "Deletes it as a mistake; ending it (Until) keeps it in the arrangement's past." },
		"make-renewal-task": { effect: "view", label: "Make a renewal task", on: "details:arrangements", when: { tasks: true, dated: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task in OnTrack to renew it, due when it renews (or ends), about the arrangement. It opens the Make a task dialog, filled in, whose Save makes it." },
		// ── Happenings ──
		"new-happening": { effect: "view", label: "New happening", on: `toolbar:${HAPPENINGS}`, opens: "happening-new", icon: "plus", primary: true, key: "n", describe: "Records something that happened. It opens the New happening dialog, whose Save adds it." },
		"log-happening": { effect: "view", label: "Log a happening", on: ["details:things", "details:arrangements"], opens: "happening-new", icon: "plus", describe: "Records something that happened to this person, thing or arrangement (an oil change, a checkup, a claim). It opens the New happening dialog with it in Involved, whose Save adds it. A value for Involved replaces that list, so name this one there too." },
		"delete-happening": { effect: "destructive", label: "Delete", on: "rows:happenings", confirm: "Delete this happening for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good." },
		"save-happening": { effect: "write", describe: "The New happening dialog's Save: adds the happening." },
		"open-happening": { effect: "view", agent: false, label: "Open", on: ["details:things", "details:arrangements"], icon: "arrow-up-right" },
		"open-involved": { effect: "view", agent: false, label: "Open", on: "details:happenings", icon: "arrow-up-right" },
		// ── Settings ──
		"new-kind": { effect: "view", label: "New kind", on: `toolbar:${KINDS}`, opens: "kind-new", icon: "plus", primary: true, key: "n", describe: "Adds a kind of person, thing or place. It opens the New kind dialog, whose Save adds it." },
		"save-kind": { effect: "write", describe: "The New kind dialog's Save: adds the kind." },
		"new-arrangement-kind": { effect: "view", label: "New kind of arrangement", on: `toolbar:${ARRANGEMENT_KINDS}`, opens: "arrangement-kind-new", icon: "plus", primary: true, key: "n", describe: "Adds a kind of arrangement. It opens its dialog, whose Save adds it; then its drawer's Add role adds the roles new ones start with." },
		"save-arrangement-kind": { effect: "write", describe: "The New kind of arrangement dialog's Save: adds it." },
		"delete-kind": { effect: "destructive", label: "Delete", on: "rows:kinds", when: { used: false }, confirm: "Delete this kind?", icon: "trash-2", tone: "destructive", describe: "Deletes a kind nothing is of." },
		"delete-used-kind": { effect: "view", label: "Delete…", on: "rows:kinds", when: { used: true }, opens: "kind-delete", icon: "trash-2", tone: "destructive", describe: "Deletes a kind some things are of: its dialog asks the kind they move to, and its Delete moves them and deletes it." },
		"confirm-delete-kind": { effect: "destructive", describe: "The Delete kind dialog's Delete: moves its things to the kind chosen and deletes it." },
		"delete-arrangement-kind": { effect: "destructive", label: "Delete", on: "rows:arrangement-kinds", when: { used: false }, confirm: "Delete this kind of arrangement?", icon: "trash-2", tone: "destructive", describe: "Deletes a kind of arrangement nothing is of." },
		"delete-used-arrangement-kind": { effect: "view", label: "Delete…", on: "rows:arrangement-kinds", when: { used: true }, opens: "arrangement-kind-delete", icon: "trash-2", tone: "destructive", describe: "Deletes a kind of arrangement some arrangements are of: its dialog asks the kind they move to (they keep their own roles)." },
		"confirm-delete-arrangement-kind": { effect: "destructive", describe: "The Delete kind of arrangement dialog's Delete: moves its arrangements and deletes it." },
		"move-up": { effect: "write", label: "Move up", on: "rows:kinds", when: { first: false }, icon: "arrow-up", describe: "Moves the kind up: People & things groups by this order." },
		"move-down": { effect: "write", label: "Move down", on: "rows:kinds", when: { last: false }, icon: "arrow-down", describe: "Moves the kind down." },
		"move-arrangement-kind-up": { effect: "write", label: "Move up", on: "rows:arrangement-kinds", when: { first: false }, icon: "arrow-up", describe: "Moves the kind of arrangement up: Arrangements groups by this order." },
		"move-arrangement-kind-down": { effect: "write", label: "Move down", on: "rows:arrangement-kinds", when: { last: false }, icon: "arrow-down", describe: "Moves the kind of arrangement down." },
		"add-template": { effect: "view", label: "Add role", on: "details:arrangement-kinds", when: { full: false }, opens: "template-new", icon: "plus", describe: "Adds a role new arrangements of this kind start with. It opens the Add role dialog, whose Save adds it." },
		"save-template": { effect: "write", describe: "The Add role dialog's Save: adds the role to the kind." },
		"edit-template": { effect: "view", label: "Edit", on: "items:templates", opens: "template-edit", icon: "pencil", describe: "Changes a role new arrangements of this kind start with. It opens the Edit role dialog." },
		"save-template-edit": { effect: "write", describe: "The Edit role dialog's Save: changes the kind's role." },
		"move-template-up": { effect: "write", label: "Move up", on: "items:templates", icon: "arrow-up", describe: "Moves the role up: an arrangement reads between its first and second roles." },
		"remove-template": { effect: "destructive", label: "Remove", on: "items:templates", confirm: "Remove this role from the kind? Arrangements that have it keep it.", icon: "trash-2", tone: "destructive", describe: "Removes the role from new arrangements of this kind; existing ones keep it." },
	},
	dialogs: {
		"thing-new": { title: "New", forms: ["thing-draft"], submit: ["save"] },
		"arrangement-new": { title: "New arrangement", forms: ["arrangement-draft"], submit: ["save-arrangement"], facts: ROLE_FACTS },
		"happening-new": { title: "New happening", forms: ["happening-draft"], submit: ["save-happening"] },
		"measurement-new": { title: "Add measurement", forms: ["measurement-draft"], submit: ["save-measurement"] },
		"document-new": { title: "Add document", forms: ["document-draft"], submit: ["save-document"] },
		"document-edit": { title: "Edit document", forms: ["document-draft"], submit: ["save-document-edit"] },
		"task-new": { title: "Make a task", forms: ["task-draft"], submit: ["save-task"] },
		"role-new": { title: "Add role", forms: ["role-draft"], submit: ["save-role"] },
		"role-edit": { title: "Edit role", forms: ["role-draft"], submit: ["save-role-edit"] },
		"assignment-edit": { title: "Edit dates", forms: ["assignment-draft"], submit: ["save-assignment"] },
		"kind-new": { title: "New kind", forms: ["kind-draft"], submit: ["save-kind"] },
		"arrangement-kind-new": { title: "New kind of arrangement", forms: ["arrangement-kind-draft"], submit: ["save-arrangement-kind"] },
		"kind-delete": { title: "Delete kind", forms: ["move-draft"], submit: ["confirm-delete-kind"] },
		"arrangement-kind-delete": { title: "Delete kind of arrangement", forms: ["move-arrangement-draft"], submit: ["confirm-delete-arrangement-kind"] },
		"template-new": { title: "Add role", forms: ["template-draft"], submit: ["save-template"] },
		"template-edit": { title: "Edit role", forms: ["template-draft"], submit: ["save-template-edit"] },
	},
	forms: {
		// The drawer's fields, each saved as it changes; ToolBelt records and reverts them.
		thing: {
			effect: "write",
			fields: {
				name: { label: "Name", type: "text" },
				kind: { label: "Kind", type: "tags", keys: { vocabulary: "kind-tag" }, describe: KIND },
				notes: { label: "Notes", type: "textarea", describe: "Markdown notes: what to remember about it." },
			},
		},
		// The New dialog's draft, until Save.
		"thing-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: NAMES },
				kind: { label: "Kind", type: "tags", keys: { vocabulary: "kind-tag" }, describe: KIND },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		arrangement: {
			effect: "write",
			fields: {
				// The drawer's heading: how it reads when it has no name of its own.
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231); without one it reads as its kind says." },
				kind: { label: "Kind", type: "tags", keys: { vocabulary: "arrangement-kind-tag" }, describe: ARRANGEMENT_KIND },
				...ROLE_FIELDS,
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false, describe: "When it next renews or comes up for renewal." },
				ends: { label: "Ends", type: "datetime", time: false, describe: "When it ends or ended; after that it shows under Ended." },
				replaces: { label: "Replaces", type: "combobox", options: { vocabulary: "arrangements" }, describe: LINK("The arrangement this one replaces (last year's policy, the lease before)") },
				parent: { label: "Part of", type: "combobox", options: { vocabulary: "arrangements" }, describe: LINK("The arrangement this one is part of (a rider of a policy, a plan of a contract)") },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"arrangement-draft": {
			effect: "view",
			fields: {
				kind: { label: "Kind", type: "tags", keys: { vocabulary: "arrangement-kind-tag" }, describe: `${ARRANGEMENT_KIND} Set it first: the role fields follow its roles.` },
				...ROLE_FIELDS,
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231)." },
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false },
				ends: { label: "Ends", type: "datetime", time: false },
				replaces: { label: "Replaces", type: "combobox", options: { vocabulary: "arrangements" }, describe: LINK("The arrangement this one replaces") },
				parent: { label: "Part of", type: "combobox", options: { vocabulary: "arrangements" }, describe: LINK("The arrangement this one is part of") },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"role-draft": {
			effect: "view",
			fields: { name: TEMPLATE_FIELDS.name, participation: TEMPLATE_FIELDS.participation },
		},
		"assignment-draft": {
			effect: "view",
			fields: {
				from: { label: "From", type: "datetime", time: false, describe: "Its first day in the role; empty: from the arrangement's start." },
				to: { label: "Until", type: "datetime", time: false, describe: "Its last day in the role; empty: still." },
			},
		},
		happening: {
			effect: "write",
			fields: {
				title: { label: "What happened", type: "text", describe: HAPPENED },
				date: { label: "When", type: "datetime", time: false, describe: "The day it happened: today or earlier." },
				involved: { label: "Involved", type: "tags", keys: { vocabulary: "involve-tag" }, describe: INVOLVED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"happening-draft": {
			effect: "view",
			fields: {
				title: { label: "What happened", type: "text", describe: HAPPENED },
				date: { label: "When", type: "datetime", time: false, describe: "The day it happened: today or earlier. Today unless set." },
				involved: { label: "Involved", type: "tags", keys: { vocabulary: "involve-tag" }, describe: INVOLVED },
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
				about: { label: "About", type: "tags", keys: { vocabulary: "about-tag" }, describe: ABOUT },
				notes: { label: "Notes", type: "textarea", describe: "Becomes the task's description." },
			},
		},
		// ── Settings ──
		kind: { effect: "write", fields: KIND_FIELDS },
		"kind-draft": { effect: "view", fields: KIND_FIELDS },
		"arrangement-kind": { effect: "write", fields: ARRANGEMENT_KIND_FIELDS },
		"arrangement-kind-draft": { effect: "view", fields: ARRANGEMENT_KIND_FIELDS },
		"template-draft": { effect: "view", fields: TEMPLATE_FIELDS },
		"move-draft": { effect: "view", fields: { to: { label: "Move its things to", type: "select", options: { vocabulary: "kinds" }, required: true, describe: "The kind its things become." } } },
		"move-arrangement-draft": { effect: "view", fields: { to: { label: "Move its arrangements to", type: "select", options: { vocabulary: "arrangement-kinds" }, required: true, describe: "The kind its arrangements become; they keep their own roles." } } },
	},
	vocabularies: {
		things: { describe: "The people, things and places in World, by name; Me is the person", entries: () => lists.things() },
		involved: { describe: "The people, things and places a role can hold, by name; Me is the person", entries: () => lists.things().map((e) => ({ ...e, flag: true })) },
		"involve-tag": { describe: "What a happening can involve: key thing (the people, things and places, by name; Me is the person) and key arrangement (the arrangements, by name)", entries: () => [typeEntry("thing", lists.things()), typeEntry("arrangement", lists.arrangements())] },
		"about-tag": { describe: "What a task can be about: key thing, key arrangement and key happening (by what happened and its date), each by name", entries: () => [typeEntry("thing", lists.things()), typeEntry("arrangement", lists.arrangements()), typeEntry("happening", lists.happenings())] },
		kinds: { describe: "The person's kinds of people, things and places, in their order", entries: () => lists.kinds() },
		"kind-tag": { describe: "A thing's kind, as the tag kind: one of the person's kinds, or a new name, which adds that kind", entries: () => [{ id: "kind", label: "Kind", values: lists.kinds().map((k) => k.label), freeform: true }] },
		"kind-flags": { describe: "The kinds a role takes", entries: () => lists.kinds().map((k) => ({ ...k, flag: true })) },
		"arrangement-kinds": { describe: "The person's kinds of arrangement, in their order", entries: () => lists.arrangementKinds() },
		"arrangement-kind-tag": { describe: "An arrangement's kind, as the tag kind: one of the person's kinds of arrangement, or a new name, which adds it", entries: () => [{ id: "kind", label: "Kind", values: lists.arrangementKinds().map((k) => k.label), freeform: true }] },
		arrangements: { describe: "The arrangements in World, by how they read", entries: () => lists.arrangements() },
		"icon-tag": { describe: "The icons a kind can show, as the tag icon", entries: () => [{ id: "icon", label: "Icon", values: iconValues }] },
	},
});

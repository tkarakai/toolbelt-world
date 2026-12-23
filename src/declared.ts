// Everything World's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes World's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it. Opening a dialog is `view`;
// its Save is the change. A record's fields are set in its drawer, which saves as it changes.
// Things, arrangements and events each have a screen; Settings holds the kinds of both.
import { declarePlugin, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { listWords, MAX_ROLES, PARTICIPATIONS, type Arrangement, type RoleTemplate, type Thing } from "./model";
import { MEANINGS } from "./meanings";
import { formId, IDENTIFIER, IDENTIFIER_NAMES, ROLE_SLOTS as TERM_ROLE_SLOTS, TERM_REF_FIELDS, TERM_REF_MAX, termRefFieldId, TERM_TYPES, type TermField, type TermType } from "./terms";
import { shareWords } from "./format";
import { REMINDED_TERMS } from "./occurrences";
import { GUIDE } from "./guide";

/** The screens, by manifest id, and their surfaces. */
export const THINGS = "things";
export const ARRANGEMENTS = "arrangements";
export const EVENTS = "events";
/** Settings: the kinds of people and things, and of arrangement, each a table of its own. */
export const SETTINGS = "settings";
export const surface = (screen: string) => `screen:${screen}`;
/** The Archive filter's one option. */
export const ARCHIVED = "yes";
/**
 * The Missing filters' options: what a thing or an arrangement doesn't say yet. They are what an
 * agent (or the person) asks about next while setting World up; a filter's counts say how many.
 */
export const THING_MISSING = [{ value: "arrangement", label: "An arrangement" }];
export const ARRANGEMENT_MISSING = [
	{ value: "terms", label: "Terms" },
	{ value: "usual", label: "A usual term" },
	{ value: "dates", label: "Dates" },
	{ value: "role", label: "Someone in a role" },
];

/** An arrangement's role slots: its roles' pill fields, `role1` to `role6`, each shown while it has that many roles. */
export const ROLE_SLOTS = Array.from({ length: MAX_ROLES }, (_, i) => `role${i + 1}`);
/** The same slots for a role whose assignments carry shares: `share1` to `share6`, pills with a percentage. */
export const SHARE_SLOTS = Array.from({ length: MAX_ROLES }, (_, i) => `share${i + 1}`);
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** What a new thing is, for agents: what World keeps, and what goes to OnTrack instead. */
const NAMES =
	"Its name in the person's words: a person (Dr. Kim), an organization (Acme Insurance), a home, a vehicle, a pet, a device or a place. Vocabulary 'involved' lists who is there already; the person is Me, never added again under their own name. A card, an account, a policy and who someone is to them (a partner, their doctor) are arrangements, not things; a birthday or a phone number goes in Notes.";
const KIND = 'What it is: one of the person\'s kinds by name (Vocabulary "kind-names"), or a new kind\'s name, which adds that kind. It always has one.';
const ARRANGEMENT_KIND = 'Its kind, by name: one of the person\'s kinds of arrangement (Vocabulary "arrangement-kind-names" gives each one\'s roles), or a new name, which adds a kind with a Party and a Subject role.';
const KIND_CHANGE = "Changing it moves each person or thing to the role of the same name; when some have none, it asks first (the Change kind dialog).";
/** How a family is said: no kind of its own, so nothing said twice can disagree. */
const FAMILY = "A family is Partnership and Parenthood arrangements: parents with their children in one, and a grandparent is a parent's parent.";
// Said once, for the first role: the map prints every slot, and the others point back to it.
const ROLE = (n: number) =>
	n
		? `Its ${ORDINALS[n]} role, as role1.`
		: 'Who or what is in its first role, by name: the person is Me. Pass it by the role\'s name ("Insurer": "Harbor Mutual"; several in one role as a list, "Tenant": ["Me", "Dana Lee"]) or as role1: Vocabulary "arrangement-kind-names" gives each kind\'s roles in order. It says who is in the role now: one added starts today, one taken out has ended (or is deleted when added today).';
const SHARE = (n: number) =>
	n
		? `Its ${ORDINALS[n]} role when it carries shares, as share1.`
		: 'Its first role when it carries shares, in place of role1: the same tags, each with its share as a percentage ("60%"), or no value when it isn\'t known. Shares in a role add up to at most 100% at a time. A share changed from one percentage to another ends the old one yesterday and holds from today.';
const LINK = (what: string) => `${what}, or "" for none.`;

/** A thing's facts, which its row's actions depend on. A true-or-false fact left out is false. */
export const thingFacts = (t: Pick<Thing, "archived">, self: boolean, tasks = false): Facts => ({ ...(t.archived && { archived: true }), ...(self && { self: true }), ...(tasks && { tasks: true }) });
/** How many role slots show: role1 … roleN true; sharesN for a role whose assignments carry shares. */
export const roleFacts = (roles: number | { shares: boolean }[]): Facts => {
	const list = typeof roles === "number" ? Array.from({ length: roles }, () => ({ shares: false })) : roles;
	return Object.fromEntries(list.slice(0, MAX_ROLES).flatMap((r, i) => [[ROLE_SLOTS[i], true], ...(r.shares ? [[`shares${i + 1}`, true]] : [])]));
};
/** An arrangement's facts: OnTrack's tasks, a date to renew by, and its role slots (its kind's roles). */
export const arrangementFacts = (a: Pick<Arrangement, "renews" | "ends">, roles: { shares: boolean }[], tasks: boolean): Facts => ({
	...(tasks && { tasks: true }),
	...((a.renews || a.ends) && { dated: true }),
	...roleFacts(roles),
});
/** A kind's or kind of arrangement's facts: whether anything is of it, and where it is in the order. */
export const kindFacts = (used: boolean, first: boolean, last: boolean): Facts => ({ ...(used && { used: true }), ...(first && { first: true }), ...(last && { last: true }) });
/** What the tasks facts say, for agents. */
const TASKS_FACT = "World can use OnTrack's tasks (the person allowed it): its drawer lists the tasks about it and offers Make a task.";
const ROLE_FACTS = Object.fromEntries(
	ROLE_SLOTS.flatMap((r, i) => [
		[r, { label: `its kind has a ${ORDINALS[i]} role`, describe: `Field ${r} shows, or ${SHARE_SLOTS[i]} when that role carries shares. A kind with fewer roles takes several people in one role as a list.` }],
		[`shares${i + 1}`, { label: `its ${ORDINALS[i]} role carries shares (then ${SHARE_SLOTS[i]} is asked: who with what share, as {"Me": "100%"})`, describe: `Field ${SHARE_SLOTS[i]} shows instead of ${r}.` }],
	]),
);

/** A reminder set in the step that adds what it's about: the days before, or none. */
const REMIND = (before: string) => ({
	label: "Remind me before",
	type: "number" as const,
	describe: `Days before ${before} that World makes a task in OnTrack, 0 (on the day) to 366; empty: no reminder. Set it here rather than in a second step. Remind me… in Reminders changes it later.`,
});
/** What reminders are, for agents. */
const REMINDERS = "What World can remind the person of with a task in OnTrack: a commitment schedule's due dates, a deposit's payment and return, a service interval's due points, an arrangement's last day to cancel, last day to give notice and end, a document's expiry. An item's Remind me… turns it on or off and sets the days before; World makes one task per deadline, never twice.";

/** What happened, for agents: a past fact, not a plan. */
const HAPPENED = "What happened, in a few words (Oil change, Rabies vaccination, Bought a new laptop). Only something that happened: something to do later is a task in OnTrack.";
const INVOLVED = "The people, things and arrangements it happened to or involved, as tags: key thing for a person or thing, key arrangement for an arrangement, each by its name in Vocabulary; the person themselves is Me. A value replaces the whole list: from Log an event, which starts with the row it was opened on, name that one too.";
/** What a task's About is, for agents. */
const ABOUT = "What the task is about, as tags: key thing for a person or thing, arrangement for an arrangement, event for something that happened, each by its name in Vocabulary; the person is Me. OnTrack shows them on the task.";

/** What the vocabularies read from the running plugin's data (plugin.ts binds them when it starts). */
export type Lists = {
	things: () => VocabularyEntry[];
	kinds: () => VocabularyEntry[];
	/** Each with its roles in words (`describe`): what an agent needs to fill a new arrangement and its terms. */
	arrangementKinds: () => VocabularyEntry[];
	arrangements: () => VocabularyEntry[];
	events: () => VocabularyEntry[];
	quantities: () => string[];
};
/** The most of a vocabulary entry's description the map prints (ToolBelt's `declaredMap`). */
const ENTRY_WORDS = 200;
/**
 * A kind of arrangement's roles in words, for agents: in order (role1, role2…), each with its
 * place when it's the subject, the kinds it takes and whether it holds shares. With it an agent
 * fills a new arrangement, and names a term's roles, without reading Settings first. Within what
 * the map prints: the kinds are left out when they don't fit.
 */
export function rolesWords(kind: { roles: Pick<RoleTemplate, "name" | "participation" | "kinds" | "shares" | "owns">[] }, kindName: (id: number) => string | undefined): string {
	if (!kind.roles.length) return "No roles";
	const role = (r: (typeof kind.roles)[number], takes: boolean) => {
		const names = r.kinds.map(kindName).filter((n): n is string => !!n);
		const notes = [r.participation === "subject" ? "what it's about" : "", takes && names.length ? `takes ${listWords(names, "or")}` : "", r.shares ? (r.owns ? "holds shares, owning the subject" : "holds shares") : ""].filter(Boolean);
		return notes.length ? `${r.name} (${notes.join("; ")})` : r.name;
	};
	const words = (takes: boolean) => `Roles: ${kind.roles.map((r) => role(r, takes)).join(", ")}`;
	const fits = [words(true), words(false)].find((w) => w.length <= ENTRY_WORDS);
	return fits ?? `${words(false).slice(0, ENTRY_WORDS - 1)}…`;
}
/** The shares a share pill offers to pick (basis points), in the person's number format; any other is typed. */
const SHARE_PRESETS = [2500, 3333, 5000, 6667, 7500, 10000];

let lists: Lists = { things: () => [], kinds: () => [], arrangementKinds: () => [], arrangements: () => [], events: () => [], quantities: () => [] };
/** The keys of a field that takes things and arrangements (and events, for About): a key per type, each by its labels. */
export const SUBJECT_TYPES = { thing: "Person or thing", arrangement: "Arrangement", event: "Event" } as const;
const typeEntry = (type: keyof typeof SUBJECT_TYPES, entries: VocabularyEntry[]): VocabularyEntry => ({ id: type, label: SUBJECT_TYPES[type], values: entries.map((e) => e.label) });
export const bindLists = (read: Lists) => void (lists = read);
/** The icons' tag entry. */
let iconValues: string[] = [];
export const bindIcons = (icons: string[]) => void (iconValues = icons);

const ROLE_FIELDS = Object.fromEntries(
	ROLE_SLOTS.flatMap((r, i) => [
		[r, { label: `{${r}}`, type: "tags" as const, keys: { vocabulary: "involved" }, when: { [r]: true, [`shares${i + 1}`]: false }, describe: ROLE(i) }],
		[SHARE_SLOTS[i], { label: `{${r}}`, type: "tags" as const, keys: { vocabulary: "shared-involved" }, when: { [r]: true, [`shares${i + 1}`]: true }, describe: SHARE(i) }],
	]),
);

// ── terms ──
/** How a role is named in a term's role field, said once per field. */
const ROLE_BY = 'A role goes by its name (Tenant), or by its place in the arrangement\'s kind ("1" its first role).';
/** The dialog fact that counts the terms a `term` field can name: "loans" for a schedule's Repays. */
export const termCountFact = (f: TermField) => `${f.of}s`;
/**
 * A role field's choices: the roles of the arrangement's kind, which the dialog's fact `kind`
 * names by the kind's name. One declared field serves every kind (`agent.entry-options`).
 */
const ROLES_OF_KIND = { vocabulary: "arrangement-kind-names", entryFrom: "kind" };
/** The dialog fact a role field follows: the kind of the arrangement the dialog is about. */
const KIND_FACT = { kind: { vocabulary: "arrangement-kind-names", label: "the arrangement's kind" } };
/** A term type's field as declared form fields. */
function termField(type: TermType, f: TermField): [string, Record<string, unknown>][] {
	const dep = f.when && type.fields.find((x) => x.id === f.when!.field)!;
	const when = { termType: type.id, ...(dep && { [formId(dep)]: f.when!.is }) };
	const base = { label: f.label, describe: f.describe, ...(f.required && { required: true }) };
	const id = formId(f);
	switch (f.type) {
		case "term": {
			// One term it can name: a switch labelled with that term's name. Several: a choice of them, by position.
			const fact = termCountFact(f);
			const several = Array.from({ length: TERM_REF_MAX - 1 }, (_, i) => i + 2);
			return [
				[termRefFieldId(f, 1), { label: `${f.label} {${f.of}}`, type: "switch", when: { ...when, [fact]: "1" }, describe: `${f.describe} On when it does: the label names that term.` }],
				...several.map((n): [string, Record<string, unknown>] => [
					termRefFieldId(f, n),
					{
						...base,
						type: "select",
						options: [{ value: "0", label: f.none! }, ...Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `{${f.of}${i + 1}}` }))],
						when: { ...when, [fact]: String(n) },
						// Said once, for two: the map prints a field per count.
						describe: n === 2 ? `${f.describe} By its name, or its place among the arrangement's terms of that type ("1" the first; "0" none).` : `As ${termRefFieldId(f, 2)}.`,
					},
				]),
			];
		}
		case "role":
			// The shared slots are declared once for every type (`roleSlotFields`).
			if (TERM_ROLE_SLOTS.includes(id)) return [];
			// One that may be nobody's (a notice's Given by) is a choice like any other; one a type needs
			// starts as a role of the kind, so it isn't asked for as required: it is said (`ROLE_SAY`).
			if (f.none) return [[id, { ...base, type: "select", options: { ...ROLES_OF_KIND, also: [{ value: "0", label: f.none }] }, when, describe: `${f.describe} ${ROLE_BY}` }]];
			return [[id, { label: f.label, type: "select", options: ROLES_OF_KIND, when, describe: `${f.describe} Say it, by the role's name (Issuer, Landlord), never by who is in the role.` }]];
		case "currency":
			// A money field carries its currency: the form has no field of its own for it.
			return [];
		case "money":
			return [[id, { ...base, type: "money", when }]];
		case "number":
		case "decimal":
			return [[id, { ...base, type: "number", when }]];
		case "choice":
			return [[id, { ...base, type: "select", options: f.options, when }]];
		case "switch":
			// A switch drawn as two segments ("Fixed", "Variable") is a select of their values.
			return [[id, f.segments ? { ...base, type: "select", options: f.segments, when } : { ...base, type: "switch", when }]];
		case "recurrence":
			return [[id, { ...base, type: "recurrence", ...(f.none && { none: f.none }), when }]];
		case "date":
			return [[id, { ...base, type: "datetime", time: false, when }]];
		case "quantity":
			return [[id, { ...base, type: "combobox", options: { vocabulary: "quantities" }, freeform: true, when }]];
		default:
			// Text is typed.
			return [[id, { ...base, type: "text", when }]];
	}
}
/**
 * A role field of a term names the role by what it does (`pays`, `grantedBy`), and an assistant
 * says it: the dialog starts it from the order of the kind's roles, which is a guess (a
 * membership's first role pays; a lease's second does).
 */
const ROLE_SAY = "Say it, by the role's name (Tenant), never by who is in the role: left out, World guesses from the order of the kind's roles.";
const SLOT_WORDS: Record<string, string> = {
	pays: "The role that pays: a lease's Tenant, a membership's Member, a policy's Policyholder; of interest, the bank on savings and the borrower or cardholder on borrowing.",
	receives: "The role that is paid, another than pays: the Landlord, the Organization, the Insurer; of interest, the account holder on savings and the lender or issuer on borrowing.",
};
/** A role slot as a declared form field, for every type that has it. */
function roleSlotFields(slot: string): [string, Record<string, unknown>][] {
	const uses = TERM_TYPES.flatMap((t) => t.fields.filter((f) => formId(f) === slot).map((f) => ({ type: t, field: f })));
	const labels = [...new Set(uses.map((u) => u.field.label))];
	return [[slot, { label: labels.length === 1 ? labels[0] : `{${slot}}`, type: "select", options: ROLES_OF_KIND, when: { termType: uses.map((u) => u.type.id) }, describe: `${SLOT_WORDS[slot]} ${ROLE_SAY}` }]];
}
const TERM_FIELDS = Object.fromEntries([...TERM_ROLE_SLOTS.flatMap(roleSlotFields), ...TERM_TYPES.flatMap((t) => t.fields.flatMap((f) => termField(t, f)))]);
/** The fields a term field's `when` depends on: each a fact of the dialogs, a switch on or a choice's value. */
const TERM_FACT_FIELDS = new Map(TERM_TYPES.flatMap((t) => t.fields.filter((f) => f.when).map((f) => t.fields.find((x) => x.id === f.when!.field)!)).map((f) => [formId(f), f]));
/** A term dialog's facts: which dialog (`mode`), the term's type, the arrangement's kind (its roles are the role fields' choices), how many terms a field can name, and the switches and choices fields depend on. */
const TERM_DIALOG_FACTS = {
	mode: { values: [{ value: "new", label: "Add term" }, { value: "edit", label: "Edit" }, { value: "change", label: "Change from a date" }], describe: "Which dialog: a new term, a correction, or a change from a date." },
	termType: { values: TERM_TYPES.map((t) => ({ value: t.id, label: t.label })), describe: "The term's type: its fields show." },
	...KIND_FACT,
	...Object.fromEntries(TERM_REF_FIELDS.map((f) => [termCountFact(f), { values: Array.from({ length: TERM_REF_MAX + 1 }, (_, n) => ({ value: String(n), label: `${n}` })), describe: `How many ${f.of} terms the arrangement has for ${f.label} to name (at most ${TERM_REF_MAX} are offered): with none its field doesn't show, with one it's a switch, with more a choice.` }])),
	...Object.fromEntries([...TERM_FACT_FIELDS].map(([id, f]) => [id, f.type === "choice" ? { values: f.options, describe: `${f.label}'s value.` } : f.type === "term" ? { describe: `${f.label} names a term.` } : { describe: `${f.label} is on.` }])),
};
/** The types whose Name is the plain text field: every one but a number or ID, which offers common names. */
const NAMED_FREELY = TERM_TYPES.filter((t) => t !== IDENTIFIER).map((t) => t.id);
/** A kind, or a role, that nothing is understood from, and its value in a select (an empty one reads as nothing chosen). */
export const NO_MEANING = "Only in World";
export const NONE = "none";
/** When a kind's changed meaning holds from. */
export const SINCE = [
	{ value: "always", label: "It always was" },
	{ value: "from", label: "From a date" },
];
const KIND_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The kind's name (Vehicle), as a thing's Kind reads." },
	plural: { label: "Group", type: "text" as const, describe: "What People & things calls a group of them (Vehicles); the name when empty." },
	color: { label: "Color", type: "color" as const },
	icon: { label: "Icon", type: "tags" as const, keys: { vocabulary: "icon-tag" }, required: true, describe: 'Its icon, as the "icon" tag: one of the icons in Vocabulary "icon-tag", by name. It always has one.' },
};
const ARRANGEMENT_KIND_FIELDS = {
	name: { label: "Name", type: "text" as const, describe: "The kind's name (Insurance)." },
	verb: { label: "Reads as", type: "text" as const, describe: 'How an arrangement of it reads between its first and second roles\' people and things, a verb ("insures": Harbor Mutual insures Blue hatchback); for a kind with one role, what those in it are together ("are partners": Sam and I are partners). Empty: it reads as its kind and its parties.' },
	color: { label: "Color", type: "color" as const },
	icon: KIND_FIELDS.icon,
	means: {
		label: "Understood as",
		type: "select" as const,
		options: [{ value: NONE, label: NO_MEANING }, ...MEANINGS.map((m) => ({ value: m.id, label: m.label }))],
		describe: `What the kind is, from a fixed list (a loan, a lease), so other plugins can rely on it whatever it's named; "${NO_MEANING}" for none. Choosing one offers each role its part (part1…): check them. On a kind that exists, changing it needs Since.`,
	},
};
/** When a changed meaning holds from: asked whenever a kind that exists gets, changes or loses its meaning. */
const SINCE_FIELDS = {
	since: {
		label: "Since when is it {what}?",
		type: "select" as const,
		options: SINCE,
		required: true,
		when: { changed: true },
		describe: "Whether the kind was always this (a correction) or became it on a day (From). Nothing is assumed: Save is refused without it.",
	},
	from: { label: "From", type: "datetime" as const, time: false, when: { changed: true, sinceFrom: true }, describe: "The first day the kind is understood this way." },
};
/** A role's part: one of the parts of what its kind is understood as (the dialog's fact `means`), or none. */
const PARTS_OF_MEANING = { vocabulary: "meanings", entryFrom: "means", also: [{ value: NONE, label: NO_MEANING }] };
/** A kind of arrangement's roles, in its editor: when a changed meaning holds from, the list (renamed, added, removed, reordered), then each one's part, whether it's a party or the subject, and the kinds it takes. */
const ROLES_FIELDS = {
	...SINCE_FIELDS,
	roles: { label: "Roles", type: "options" as const, describe: "Its roles in order, as names: an arrangement reads between the first two. Every arrangement of the kind has them; renaming one renames it on all of them, and one left out is removed with whoever is in it." },
	...Object.fromEntries(
		ROLE_SLOTS.flatMap((r, i) => [
			// Said once, for the first role: the others point back to it.
			[`part${i + 1}`, { label: `{${r}} is`, type: "select" as const, options: PARTS_OF_MEANING, when: { [r]: true, meant: true }, describe: i ? `Role ${i + 1}'s part, as part1.` : `The part the first role plays in what the kind is understood as (a loan's lender), one of that meaning's; "${NO_MEANING}" for none. Each part is played by one role, and the needed ones by some role. It decides Party or Subject.` }],
			[`place${i + 1}`, { label: `{${r}}`, type: "select" as const, options: PARTICIPATIONS, when: { [r]: true, [`played${i + 1}`]: false }, describe: i ? `Role ${i + 1}, as place1.` : "Party or Subject, for the first role in the order of Roles. Party: one of its parties (an insurer, a tenant). Subject: what it's about (the car insured, the house leased). A role that plays a part has its part's." }],
			[`takes${i + 1}`, { label: `{${r}} takes`, type: "tags" as const, keys: { vocabulary: "kind-flags" }, when: { [r]: true }, describe: i ? `What role ${i + 1} takes, as takes1.` : "The kinds of thing the first role takes; any when empty." }],
			[`shares${i + 1}`, { label: `{${r}} holds shares`, type: "switch" as const, when: { [r]: true }, describe: i ? `Role ${i + 1}, as shares1.` : "On: each person or thing in the first role holds a share of it (a percentage; at most 100% at a time)." }],
			[`owns${i + 1}`, { label: `{${r}} owns the subject`, type: "switch" as const, when: { [r]: true, [`shares${i + 1}`]: true, [`subject${i + 1}`]: false }, describe: i ? `Role ${i + 1}, as owns1.` : "On: the first role's shares are ownership of the arrangement's subject things (Ownership's Owner). Financial meaning comes from this, never from a role's name." }],
		]),
	),
};

export const ui = declarePlugin({
	guide: GUIDE,
	purpose: "The people, things and places in your life (your car, your home, your doctor), with notes, the arrangements between them and what happened to them. Tasks live in OnTrack.",
	surfaces: {
		[surface(THINGS)]: {
			purpose: "Every person, thing and place, by kind; a drawer edits its name, kind and notes and lists its arrangements, documents, measurements and events. Filter Missing: those in no arrangement yet.",
			filters: {
				kind: { label: "Kind", options: { vocabulary: "kinds" } },
				archived: { label: "Archive", options: [{ value: ARCHIVED, label: "Archived" }] },
				missing: { label: "Missing", options: THING_MISSING },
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
						"expiry-reminders": { label: "Reminders", item: "<document> expires (<date>): Off, or how long before and the next task in OnTrack", describe: REMINDERS },
						documents: { label: "Documents", item: "A link to one of the person's files: its title, path and expiry", describe: "World links to files where they are and never copies, moves or changes them. The drawer's Add document adds one." },
					},
				},
			},
		},
		[surface(ARRANGEMENTS)]: {
			purpose: "Continuing relationships between people and things (who insures, owns or is family to whom): who is in its kind's roles, its dates and terms. Filter Missing: what one doesn't say yet.",
			filters: { kind: { label: "Kind", options: { vocabulary: "arrangement-kinds" } }, missing: { label: "Missing", options: ARRANGEMENT_MISSING } },
			tables: {
				arrangements: {
					row: "An arrangement, titled by its own name or how it reads (Harbor Mutual insures Blue hatchback).",
					facts: { tasks: { describe: TASKS_FACT }, dated: { describe: "It has a renewal or end date." }, ...ROLE_FACTS },
					forms: ["arrangement"],
					lists: {
						terms: { label: "Terms", item: "<name>: how it reads, each change with the day it holds from", describe: 'What it says in numbers and dates, each of a type (Vocabulary "term-types"). Add term adds one; an item\'s Edit corrects a mistake, Change from a date records a change in the world (rent rising from a day), Delete removes it. A number or ID the person hides reads as its last four characters ("··1234") everywhere: only the person can show or copy it.' },
						reminders: { label: "Reminders", item: "<term, Last day to cancel, Give notice by or Ends>: Off, or how long before and the next task in OnTrack", describe: REMINDERS },
						assignments: { label: "Dates & history", item: "<role>: <person or thing>, its share in a role that carries shares, from and until", describe: "Who or what is or was in each role, with its share where the role carries shares and its dates (empty: from the arrangement's start, and still). The role fields set who is in them now; Edit dates corrects when and the share. Roles are the kind's, set in Settings." },
					},
				},
			},
		},
		[surface(EVENTS)]: {
			purpose: "Events: what happened and when (an oil change, a vaccination, a purchase), newest first, grouped by month, with who and what it involved.",
			tables: {
				events: { row: "Something that happened, titled by what happened.", facts: { tasks: { describe: TASKS_FACT } }, forms: ["event"] },
			},
		},
		[surface(SETTINGS)]: {
			purpose: "Settings: the kinds of people and things (Person, Vehicle), with color and icon, and the kinds of arrangement (Insurance, Lease) with the roles every arrangement of that kind has.",
			tables: {
				kinds: {
					row: "A kind of person, thing or place, titled by its name.",
					facts: { used: { describe: "Some things are of it: deleting it moves them to another kind." }, first: { describe: "It is first." }, last: { describe: "It is last." } },
				},
				"arrangement-kinds": {
					row: "A kind of arrangement, titled by its name.",
					facts: {
						used: { describe: "Some arrangements are of it: deleting it moves them to another kind." },
						first: { describe: "It is first." },
						last: { describe: "It is last." },
					},
				},
			},
		},
	},
	actions: {
		// ── People & things ──
		"new-thing": { effect: "view", label: "New", on: `toolbar:${THINGS}`, opens: "thing-new", icon: "plus", primary: true, key: "n", describe: "Adds a person, thing or place. It opens the New dialog, whose Save adds it." },
		archive: { effect: "write", label: "Archive", on: "rows:things", when: { archived: false, self: false }, icon: "archive", key: "a", revertible: true, describe: "Keeps it, out of the way: it shows only under the Archive filter." },
		unarchive: { effect: "write", label: "Unarchive", on: "rows:things", when: { archived: true }, icon: "archive-restore", key: "a", revertible: true },
		delete: { effect: "destructive", label: "Delete", on: "rows:things", when: { self: false }, confirm: "Delete it for good, with its notes, measurements, document links and history? The files stay where they are. Arrangements and events it is part of lose it.", icon: "trash-2", tone: "destructive", describe: "Deletes it for good, with its history, measurements and document links; the files stay. Arrangements and events it is part of lose it. Archive keeps it instead." },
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
		"make-task": { effect: "view", label: "Make a task", on: ["details:things", "details:arrangements", "details:events"], when: { tasks: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task about it in OnTrack (World keeps no tasks of its own). It opens the Make a task dialog, whose Save makes it." },
		"save-task": { effect: "external", describe: "The Make a task dialog's Save: makes the task in OnTrack, about what is in About." },
		// ── Arrangements ──
		// A kind group's + on the header: New with that kind. Agents fill New's fields themselves.
		"new-thing-in": { effect: "view", agent: false, label: "New", on: `page:${THINGS}`, opens: "thing-new", icon: "plus", key: "n" },
		"new-arrangement": { effect: "view", label: "New arrangement", on: `toolbar:${ARRANGEMENTS}`, opens: "arrangement-new", icon: "plus", primary: true, key: "n", describe: "Adds an arrangement: its kind, then who or what is in each of the kind's roles. It opens the New arrangement dialog, whose Save adds it." },
		"new-arrangement-in": { effect: "view", agent: false, label: "New arrangement", on: `page:${ARRANGEMENTS}`, opens: "arrangement-new", icon: "plus", key: "n" },
		"delete-arrangement": { effect: "destructive", label: "Delete", on: "rows:arrangements", confirm: "Delete this arrangement for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good; one that has ended is kept by its Ends date instead. One that replaced it or was part of it stops saying so." },
		"save-arrangement": { effect: "write", describe: "The New arrangement dialog's Save: adds the arrangement." },
		"open-party": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"open-linked": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"confirm-kind-change": { effect: "destructive", describe: "The Change kind dialog's Change: moves the arrangement to the kind chosen; those with no role of the same name there leave it." },
		"edit-assignment": { effect: "view", label: "Edit dates", on: "items:assignments", opens: "assignment-edit", icon: "calendar", describe: "Corrects when someone or something was in a role, and its share where the role carries shares. It opens the Edit dates dialog, whose Save changes them." },
		"add-assignment": { effect: "view", label: "Add to role…", on: "details:arrangements", opens: "assignment-new", icon: "user-plus", describe: "Adds someone or something to a role with its dates: one who joined on a day, or was in it before. It opens the Add to role dialog, whose Add adds it. A role's own field adds from today only." },
		"save-new-assignment": { effect: "write", describe: "The Add to role dialog's Add: adds it to the role with those dates." },
		"save-assignment": { effect: "write", describe: "The Edit dates dialog's Save: changes the dates." },
		"delete-assignment": { effect: "destructive", label: "Delete", on: "items:assignments", confirm: "Delete this for good, as a mistake? To say it ended, set its Until date instead.", icon: "trash-2", tone: "destructive", describe: "Deletes it as a mistake; ending it (Until) keeps it in the arrangement's past." },
		"add-term": { effect: "view", label: "Add term", on: "details:arrangements", opens: "term-new", icon: "plus", describe: "Adds a typed term: pass Type, then that type's fields, each role by its name (Tenant). It opens the Add term dialog, whose Save adds it." },
		"save-term": { effect: "write", describe: "The Add term dialog's Save: adds the term." },
		"edit-term": { effect: "view", label: "Edit", on: "items:terms", opens: "term-edit", icon: "pencil", describe: "Corrects a mistake in a term: its name, its notes, or one period's fields and when it starts. The period is the one in effect on Period on (today unless set). For a change in the world, use Change from a date." },
		"save-term-edit": { effect: "write", describe: "The Edit term dialog's Save: corrects it." },
		"change-term": { effect: "view", label: "Change from a date", on: "items:terms", opens: "term-change", icon: "calendar-arrow-up", describe: "Records a change in the world from a day on (rent rising from Mar 1), keeping what held before. It opens the dialog, whose Save records it." },
		"save-term-change": { effect: "write", describe: "The Change from a date dialog's Save: records the change." },
		"delete-term": { effect: "destructive", label: "Delete", on: "items:terms", confirm: "Delete this term for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes the term for good. A schedule that repays a deleted loan no longer does." },
		// A number or ID the person hides: only they see or copy it, on their own screen.
		"show-term": { effect: "view", agent: false, label: "Show", on: "items:terms", icon: "eye" },
		"hide-term": { effect: "view", agent: false, label: "Hide", on: "items:terms", icon: "eye-off" },
		"copy-term": { effect: "view", agent: false, label: "Copy", on: "items:terms", icon: "copy" },
		remind: { effect: "view", label: "Remind me…", on: ["items:reminders", "items:expiry-reminders"], opens: "reminder", icon: "bell", describe: "Turns its reminder on or off and sets how many days before. It opens the Remind me dialog, whose Save sets it." },
		"save-reminder": { effect: "write", describe: "The Remind me dialog's Save: turns the reminder on (World makes the tasks in OnTrack when they're due) or off (no new tasks; those made stay)." },
		"open-occurrence": { effect: "view", agent: false, label: "Open", on: "details:arrangements", icon: "arrow-up-right" },
		"make-renewal-task": { effect: "view", label: "Make a renewal task", on: "details:arrangements", when: { tasks: true, dated: true }, opens: "task-new", icon: "list-plus", describe: "Makes a task in OnTrack to renew it, due when it renews (or ends), about the arrangement. It opens the Make a task dialog, filled in, whose Save makes it." },
		// ── Events ──
		"new-event": { effect: "view", label: "New event", on: `toolbar:${EVENTS}`, opens: "event-new", icon: "plus", primary: true, key: "n", describe: "Records something that happened. It opens the New event dialog, whose Save adds it." },
		"log-event": { effect: "view", label: "Log an event", on: ["details:things", "details:arrangements"], opens: "event-new", icon: "plus", describe: "Records something that happened to this person, thing or arrangement (an oil change, a checkup, a claim). It opens the New event dialog with it in Involved, whose Save adds it. A value for Involved replaces that list, so name this one there too." },
		"delete-event": { effect: "destructive", label: "Delete", on: "rows:events", confirm: "Delete this event for good, with its history?", icon: "trash-2", tone: "destructive", describe: "Deletes it for good." },
		"save-event": { effect: "write", describe: "The New event dialog's Save: adds the event." },
		"open-event": { effect: "view", agent: false, label: "Open", on: ["details:things", "details:arrangements"], icon: "arrow-up-right" },
		"open-involved": { effect: "view", agent: false, label: "Open", on: "details:events", icon: "arrow-up-right" },
		"open-task": { effect: "view", agent: false, label: "Open in OnTrack", on: ["details:things", "details:arrangements", "details:events"], icon: "arrow-up-right" },
		"open-money-line": { effect: "view", agent: false, label: "Open in Money", on: ["details:things", "details:arrangements", "details:events"], icon: "arrow-up-right" },
		"open-money-account": { effect: "view", agent: false, label: "Open in Money", on: "details:arrangements", icon: "arrow-up-right" },
		// ── Settings ──
		"new-kind": { effect: "view", label: "New kind", on: `page:${SETTINGS}`, opens: "kind", icon: "plus", primary: true, describe: "Adds a kind of person, thing or place. It opens the kind's dialog, whose Save adds it." },
		"edit-kind": { effect: "view", label: "Edit", on: "rows:kinds", opens: "kind", icon: "pencil", key: "e", inline: true, describe: "Changes a kind: its name, group, color and icon." },
		"save-kind": { effect: "write", describe: "The kind dialog's Save: adds the kind, or changes it." },
		"new-arrangement-kind": { effect: "view", label: "New kind of arrangement", on: `page:${SETTINGS}`, opens: "arrangement-kind", icon: "plus", primary: true, describe: "Adds a kind of arrangement, starting with a Party and a Subject role. It opens its dialog, whose Save adds it." },
		"edit-arrangement-kind": { effect: "view", label: "Edit", on: "rows:arrangement-kinds", opens: "arrangement-kind", icon: "pencil", key: "e", inline: true, describe: "Changes a kind of arrangement: its name, how it reads, color, icon and its roles on every arrangement of it." },
		"save-arrangement-kind": { effect: "write", when: { loses: false }, describe: "The kind of arrangement dialog's Save: adds it, or changes it and its roles on every arrangement of it." },
		"save-arrangement-kind-losing": { effect: "destructive", when: { loses: true }, confirm: "Roles you removed have people or things in them: they leave those arrangements. Save anyway?", describe: "The kind of arrangement dialog's Save when a role it removes has people or things in it: it asks first, and they leave those arrangements." },
		"delete-kind": { effect: "destructive", label: "Delete", on: "rows:kinds", when: { used: false }, confirm: "Delete this kind?", icon: "trash-2", tone: "destructive", describe: "Deletes a kind nothing is of." },
		"delete-used-kind": { effect: "view", label: "Delete…", on: "rows:kinds", when: { used: true }, opens: "kind-delete", icon: "trash-2", tone: "destructive", describe: "Deletes a kind some things are of, after moving them to the kind its dialog asks for." },
		"confirm-delete-kind": { effect: "destructive", describe: "The Delete kind dialog's Delete: moves its things to the kind chosen and deletes it." },
		"delete-arrangement-kind": { effect: "destructive", label: "Delete", on: "rows:arrangement-kinds", when: { used: false }, confirm: "Delete this kind of arrangement?", icon: "trash-2", tone: "destructive", describe: "Deletes a kind of arrangement nothing is of." },
		"delete-used-arrangement-kind": { effect: "view", label: "Delete…", on: "rows:arrangement-kinds", when: { used: true }, opens: "arrangement-kind-delete", icon: "trash-2", tone: "destructive", describe: "Deletes a kind of arrangement in use, after moving its arrangements to the kind its dialog asks for. Each person or thing goes to the role of the same name there; the dialog names those with none, who leave." },
		"confirm-delete-arrangement-kind": { effect: "destructive", describe: "The Delete kind of arrangement dialog's Delete: moves its arrangements and deletes it." },
		"move-up": { effect: "write", label: "Move up", on: "rows:kinds", when: { first: false }, icon: "arrow-up", describe: "Moves the kind up: People & things groups by this order." },
		"move-down": { effect: "write", label: "Move down", on: "rows:kinds", when: { last: false }, icon: "arrow-down", describe: "Moves the kind down." },
		"move-arrangement-kind-up": { effect: "write", label: "Move up", on: "rows:arrangement-kinds", when: { first: false }, icon: "arrow-up", describe: "Moves the kind of arrangement up: Arrangements groups by this order." },
		"move-arrangement-kind-down": { effect: "write", label: "Move down", on: "rows:arrangement-kinds", when: { last: false }, icon: "arrow-down", describe: "Moves the kind of arrangement down." },
	},
	dialogs: {
		"thing-new": { title: "New", forms: ["thing-draft"], submit: ["save"] },
		"arrangement-new": { title: "New arrangement", forms: ["arrangement-new-kind-draft", "arrangement-draft"], submit: ["save-arrangement"], facts: ROLE_FACTS },
		"kind-change": { title: "Change to {kind}?", forms: [], submit: ["confirm-kind-change"] },
		"event-new": { title: "New event", forms: ["event-draft"], submit: ["save-event"] },
		"measurement-new": { title: "Add measurement", forms: ["measurement-draft"], submit: ["save-measurement"] },
		"document-new": { title: "Add document", forms: ["document-draft"], submit: ["save-document"] },
		"document-edit": { title: "Edit document", forms: ["document-draft"], submit: ["save-document-edit"] },
		"task-new": { title: "Make a task", forms: ["task-draft"], submit: ["save-task"] },
		reminder: { title: "{title}", forms: ["reminder-draft"], submit: ["save-reminder"], facts: { active: { describe: "The reminder is on: field days shows." } } },
		"assignment-edit": { title: "{title}", forms: ["assignment-draft"], submit: ["save-assignment"], facts: { shares: { describe: "Its role carries shares: field share shows." } } },
		"assignment-new": {
			title: "Add to role",
			forms: ["assignment-new-draft"],
			submit: ["save-new-assignment"],
			facts: {
				...KIND_FACT,
				shares: { describe: "The role chosen carries shares: field share shows." },
			},
		},
		"term-new": { title: "Add term", forms: ["term-type", "term-head", "term-fields", "term-notes"], submit: ["save-term"], facts: TERM_DIALOG_FACTS },
		"term-edit": { title: "Edit {name}", forms: ["term-head", "term-fields", "term-notes"], submit: ["save-term-edit"], facts: TERM_DIALOG_FACTS },
		"term-change": { title: "Change {name} from a date", forms: ["term-head", "term-fields", "term-notes"], submit: ["save-term-change"], facts: TERM_DIALOG_FACTS },
		kind: { title: "{title}", forms: ["kind-draft"], submit: ["save-kind"] },
		"arrangement-kind": {
			title: "{title}",
			forms: ["arrangement-kind-draft", "arrangement-kind-roles"],
			submit: ["save-arrangement-kind", "save-arrangement-kind-losing"],
			facts: {
				...Object.fromEntries(
					ROLE_SLOTS.flatMap((r, i) => [
						[r, { describe: `The list has a ${ORDINALS[i]} role: fields place${i + 1}, takes${i + 1} and shares${i + 1} show.` }],
						[`played${i + 1}`, { describe: `Role ${i + 1} plays a part: its part decides Party or Subject.` }],
						[`shares${i + 1}`, { describe: `Role ${i + 1} carries shares: field owns${i + 1} shows, unless it is the subject.` }],
						[`subject${i + 1}`, { describe: `Role ${i + 1} is the subject.` }],
					]),
				),
				loses: { label: "a role it removes has people or things in it" },
				meant: { describe: "The kind is understood as something: each role's part shows." },
				means: { vocabulary: "meanings", label: "what the kind is understood as" },
				changed: { describe: "What it is understood as differs from the kind as saved: Since shows, and is needed." },
				sinceFrom: { describe: "Since is From a date: From shows." },
			},
		},
		"kind-delete": { title: "Delete {name}", forms: ["move-draft"], submit: ["confirm-delete-kind"] },
		"arrangement-kind-delete": { title: "Delete {name}", forms: ["move-arrangement-draft"], submit: ["confirm-delete-arrangement-kind"] },
	},
	forms: {
		// The drawer's fields, each saved as it changes; ToolBelt records and reverts them.
		thing: {
			effect: "write",
			fields: {
				name: { label: "Name", type: "text" },
				kind: { label: "Kind", type: "combobox", options: { vocabulary: "kind-names" }, freeform: true, describe: KIND },
				notes: { label: "Notes", type: "textarea", describe: "Markdown notes: what to remember about it." },
			},
		},
		// The New dialog's draft, until Save.
		"thing-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: NAMES },
				kind: { label: "Kind", type: "combobox", options: { vocabulary: "kind-names" }, freeform: true, describe: KIND },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		arrangement: {
			effect: "write",
			fields: {
				// The drawer's heading: how it reads when it has no name of its own.
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231); without one it reads as its kind says." },
				kind: { label: "Kind", type: "combobox", options: { vocabulary: "arrangement-kind-names" }, freeform: true, describe: `${ARRANGEMENT_KIND} ${KIND_CHANGE}` },
				...ROLE_FIELDS,
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false, describe: "When it next renews or comes up for renewal." },
				ends: { label: "Ends", type: "datetime", time: false, describe: "When it ends or ended; after that it shows under Ended." },
				replaces: { label: "Replaces", type: "combobox", options: { rows: ARRANGEMENTS }, describe: LINK("The arrangement this one replaces (last year's policy, the lease before)") },
				// Not `parent`: a field goes by its id as well as its label, and Parent is a role's name (Parenthood).
				partOf: { label: "Part of", type: "combobox", options: { rows: ARRANGEMENTS }, describe: LINK("The arrangement this one is part of (a rider of a policy, a plan of a contract)") },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		// New arrangement's dialog: its kind, which everything below follows from, then the rest in the drawer's order.
		"arrangement-new-kind-draft": {
			effect: "view",
			fields: {
				kind: { label: "Kind", type: "combobox", options: { vocabulary: "arrangement-kind-names" }, freeform: true, describe: `${ARRANGEMENT_KIND} ${FAMILY} Set it first: the role fields are its roles.` },
			},
		},
		"arrangement-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: "Optional: its own name (Car insurance, policy HM-2231)." },
				...ROLE_FIELDS,
				starts: { label: "Starts", type: "datetime", time: false },
				renews: { label: "Renews", type: "datetime", time: false },
				ends: { label: "Ends", type: "datetime", time: false },
				remind: REMIND("it ends (it needs Ends)"),
				replaces: { label: "Replaces", type: "combobox", options: { rows: ARRANGEMENTS }, describe: LINK("The arrangement this one replaces") },
				partOf: { label: "Part of", type: "combobox", options: { rows: ARRANGEMENTS }, describe: LINK("The arrangement this one is part of") },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"assignment-draft": {
			effect: "view",
			fields: {
				from: { label: "From", type: "datetime", time: false, describe: "Its first day in the role; empty: from the arrangement's start." },
						to: { label: "Until", type: "datetime", time: false, describe: "Its last day in the role; empty: still." },
						share: { label: "Share", type: "number", when: { shares: true }, describe: "Its share of the role as a percentage, from 0 to 100 with at most two decimals (60 or 33.33), or empty when it isn't known. Shares in a role add up to at most 100% at a time." },
					},
				},
				"assignment-new-draft": {
					effect: "view",
					fields: {
						into: { label: "Role", type: "select" as const, options: ROLES_OF_KIND, describe: `The role it comes into. ${ROLE_BY} Its first role unless set.` },
						who: { label: "Who or what", type: "combobox" as const, options: { rows: THINGS }, required: true, describe: "The person, thing or place, of a kind the role takes; Me is the person. It must be in World already (New adds it)." },
						from: { label: "From", type: "datetime" as const, time: false, describe: "Its first day in the role: today unless set; empty: from the arrangement's start." },
						to: { label: "Until", type: "datetime" as const, time: false, describe: "Its last day in the role, for one who left; empty: still." },
						share: { label: "Share", type: "number" as const, when: { shares: true }, describe: "Its share of the role as a percentage, as Edit dates takes it." },
					},
				},
				// A term's dialogs: its type (when new), its name, its type's fields, then its notes.
				"term-type": {
					effect: "view",
					fields: {
						type: { label: "Type", type: "select", options: { vocabulary: "term-types" }, when: { mode: "new" }, required: true, describe: 'What kind of term it is, by its label or id (Vocabulary "term-types" says what each is for): its fields follow.' },
					},
				},
				"term-head": {
					effect: "view",
					fields: {
						name: { label: "Name", type: "text", when: { mode: ["new", "edit"], termType: NAMED_FREELY }, describe: "What the person calls it (Rent, Premium, Deposit); its type's name when empty." },
						idName: { label: "Name", type: "combobox", options: IDENTIFIER_NAMES.map((n) => ({ value: n, label: n })), freeform: true, when: { mode: ["new", "edit"], termType: IDENTIFIER.id }, describe: `What a number or ID is: one of the common names (${IDENTIFIER_NAMES.join(", ")}) or any other text. Left empty, it's named ${IDENTIFIER_NAMES[0]}.` },
						at: { label: "Period on", type: "datetime", time: false, when: { mode: "edit" }, describe: "A day in the period to correct: its fields show (the period in effect today unless set)." },
						from: { label: "From", type: "datetime", time: false, when: { mode: ["edit", "change"] }, describe: "Change from a date: the first day the new fields hold (required). Edit: the day the period starts; empty for the first period, from the term's start." },
					},
				},
				"term-fields": { effect: "view", fields: TERM_FIELDS as Record<string, never> },
				// Notes last, below what the term says: the dialog reads top down as the term does.
				"term-notes": {
					effect: "view",
					fields: {
						remind: { ...REMIND("each due date (a renewal: its last day to cancel; a notice period: the last day to give notice)"), when: { mode: "new", termType: [...REMINDED_TERMS] } },
						notes: { label: "Notes", type: "textarea", when: { mode: ["new", "edit"] } },
					},
				},
		event: {
			effect: "write",
			fields: {
				title: { label: "What happened", type: "text", describe: HAPPENED },
				date: { label: "When", type: "datetime", time: false, describe: "The day it happened: today or earlier." },
				involved: { label: "Involved", type: "tags", keys: { vocabulary: "involve-tag" }, describe: INVOLVED },
				notes: { label: "Notes", type: "textarea" },
			},
		},
		"event-draft": {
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
				quantity: { label: "What was measured", type: "combobox", options: { vocabulary: "quantities" }, freeform: true, describe: "What the reading is of, in the person's words: Odometer, Weight, Tyre tread, Electricity meter. One it has had before keeps its spelling and brings its unit; the thing's latest reading's to start with." },
				value: { label: "Value", type: "number", describe: 'The number read, in plain digits with "." as the decimal mark: 84900 or 4.2.' },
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
				remind: REMIND("it expires (it needs Expires)"),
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
		"reminder-draft": {
			effect: "view",
			fields: {
				active: { label: "Remind me", type: "switch", describe: "On: World makes a task in OnTrack for each due date or deadline, the days below before it. Off: no new tasks; those made stay." },
				days: { label: "Days before", type: "number", when: { active: true }, describe: "How many days before it's due the task comes (0: on the day), 0 to 366." },
			},
		},
		// ── Settings ──
		"kind-draft": { effect: "view", fields: KIND_FIELDS },
		"arrangement-kind-draft": { effect: "view", fields: ARRANGEMENT_KIND_FIELDS },
		"arrangement-kind-roles": { effect: "view", fields: ROLES_FIELDS },
		"move-draft": { effect: "view", fields: { to: { label: "Move its things to", type: "select", options: { vocabulary: "kinds" }, required: true, describe: "The kind its things become." } } },
		"move-arrangement-draft": { effect: "view", fields: { to: { label: "Move its arrangements to", type: "select", options: { vocabulary: "arrangement-kinds" }, required: true, describe: "The kind its arrangements become: each person or thing goes to the role of the same name there; those with none leave." } } },
	},
	vocabularies: {
		involved: { describe: "Everyone and everything in People & things, by name: who a role can hold. Me is the person. One that isn't here yet is added first, with New on screen things", entries: () => lists.things().map((e) => ({ ...e, flag: true })) },
		"shared-involved": { describe: "The people, things and places a role that carries shares can hold, by name, each with its share as a percentage (60%); Me is the person", entries: () => lists.things().map((e) => ({ ...e, freeform: true, values: SHARE_PRESETS.map(shareWords) })) },
		quantities: { describe: "The quantities World has readings of (Odometer, Weight), by their spelling: a measurement's or a service interval's reading", entries: () => lists.quantities().map((q) => ({ id: q, label: q })) },
		"term-types": { describe: "The types of term an arrangement can have", entries: () => TERM_TYPES.map((t) => ({ id: t.id, label: t.label, describe: t.describe })) },
		"involve-tag": { describe: "What an event can involve: key thing (the people, things and places, by name; Me is the person) and key arrangement (the arrangements, by name)", entries: () => [typeEntry("thing", lists.things()), typeEntry("arrangement", lists.arrangements())] },
		"about-tag": { describe: "What a task can be about: key thing, key arrangement and key event (by what happened and its date), each by name", entries: () => [typeEntry("thing", lists.things()), typeEntry("arrangement", lists.arrangements()), typeEntry("event", lists.events())] },
		kinds: { describe: "The person's kinds of people, things and places, in their order", entries: () => lists.kinds() },
		"kind-names": { describe: "A thing's kind, by name: one of the person's kinds, or a new name, which adds that kind", entries: () => lists.kinds().map((k) => ({ id: k.label, label: k.label })) },
		"kind-flags": { describe: "The kinds a role takes", entries: () => lists.kinds().map((k) => ({ ...k, flag: true })) },
		"arrangement-kinds": { describe: "The person's kinds of arrangement, in their order", entries: () => lists.arrangementKinds().map(({ id, label }) => ({ id, label })) },
		"arrangement-kind-names": { describe: "An arrangement's kind, by name, each with its roles in order (role1, role2…): one of the person's kinds of arrangement, or a new name, which adds it", entries: () => lists.arrangementKinds().map((k) => ({ id: k.label, label: k.label, ...(k.values && { values: k.values }), ...(k.describe && { describe: k.describe }) })) },
		meanings: { describe: "What a kind of arrangement can be understood as, each with the parts its roles play", entries: () => MEANINGS.map((m) => ({ id: m.id, label: m.label, values: m.parts.map((p) => ({ value: p.id, label: p.label })), describe: `${m.summary} Needs: ${m.parts.filter((p) => p.needed).map((p) => p.label).join(", ")}.` })) },
		"icon-tag": { describe: "The icons a kind can show, as the tag icon, by label", entries: () => [{ id: "icon", label: "Icon", values: iconValues }] },
	},
});

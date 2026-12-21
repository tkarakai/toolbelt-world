# Architecture

World is a portable ToolBelt plugin (`world`): the people, things and places in a person's life,
the arrangements between them and what happened to them, with their measurements and documents, each with notes and a permanent record of every change. It keeps
what is and what happened; what the person is doing about it belongs to OnTrack. One person's
data, on one Mac: there are no accounts and no sharing.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(world())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, reverts, the dialogs' drafts, opening files. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): agents' map and the screens' builders. |
| `src/ui.ts` | How the screens look: tables, drawers, dialogs; search and filters. |
| `src/model.ts` | What World keeps and its rules: kinds, things, Me, arrangements with their roles, happenings, measurements, documents, labels, dates. |
| `src/store.ts` | The SQLite database: records and their revisions. |
| `src/upgrade.ts` | Upgrades an older `world.sqlite` to the schema the code reads. |
| `src/migrate.ts` | The manifest's migration entry (`migrate.js`): runs `upgrade.ts` on ToolBelt's staged data. |
| `src/services.ts` | The `subjects` service World provides, and its use of OnTrack's `tasks`. |
| `src/sample.ts` | The fictional data a sandboxed profile starts with. |

## Data

One SQLite database, `world.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
ToolBelt snapshots the database and its WAL together and stores SQLite files by page, so a
change costs about one page per snapshot. Every change is written in a transaction before its
event returns, so `prepare` always answers ready.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (2), checked on open; `self`, Me's id; `seeded`, set once the default kinds are made |
| `record` | `id` (one AUTOINCREMENT sequence: a deleted record's id is never given to another, of any type), `type` (`kind`, `arrangement-kind`, `thing`, `arrangement`, `happening`, `measurement`, `document`), `created` (epoch ms) |
| `revision` | `record`, `rev` (1, 2, …), `state` (JSON), `valid_from`, `recorded_at` |

**Facts are never overwritten.** Every change adds a revision holding the record's whole state
after it, as JSON with its keys sorted at every level (`stable`), so equal states write equal
bytes. Each revision has two times: `recorded_at`, when World learned it (epoch ms), and
`valid_from`, when it became true in the world (a local date, `YYYY-MM-DD`), or null when that is
when it was recorded. A record's state now is its newest revision. A change that changes nothing
adds no revision. Deleting a record deletes it and its revisions for good (`on delete cascade`).
The screens show the state now; screens for earlier states can come later from the same rows.

ToolBelt's per-record history sits beside this: a drawer's History shows the changes made through
the screens for 90 days and reverts them. World's own revisions are permanent.

A data schema change needs a new `data.schema` and a step in `upgrade.ts`; the database refuses a
schema other than the one the code reads. ToolBelt runs the manifest's migration entry
(`migrate.js`, built from `src/migrate.ts`; docs/plugins.md, "Lifecycle and migrations") on a
staged copy of the data before the new version starts; a fresh install has no `world.sqlite` and
skips it. `upgrade` runs every step in one transaction, so a failure leaves the database as it was
and a retry starts over. It rewrites every revision into the new shape: what was true and when
stays as it was.

**Schema 1 → 2** (World 0.1.0 → the next version): the default kinds and kinds of arrangement become
records (with Other, stone, only when a thing or an arrangement was "other"); each thing's and
arrangement's `kind` holds the record's id; an arrangement's two parties (`type`, `a`, `b`) take
their kind's roles of the same name, with the record's creation day as `added`, and a default role
whose kinds wouldn't take a 0.1.0 party takes any kind; `replaces` and `parent` start empty; a happening's `things`
become its `involved`. `seeded` is set, so the
defaults aren't made again. `test/fixtures/world-0.1.0.sqlite`, made by World 0.1.0's own code,
is what the tests and `verify-package.ts` upgrade.

### Kinds

`{ name, plural, color, icon, order }`: what a thing is. They are the person's: a new World
starts with Person, Organization, Home, Vehicle, Pet, Device and Place (`DEFAULT_KINDS`, made once,
`seed`), and the person adds, renames, recolors, reorders and deletes them on the Settings screen,
or adds one by typing a new name in a Kind field. A name is unique without case; `plural` names the
group on People & things (the name when empty); `color` is one of the SDK's `HUES` (a new kind gets
the one fewest kinds use); `icon` is one of `ICONS`, a curated list of Lucide icons. Deleting a kind
moves its things to another first (a revision each) and puts that kind in its place in the roles
that took it; the last kind stays. A thing's kind change is refused when a role it is in wouldn't
take the new kind.

### Kinds of arrangement

`{ name, verb, color, icon, order, roles }`: what an arrangement is, and the roles every
arrangement of it has. The defaults (`DEFAULT_ARRANGEMENT_KINDS`): Ownership (Owner, Owned: "owns"), Insurance
(Insurer, Insured, Policyholder), Care, Service, Employment, Lease, Membership, Subscription,
Warranty and Loan. A role (`RoleTemplate`) is `{ id, name, participation, kinds, color? }`: its name, unique
in the kind; whether it is a participant (someone taking part) or the subject (what it's about);
the kinds it takes (any when empty); and its color, a hue. A role without one (the defaults, and
roles from before colors) shows its kind's color, a subject slate (`roleColor`), until the
person's first Save of the kind's dialog stores what its dot showed. At most six roles (`MAX_ROLES`). `verb` (at most 60
characters) reads the arrangement as "{first role} {verb} {second role}". A new kind, from
Settings or typed as a new name, starts with Party (participant) and Subject (`World.NEW_ROLES`).
Roles live only here: an arrangement points to its kind, and each assignment names a role by id,
so renaming, reordering or adding a role (`addTemplate`, `changeTemplate`, `moveTemplate`) shows
in every arrangement of the kind at once. Removing one (`removeTemplate`) removes the assignments
in it (`templateUses` lists them first). A change to a role's kinds that would leave a thing in a
role that doesn't take it is refused. Deleting a used kind moves its arrangements to another first,
each assignment to the role of the same name there (`kindChange`); those with none leave.

### Things

`{ name, kind, notes, archived }`; `kind` is a kind's id. A name is trimmed, its spaces collapsed,
and must have 1–200 characters; notes at most 100,000; its kind must be there.

**Me** is the person: a thing World makes when the data has none (`selfId`, kept as `meta.self`),
of the Person kind (else the first), named Me until the person renames it, everywhere by that
name. It can't be archived or deleted. Search finds it by "me", "you" and "myself" (`ME_WORDS`)
as well as by its name.

**Labels** (`labels`) name things where a choice lists them, unique: the name, else the name with
its kind ("Jordan (Pet)"), else with its id too ("Jordan (Pet 12)").

### Arrangements

`{ kind, name, starts, renews, ends, notes, replaces, parent, assignments }`: a continuing
relationship between things, each in a role (LifeOR2's arrangement and its assignments; the role
definitions are its kind's, `roles(a)`). Its kind is always one of the person's and can only be
changed (`setArrangementKind`): each assignment moves to the new kind's role of the same name,
without case, and one with none, or whose thing the role wouldn't take, is dropped, only when the
caller says so (`drop`, after `kindChange` has named them); otherwise the change is refused. An **assignment** is `{ id, role, thing, from, to, added }`: a thing in a role, with when
it was (`from`, `to`: local dates, "" for from the start and still) and the day World learned it
(`added`). Several things can be in a role, and a thing in several roles. A thing must be of a
kind its role takes. At most 200 assignments.

A role's pills (`setRole`) say who is in it now: a thing added comes in today, or from the start
while the arrangement is new today; a thing taken out ends yesterday, or is deleted when World
learned of it today or it hadn't started: a correction, not a change in the world. Its dates are
edited one by one, and deleting one is for mistakes. An assignment is **current** until its `to`
is before today; the screens and titles name the current ones.

`replaces` (the arrangement this one replaced, such as last year's policy) and `parent` (the one
it is part of) are arrangement ids or null, never itself or a loop; deleting one clears them in
the others (a revision each). Dates are local dates or ""; impossible ones (Feb 30) are refused. An
arrangement **reads** (`title`) as its own name, else its kind's verb between its first two roles'
current things ("Harbor Mutual insures Blue hatchback"; "Me and Sam own the house", the verb made
plural by `pluralVerb`), else as its kind with all its current things ("Lease: Harbor Mutual"),
and has **ended** once its end date is before today. There is no status: ended comes from the end
date. Ownership shares come later, with money.

### Happenings

`{ title, date, involved, notes }`: something that happened, on a day, to the things and
arrangements it involved (an oil change, a vaccination, a purchase, a claim). A past fact, never a
plan: its date is needed and can't be after today (something to do later is a task in OnTrack).
`involved` holds thing and arrangement ids (one id sequence covers every type, so an id says which
it is: `typeOf`), each once, at most 50; a deleted thing or arrangement leaves them (a revision of
each happening). **Labels** (`happeningLabels`): what happened and its date ("Oil change, Dec 7,
2026"), with the id too when two match. A new happening's first
revision holds from its date (`valid_from`); later changes are corrections, recorded when made.

### Measurements

`{ thing, quantity, value, unit, date, notes }`: a reading of something about a thing on a day (an
odometer, a weight). `value` is a number; people's ways of writing one ("84,900", "1 250.5") are
read (`parseNumber`). A quantity the thing already has keeps its first spelling (matched without
case) and, given no unit, takes the unit it had last. The date can't be after today; the first
revision holds from it. Readings are added and deleted, never edited.

### Documents

`{ thing, title, path, expires, notes }`: a link to one of the person's files, where it is. World
never copies, moves, renames or changes the file; removing the link, or deleting the thing, leaves
it. A path is absolute (`~/…` and `file://…` are made so, `checkPath`); the file needn't exist,
and one that doesn't shows as missing. The title is the file's name unless given. A document has
**expired** once its expiry date is before today.

World's own files (the sandbox's sample documents, in its data folder) are kept as `world-data:`
paths relative to the data folder, resolved with `dataDir()` when used (`filePath`) and shown as
"World data/…": ToolBelt prepares a plugin's data in a transaction folder and moves it, so an
absolute path into the data folder doesn't last. Only World adds such paths; a person's path is
always absolute.

A refused change throws `Invalid`, which the plugin turns into `InvalidInput` with the same
words, so the person and agents read why.

## Screens

Each page has a search box and filters (the SDK's view: `views` declares them; their events never
reach `onEvent`), a summary and a New button (N). New opens a dialog over a draft kept per surface
and instance (`drafts`), so an agent's dialog never touches the person's. Save checks the draft,
adds the record, records the add, shows a toast and, for the person, selects the new row
(`navigate`). A refused Save shows why in the dialog and adds nothing. Closing the dialog or the
instance drops the draft. Drawer forms save each field as it changes, adding a revision; ToolBelt
records and reverts form fields itself. With `ui.history`, every drawer ends with History.

**People & things** (`screen:things`, the default): the table `things`, Name (with the kind's
icon; Me marked You), Kind (a tag in its color) and Updated, grouped by kind in the person's order
(each group named by its plural), Me first among people, then by name. With the optional
`ui.group-add`, the table carries `groupAdd: new-thing-in` (on `page:things`, `agent: false`, key
`n`): a kind header's + sends the kind's id as the first of `groups`, and New opens with that kind
(`thingDraftIn`; a kind that's gone starts as New does). Search matches every word in
the name, kind or notes, and "me" finds Me. Without the Archive filter,
archived things are left out; with it, only they show. The Kind filter counts each kind.

- Row actions: Archive (A) or Unarchive, both revertible from History; Delete, which asks first
  and takes the thing out of its arrangements (a record each). Me offers neither.
- The drawer: the `thing` form (the name as the heading, Kind as a free-form combobox over the
  `kind-names` vocabulary, where a new name adds a kind and empty is refused, Notes in Markdown), then
  **Arrangements**: each arrangement it is in, how it reads, its roles in it (with their dates once
  ended) and its next date (Renews, Ends or Ended), ended ones last. With `ui.list-open`, clicking one shows it on the
  Arrangements screen (`open-arrangement`). Then **What happened**: its ten newest happenings, each
  with the date and who else was involved (the rest counted, on Happenings); clicking one shows it
  there (`open-happening`). The card's Log a happening opens New happening over this screen with
  the thing involved; its Save keeps the person with the thing.
- **Documents** (the table's list `documents`): each link's title, path, its file's Finder icon
  (`file:<path>`) and Expires, Expired or File missing. Each item offers Open and Show in Finder
  (`external`: `/usr/bin/open`, with `-R` to reveal; a missing file is refused with where it was;
  a sandboxed profile only says what it would open), Edit (a dialog over the link; a path left as
  shown stays) and Remove. Add document opens the Add document dialog.
- **Measurements** (list `measurements`): the latest value of up to four quantities as figures
  (`stats`), then the 20 newest readings, each with Delete. Add measurement opens its dialog,
  starting today. Changes to both lists are recorded on the thing's row (Measurement, Document).
  A row's `stats` aren't shown beside a pane, and no drawer node draws a trend yet.

**Arrangements** (`screen:arrangements`): the table `arrangements`, Arrangement (how it reads),
Kind, Renews and Ends, grouped by kind in the person's order, ended ones last under Ended. With
`ui.group-add` a kind header's + (`new-arrangement-in`, on `page:arrangements`) opens New
arrangement of that kind with its role fields (`arrangementDraftIn`); Ended carries `add: false`.
Happenings, grouped by month, has no +. Search
matches how it reads (with and without its own name), its kind and its notes; the Kind filter
counts each kind.

- Row action: Delete, which asks first.
- The drawer: the `arrangement` form: Name as the heading (its placeholder is how it reads
  without one), Kind (a free-form combobox over `arrangement-kind-names`: a new name adds a kind of
  arrangement with Party and Subject; empty is refused; a change that would drop anyone opens
  `kind-change`, which names them, and `confirm-kind-change` makes it, and only then the new
  kind a typed name asks for), one tags field per role of
  its kind, labeled by it, with the things in it now as pills over the `involved` vocabulary,
  Starts, Renews, Ends, Replaces and Part of (choices over the `arrangements` vocabulary) and
  Notes. Then **Dates & history** (`dates`, collapsible and closed with `ui.collapsible-cards`):
  every assignment, its role and dates, ended ones muted; Edit dates opens `assignment-edit`,
  Delete removes a mistake, and with `ui.list-open` clicking one opens the thing (`open-party`).
  **Linked arrangements**:
  Replaces, Replaced by, Part of and Includes, each opening the other (`open-linked`). **What
  happened**: as on a thing, with Log a happening involving the arrangement.
- New arrangement starts empty, Name first and no kind; choosing a kind shows its roles, and a
  Kind typed as a new name shows a new kind's roles and adds the kind on Save.

The form's role fields are six fixed slots (`role1`…`role6`), each shown only while the
arrangement has that role (facts `role1`…), its label the role's name: a declared tags field's
keys must be its whole vocabulary, so a field per role can't take a set of its own.

**Happenings** (`screen:happenings`): the table `happenings`, What happened, Involved and When,
newest first, grouped by month. Search matches what happened, who it involved and its notes.

- Row action: Delete, which asks first.
- The drawer: the `happening` form (What happened as the heading, When, Involved, Notes), then
  **Tasks** (as on a thing) and **Involved**, which with `ui.list-open` opens the thing or the
  arrangement (`open-involved`).
- **Involved** (and Make a task's About) is a tags field with a key per type of record, picked
  first, then which one by its label: `thing` (Person or thing) and `arrangement`, and for About
  `happening` too (`subjectKeys`, vocabularies `involve-tag` and `about-tag`). Each key holds
  several (`ui.tag-multiple`, required). With `ui.rich-tag-picker` the values come from the
  page's `things`, `arrangements` and `happenings` catalogs, with their icons, kinds and dates.
- New happening starts today.

**Settings** (`screen:settings`, `role: "settings"`: ToolBelt 0.46 shows it in its Settings under
Plugin settings, with a cog in World's header; older hosts show it as a tab), as OnTrack keeps its labels: a page of two cards, each with its
New action (`on: "page:settings"`) and a table without drawers. Each row offers Edit (E, inline),
which opens the same dialog as New with the row's values, Delete, Move up and Move down. A dialog
changes nothing until Save, which records each field it changed on the row.

- **Kinds of people & things**: the table `kinds`: Kind (its icon and its color as a dot), Group,
  Only for roles (the roles of kinds of arrangement whose kinds include it, "Insurer (Insurance)")
  and Things, in the person's order. The `kind` dialog ("New kind" or "Edit Home", form
  `kind-draft`): Name, Group, Color as the hues and Icon as a tag whose values are the labels of
  `ICONS` (with `ui.rich-tag-picker` the page's `icons` catalog, keyed by label, gives each its
  icon). Icon is declared `required` (both dialogs): hosts that know it give its pill no ×, and
  emptying it is refused either way. Delete is at once for an unused kind, else through
  `kind-delete`, which asks for the kind its things move to.
- **Kinds of arrangement**: the table `arrangement-kinds`: Kind, Reads as, Roles (a pill each in
  the role's color; hovering one says its place and what it takes) and Arrangements. The `arrangement-kind` dialog:
  `arrangement-kind-draft` (Name, Reads as, Color, Icon), then `arrangement-kind-roles`: Roles as
  an `options` field (`ui.options-field`: renamed in place, added, removed, dragged; each item
  counts who is in it now; with `colors` each item's dot opens the swatches, and a new item comes
  with the hue the host gives it, the list's least used), and for each role in the list, Place (`placeN`) and Takes (`takesN`),
  labeled by its name. The draft keeps each role by a key (`r<id>` for the kind's, `new<n>` for
  added ones), and Save sends them to `World.saveArrangementKind` (`setRoles`): ids keep their
  roles, new ones get the next ids, and a role left out is removed with whoever was in it. While a
  removed role has people or things in it (`roleLosses`), the dialog lists them and its fact
  `loses` makes Save `save-arrangement-kind-losing`, which asks first; the plain Save is refused.
  A used kind's delete asks where its arrangements go (`arrangement-kind-delete`), naming who the
  chosen kind has no place for.

**Sandbox mode**: a sandboxed profile with only Me starts with `SAMPLE`, `SAMPLE_ARRANGEMENTS` and
`SAMPLE_HAPPENINGS`, `SAMPLE_MEASUREMENTS` (dated back from today) and `SAMPLE_DOCUMENTS`, fictional,
once. Sample documents with text are written into World's data folder (`Sample documents`); one
without stays missing, to show that state.

## Services

The contracts are public and versioned: a new major `api` for anything that breaks callers, a new
minor for additions. Both need capability `services` (optional: without it, World works alone).

### `subjects` (World provides, API 1.3.0)

A subject is one of World's things, arrangements or happenings: `{ id, type, typeLabel, name,
label, kind, kindLabel, icon, archived, self, date?, screen }`. `id` is World's id as text and stays when the
person renames it; `type` is `thing`, `arrangement` or `happening` (1.1; `typeLabel` "Person or
thing", "Arrangement", "Happening"); `label` is the name as World's choices show it, unique. A
thing's `kind` is the id of the person's kind, as text (`kindLabel` its name: the person can rename
it), and `self` marks Me, the person. An arrangement's `name` is how it reads, its `kind` its kind
of arrangement's, and it is `archived` once it has ended. A happening's `kind` is "" (`kindLabel`
"Happening") and `date` its day. `icon` is a Lucide icon name: its kind's, the person's choice
(a happening's `history`), for a picker's rows. `screen` (1.2) is the World screen that shows it
(`things`, `arrangements` or `happenings`), where `id` selects it: with `navigate.plugins` a
caller opens it by `ctx.navigate(screen, { plugin: "world", select: id })`. Every caller
sees the same subjects: they are the person's, not the caller's.

| Method | Params | Answer |
| --- | --- | --- |
| `list` | `{ query?, limit?, archived?, types? }`: `types` (1.1) some of `thing`, `arrangement`, `happening` (`thing` alone when left out, as 1.0 answered); `query` matches every word in a name, kind or notes (an arrangement's people and things too); `limit` 1–500 (200); archived things and ended arrangements only with `archived: true` | `{ subjects, total }`: things in People & things' order, then arrangements in Arrangements' order, then happenings newest first; `total` counts all that matched |
| `get` | `{ ids: [...] }`, at most 500 | `{ subjects }`, each with `dates`: `[{ what, date }]` from today on, soonest first: a thing's arrangements' renewals and ends and its documents' expiries, an arrangement's own, none for a happening; ids World doesn't have are left out |
| `recordHappening` | `{ title, date?, subjects?, notes? }`: as New happening takes them, `date` today or earlier (today); `subjects` things or (1.1) arrangements | `{ id }` of the happening |

Params World would refuse (a bad id, a future date, an empty title) answer `invalid` with words
people can read. `forget` deletes nothing: a happening a caller recorded is the person's.

**Change signals (1.3).** With `services.changes` (optional; ToolBelt 0.47), World tells every
consumer allowed to use `subjects` what a change altered, once it has committed:

| Change | Signal |
| --- | --- |
| A thing, an arrangement or a happening added, changed or deleted (in a drawer, a dialog, a revert, an agent's change, `recordHappening`) | `ids`: its id, and the ids of every other subject whose answer (with `get`'s `dates`) or the words `list` searches it by changed with it: renaming a thing renames the arrangements it's in and changes their parties' words, an arrangement's renewal is in its people's and things' dates, deleting a thing takes it out of its arrangements and happenings |
| A document added, changed or removed | `ids`: its thing's, when its title or expiry is in the thing's `dates` |
| A kind or a kind of arrangement added, renamed, recolored, given another icon, reordered or deleted, or its roles changed | no ids (`all`): it can change how many subjects read and the order `list` answers in |
| More than 100 subjects changed at once | no ids (`all`) |
| A measurement, settings | none: not in any answer |

Ids are the subjects' ids, as `subjects` answers them. Time passing (an arrangement ending, a date
moving into the past) sends nothing; the next signal includes what it changed. The plugin
(`written` in `plugin.ts`) gets each record the store writes (`Store.onWrite`), and at the end of
the tick, once the change's transaction committed, compares every subject's answer
(`subjectAnswers`) with the last ones and sends one `ctx.services.notify("subjects", …)`. It
schedules that from the change's own async context, so a happening recorded answering a consumer's
`recordHappening` reaches that consumer as `yours`. Without the capability it keeps no answers and
sends nothing.

### `tasks` (World uses, API 1.0)

OnTrack provides it. Its subjects are World's ids, kept apart from other callers' by the caller's
plugin id.

| Method | Params | Answer |
| --- | --- | --- |
| `about` | `{ subjects?, open? }`: World's ids (all of World's when left out); `open` (true) leaves settled and archived tasks out | `{ tasks: [{ id, number, title, state, stateLabel, done, due, subjects, screen? }] }`; `screen` (1.1) the provider's screen that shows the task, where `id` selects it |
| `create` | `{ title, subjects, due?, notes? }`: `due` `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, `notes` the description | `{ id, number }` of the new task |

World asks `about` when People & things or Arrangements draw (`Tasks.current`), waits at most
`TASKS_WAIT_MS` (1.5 s) and keeps the answer `TASKS_FRESH_MS` (2 s), so a burst of renders asks
once; a slower answer draws the screen again when it comes. A failed call shows why in the drawer
instead of the tasks. A change of the service's state (`onServiceState`) drops the answer.
World asks again (`Tasks.check`), drawing again only when the answer differs: with `in-view`, when
one of its screens comes into view (`onInView`); when the provider says its tasks changed
(`onServiceChange("tasks")`, capability `services.changes`, any `ids`, `all` or `yours`), asking
once more after an answer already on its way, which may predate the change; and, from a provider
that doesn't say, every `TASKS_POLL_MS` (30 s) while a screen stays in view. OnTrack says when its
tasks change from `tasks` 1.2 (`TASKS_SIGNALS_API`): with `services.changes` and a provider at 1.2
or later (`Tasks.signals`) World doesn't ask on a timer, and it starts or stops the timer when the
provider changes (`onServiceState`). World keeps using `tasks` 1.0: signals need no newer method.
Out of view it doesn't ask on a timer. While
`tasks` is available, a thing's, an arrangement's and a happening's facts say so (`tasks`), and
their drawers show **Tasks**: the open tasks about it, as `#42 Renew the car insurance` with the
state and due date. While World isn't
allowed yet, the card says ToolBelt's reason; without OnTrack, or on older hosts, there is no card.
Make a task (all three) and Make a renewal task (arrangements with a renewal or end date: titled
"Renew …", due then, about the arrangement) open the Make a task dialog (`task-draft`: Task, Due,
About, Notes); its Save
(`save-task`, `external`) calls `create`, and OnTrack's refusal shows in the dialog. World records
nothing: the task is OnTrack's. With `ui.list-open` and `navigate.plugins` (ToolBelt 0.46), and
from a provider whose tasks say their `screen`, clicking a task opens it there (`open-task`:
`ctx.navigate(screen, { plugin: <the provider>, select: id })`), and Back returns; otherwise a task
isn't a link.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a New dialog is `view`; its Save is the one change, so adding a record costs one approval.
Fields are set in drawers (`write` forms), each edit one approval unless the person allows more.
The `things` vocabulary lists every thing by its label, and the person is Me. `involved` lists
the same as flags, for an arrangement's roles; `involve-tag` and `about-tag` list things,
arrangements and (for About) the newest 1,000 happenings by label, a key per type; an agent's value for
a tags field replaces the list, so the descriptions say to name what stays too. `kinds` and
`arrangement-kinds` list the kinds by id (for filters and moves), `kind-names` and
`arrangement-kind-names` by name for the Kind comboboxes, `kind-flags` the kinds a role takes,
`arrangements` every arrangement by its unique label (`arrangementLabels`) and `icon-tag` the
icons by label. A vocabulary holds at most 500 entries (`DECLARED_LIMITS`), so the map names at most
500 things. The New dialog's Name says that something to do about a thing is a task in
OnTrack. Following a link between screens (`open-arrangement`, `open-party`, `open-happening`,
`open-involved`, `open-linked`) is the person's only.
Deletes are `destructive` and always ask; Open and Show in Finder are `external`. A thing's
documents and measurements are lists (`agent.lists`): agents run an item's action with row and
item.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check. `test/model.test.ts`: Me, checks, labels, the default kinds and
kinds of arrangement, editing, reordering and deleting them, roles that every arrangement of a
kind shares and what they take, changing an arrangement's kind, keeping things' and roles' kinds in
step, a role's pills and their dates, Replaces and Part of, how
arrangements read (with plural verbs), ended, deleting a party; happenings' checks, order and
deleting a thing; happenings that involve arrangements, and deleting one. `test/upgrade.test.ts` upgrades the 0.1.0 fixture: kinds, roles, every revision,
and a failure that leaves it as it was. `test/services.test.ts` calls `subjects` as other plugins do and fakes OnTrack's `tasks`: lists,
refusals, Make a task and Make a renewal task, a failed and a slow provider, not allowed, absent,
and an older host; change signals: the ids a thing's, an arrangement's and a happening's change
sends (with those it reaches), none for a measurement or an unchanged edit, no ids for a kind,
`yours` for a happening recorded answering a call, nothing without the capability; OnTrack's
signals asking again and drawing only when the tasks differ, asking once more after an answer on
its way, and the timer off with signals and on without them or from an older provider. `test/plugin.test.ts` runs the plugin on the SDK's
fake host: every render is checked against the declaration (`host.rejected`) and every message
against the host's validators (`host.invalid`); it covers the four screens (Settings with its two tables and their dialogs), their drawers, New
dialogs and refusals, kind changes and role removals that ask first, Log a happening from a thing, an agent's dialog apart from the person's, drawer edits as revisions,
Archive and its revert, deletes, links between screens, search and filters, the sandbox sample
measurements and documents (opening through an injected opener, the sandbox's refusal to open, the
sample's relative paths), and hosts without `ui.history` or `ui.list-open`. `scripts/verify-package.ts` runs the built
archive as ToolBelt does, adds a thing through events and checks `world.sqlite` keeps it, then runs
`migrate.js` on a copy of the 0.1.0 fixture as ToolBelt's migration request does.

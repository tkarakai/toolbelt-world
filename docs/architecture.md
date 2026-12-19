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
| `src/model.ts` | What World keeps and its rules: things, Me, arrangements, happenings, measurements, documents, labels, dates. |
| `src/store.ts` | The SQLite database: records and their revisions. |
| `src/services.ts` | The `subjects` service World provides, and its use of OnTrack's `tasks`. |
| `src/sample.ts` | The fictional data a sandboxed profile starts with. |

## Data

One SQLite database, `world.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
ToolBelt snapshots the database and its WAL together and stores SQLite files by page, so a
change costs about one page per snapshot. Every change is written in a transaction before its
event returns, so `prepare` always answers ready.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (1), checked on open; `self`, Me's id |
| `record` | `id` (one AUTOINCREMENT sequence: a deleted record's id is never given to another, of any type), `type` (`thing`, `arrangement`, `happening`, `measurement`, `document`), `created` (epoch ms) |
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

A data schema change needs a migration entry (docs/plugins.md, "Lifecycle and migrations") and a
new `data.schema`; the database refuses a schema other than the one the code reads.

### Things

`{ name, kind, notes, archived }`. **Kinds** are fixed (`KINDS`): person, organization, home,
vehicle, pet, device, place, other, each with a group name and a Lucide icon. A name is trimmed,
its spaces collapsed, and must have 1–200 characters; notes at most 100,000; a kind must be known.

**Me** is the person: a thing World makes when the data has none (`selfId`, kept as `meta.self`),
named Me until the person renames it. It can't be archived or deleted.

**Labels** (`labels`) name things where a choice lists them, unique: the name, else the name with
its kind ("Jordan (Pet)"), else with its id too ("Jordan (Pet 12)").

### Arrangements

`{ type, a, b, name, starts, renews, ends, notes }`: a continuing relationship between two
things, each in a role. **Kinds** are fixed (`ARRANGEMENT_TYPES`), each naming its two roles and
how it reads: ownership (Owner, Owned: "{a} owns {b}"), insurance (Insurer, Insured), care
(Provider, Patient), service (Provider, Client), employment, lease, membership, subscription,
warranty, loan and other. `a` and `b` are thing ids: both are needed and must differ; a party
that's deleted becomes null (a revision of the arrangement). Dates are local dates or "";
impossible ones (Feb 30) are refused. An arrangement **reads** as its own name, or its kind's
sentence with the parties' labels ("Harbor Mutual insures Blue hatchback", "—" for a deleted
party), and has **ended** once its end date is before today.

### Happenings

`{ title, date, things, notes }`: something that happened, on a day, to the things it involved (an
oil change, a vaccination, a purchase). A past fact, never a plan: its date is needed and can't be
after today (something to do later is a task in OnTrack). `things` are thing ids, each once, at
most 50; a deleted thing leaves them (a revision of each happening). A new happening's first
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
icon; Me marked You), Kind and Updated, grouped by kind in `KINDS` order, Me first among people,
then by name. Search matches every word in the name, kind or notes. Without the Archive filter,
archived things are left out; with it, only they show. The Kind filter counts each kind.

- Row actions: Archive (A) or Unarchive, both revertible from History; Delete, which asks first
  and takes the thing out of its arrangements (a record each). Me offers neither.
- The drawer: the `thing` form (the name as the heading, Kind, Notes in Markdown), then
  **Arrangements**: each arrangement it is a party to, how it reads, its role in it and its next
  date (Renews, Ends or Ended), ended ones last. With `ui.list-open`, clicking one shows it on the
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
Kind, Renews and Ends, grouped by kind in `ARRANGEMENT_TYPES` order, ended ones last under Ended.
Search matches how it reads (with and without its own name), its kind and its notes; the Kind
filter counts each kind.

- Row action: Delete, which asks first.
- The drawer: the `arrangement` form: Name as the heading (its placeholder is how it reads
  without one), Kind, the two parties (searchable choices over the `things` vocabulary, labeled by
  the kind's roles), Starts, Renews, Ends and Notes; then **Parties**, each with its role, which
  with `ui.list-open` opens the thing (`open-party`).
- New arrangement starts as Me owning something.

**Happenings** (`screen:happenings`): the table `happenings`, What happened, Involved and When,
newest first, grouped by month. Search matches what happened, who it involved and its notes.

- Row action: Delete, which asks first.
- The drawer: the `happening` form (What happened as the heading, When, Involved as tags over the
  `involved` vocabulary, Notes), then **Involved**, which with `ui.list-open` opens the thing
  (`open-involved`).
- New happening starts today.

**Sandbox mode**: a sandboxed profile with only Me starts with `SAMPLE`, `SAMPLE_ARRANGEMENTS` and
`SAMPLE_HAPPENINGS`, `SAMPLE_MEASUREMENTS` (dated back from today) and `SAMPLE_DOCUMENTS`, fictional,
once. Sample documents with text are written into World's data folder (`Sample documents`); one
without stays missing, to show that state.

## Services

The contracts are public and versioned: a new major `api` for anything that breaks callers, a new
minor for additions. Both need capability `services` (optional: without it, World works alone).

### `subjects` (World provides, API 1.0.0)

A subject is one of World's things: `{ id, name, label, kind, kindLabel, archived, self }`. `id`
is World's id as text and stays when the person renames it; `label` is the name as World's choices
show it, unique (`labels`); `kind` is one of `KINDS`; `self` marks Me, the person. Every caller
sees the same subjects: they are the person's, not the caller's.

| Method | Params | Answer |
| --- | --- | --- |
| `list` | `{ query?, limit?, archived? }`: `query` matches every word in a name, kind or notes; `limit` 1–500 (200); archived ones only with `archived: true` | `{ subjects, total }`, in People & things' order; `total` counts all that matched |
| `get` | `{ ids: [...] }`, at most 500 | `{ subjects }`, each with `dates`: `[{ what, date }]`, its arrangements' renewals and ends and its documents' expiries from today on, soonest first; ids World doesn't have are left out |
| `recordHappening` | `{ title, date?, subjects?, notes? }`: as New happening takes them, `date` today or earlier (today) | `{ id }` of the happening |

Params World would refuse (a bad id, a future date, an empty title) answer `invalid` with words
people can read. `forget` deletes nothing: a happening a caller recorded is the person's.

### `tasks` (World uses, API 1.0)

OnTrack provides it. Its subjects are World's ids, kept apart from other callers' by the caller's
plugin id.

| Method | Params | Answer |
| --- | --- | --- |
| `about` | `{ subjects?, open? }`: World's ids (all of World's when left out); `open` (true) leaves settled and archived tasks out | `{ tasks: [{ id, number, title, state, stateLabel, done, due, subjects }] }` |
| `create` | `{ title, subjects, due?, notes? }`: `due` `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, `notes` the description | `{ id, number }` of the new task |

World asks `about` when People & things or Arrangements draw (`Tasks.current`), waits at most
`TASKS_WAIT_MS` (1.5 s) and keeps the answer `TASKS_FRESH_MS` (2 s), so a burst of renders asks
once; a slower answer draws the screen again when it comes. A failed call shows why in the drawer
instead of the tasks. A change of the service's state (`onServiceState`) drops the answer.
OnTrack doesn't say when its tasks change, so World learns of it by asking: with `in-view`, when
one of its screens comes into view (`onInView`) and every `TASKS_POLL_MS` (30 s) while one stays
there (`Tasks.check`), drawing again only when the answer differs. Out of view it doesn't ask. While
`tasks` is available, a thing's and an arrangement's facts say so (`tasks`), and their drawers
show **Tasks**: the open tasks about the thing, or about the arrangement's parties but Me
(`renewalAbout`), as `#42 Renew the car insurance` with the state and due date. While World isn't
allowed yet, the card says ToolBelt's reason; without OnTrack, or on older hosts, there is no card.
Make a task (things) and Make a renewal task (arrangements with a renewal or end date: titled
"Renew …", due then) open the Make a task dialog (`task-draft`: Task, Due, About, Notes); its Save
(`save-task`, `external`) calls `create`, and OnTrack's refusal shows in the dialog. World records
nothing: the task is OnTrack's. ToolBelt can't yet show another plugin's screen, so a task isn't a
link.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a New dialog is `view`; its Save is the one change, so adding a record costs one approval.
Fields are set in drawers (`write` forms), each edit one approval unless the person allows more.
The `things` vocabulary lists every thing by its label: an arrangement's parties are named by it,
and the person is Me. `involved` lists the same as flags, for a happening's Involved tags; an
agent's value for Involved replaces the list, so Log a happening's description says to name the
thing too. A vocabulary holds at most 500 entries (`DECLARED_LIMITS`), so the map names at most
500 things. The New dialog's Name says that something to do about a thing is a task in
OnTrack. Following a link between screens (`open-arrangement`, `open-party`, `open-happening`,
`open-involved`) is the person's only.
Deletes are `destructive` and always ask; Open and Show in Finder are `external`. A thing's
documents and measurements are lists (`agent.lists`): agents run an item's action with row and
item.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check. `test/model.test.ts`: Me, checks, labels, how arrangements
read, their checks, ended, deleting a party; happenings' checks, order and deleting a thing. `test/services.test.ts` calls `subjects` as other plugins do and fakes OnTrack's `tasks`: lists,
refusals, Make a task and Make a renewal task, a failed and a slow provider, not allowed, absent,
and an older host. `test/plugin.test.ts` runs the plugin on the SDK's
fake host: every render is checked against the declaration (`host.rejected`) and every message
against the host's validators (`host.invalid`); it covers the three screens, their drawers, New
dialogs and refusals, Log a happening from a thing, an agent's dialog apart from the person's, drawer edits as revisions,
Archive and its revert, deletes, links between screens, search and filters, the sandbox sample
measurements and documents (opening through an injected opener, the sandbox's refusal to open, the
sample's relative paths), and hosts without `ui.history` or `ui.list-open`. `scripts/verify-package.ts` runs the built
archive as ToolBelt does, adds a thing through events and checks `world.sqlite` keeps it.

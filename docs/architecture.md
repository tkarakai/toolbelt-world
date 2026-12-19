# Architecture

World is a portable ToolBelt plugin (`world`): the people, things and places in a person's life,
the arrangements between them, each with notes and a permanent record of every change. It keeps
what is and what happened; what the person is doing about it belongs to OnTrack. One person's
data, on one Mac: there are no accounts and no sharing.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(world())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, reverts, the New dialogs' drafts. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): agents' map and the screens' builders. |
| `src/ui.ts` | How the screens look: tables, drawers, dialogs; search and filters. |
| `src/model.ts` | What World keeps and its rules: things, Me, arrangements, labels, dates. |
| `src/store.ts` | The SQLite database: records and their revisions. |
| `src/sample.ts` | The fictional people, things and arrangements a sandboxed profile starts with. |

## Data

One SQLite database, `world.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
ToolBelt snapshots the database and its WAL together and stores SQLite files by page, so a
change costs about one page per snapshot. Every change is written in a transaction before its
event returns, so `prepare` always answers ready.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (1), checked on open; `self`, Me's id |
| `record` | `id` (one AUTOINCREMENT sequence: a deleted record's id is never given to another, of any type), `type` (`thing`, `arrangement`), `created` (epoch ms) |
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
  Arrangements screen (`open-arrangement`).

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

**Sandbox mode**: a sandboxed profile with only Me starts with `SAMPLE` and `SAMPLE_ARRANGEMENTS`,
fictional people, things and arrangements, once.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a New dialog is `view`; its Save is the one change, so adding a record costs one approval.
Fields are set in drawers (`write` forms), each edit one approval unless the person allows more.
The `things` vocabulary lists every thing by its label: an arrangement's parties are named by it,
and the person is Me. The New dialog's Name says that something to do about a thing is a task in
OnTrack. Following a link between screens (`open-arrangement`, `open-party`) is the person's only.
Deletes are `destructive` and always ask.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check. `test/model.test.ts`: Me, checks, labels, how arrangements
read, their checks, ended, deleting a party. `test/plugin.test.ts` runs the plugin on the SDK's
fake host: every render is checked against the declaration (`host.rejected`) and every message
against the host's validators (`host.invalid`); it covers both screens, their drawers, New
dialogs and refusals, an agent's dialog apart from the person's, drawer edits as revisions,
Archive and its revert, deletes, links between screens, search and filters, the sandbox sample
and hosts without `ui.history` or `ui.list-open`. `scripts/verify-package.ts` runs the built
archive as ToolBelt does, adds a thing through events and checks `world.sqlite` keeps it.

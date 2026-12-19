# Architecture

World is a portable ToolBelt plugin (`world`): the people, things and places in a person's life,
each with notes and a permanent record of every change. It keeps what is and what happened;
what the person is doing about it belongs to OnTrack. One person's data, on one Mac: there are no
accounts and no sharing.

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry: `definePlugin(world())`. |
| `src/plugin.ts` | The plugin: lifecycle, events, reverts, the New dialog's drafts. |
| `src/declared.ts` | Everything the screen offers, declared once (`declarePlugin`): agents' map and the screen's builders. |
| `src/ui.ts` | How the screen looks: the table, a thing's drawer, the New dialog; search and filters. |
| `src/store.ts` | The SQLite database: things, their revisions, checks. |
| `src/sample.ts` | The fictional people and things a sandboxed profile starts with. |

## Data

One SQLite database, `world.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
ToolBelt snapshots the database and its WAL together and stores SQLite files by page, so a
change costs about one page per snapshot. Every change is written in a transaction before its
event returns, so `prepare` always answers ready.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema` is the data schema (1), checked on open |
| `thing` | `id` (AUTOINCREMENT: a deleted thing's id is never given to another), `created` (epoch ms) |
| `thing_rev` | `thing`, `rev` (1, 2, …), `name`, `kind`, `notes`, `archived`, `valid_from`, `recorded_at` |

**Facts are never overwritten.** Every change adds a revision holding the thing's whole state
after it, with two times: `recorded_at`, when World learned it (epoch ms), and `valid_from`, when
it became true in the world (a local date, `YYYY-MM-DD`), or null when that is when it was
recorded. A thing's state now is its newest revision. A change that changes nothing adds no
revision. Deleting a thing deletes it and its revisions for good (`on delete cascade`); Archive
keeps it out of the way instead. The screen shows the state now; screens for earlier states can
come later from the same rows.

ToolBelt's per-record history sits beside this: the drawer's History shows the changes made
through the screen for 90 days and reverts them. World's own revisions are permanent.

**Kinds** are fixed (`KINDS`): person, organization, home, vehicle, pet, device, place, other,
each with a group name and a Lucide icon. **Checks** (`checkFields`): a name is trimmed, its
spaces collapsed, and must have 1–200 characters; notes at most 100,000; a kind must be known.
A refused change throws `InvalidThing`, which the plugin turns into `InvalidInput` with the same
words, so the person and agents read why.

A data schema change needs a migration entry (docs/plugins.md, "Lifecycle and migrations") and a
new `data.schema`; the database refuses a schema other than the one the code reads.

## The People & things screen

`screen:things`, the default. A page with a search box, the Kind and Archive filters (the SDK's
view: `views` declares them; their events never reach `onEvent`), a summary ("8 things") and the
**New** button (N).

- **The table** `things`: Name (with the kind's icon), Kind and Updated, grouped by kind in
  `KINDS` order, then by name. Search matches every word in the name, the kind or the notes.
  Without the Archive filter, archived things are left out; with it, only they show. The Kind
  filter counts each kind among the things the Archive filter shows.
- **A row's actions**: Archive (A) or Unarchive, by its `archived` fact, both revertible from
  History; Delete, which asks first every time.
- **A thing's drawer**: the `thing` form, inline: the name as the heading, Kind, Notes
  (Markdown). Each field saves as it changes, adding a revision; ToolBelt records and reverts
  form fields itself. Below it, with `ui.history`, a History section (`created`: when it was added).
- **New** opens the `thing-new` dialog over a draft kept per instance (`drafts`), so an agent's
  dialog never touches the person's. Save checks the draft, adds the thing, records the add,
  shows a toast and, for the person, selects the new row (`navigate`). A refused Save shows why
  in the dialog and adds nothing. Closing the dialog or the instance drops the draft.
- **Sandbox mode**: a sandboxed profile with no things starts with `SAMPLE`, fictional people
  and things, once.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screen's only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening New is `view`; its Save is the one change, so adding a thing costs one approval. A
thing's fields are set in its drawer (`thing`, a `write` form), each edit one approval unless
the person allows more. The New dialog's Name field says what World keeps and that something to
do about it is a task in OnTrack. Delete is `destructive` and always asks.

## Tests

`test/store.test.ts` covers revisions and both times, unchanged changes, checks, deletion and
ids, ordering and reopening, and the schema check. `test/plugin.test.ts` runs the plugin on the
SDK's fake host: every render is checked against the declaration (`host.rejected`) and every
message against the host's validators (`host.invalid`); it covers grouping and the drawer, New
and its refusals, an agent's dialog apart from the person's, drawer edits as revisions,
Archive and its revert, Delete, search and filters, the sandbox sample and hosts without
`ui.history`. `scripts/verify-package.ts` runs the built archive as ToolBelt does, adds a thing
through events and checks `world.sqlite` keeps it.

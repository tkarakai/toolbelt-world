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
| `src/model.ts` | What World keeps and its rules: kinds, things, Me, arrangements with their roles and shares, terms and their timelines, events, measurements, documents, labels, dates. |
| `src/meanings.ts` | What a kind of arrangement can be understood as (`MEANINGS`): each meaning's parts, their rules, and the parts offered to roles by name. |
| `src/terms.ts` | The types of term (`TERM_TYPES`): each one's fields, checks, how it reads and what it says next. |
| `src/format.ts` | The person's Language & region (`ctx.preferences`) and World's words over the SDK's formats: dates, months, amounts, numbers, readings and shares, `readAmount` and `readNumber` with World's refusals, the units a measurement system suggests. |
| `src/store.ts` | The SQLite database: records and their revisions. |
| `src/upgrade.ts` | Upgrades an older `world.sqlite` to the schema the code reads. |
| `src/migrate.ts` | The manifest's migration entry (`migrate.js`): runs `upgrade.ts` on ToolBelt's staged data. |
| `src/services.ts` | The `subjects` service World provides, and its use of OnTrack's `tasks`. |
| `src/facets.ts` | Record facets: each subject type's, an occurrence's status from Money or the events, an arrangement's renewal and last day to cancel. |
| `src/occurrences.ts` | Occurrences: a commitment schedule's due dates and a service interval's due points, their ids and Money's keys. |
| `src/obligations.ts` | Its use of Money's `obligations`: whether each schedule occurrence is paid, kept until Money says it changed. |
| `src/reminders.ts` | Remind me: the `reminder` records, their deadlines and the runner that makes their tasks in OnTrack. |
| `src/money.ts` | Its use of Money's `attributions`: this year's answers per subject, kept until Money says they changed. |
| `src/balances.ts` | Its use of Money's `accounts`: the financial accounts linked to each arrangement and their balances, kept until Money says they changed. |
| `src/sample.ts` | The fictional data a sandboxed profile starts with. |

## Data

One SQLite database, `world.sqlite`, in the plugin's data folder (`dataDir()`), in WAL mode.
ToolBelt snapshots the database and its WAL together and stores SQLite files by page, so a
change costs about one page per snapshot. Every change is written in a transaction before its
event returns, so `prepare` always answers ready.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value`: `schema`, the data schema (7), checked on open; `self`, Me's id; `seeded`, set once the default kinds are made |
| `record` | `id` (one AUTOINCREMENT sequence: a deleted record's id is never given to another, of any type), `type` (`kind`, `arrangement-kind`, `thing`, `arrangement`, `term`, `event`, `measurement`, `document`, `reminder`), `created` (epoch ms) |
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
whose kinds wouldn't take a 0.1.0 party takes any kind; `replaces` and `parent` start empty; an event's `things`
become its `involved`. `seeded` is set, so the
defaults aren't made again. `test/fixtures/world-0.1.0.sqlite`, made by World 0.1.0's own code,
is what the tests and `verify-package.ts` upgrade.

**Schema 2 → 3** (World 0.4.0 → 0.5.0): every revision of every kind of arrangement
gives each role `shares: false` and `owns: false`. Then the kind named Ownership (without case),
if it still has a participant role named Owner, gets one new revision (recorded at the upgrade,
`valid_from` null) turning that role's `shares` and `owns` on, as a new World has them: a kind the
person renamed, or whose Owner they renamed or made the subject, is left as they made it. No
assignment gets a share: an unrecorded share is allowed. A database at schema 1 takes both steps in
the same transaction. `test/fixtures/world-0.4.0.sqlite`, made by World 0.4.0's own code, is what
the tests and `verify-package.ts` upgrade from schema 2.

**Schema 3 → 4** (unreleased work after World 0.4.0 → 0.5.0; a released 0.4.0 database takes it
after 2 → 3, in the same transaction): records of type `happening` become type `event`, keeping
their ids and every revision as it was (an event's state has the same fields: `title`, `date`,
`involved`, `notes`). `test/fixtures/world-schema-3.sqlite`, made by World's own code at schema 3
(the 0.4.0 fixture upgraded, with a second event involving a thing and an arrangement, corrected
once), is what the tests and `verify-package.ts` upgrade from schema 3.

**Schema 4 → 5** (unreleased, with 3 → 4 in the same transaction from older databases): adds the
`reminder` record type (Reminders, below). No record changes: a schema 4 database has no
reminders, and the step refuses one that does. `test/fixtures/world-schema-4.sqlite`, made by
World's own code at schema 4 (a lease with its rent, a car's ownership with a service interval and
its event, a passport that expires), is what the tests and `verify-package.ts` upgrade from schema 4.

**Schema 5 → 6** (World 0.6.0 → the next version; older databases take it last, in the same
transaction): the kind of arrangement named Loan (without case), if it still has roles named
Lender and Borrower, none named Servicer or Secured by and room for two more, gets one new
revision (recorded at the upgrade, `valid_from` null) adding **Servicer** (participant, takes
the kind named Organization when there is one) and **Secured by** (subject) after its roles, with
the next role ids: every arrangement of it has them to fill at once. A kind the person renamed, or
whose Lender or Borrower they renamed, or that has a role by either name already, is left as they
made it. Then **Bank account** and **Credit card** are added after the person's last kind of
arrangement, each only when no kind has that name (without case): a kind of their own by that
name stays theirs, and gets no twin. No term is rewritten: fields a type gained since a term was
written are filled in when it's read (`TermType.added`, below). The step for schema 1 → 2 seeds
the kinds as they were at schema 2 (`ARRANGEMENT_KINDS_AT_2`), so every older World gets the
roles and kinds here, alike. `test/fixtures/world-0.6.0.sqlite` (a mortgage with its loan,
payment and rate, a lease with its rent, deposit, notices, renewal and a fee, a car's service
interval and a reminder) and `world-0.6.0-own-kinds.sqlite` (the same, with the person's own
kind named "bank account" and their own "servicer" role on Loan), both made by World 0.6.0's own
code, are what the tests and `verify-package.ts` upgrade from schema 5.

**Schema 6 → 7** (World 0.7.0 → the next version; older databases take it last, in the same
transaction): **Partnership** and **Parenthood** (`KINDS_AT_7`) are added after
the person's last kind of arrangement, each only when no kind has that name (without case), their
roles taking the kind named Person when there is one (any kind otherwise). No other record
changes. `test/fixtures/world-0.7.0.sqlite` (the sandbox's sample) and
`world-0.7.0-own-kinds.sqlite` (the same, with the person's own kind named "partnership" and an
arrangement of it), both made by World 0.7.0's own code, are what the tests and
`verify-package.ts` upgrade from schema 6.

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

`{ name, verb, color, icon, order, roles, means? }`: what an arrangement is, the roles every
arrangement of it has, and what it is understood as (`means`, next section). The defaults (`DEFAULT_ARRANGEMENT_KINDS`): Ownership (Owner, Owned: "owns"), Insurance
(Insurer, Insured, Policyholder), Care, Service, Employment, Lease, Membership, Subscription,
Warranty, Loan (Lender, Borrower, Servicer, which takes an organization, and Secured by, its
subject: "lends to"), Bank account (Bank, an organization, and Account holder, a person or an
organization: "holds an account for"), Credit card (Issuer, an organization, and Cardholder:
"issues a card to"), and two for who people are to each other, their roles taking people:
Partnership (Partner: "are partners") and Parenthood (Parent, Child: "is a parent of"). A family
has no kind of its own: it is its partnerships and its parenthoods (parents with their children
in one; a grandparent is a parent's parent, siblings share parents), so nothing is said twice and
nothing said can disagree. A loan's servicer collects its payments and keeps its escrow account for the
lender, so a mortgage's payments are "Borrower pays Servicer", and a servicing transfer is that
role's assignments' dates. A role (`RoleTemplate`) is `{ id, name, participation, kinds, shares, owns, color?, part? }`: its name, unique
in the kind; whether it is a party (`participant`: someone taking part) or the subject (what it's about);
the kinds it takes (any when empty); whether its assignments carry a share (`shares`) and whether
holding it means owning the arrangement's subject (`owns`: only with `shares`, and only for a
participant); its color, a hue; and the part it plays in what its kind is understood as (`part`,
next section). Both flags are off for every default role but Ownership's
Owner, and a new role starts with both off. Nothing about money or owning is ever read from a
role's name: a consumer that wants the owners looks for `owns`, and one that wants a loan's
borrower for the role whose `part` is `borrower`. A role without one (the defaults, and
roles from before colors) shows its kind's color, a subject slate (`roleColor`), until the
person's first Save of the kind's dialog stores what its dot showed. At most six roles (`MAX_ROLES`). `verb` (at most 60
characters) reads the arrangement as "{first role} {verb} {second role}"; a kind with one role
reads as what those in it are, once two are in it ("Sam and I are partners": `title`). Me alone as
the subject takes the verb's first person ("I am a member of City Gym", `selfVerb`). A new kind, from
Settings or typed as a new name, starts with Party (participant) and Subject (`World.NEW_ROLES`).
Roles live only here: an arrangement points to its kind, and each assignment names a role by id,
so renaming, reordering or adding a role (`addTemplate`, `changeTemplate`, `moveTemplate`) shows
in every arrangement of the kind at once. Removing one (`removeTemplate`) removes the assignments
in it (`templateUses` lists them first). A change to a role's kinds that would leave a thing in a
role that doesn't take it is refused. Deleting a used kind moves its arrangements to another first,
each assignment to the role of the same name there (`kindChange`); those with none leave.

### What a kind is understood as

A kind's name and its roles' names are the person's, so nothing can be read from them. What a
kind *is* comes from a fixed list in code (`MEANINGS` in `src/meanings.ts`, a registry like the
types of term): a kind's `means` is a meaning's key, or absent ("Only in World"), and each role's
`part` is the key of the part it plays in that meaning, or absent. Several kinds can mean the
same: the person's Mortgage and Student loan are both a loan.

| Meaning (`means`) | Reads as | Needed parts | Optional parts |
|---|---|---|---|
| `ownership` | Ownership | `owner` (holds shares that own), `owned` (subject) | |
| `loan` | Loan | `lender`, `borrower` | `servicer`, `security` (subject) |
| `account` | Account | `institution`, `holder` | |
| `credit-line` | Credit card or line | `grantor`, `holder` | |
| `partnership` | Partnership | `partner` | |
| `parenthood` | Parenthood | `parent`, `child` | |
| `insurance` | Insurance | `insurer`, `insured` (subject) | `policyholder` |
| `lease` | Lease | `lessor`, `lessee`, `leased` (subject) | |
| `employment` | Employment | `employer`, `employee` | |

`account` is money or investments an institution holds for someone (checking, savings,
brokerage, pension); `credit-line` is revolving credit (a card, an overdraft, a home equity
line), as the `credit-line` term. A part not marked subject is a party. Parts' keys are unique in
their meaning only (`holder` is in two).

The rules (`checkMeaning`, on every write of a kind's roles): a role's part is one of its kind's
meaning's; a part is played by one role; the role is a party or the subject as its part is; the
role that is the `owner` has `shares` and `owns` on; every needed part is played. A kind without
a meaning keeps no parts. So a needed part's role can't be removed, and a role that plays a part
can't change between party and subject, until the kind is made the person's own again; roles
that play no part are free, as are names, colors, order and the kinds a role takes.

These keys are a public contract (`subjects`, below). Adding a meaning or an optional part is an
addition; a key is never renamed, removed or given another sense, and a meaning never gains a
needed part, which would leave the person's kinds short of it. A meaning whose definition must
change gets a new key.

**Since when** (`World.meansFrom(kindId)`): a kind's meaning changes (set, changed or cleared)
with `setRoles(kindId, roles, { means, from? })`, in one revision with its roles' parts. `from`
is the day it became so in the world, the revision's `valid_from`; without it the change is a
correction (it always was so, `valid_from` null). Only the person says which: the dialog asks and
assumes nothing. `meansFrom` is the day the current meaning holds from, "" when it always did: the
`valid_from` of the revision that last changed `means` ("" when that was the kind's first).
Changing only which role plays which part is a correction.

**Who gets a meaning without saying so.** A new World's kinds, as seeded: every default but Care,
Service, Membership, Subscription and Warranty (`DEFAULT_ARRANGEMENT_KINDS`' `means` and `part`).
Nothing else: no upgrade step tags a kind, so on data from before meanings every kind, the
defaults included, is only the person's until they say (the steps that add default kinds to
older data write them without `means`). `means` and `part` are optional keys, absent when unset,
so a kind without them stores the bytes it did before and the data schema is unchanged.

**Offered parts** (`suggestParts`): when a meaning is chosen in the dialog, each role is offered
a part: the one that goes by the role's name (each part's `names`: "bank" for a loan's lender,
"tenant" for a lease's lessee), then, for a needed part still unplayed, the only role left that
is a party or the subject as it is. Choosing the meaning the kind is saved with brings its saved
parts back. Nothing is stored until Save.

**Usual terms** (`Meaning.terms`, `termsMissing`): each meaning lists the types of term such an
arrangement usually has, most telling first, each with what it is there ("the rent" of a lease
is its commitment schedule). An arrangement has one when it has any term of that type.

| Meaning | Usual terms |
| --- | --- |
| `loan` | `loan`, `interest-rate`, `commitment-schedule` (its payments), `identifier` (its loan number) |
| `account` | `identifier` (its account number), `interest-rate` (what it earns), `commitment-schedule` (its fees) |
| `credit-line` | `credit-line`, `interest-rate`, `commitment-schedule` (its payments), `identifier` |
| `insurance` | `commitment-schedule` (the premium), `coverage`, `renewal`, `notice-period`, `identifier` (its policy number) |
| `lease` | `commitment-schedule` (the rent), `deposit`, `notice-period`, `renewal` |
| `employment` | `pay`, `commitment-schedule` (the paychecks), `notice-period` |
| `ownership`, `partnership`, `parenthood` | none: they are who is what to whom |

They are suggestions, never rules, and not part of the `subjects` contract: nothing is refused
for lacking one, and no consumer is promised a term. World uses them in four places. The
**Missing** filter's "A usual term" shows the arrangements that lack one. An arrangement without
terms says in its Terms card which ones such an arrangement usually has. **Add term**, for the
person, opens on the first one the arrangement lacks and names the rest under the type's box ("A
lease usually also says its deposit, its notice period and how it renews."); an assistant's opens
on a commitment schedule as it always did, since it says the Type and one that leaves it out
means that. And the drawer's card **What this loan tells Money** (below, "What an arrangement
tells Money").

**A new term's roles** start from parts too (`pair` in `terms.ts`; `World.termRoles` carries
each role's part): a schedule's payer is the borrower, the card's or account's holder, the
lessee, the policyholder or the employer, and it pays the lender, the grantor, the institution,
the lessor, the insurer or the employee; a rate on borrowing is paid by the borrower or holder,
one on savings by the institution; a loan's, a credit line's, a deposit's, a billing rate's and
pay's two roles likewise. A role found by its part stays; the other falls back to its usual
place, or the first role left. On a kind that doesn't say what it is, both go by place as
before (the one paid first, the one paying second).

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
changed (`setArrangementKind`): each assignment moves to the new kind's role that plays the same
part when both kinds are understood as the same thing (a Loan's Lender to a Mortgage's Bank), else
to its role of the same name, without case (`roleFor`), and one with none, or whose thing the role wouldn't take, is dropped, only when the
caller says so (`drop`, after `kindChange` has named them); otherwise the change is refused. Its
terms move to the same roles; a term naming a role the new kind has no place for
refuses the change, as removing such a role from the kind does, until that term is changed or
deleted. An **assignment** is `{ id, role, thing, from, to, added, share? }`: a thing in a role, with when
it was (`from`, `to`: local dates, "" for from the start and still), the day World learned it
(`added`) and, in a role that `shares`, its share. Several things can be in a role, and a thing in several roles. A thing must be of a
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
current things ("Harbor Mutual insures Blue hatchback"; "Sam and I own the house", the verb made
plural by `pluralVerb`; Me, while it keeps that name, is "I" last among the first role's things
and "me" in the second: "I own Blue hatchback", "Dr. Okafor cares for me"), else as its kind with all its current things ("Lease: Harbor Mutual"),
and has **ended** once its end date is before today. There is no status: ended comes from the end
date.

**Shares.** An assignment's `share` is in basis points, an integer from 0 to 10,000 (`WHOLE`: 60%
is 6000), or absent when nobody has said. Within a role, the shares of the assignments that hold
on any day add up to at most 10,000 (`checkShares`, checked at each assignment's `from`); less is
fine, the rest unrecorded. A share changes over time as its assignment does: changing a recorded
share in the drawer (`setRole` with `{ thing, share }`) ends the assignment yesterday and starts
one today with the new share, unless World learned of the assignment today or it starts today or
later (then it is a correction, made in place), and recording a share where there was none, or clearing one, changes
it in place; Edit dates corrects an assignment's dates and share together (`changeAssignment`).
Add to role adds an assignment with its days (`addAssignment`: someone who joined on a known day,
or was in it before); the same thing can't be in the same role twice on a day.
People write shares as "60", "60%", "33.33 %" or "0,5" (`parseShare`: at most two decimals, at
most 100%). A role whose `shares` is turned off keeps its assignments' shares, but World neither
shows nor counts nor answers them; turning it back on brings them back, checked.

### Terms

`{ arrangement, type, name, notes, timeline }`: what an arrangement says in numbers and dates (the
rent, a premium, a deposit), as LifeOR2's typed terms. A term belongs to one arrangement and is
deleted with it; at most 50 an arrangement (`MAX_TERMS`). `type` is the id of one of the types of
term in `src/terms.ts`; `name` defaults to the type's label (1–200 characters).

The **timeline** is the term over time: a complete list of segments `{ from, until, fields }` that
don't overlap, at most 100 (`MAX_SEGMENTS`). The first's `from` is "" (from the arrangement's
start) or a date; each later one starts on a later date; `until` is the next one's `from`, the
first day the segment no longer holds, and the last's is "" (as long as the arrangement). World
recomputes the `until`s, and merges neighbors with the same fields (`checkTimeline`). A segment's
`fields` are its type's, checked by it. The segment on a day D is the one with
(`from` = "" or `from` ≤ D) and (`until` = "" or D < `until`) (`segmentOn`); none before a dated first
segment. The two ways a term changes keep World's two times apart:

- **A change in the world** (`changeTermFrom(id, from, fields)`, Change from a date): a new
  revision whose `valid_from` is `from`, adding a segment from that day with the new fields (or
  rewriting the one that starts that day). It can't start before the term does: that's a
  correction.
- **A correction** (`correctSegment(id, index, { from?, fields? })`, Edit): a new revision, recorded
  now with `valid_from` null, that rewrites one segment as it should always have been.
  `changeTerm` corrects the name and notes.

A new term (`addTerm`) has one segment, its revision valid from that segment's `from` (or null).

**Types of term** (`TERM_TYPES`, a registry in code, not data: a new type needs no schema change,
only an entry): each `TermType` has an `id`, a `label`, an `icon` (a Lucide icon of its own, shown
wherever a term of the type shows: `calendar-clock` for a commitment schedule, `percent` for an
interest rate, `hand-coins` for a loan, `credit-card` for a credit line, `lock-keyhole` for a
deposit, `receipt-text` for a billing rate, `wallet` for pay, `shield-check` for a coverage,
`hourglass` for a notice period, `refresh-cw` for a
renewal, `wrench` for a service interval, `hash` for a number or ID; `termIcon` in `ui.ts`), a `summary` (what it says in one line, for
its dialogs: "Who pays whom, how much and how often."), `fields` (`TermField`: id, label, a field
type, and when it's shown: `when: { field, is }`, a switch's value or a choice's), `initial` (a new
term's fields, given the kind's roles, the currency a new term starts with and the arrangement's
start), `check` (refuses what doesn't hold and normalizes, so equal terms store equal bytes),
`reads` (the segment in words, and, given the segment before, only what changed), `brief` (a few
words for the list) and, for some, `next` (what the segment in effect today says next, from World's
records), `added` (the values of fields the type gained after terms of it were written: `World.terms`
and `term` fill them into every segment that lacks them, so a kept term reads whole without a data
schema step), `follow` (in Add term only, what else a changed field resets: an interest rate's Pays,
Receives, Quoted as and Compounds follow Interest on), `hints` (a line under a field for the values
so far), `fromForm` and `toForm` (a form that counts otherwise than the term keeps: a renewal's
years), `answer` (what `subjects` answers when it isn't what's kept) and `hides` (whether a segment's
value is masked on screen). A field's `id` is the key its value is stored and answered by, unique in its type; its
form field id (`form`, else `id`) is unique across every type (checked when the module loads), so
`currency` is `currency` in a commitment schedule and `loanCurrency` in a loan: a form lays its
fields out in their declared order, and a field shared by two types would show where the first
declared it. Two fields of a type may share an `id` when their `when`s never hold together, each with
its own form id and options: a select's options must be its declared set, so an interest rate's
Quoted as is `quotedSavings` (APY, Nominal) on savings and `quoted` (APR, Nominal) on borrowing, both
stored as `quoted`. A shown required choice whose value isn't among its options takes its first
(`settled`). A `virtual` field is the form's only (a renewal's months or years). A field's value is
stored by its field type:

| Field type | Stored as | The form |
| --- | --- | --- |
| `role` | the role's id (a number: renaming the role renames it everywhere); a field with `none` takes null for no particular role | a select of the kind's roles by position, `"0"` for none |
| `money` | an integer in its `currency` field's minor units (cents; yen have none, dinars three: the SDK's `currencyOf`) | the host's money field, `{ minor, currency }`, its currency picked beside the amount |
| `currency` | an ISO 4217 code the SDK knows (`CURRENCY_CODES`) | none: the money fields carry it |
| `switch` | a boolean | a switch; with `segments` ("Fixed", "Variable", off first) a segmented select of their values |
| `recurrence` | the SDK's `Recurrence`, or null (its `none` label: Once, On completion) | the recurrence field |
| `date` | `YYYY-MM-DD` or "" | a date |
| `text` | trimmed text | text |
| `number` | a whole number, or null | the host's number field, with its `unit`, `min` and `max` |
| `decimal` | exact decimal text, canonical ("6.25", never a float: LifeOR2 §3.3), or null | the host's number field, with its `decimals` |
| `choice` | one of its `options`' values, or "" | a select; `segmented` (two to four short options: units, fixed or variable, APR or nominal, compounding, a loan's term and repayment) a segmented control (`ui.segmented-field`, a dropdown on older hosts) |
| `quantity` | the name of a measured quantity ("Odometer"), or "" | a free-form combobox over `quantities` |
| `term` | the id of another term of the arrangement, of the type its `of` names (a schedule's `repays`: a loan), or null; deleting that term clears it, with the fields shown only with it, as a revision of its own (`deleteTerm`) | shown only while the arrangement has such a term: with one, a switch named after it ("Repays Loan", `repaysOne`); with two to four (`TERM_REF_MAX`), a select of their positions by name (those that share a name also by what they hold, "Loan ($320,000.00 over 25 years, amortizing)") after `"0"` (`repays2`…`repays4`, `termRefFieldId`, as the role pickers); the first four can be named |

The form's values go through `parseFields` (a role picker's position to a role id, `{ minor,
currency }` to the amount and its currency field, a typed repeat rule through `parseRecurrence`,
6.25 to "6.25", a hidden field to its empty value) and back through `formatFields`. An agent may
write an amount or a number as text: `readAmount` and `readNumber` read plain digits with "." as
the decimal mark ("2000.50", "2000.50 EUR" naming its currency) the same in every region, then the
person's own way ("2.000,50" with a German region); they refuse negative amounts, currencies the
SDK doesn't know and more decimals than the currency has, saying how to write one.

**Language & region** (`src/format.ts`, capability `preferences`). The person's region decides
how numbers and dates are written; a currency only gives its symbol and decimals. World keeps the
preferences from `ctx.preferences` (`setPreferences` at start and in `onPreferences`, which also
re-answers `subjects` and signals consumers), and screens hand the host typed values
(`ui.typed-values`, required: the declared money and number fields need it, so World needs
ToolBelt 0.49.0): amounts (`typed.money`), dates, readings (`typed.quantity`, `fixed` in the unit
they were recorded in), the Money card's figures. Text World writes itself (term readings and
briefs, refusals, toasts, records, agents' answers) goes through the SDK's `formatMoney`,
`formatDate`, `formatNumber` and `formatQuantity` with the same preferences: the language stays
English, so rent reads "€2,000.00 monthly" with a US region and "2.000,00 € monthly" with a German
one. Amounts always show their currency's decimals. An occurrence's
month label ("Rent, Jan 2027") is a fixed English name, since it names a record across regions.
"Today" is the day in the person's time zone (`preferences.timeZone`) on World's clock:
`World.today()` is the SDK's `localToday` for `World.now`, which tests set, and every screen,
reminder and occurrence counts from it. Text that leaves World or is plain text on screen (facet
summaries such as "Overdue since Dec 1, 2026", term readings, card descriptions, titles, toasts)
keeps the year. Only typed dates on screen drop it (`ui.date-styles`, ToolBelt 0.50.0; the SDK
formats them for older hosts): a date within 182 days of today is `day` ("Dec 28"), and what's due
(a payment's or task's due date, a reminder's next task) is `weekday` ("Mon, Dec 28"), so a date
without a year is always the nearest one (`nearStyle`); further ones keep `medium`. Events, grouped
by month, show `weekday`. A reminder's next occurrence names its period as a typed `month`. On a
phone, tables fold their dropped date and count columns (`fold`) into the row's second line.
A new term's currency is the newest term's with a currency, else the preferred currency
(`ctx.preferences.currency`). A new measurement's unit placeholders follow the measurement system
(km and kg for metric, mi and kg for UK, mi and lb for US); a reading keeps the unit it was
recorded in.

The types:

- **Commitment schedule** (`commitment-schedule`): who pays whom, how much, and when. `debtor`
  (Pays) and `creditor` (Receives), two different roles; `repays`, the arrangement's loan term this
  schedule repays, or null; `variable`; `amount` (more than zero; null when `variable`) or, when
  `variable`, an optional `estimate`; `escrow` (only with `repays`, else null: the part of each
  payment kept for taxes and insurance, less than the amount); `currency`; `recurrence` (null:
  once); `due`, the first due date, which anchors the recurrence; `autopay` (Paid automatically);
  `graceDays` (Late after, 0–90, or null) and `lateFee` (in the contract's words, or ""). It reads
  "Tenants pay Landlord $2,000 monthly from Jan 1, 2026", "… $4,000 once on Jan 1, 2026", "… a
  variable amount (about $150) …", "Borrowers pay Servicer $2,246.88 monthly from Oct 1, 2018,
  repaying Loan ($450.00 of it escrow), paid automatically, late after 15 days (late fee: 5% of the
  payment)". Its occurrences in a segment are the recurrence's dates from `due` (the SDK's
  `occurrences(recurrence, due, …)`) that fall in [`from`, `until`): each later segment keeps its own
  `due`, so a change of amount from Mar 1 keeps paying on the same days. With `graceDays` above
  zero an occurrence is **late** from the day after its due date plus those days (`lateAfter`):
  until then it's due, not overdue ("Occurrences" under `subjects`). **The payment worked out**
  (`loanPayment` in `terms.ts`, pure; `World.loanPayment(id)`): for a loan with a principal, a term
  in months (or a maturity, as whole months from `disbursed`: `loanMonths`) and the arrangement's
  interest rate on borrowing in effect today (the first such term), amortizing is
  `P·r / (1 − (1 + r)^−n)` and interest-only `P·r`, with `r` the yearly rate over 12, in exact
  integer arithmetic (BigInt, the rate as ten-thousandths of a percent) rounded half up to the
  currency's minor unit; a zero rate is `P / n`; a balloon is not worked out. Add term (not Edit)
  says it under Amount once Repays names such a loan and the schedule is monthly ("Principal and
  interest come to about $1,796.88 a month.") and puts it, plus escrow, in Amount while that is
  empty or still the amount it put there (`TermDraft.filled`): one the person typed stays.
  Turning Repays on there also makes Receives the loan's servicer when someone is in that role
  and Receives is still where it started (the lender), and turning it off gives that role back;
  any other pick stays. The servicer is the role playing the part `servicer`; on a kind that
  doesn't say what it is, the role named Servicer (without case).
- **Interest rate** (`interest-rate`): `on`, `savings` (interest earned on a balance) or
  `borrowing` (charged on a loan or a card; what a term kept before the field reads as); `debtor`
  (Pays) and `creditor` (Receives); `rate`, a yearly percentage as decimal text with at most four
  decimals (−1000 to 1000); `rateType` `fixed` or `variable`; `index`, the index and margin in
  words ("12-month SOFR + 2.25%", only when variable, else ""); `quoted` `apy` or `nominal` on
  savings, `apr` or `nominal` on borrowing; `compounding` `daily`, `monthly`, `quarterly`, `annual`
  or `none` (Simple); on savings paid in tiers, `balanceFrom` and `balanceTo` (money in `currency`,
  each optional, null on borrowing; `currency` is "" when neither is given). A new rate starts on
  borrowing (APR, monthly) on an arrangement whose kind has a lender or a grantor, or that already
  has a loan or a credit line term (`initial`'s `has`), and on savings (APY, daily) where it has
  an institution or neither; who pays follows ("A new term's roles", above);
  choosing the other in Add term turns it round. "Borrowers pay Lender 6.25% fixed APR, compounded
  monthly", "Bank pays Account holder 4% variable APY on balances from $10,000.00, compounded
  daily", "…, simple interest"; brief "6.25% fixed APR".
- **Loan** (`loan`): `lender` and `borrower`; `principal` (money) and `currency`; `disbursed`, the
  day it was paid out; `termBy` `months` (then `months`, 1–1200, and `maturity` "") or `maturity`
  (then `maturity`, after `disbursed`, and `months` null); `repayment` `amortizing`,
  `interest-only` or `balloon`, and then an optional `balloon` amount (else null). "Lender lends
  Borrowers $320,000 on Sep 1, 2018 over 25 years (until Sep 1, 2043), amortizing", "…, with a
  balloon payment of $60,000.00". Its payments are a commitment schedule (which says it repays it)
  and its rate an interest rate, each a term of its own.
- **Credit line** (`credit-line`): revolving credit (a card, a HELOC, an overdraft), which a loan
  doesn't fit. `grantor` (Granted by) and `holder` (Held by), two different roles; `limit` (more
  than zero) and `currency`; `cashLimit` (optional, at most the limit); `statementDay` and `dueDay`
  (1–31 or null; 29–31 are the last day of a shorter month); `minimum`, the minimum payment in the
  contract's words. "Issuer grants Cardholder a $10,000.00 credit line ($2,000.00 for cash
  advances); statement closes on the 25th, payment due on the 20th, minimum payment: 2% of the
  balance". It has no occurrences: its payments are a variable commitment schedule of their own.
- **Deposit** (`deposit`): `holder` (Held by) and `payer` (Paid by); `amount` and `currency`;
  `refundable`; `due` (a date or ""); `returnDays` (0–365 or null, only when refundable): how long
  after the arrangement ends the holder has to return it. "Landlord holds a refundable $4,000
  deposit from Tenants, due Jan 1, 2026, returned within 30 days of its end". Its money is two
  occurrences ("Occurrences" under `subjects`): its payment and its return.
- **Billing rate** (`billing-rate`): `creditor` (Bills) and `debtor` (Billed); `amount` and
  `currency`; `per` `hour`, `day`, `week`, `month`, `year` or `fixed` (a fixed fee); `cadence`, how
  often it invoices (a `Recurrence`, or null for on completion); `net`, the days after an invoice
  payment is due (0–365; 0 on receipt; null when not agreed). "Contractor bills Client $120 an hour,
  invoiced monthly, net 30". For work billed by invoice; a job's salary is Pay.
- **Pay** (`pay`): what a job pays as the contract states it, not what arrives. `payer` (Paid by)
  and `payee` (Paid to), two different roles; `amount` (more than zero) and `currency`; `per`
  `year`, `month`, `week`, `day` or `hour`; `quoted` `gross` (before tax and deductions) or `net`
  (what's paid out); `hours`, the hours a week it's for, as exact decimal text ("40", "37.5": more
  than 0, at most 168, two decimals) or null; `paid`, how often it's paid out (a `Recurrence`, or
  null when not stated); `extras`, what comes with it in the contract's words. "Employer pays
  Employee $96,000.00 a year gross, paid monthly, for 40 hours a week; also 13th month". It has no
  occurrences, whatever `paid` says: each paycheck that arrives is a commitment schedule of its
  own, and nothing links the two (a consumer that wants both reads both). Paid leave, a pension
  and benefits aren't fields: they go in `extras` or the term's notes.
- **Coverage** (`coverage`): one thing a policy covers, which the term's name says (Collision,
  Liability, Dental); a policy has one coverage term for each. `limit`, the most it pays (more
  than zero), or null for no limit, and `limitPer` `claim`, `year` or `total` ("" without a
  limit); `deductible`, what the insured pays first, or null for none, and `deductiblePer` `claim`
  or `year` ("" without a deductible); `currency` ("" when it has neither amount); `conditions`,
  what it depends on or leaves out, in the policy's words (at most 500 characters). It names no
  role: who insures whom or what is the arrangement's roles. With the term named Collision,
  "Collision: covers up to $50,000.00 per claim, $500.00 deductible" (a deductible reads "per
  year" only when it is); "covers without a limit". It has no occurrences: the premium is a
  commitment schedule. What the limit is measured by (replacement or actual value) isn't a field.
- **Notice period** (`notice-period`): `length` (1–1000) in `unit` `days`, `weeks` or `months`;
  `by`, the role that must give it, or null for either party; `purpose` `termination`,
  `non-renewal` or `rent-change` (a price change: the rent, a premium, a fee); `how` it's given, in
  the contract's words. "60 days, by either party, to end it (in writing, by certified mail)"; with
  the term named Notice, "Notice: 60 days, …". `next` (`noticeDay`) says the **last day to give
  notice** where World can work it out: to end it, the arrangement's Ends less the notice, while
  that end is today or later; not to renew, the next renewal (`World.renewalDates`) less the notice,
  unless the renewal term gives a last day to cancel, which then stands alone; a price change has
  none. "Give notice by Oct 31, 2028." (the day itself still counts), "The last day to give notice
  was …" once passed. `World.noticeBy(a)` is the arrangement's one such day: among its notice
  terms that the person may have to give (by either party, or by a role Me is in; all of them when
  there are none), the soonest ahead, else the newest passed.
- **Renewal** (`renewal`): `auto`; `months`, each renewal's length (1–600; needed when `auto`, else
  optional), which the form takes in months or years (a new one starts at 1 year; whole years open
  as years) and reads as "1 year", "2 years", "18 months"; `notice` (0–1000, or null) in
  `noticeUnit` (`days`, `weeks`, `months`), only when `auto` (else null and ""). "Renews
  automatically for 1 year; cancel with 60 days' notice", "Renews by agreement". The arrangement's
  own Renews date is its anchor and is never copied into the
  term. `next` derives from it: the **next renewal** is Renews when it is today or later; when Renews
  has passed and the term renews automatically, it is Renews plus the fewest whole renewal periods
  (`shiftDate` by months, counted from Renews, so Jan 31 stays the month's end) that reach today or
  later; otherwise Renews has passed ("It was due to renew …"). The **last day to cancel** is the next
  renewal less the notice (a notice given on that day still counts): "Next renewal Dec 31, 2027; last
  day to cancel Nov 1, 2027", or "… the last day to cancel it was …" once passed. Without a Renews
  date it says that date gives the next renewal.
- **Service interval** (`service-interval`): a recurring obligation that isn't money. `what`
  ("Car service"); `recurrence` (a `Recurrence` or null); `quantity`, a quantity measured on the
  arrangement's subject ("Odometer", or ""), with `every` (a whole number, needed with a quantity,
  else null) and `unit` (optional, filled from the quantity's last reading when it's chosen in the
  dialog); a repeat, a reading or both; `responsible`, a role. "Car service every 12 months or
  10,000 mi, by Owner". `next`: the last time is the newest event that involves the arrangement
  or its subject (the things in its subject roles now, else everyone in it now: `subjectThings`)
  whose title contains `what`, without case; from it the next date is the recurrence's next
  occurrence after that day, and the next reading the subject's newest reading of the quantity on
  or before that day plus `every`: "Next due: Aug 11, 2027 or at 94,800 km, whichever comes first
  (last Aug 11, 2026; now 84,200 km)", "Due now: …" once the date or the current reading is
  reached. `from` (Count from, a date or ""): until such an event exists, the first due point
  counts from that day instead, the reading from the subject's on or before it (0 when it has
  none): "… (counted from May 14, 2021; now 52,300 mi)", so a new car's first service is due
  without logging one; the first matching event after that day completes it. Without an event or
  a day to count from it says only the rule.
- **Number or ID** (`identifier`): an account, routing, policy, loan or member number, one a term,
  the term's name saying which. `value` (1–100 characters, kept as typed apart from trimming) and
  `hidden` (Hide on screen, on to start). While hidden it's written by its last four characters
  (`maskNumber`: "··6031", all dots when it has four or fewer) everywhere World writes it: the
  Terms card, In words, the dialogs' own reading, records, toasts, `reads`, agents' screens and
  what `subjects` answers ("Number or ID terms" under Screens). A reissued number is Change from a
  date, as for any term.

A term reads as its segments joined: "Rent: Tenants pay Landlord $2,000 monthly from Jan 1, 2026;
$2,100 from Mar 1, 2027" (`termWords`, `timelineWords`). What it says next (`termNext`, from the
segment in effect today) is shown after its words in the drawer, but isn't part of them: history
records and `reads` hold only what the term says.

Candidate types, none built: premium (insurance: payer, insurer, amount, frequency, and what it
covers), coverage (insurer, insured, limit, deductible), and price indexation (how a commitment
schedule's amount moves with an index).

### Events

`{ title, date, involved, notes }`: something that happened, on a day, to the things and
arrangements it involved (an oil change, a vaccination, a purchase, a claim). A past fact, never a
plan: its date is needed and can't be after today (something to do later is a task in OnTrack).
`involved` holds thing and arrangement ids (one id sequence covers every type, so an id says which
it is: `typeOf`), each once, at most 50; a deleted thing or arrangement leaves them (a revision of
each event). **Labels** (`eventLabels`): what happened and its date ("Oil change, Dec 7,
2026"), with the id too when two match. A new event's first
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

### Reminders

`{ target, for, days, active, since, tasks }`: Remind me, on one target. `for` is `occurrences`
(`target` a commitment schedule, deposit or service interval term: each due date or due point),
`cancel-by`, `notice-by` or `ends` (`target` an arrangement: its last day to cancel, its last day
to give notice, its end) or `expires`
(`target` a document). One record per target and `for`; turning it off or on, or changing `days`
(0–366: how many days before the deadline its task is made), adds a revision. `since` is the day
it was last turned on: deadlines before it get no task, except a term's occurrences still overdue
and unpaid then ("Reminders" below). `tasks` are the tasks made for it, newest
last (at most 400): `{ key, due, title, asked, pending?, task?, number?, policy? }`, `key` the
deadline (an occurrence's id, `cancel-by:<date>`, `notice-by:<date>`, `ends:<date>`, `doc-<id>:<date>`), `pending`
while World asked OnTrack and hasn't kept its answer, `policy` whether the task was made with a
link policy. A reminder whose target is deleted stays and has no deadlines. "Reminders" below says
how they become tasks.

A reminder can be set in the step that adds what it's about, so it isn't a second change: the
field **Remind me before** (`remind`, days; empty for none) in Add term for the types in
`REMINDED_TERMS` (`termReminder`: a schedule's, a deposit's and a service interval's own
occurrences; a renewal's `cancel-by` and a notice period's `notice-by`, which are the
arrangement's), in New arrangement (`ends`; it needs Ends) and in Add document and Edit document
(`expires`; it needs Expires; Edit shows the days of the reminder that is on, and emptying them
turns it off). The record and its reminder are written in one transaction.

A refused change throws `Invalid`, which the plugin turns into `InvalidInput` with the same
words, so the person and agents read why.

## Screens

The three tabs carry icons in the manifest (`users`, `handshake`, `history`), which a phone's tab bar shows. Each page has a search box and filters (the SDK's view: `views` declares them; their events never
reach `onEvent`), a summary and a New button (N). New opens a dialog over a draft kept per surface
and instance (`drafts`), so an agent's dialog never touches the person's. Save checks the draft,
adds the record, records the add, shows a toast and, for the person, selects the new row
(`navigate`). A refused Save shows why in the dialog and adds nothing. Closing the dialog or the
instance drops the draft. Drawer forms save each field as it changes, adding a revision; ToolBelt
records and reverts form fields itself. With `ui.history`, every drawer ends with History.

**Colors.** A thing and an arrangement show their kind's `color` and a role its own (`roleColor`),
wherever they appear, by one rule: something named is a dot in its color, a kind or a role named is a
pill in its color. A table row has the dot before its icon; a list item has it on the drawer's rail
with `ui.list-rail-dot`, else before its title (`itemColor`); a role or kind is a pill on the item's
second line (`taggedLine`; words in the subtitle without `ui.list-open`). With `ui.section-pill` the
kind groups of both tables are declared as `sections` with a `pill` (`kindSections`: only the kinds
with rows, as a declared section shows even when empty). The Kind filters' options carry the dots.
In tags fields the pills are in their things' colors (`withKeyColors`, `subjectKeys`); in rows'
drawers only the keys the field holds are colored, since every drawer carries every thing as a key
and a screen has a limit of values.

**People & things** (`screen:things`, the default): the table `things`, Name (with the kind's
icon and its color as a dot; Me marked You), Kind and Updated, grouped by kind in the person's order
(each group named by its plural), Me first among people, then by name. With the optional
`ui.group-add`, the table carries `groupAdd: new-thing-in` (on `page:things`, `agent: false`, key
`n`): a kind header's + sends the kind's id as the first of `groups`, and New opens with that kind
(`thingDraftIn`; a kind that's gone starts as New does). Search matches every word in
the name, kind or notes, and "me" finds Me. Without the Archive filter,
archived things are left out; with it, only they show. The Kind filter counts each kind.
**Missing** (`missing`: An arrangement) shows the things in no arrangement, past ones counted: what
a setup hasn't placed yet.

- Row actions: Archive (A) or Unarchive, both revertible from History; Delete, which asks first
  and takes the thing out of its arrangements (a record each). Me offers neither.
- The drawer: the `thing` form (the name as the heading, Kind as a free-form combobox over the
  `kind-names` vocabulary, where a new name adds a kind and empty is refused, Notes in Markdown), then
  **Arrangements**: each arrangement it is in, how it reads, its roles in it as pills in their colors (with their dates once
  ended) and its next date (Renews, Ends or Ended), ended ones last. With `ui.list-open`, clicking one shows it on the
  Arrangements screen (`open-arrangement`). Then **What happened**: its ten newest events, each
  with the date and who else was involved (the rest counted, on Events); clicking one shows it
  there (`open-event`). The card's Log an event opens New event over this screen with
  the thing involved; its Save keeps the person with the thing.
- **Documents** (the table's list `documents`): each link's title, its file's Finder icon
  (`file:<path>`), when it expires and the file's name ("Expires Mar 1, 2027 · policy.pdf"), and
  with `ui.cell-suffix` a pill for File missing, Expired or Expires soon (within 30 days). Each item offers Open and Show in Finder
  (`external`: `/usr/bin/open`, with `-R` to reveal; a missing file is refused with where it was;
  a sandboxed profile only says what it would open), Edit (a dialog over the link; a path left as
  shown stays) and Remove. Add document opens the Add document dialog.
- **Measurements** (list `measurements`): the latest value of up to four quantities as figures
  (`stats`), then the 20 newest readings (the quantity, the date below, the reading on the right),
  each with Delete. Add measurement opens its dialog, starting today with the thing's latest
  reading's quantity and unit and the value focused; What was measured is a free-form combobox
  over `quantities`, and one picked brings its last unit. Value is the host's number field. Changes to both lists are recorded on the thing's row (Measurement, Document).
  A row's `stats` aren't shown beside a pane, and no drawer node draws a trend yet.

**Arrangements** (`screen:arrangements`): the table `arrangements`, Arrangement (how it reads),
Kind, Renews and Ends, grouped by kind in the person's order, ended ones last under Ended. With
`ui.group-add` a kind header's + (`new-arrangement-in`, on `page:arrangements`) opens New
arrangement of that kind with its role fields (`arrangementDraftIn`); Ended carries `add: false`.
Events, grouped by month, has no +. Search
matches how it reads (with and without its own name), its kind and its notes; the Kind filter
counts each kind. **Missing** (`arrangementMissing`) shows those that don't say something yet:
Terms (none), A usual term (one that what its kind is understood as usually has: "Usual terms",
above), Dates (no Starts, Renews or Ends) or Someone in a role (a role nobody is in now);
several chosen show those that lack any of them, and an ended arrangement misses nothing.

- Row action: Delete, which asks first.
- The drawer: the `arrangement` form: Name as the heading (its placeholder is how it reads
  without one), Kind (a free-form combobox over `arrangement-kind-names`: a new name adds a kind of
  arrangement with Party and Subject; empty is refused; a change that would drop anyone opens
  `kind-change`, which names them, and `confirm-kind-change` makes it, and only then the new
  kind a typed name asks for), one tags field per role of
  its kind, labeled by it, with the things in it now as pills over the `involved` vocabulary (in a
  role that `shares`, each pill shows its share: "Me 60%"), Starts, Renews, Ends, Replaces and
  Part of (choices among the other arrangements, declared as rows of the table: an agent names one
by the person's words) and Notes. Then **Tasks** and **Terms**
  (`terms`): each term by its name, read in words over its whole timeline, with Edit, Change from
  a date and Delete (a number or ID's item starts with Show or Hide and Copy, on the person's own
  screen: "Number or ID terms" below); Add term (empty, the card says what terms are for). Then **Dates & history** (`dates`, collapsible and closed with `ui.collapsible-cards`):
  every assignment, its role as a pill in its color (then its share, "60%") and dates, ended ones muted; **Add to
  role…** (`add-assignment`) opens `assignment-new` (Role, one of the kind's; Who or what, among
  the things the role takes; From, today unless the arrangement is new today; Until; Share in a
  role that shares), whose Add (`save-new-assignment`) is one change; Edit
  dates opens `assignment-edit` ("Edit dates and share" in a role that shares, with Share),
  Delete removes a mistake, and with `ui.list-open` clicking one opens the thing (`open-party`).
  **Linked arrangements**:
  Replaces, Replaced by, Part of and Includes, each opening the other (`open-linked`). **What
  happened**: as on a thing, with Log an event involving the arrangement.
- New arrangement starts empty, with no kind. Kind is its first field, a form of its own
  (`arrangement-new-kind-draft`), then a divider (a `markdown` node holding a rule), then the
  drawer's fields in the drawer's order, with Remind me before after Ends (`arrangement-draft`).
  Choosing a kind shows its roles, and a Kind typed as a new name shows a new kind's roles and
  adds the kind on Save. Kind has the focus, or Name when the dialog opens with a kind chosen.
- **The term dialogs** (`term-new` "Add term", `term-edit` "Edit Rent", `term-change` "Change Rent
  from a date") start with which type of term it is, since a title names only the term. Add term's
  first field picks it (the form `term-type`: Type, a select over `term-types`; changing it starts
  the type's fields again from its `initial`). Then, first in the other two, comes a box
  (the card `term-type`, tone `info`, `boxed` with `ui.card-boxed`) titled by the type's label,
  holding how the whole term would read as it's filled in ("Tenants pay Landlord $2,000.00 monthly
  from Jan 1, 2027."), or, until its fields make sense, the type's `summary` in muted text. A
  refusal comes before it. They share three forms. `term-head`: Name (new and edit), Period on
  (edit: the day whose period it corrects, today unless set; changing it loads that period) and
  From (edit: when that period starts; change: from when the new fields hold, which loads the
  fields in effect that day until one is changed). `term-fields`: the type's fields, each shown by
  the facts `termType` and its `when`. `term-notes`: Notes (new and edit), below the fields. Every switch
  or choice another field depends on is a fact of the dialogs, named by its form id: a switch while
  it's on (`variable`, `autoRenews`, `refundable`), a choice always by a value (`rateOn`,
  `rateType`, `loanTermBy`, `repayment`: the current type's value, another type's first option).
  The fact `loans` ("0" to "4") says how many loan terms a schedule could repay, and `repays`
  whether it names one. A field may carry a line under it (its `description`): the field's own
  `hint`, the type's `hints` for the values so far (who pays and who receives interest, by
  Interest on) or, under a schedule's Amount in Add term, what the loan's payment comes to. A
  field that belongs to the one above it (a unit, a deposit's Returned within) is indented. A money field starts in the term's currency
  (a new term's default), offers every currency with that one first, and its placeholder is an
  example in the person's number format ("2,000"); picking another currency in it changes the
  term's. Number fields carry their unit (%, months, days) and bounds. Choosing a service interval's reading fills its
  empty Unit with the quantity's last unit. A number or ID's name is a field of its own
  (`idName`, in place of Name): a free-form combobox over the common names (`IDENTIFIER_NAMES`:
  Account number, Routing number, Policy number, Loan number, Member ID, Customer number, Contract
  number), so one is a keystroke away and any other can be typed; left empty, the term is named
  "Account number" (the type's `unnamed`, the field's placeholder), where other types take their label. A kind with fewer roles than the type's required role
  fields says so (`rolesNeeded`). Add term's Save is
  `save-term`. For an assistant (any instance but the person's) it refuses a term the arrangement
  already has in effect: a second credit line or renewal (`ONE_OF_ITS_TYPE`: all of such a term's
  details are fields of the one term, however a second is named), and a second term under a name
  the arrangement has. The refusal names the term to change with its Edit. A small model told a
  card's due day after its limit added a second credit line with the limit again; the person,
  who sees the terms there are, may add either. A term's role fields start from the order of
  the kind's roles, which is a guess (a lease's second role pays, a membership's first), so they
  aren't declared required and an assistant is told to say them, by the role's name. New's `save`
  asks an assistant once before it adds a thing named like one of the same kind that is there
  (`namedAlike`: the same words, or one name's words in a row within the other's, a title before a
  person's name aside): the refusal names the row to use and how to set its fuller name; a note
  (Notes) of who it is, or the same name sent again (`askedAlike`), adds it. The person's own
  screen never asks. New arrangement's `save-arrangement` refuses an assistant's twin: one of
  the same kind and name, not ended, with the same in every role; the refusal says to set the
  row's fields or use Add term, and that a second one between them needs a name of its own.
  It also refuses an assistant's arrangement named like another of its kind that hasn't ended
  (a later step that names it would find the old one), and one whose Replaces names an arrangement
  with no end date (the old policy would run on beside the new one), both in one message: a name
  of its own, and the old one's Ends set first, the day before the new one starts.
  Edit's `save-term-edit` corrects the name, notes and period in one transaction;
  Change's `save-term-change` adds the segment; each records the term's words on the
  arrangement's row (field Terms), and Delete records it gone. The Terms card lists each term with
  its type's icon and its brief; **In words** (a collapsible card with `ui.collapsible-cards`, closed to start, else the
  rest of the Terms card) has each in full with what it says next ("… Next renewal Dec 31, 2027;
  last day to cancel Nov 1, 2027."). **Payments** (Services when all are service intervals, Due
  dates when mixed) lists the terms' recent and next occurrences oldest first: the term's name, its type's
  icon (without `ui.cell-suffix`, an icon of its status instead: nothing else would say it), a
  status pill (`ui.cell-suffix`: Settled or Done, Canceled, Failed, Overdue, Due today, Due
  tomorrow, Due in N days (warning within a week, info within 30), Upcoming; a past payment
  is Checking, muted, while World asks Money (it's starting, or its answer is on its way), and Not
  confirmed, muted, when Money can't be asked, since nothing can say whether it was paid, and Not
  in Money, muted, when Money's books don't have it (it was due before they start, or it was
  deleted there), so the header counts neither as overdue; one past
  due but within its schedule's days of grace is "Due, late after Dec 16", warning, whatever Money
  can say, unless it is settled or canceled, or Money is still being asked), when it was
  due with what's paid below, and the amount on the right ("≈" for an estimate). Its header says
  how many are overdue, due now (within their grace) or due this week and the next date, toned
  danger or warning, with one segment per occurrence (`ui.card-segments`). A schedule shows its
  last two and its next, a deposit its payment (from 400 days back) and its return however far
  ahead, a service interval its last done and its open one (`shownOccurrences`).
- **Number or ID terms.** One the person hides reads by its mask in every render and record. On
  the person's own screen (`instance === PERSON`) its item offers Show or Hide (`show-term`,
  `hide-term`) and Copy (`copy-term`: `ctx.copy` with the value in effect today, and a toast
  naming the term, never the number); both are declared `agent: false`, an agent's screen doesn't
  render them and the handlers refuse any other instance. What's shown is kept in the plugin per
  surface and instance (`revealed`), never stored, and gone when that screen closes; Show reveals
  the Terms card and In words only, not the dialogs' reading. Edit and Change from a date start
  from the mask unless the term is shown on that screen; a value saved still equal to the mask
  keeps the number (`termFieldsOf`), so an agent can change the name, the notes or Hide on screen
  without ever holding it, and setting a new value replaces it. A term that hides a number in any
  segment (`World.termHides`) has its records marked `sensitive`.

The form's role fields are six fixed slots (`role1`…`role6`), each shown only while the
arrangement has that role (facts `role1`…), its label the role's name: a declared tags field's
keys must be its whole vocabulary, so a field per role can't take a set of its own. A role that
shares uses `share1`…`share6` instead (fact `sharesN`): a tags field over the `shared-involved`
vocabulary, whose entries are free-form, so each pill carries its share as its value ("60%"),
offering 25%, 33.33%, 50%, 66.67%, 75% and 100% in the person's number format; a value is read by
`parseShare`, and one without a share keeps the share it had. Edit dates and share's Share is the
host's number field (0–100, two decimals, "%").
The term dialogs' role pickers are selects whose choices follow the arrangement's kind
(`agent.entry-options`, ToolBelt 0.53.0): each is declared once, with `options: { vocabulary:
"arrangement-kind-names", entryFrom: "kind" }` (`ROLES_OF_KIND`), and the dialog carries the fact
`kind`, the kind's name (`KIND_FACT`). That vocabulary's entries hold each kind's roles as their
values, the positions `1`…`N` labeled by the role names, which is what the field offers and what
ToolBelt checks it against; a field with `none` ("Either party") adds `"0"` beside them (`also`).
A role field's id says what the role does, since an agent fills fields by their names: `pays` and
`receives` (shared by a commitment schedule and an interest rate: `ROLE_SLOTS` in `terms.ts`,
`form: PAYS` or `RECEIVES` on the type's field), `lender` and `borrower`, `grantedBy` and
`creditHeldBy`, `depositHeldBy` and `depositPaidBy`, `bills` and `billed`, `responsible`,
`noticeBy`. When every type's two roles shared the ids `roleA` and `roleB`, a small model filled
them the same way for every type and had a cardholder grant the issuer a credit line. Add to
role's Role is declared the same way (`into`). A field that names another term (a schedule's
Repays) has no vocabulary to follow and is declared by how many such terms the arrangement has
(the fact `loans`): a switch labeled "Repays {loan}" for one, a select of positions labeled
`{loan1}`… after "No loan" for two to four.

**Events** (`screen:events`): the table `events`, What happened, When and Involved (When first so a phone folds both, date first, under the title),
newest first, grouped by month. Involved ends with a mark for each, its kind's icon in its color. Search matches what happened, who it involved and its notes.

- Row action: Delete, which asks first.
- The drawer: the `event` form (What happened as the heading, When, Involved, Notes), then
  **Tasks** (as on a thing) and **Involved**, which with `ui.list-open` opens the thing or the
  arrangement (`open-involved`).
- **Involved** (and Make a task's About) is a tags field with a key per type of record, picked
  first, then which one by its label: `thing` (Person or thing) and `arrangement`, and for About
  `event` too (`subjectKeys`, vocabularies `involve-tag` and `about-tag`). Each key holds
  several (`ui.tag-multiple`, required). With `ui.rich-tag-picker` the values come from the
  page's `things`, `arrangements` and `events` catalogs, with their icons, kinds (as pills in their colors) and dates.
- New event starts today.

**Settings** (`screen:settings`, `role: "settings"`: ToolBelt 0.46 shows it in its Settings under
Plugin settings, with a cog in World's header; older hosts show it as a tab), as OnTrack keeps its labels: a page of two cards, each with its
New action (`on: "page:settings"`) and a table without drawers. Each row offers Edit (E, inline),
which opens the same dialog as New with the row's values, Delete, Move up and Move down. A dialog
changes nothing until Save, which records each field it changed on the row. On a phone each table keeps its Kind and drops the Roles columns; Group, Things and Reads as move under the name.

- **Kinds of people & things**: the table `kinds`: Kind (its icon and its color as a dot), Group,
  Only for roles (the roles of kinds of arrangement whose kinds include it, "Insurer (Insurance)")
  and Things, in the person's order. The `kind` dialog ("New kind" or "Edit Home", form
  `kind-draft`): Name, Group, Color as the hues and Icon as a tag whose values are the labels of
  `ICONS` (with `ui.rich-tag-picker` the page's `icons` catalog, keyed by label, gives each its
  icon). Icon is declared `required` (both dialogs): hosts that know it give its pill no ×, and
  emptying it is refused either way. Both dialogs draw it the same way (`iconField`):
  `appearance: "select"`, a dropdown showing the icon beside its name with `ui.tag-select`, the
  pill on older hosts. Delete is at once for an unused kind, else through
  `kind-delete`, which asks for the kind its things move to.
- **Kinds of arrangement**: the table `arrangement-kinds`: Kind, Reads as, Roles (a pill each in
  the role's color; hovering one says its part, whether it's a party or the subject, and what it
  takes), Understood as (the meaning's label, or "Only in World", muted) and Arrangements. The `arrangement-kind` dialog starts,
  as a term's does, with a box (the card `kind-reads`, `boxed` with
  `ui.card-boxed`) holding how an arrangement of the kind reads as it's filled in ("Insurer
  insures Insured."; its name and roles without a verb; a muted line saying how until it has a
  name). With `ui.card-color` the box is the kind as it shows elsewhere: titled by its name ("New
  kind" until it has one), with its `icon`, and its title dot is the draft's `color` field
  (`color: { form: "arrangement-kind-draft", field: "color" }`), so the form draws no swatches;
  without it the box is titled How it reads, tone `info`. Then `arrangement-kind-draft` (Name,
  Reads as, Color, Icon, Understood as; `appearance: "row"`, one line with `ui.form-row`), then
  `arrangement-kind-roles`. **Understood as** (`means`) is a select of "Only in World" (value
  `none`: an empty value reads as nothing chosen, in a part's select too) and the meanings. Choosing one offers every role its part (`understoodAs`,
  "Offered parts" above) and puts under the fields, muted, what the meaning is ("A loan: someone
  lends money that is paid back over time. Other plugins can rely on it, whatever you name the
  kind and its roles."), then as a warning what Save would refuse ("A loan needs the borrower: say
  which role that is."). On a kind that exists, while the draft's meaning differs from the saved
  one (fact `changed`): a warning naming the arrangements it reaches ("2 mortgage arrangements are
  no longer understood as a loan, but as a lease."), and, first in `arrangement-kind-roles`,
  **Since** (`since`, segmented: "It always was" or "From a date", labelled "Since when is it a
  loan?" or "Since when is it no longer a loan?") and, with From a date (fact `sinceFrom`),
  **From** (`from`, a date). Since starts unanswered and Save is refused until it is said, and with
  From a date until the day is given: World never decides between a correction and a change.
  Choosing the saved meaning again brings the saved parts back and asks nothing. A new kind is
  never asked. With `ui.options-columns` the dialog is `wide` and Roles is a grid:
  the columns "In a loan, this is" (`part`, only while the kind has a meaning; fact `meant`, and
  `means`, the meaning's key, which the parts' choices follow: `{ vocabulary: "meanings",
  entryFrom: "means" }` with "Only in World" beside them), Party or Subject (`place`), Takes, Shares and Owns, headed with `textColumn` Role and, for a kind that
  exists, `countColumn` In it, each with a tooltip saying what it means (`ROLE_HEAD`); each item's
  `cells` name its role's `partN`, `placeN`, `takesN`, `sharesN` and `ownsN` fields, and a role without an
  `ownsN` field says why in `blank.owns` ("Needs Shares first", "The subject is what's owned").
  A role that plays a part (fact `playedN`) has no `placeN` field: its part decides, and
  `blank.place` says so ("Party: the lender always is"); setting `placeN` against it is refused.
  Choosing a part (`partN`) makes the role a party or the subject as the part is, turns Shares and
  Owns on for the owner, and takes the part from the role that had it (`playing`).
  The fields, their facts and their events are the same on every host: older hosts draw them as
  rows under the list. Roles is
  an `options` field (`ui.options-field`: renamed in place, added, removed, dragged; each item
  counts who is in it now; with `colors` each item's dot opens the swatches, and a new item comes
  with the hue the host gives it, the list's least used), and for each role in the list, its part (`partN`, with a meaning), Party or Subject (`placeN`, a segmented control, unless its part decides it), Takes (`takesN`),
  "{role} holds shares" (`sharesN`) and, while it does and is a participant (facts `sharesN`,
  `subjectN`), "{role} owns the subject" (`ownsN`), labeled by its name. Turning shares off, or
  making the role the subject, turns owning off. The Roles column's pill says "holds shares" and
  "owning the subject" when hovered. The draft keeps each role by a key (`r<id>` for the kind's, `new<n>` for
  added ones), and Save sends them to `World.saveArrangementKind` (`setRoles`): ids keep their
  roles, new ones get the next ids, and a role left out is removed with whoever was in it. While a
  removed role has people or things in it (`roleLosses`), the dialog lists them and its fact
  `loses` makes Save `save-arrangement-kind-losing`, which asks first; the plain Save is refused.
  A used kind's delete asks where its arrangements go (`arrangement-kind-delete`), naming who the
  chosen kind has no place for.

**Sandbox mode**: a sandboxed profile with only Me starts with `SAMPLE`, `SAMPLE_ARRANGEMENTS`
(owners' shares, among them Maple Street house, Me's alone until 2022 and Me's and Sam's half each
since), `SAMPLE_TERMS` (the Harbor View lease, which ends on Dec 31, 2028: its rent rising on Mar 1, 2027,
its variable utilities, a deposit returned within 30 days of the end, two months' notice in
writing and its renewal; the car insurance's premium; the Maple Street mortgage, lent by Cedar
Bank, serviced by Summit Loan Servicing and secured by the house: its loan, its payment to the
servicer (what the loan and today's rate come to plus escrow, paid automatically, late after 15
days) and its interest rate, fixed until it went variable on Sep 1, 2023; the car's service every
12 months or 15,000 km, due again from the Car service event 130 days ago, and its timing belt,
never done yet, counted from the day the car was bought; a checking account at Harbor Bank, of the
Bank account kind, with what it earns in APY on balances from 1,000, a hidden account number and
a routing number; and a credit card from the same bank, of the Credit card kind, with its credit
line, its two rates and a variable monthly payment),
`SAMPLE_EVENTS`, `SAMPLE_MEASUREMENTS` (dated back from today) and `SAMPLE_DOCUMENTS`, fictional,
once. `sampleFor(currency, measurement)` fits them to the preferences when seeding: the terms count
in the preferred currency (as Money's sandbox does, so its sample rent matches), and outside the
metric system distances are miles (every 10,000 mi, rounded to hundreds) and, for US, weights pounds. Sample documents with text are written into World's data folder (`Sample documents`); one
without stays missing, to show that state.

## Services

The contracts are public and versioned: a new major `api` for anything that breaks callers, a new
minor for additions. Both need capability `services` (optional: without it, World works alone).

### `subjects` (World provides, API 1.8.0)

A subject is one of World's things, arrangements, events or (1.7) occurrences: `{ id, type, typeLabel, name,
label, kind, kindLabel, icon, archived, self, date?, screen, facets }`. `id` is World's id as text and stays when the
person renames it; `type` is `thing`, `arrangement` or `event` (1.1, `event` since 1.6: see
"Callers written before 1.6"; `typeLabel` "Person or thing", "Arrangement", "Event"); `label` is the name as World's choices show it, unique. A
thing's `kind` is the id of the person's kind, as text (`kindLabel` its name: the person can rename
it), and `self` marks Me, the person. An arrangement's `name` is how it reads, its `kind` its kind
of arrangement's, and it is `archived` once it has ended. An event's `kind` is "" (`kindLabel`
"Event") and `date` its day. `icon` is a Lucide icon name: its kind's, the person's choice
(an event's `history`, an occurrence's term's type's), for a picker's rows. `screen` (1.2) is the World screen that shows it
(`things`, `arrangements` or `events`), where `id` selects it: with `navigate.plugins` a
caller opens it by `ctx.navigate(screen, { plugin: "world", select: id })`. Every caller
sees the same subjects: they are the person's, not the caller's.

**Facets (1.7).** Every subject carries `facets`, the SDK's `RecordFacets` (docs/plugins.md in
ToolBelt, "Record facets"), within `FACET_LIMITS`, so a consumer reconciles what it keeps about a
subject (a task's link policy) without knowing World's types:

| Type | Facets |
| --- | --- |
| thing | `existence` `archived` or `active`; `dates`: each document's expiry, `{ id: "doc-<id>-expires", label: "<title> expires", date, kind: "expires" }`, soonest first |
| arrangement | `existence` `active` (an arrangement isn't archived: ended is its phase); `phase` `upcoming` (starts after today), `ended` (ended before today) or `active`, with its `starts` and `ends`; `dates` with ids `starts`, `renews` (rolled on as the renewal term says), `cancel-by` (the next renewal less the renewal term's notice, when it renews automatically), `notice-by` (1.8: the last day to give notice, `World.noticeBy`; `kind` `deadline`, label "Give notice by") and `ends` |
| event | `existence` `active`; `summary` "Happened on Nov 2, 2026" |
| occurrence | `existence` `active`; `status` (left out while Money's answer is unknown); `dates` `[{ id: "due", kind: "due" }]`; `progress` from Money (paid of the amount, minor units, `unit` the currency); `summary` ("Due in 5 days", "Overdue since Dec 1, 2026 · $500 of $2,000 paid", "Paid on Dec 5, 2026"; 1.8: "Due, late after Dec 16, 2026" while past due within its schedule's days of grace) |

**Occurrences (1.7).** An occurrence is one due point of a commitment schedule or (1.8) a deposit
(a payment) or of a service interval (a service): type `occurrence` (`typeLabel` "Occurrence"),
`kind` the term's type, `kindLabel` "Payment due" or "Service due", `name` "Rent, Jan 2027" (the
month for a monthly or yearly schedule, the day for weekly or daily, the name alone for a schedule
due once), "Deposit" and "Deposit return" (a deposit's two, by the term's name)
or "Car service 2027" (the year for a yearly interval, "Car service, Aug 2027" for a shorter one),
`label` with its arrangement ("Rent, Jan 2027 (Harbor View lease)"), `date` its due date, `screen`
`arrangements` with `select` its arrangement's id, and `arrangement` and `term` the ids it comes
from. It is never archived.

Its `id` is `o<termId>-<YYYYMMDD>`; it maps one to one to Money's key for the same occurrence,
`world:<termId>:<YYYY-MM-DD>` (`occurrenceId`, `parseOccurrenceId`, `moneyKey`, `fromMoneyKey`).
A schedule's due dates are the SDK's occurrences of each timeline segment's repeat from its `due`,
within the segment and the arrangement's start and end. A deposit (1.8), from its segment in
effect today, has its payment on `due` (the payer pays the holder) and, when refundable with
`returnDays` on an arrangement with an end, its return on Ends plus those days (the holder pays
the payer); neither is cut to the arrangement's dates, since a deposit is due before a lease
starts and comes back after it ends (`depositOccurrences`). A service interval's due points come from
the matching events: each event about the arrangement or its subject whose title contains the
interval's `what` (one a day) opens the next due point, the repeat's next date after it; before
the first, its Count from day opens one the same way (1.8). An
occurrence's id names its day, so an edited event or a schedule moved to another day ends one
occurrence (its id answers nothing) and starts another.

Status: a payment's (a schedule's or a deposit's) is Money's `obligations` answer for its key (below): `succeeded` when
settled, `canceled` when voided or no longer scheduled, `open` otherwise; World never answers
`failed`, as Money doesn't. A consumer works out overdue from the due date. A key Money keeps
nothing for is `open`, "Not in Money's books". Without an answer, `status` is left out, never
guessed: while Money starts (World waits `MONEY_START_MS`, 20 s, after its own start), while an
answer is on its way, when a call fails and when Money can't be asked (not installed, not allowed,
an older host). A consumer's link policy then keeps what it did: a task settled for a paid
occurrence stays settled across a cold start. Once Money answers, World tells `subjects`
consumers the occurrences' ids. The `summary` says why there's no status when it's more than a
moment ("Overdue since Dec 1, 2026 · Money isn't available", "… · Money couldn't say (failed)"). A service interval's due point `succeeds` once the next matching event is
logged (`since` its date) and reopens when that event is deleted.

`list` with `occurrence` in `types` answers those due from 60 days ago to 90 days ahead
(`OCCURRENCE_PAST_DAYS`, `OCCURRENCE_AHEAD_DAYS`) and each service interval's open due point,
soonest first, after the other types; `query` matches its name and arrangement. `get` answers any
occurrence id whose term still has a due point on that day, however old, and leaves out a deleted
or unknown one; `dates` is `[]`. `recordEvent` takes an occurrence id among `subjects` as its
arrangement's: logging "Car service" about a service interval's occurrence completes it.

| Method | Params | Answer |
| --- | --- | --- |
| `list` | `{ query?, limit?, archived?, types? }`: `types` (1.1) some of `thing`, `arrangement`, `event`, `occurrence` (1.7) (`thing` alone when left out, as 1.0 answered); `query` matches every word in a name, kind or notes (an arrangement's people and things too); `limit` 1–500 (200); archived things and ended arrangements only with `archived: true` | `{ subjects, total }`: things in People & things' order, then arrangements in Arrangements' order, then events newest first, then occurrences soonest first; `total` counts all that matched |
| `get` | `{ ids: [...] }`, at most 500 | `{ subjects }`, each with `dates`: `[{ what, date }]` from today on, soonest first: a thing's arrangements' renewals, last days to give notice (1.8: "Give notice on Harbor View lease") and ends and its documents' expiries, an arrangement's own, none for an event; ids World doesn't have are left out |
| `recordEvent` (1.6) | `{ title, date?, subjects?, notes? }`: as New event takes them, `date` today or earlier (today); `subjects` things or (1.1) arrangements | `{ id }` of the event |
| `recordHappening` | deprecated: `recordEvent`'s name before 1.6, for callers written for 1.0–1.5 (below) | as `recordEvent` |
| `arrangements` (1.4) | `{ ids?, termTypes? }`: `ids` arrangement ids, at most 500 (every arrangement, ended ones too, in Arrangements' order of kinds when left out); `termTypes` at most 50 type ids: only those terms, and only arrangements with one | `{ arrangements: [ArrangementDetail] }`; ids that aren't arrangements are left out |

Params World would refuse (a bad id, a future date, an empty title) answer `invalid` with words
people can read. `forget` deletes nothing: an event a caller recorded is the person's.

**Callers written before 1.6.** 1.6 calls what happened an event: its subjects' `type` is `event`
(`typeLabel` and `kindLabel` "Event", `screen` `events`) and `recordEvent` records one. Before 1.6
the same subjects were typed `happening`, on a screen `happenings`, recorded by `recordHappening`.
Callers written for 1.1–1.5, OnTrack 0.45 and 0.46 among them, keep working, because throughout
`subjects` 1.x World also:

- reads `happening` in `list`'s `types` as `event` (`OLD_EVENT_TYPE`); the answer says `event`, a type
  such a caller doesn't know. OnTrack 0.45–0.46 show it under World's own `typeLabel` and `icon`, and
  ask for nothing by the screen's old name: a subject's `screen` is read from the answer;
- answers `recordHappening` as `recordEvent`, but leaves events out of its `subjects`: such callers
  left out what they knew as happenings, and now may send ids they see typed `event`; when every
  subject given is an event it refuses (`invalid`), as those callers refused a task about nothing
  but happenings.

Ids didn't change, so a caller's links by id (OnTrack's about-links, whose stored type may still say
`happening`) name the same subjects. The window closes only with a new major `api`: removing either
alias breaks callers. A caller written for 1.6 sends `event` and `recordEvent`, and to a provider
before 1.6, `happening` and `recordHappening` (OnTrack does, by the provider's `api`).

**Arrangements in detail (1.4).** `arrangements` is a method of its own, so `get` and `list` answer
1.0–1.3 consumers exactly as before. 1.5 adds types of term, nothing else; 1.6 renames happenings
events, as above; 1.7 adds `facets` (as the subject's); 1.8 adds two types of term (`credit-line`,
`identifier`), fields to the others, a deposit's `flows`, and values to `quoted`, `compounding`
and `per`: additions only, so a 1.4–1.7 consumer keeps working, if it ignores a choice value it
doesn't know as it ignores a type. 1.9 adds what the arrangement's kind is understood as (`means`,
`meansFrom`) and each role's `part`: additions again. 1.10 adds two types of term (`pay`,
`coverage`), nothing else. An `ArrangementDetail` is:

```ts
{
  id, name, label, kind, kindLabel,          // as the subject answers them
  means: string | null,                      // 1.9: what its kind is understood as ("loan"), or null
  meansFrom: string,                         // 1.9: the day `means` holds from, "" when it always did
  starts, renews, ends: string,              // local dates or ""
  ended: boolean, screen: "arrangements",
  facets: RecordFacets,                      // 1.7, as the arrangement's subject
  roles: [{
    id: string, name: string, participation: "participant" | "subject",
    shares: boolean,                         // its assignments carry shares
    owns: boolean,                           // holding it means owning the subject
    part: string | null,                     // 1.9: the part it plays in `means` ("lender"), or null
    things: string[],                        // the ids of the things in it today
    assignments: [{ id, thing, thingLabel, from, to,   // from/to: local dates, "" = from the start / still
                    share: number | null }], // basis points (6000 = 60%); null when unrecorded or the role doesn't share
  }],
  terms: [{
    id, type, typeLabel, name, notes,
    reads: string,                           // the whole timeline in words
    timeline: [{ from, until, fields }],     // from "" = from the start; until = first day it no longer holds, "" = open
    flows?: [{ date, from: Role | null, to: Role | null,   // 1.8, a deposit only: its payment and its return, as its
               amount: Minor, currency, name }],            // occurrences (id `o<termId>-<date without dashes>`); [] when none
  }],
}
```

A term's `fields` are its type's as World stores them, except that a role field is resolved to
`{ role, roleLabel, things }` (or null): the role's id, its name, and the ids of the things in it
today; a field naming another term (1.8) to `{ term, name }` (or null); and a number or ID (1.8)
answers `{ masked, hidden, value }` with `value` null while hidden: the full value of a hidden
number never leaves World through a service, in `fields`, `reads`, a subject or a search. A term
written before a field existed answers that field's empty value (`TermType.added`). A consumer reads only the types it knows and ignores any other `type`: types are added
without a new major `api`. The types and their `fields` (1.4: the commitment schedule; 1.5: the
others; "Terms" above says what each means and how they're checked):

```ts
// Role = { role: string, roleLabel: string, things: string[] }; Minor = an integer in the currency's minor units
// Fields marked 1.8 are that version's additions.
"commitment-schedule": { debtor: Role, creditor: Role, variable: boolean, amount: Minor | null, estimate: Minor | null,
                         currency: string, recurrence: Recurrence | null, due: string,
                         /* 1.8 */ repays: { term: string, name: string } | null, escrow: Minor | null,
                         autopay: boolean, graceDays: number | null, lateFee: string }
"interest-rate":       { debtor: Role, creditor: Role, rate: string /* "6.25", percent, exact */, rateType: "fixed" | "variable",
                         index: string, quoted: "apr" | "nominal" | "apy" /* 1.8 */,
                         compounding: "monthly" | "daily" | "annual" | "quarterly" | "none" /* 1.8: the last two */,
                         /* 1.8 */ on: "savings" | "borrowing", currency: string /* "" without balances */,
                         balanceFrom: Minor | null, balanceTo: Minor | null }
"loan":                { lender: Role, borrower: Role, principal: Minor, currency: string, disbursed: string,
                         termBy: "months" | "maturity", months: number | null, maturity: string,
                         repayment: "amortizing" | "interest-only" | "balloon", /* 1.8 */ balloon: Minor | null }
"credit-line" (1.8):   { grantor: Role, holder: Role, limit: Minor, cashLimit: Minor | null, currency: string,
                         statementDay: number | null, dueDay: number | null /* 1–31; 29–31: the last day of a shorter month */,
                         minimum: string }
"deposit":             { holder: Role, payer: Role, amount: Minor, currency: string, refundable: boolean, due: string,
                         /* 1.8 */ returnDays: number | null }                    // and the term's `flows`
"billing-rate":        { creditor: Role, debtor: Role, amount: Minor, currency: string,
                         per: "hour" | "day" | "week" | "month" | "year" /* 1.8 */ | "fixed",
                         cadence: Recurrence | null /* null: on completion */, net: number | null /* days after an invoice */ }
"pay" (1.10):          { payer: Role, payee: Role, amount: Minor, currency: string,
                         per: "year" | "month" | "week" | "day" | "hour", quoted: "gross" | "net",
                         hours: string | null /* a week: "40", "37.5", exact */,
                         paid: Recurrence | null /* how often; it makes no occurrences */, extras: string }
"coverage" (1.10):     { limit: Minor | null /* null: no limit */, limitPer: "claim" | "year" | "total" | "" /* "" without a limit */,
                         deductible: Minor | null, deductiblePer: "claim" | "year" | "",
                         currency: string /* "" without either amount */, conditions: string }   // what it covers: the term's `name`
"notice-period":       { length: number, unit: "days" | "weeks" | "months", by: Role | null /* null: either party */,
                         purpose: "termination" | "non-renewal" | "rent-change" /* a price change */, /* 1.8 */ how: string }
"renewal":             { auto: boolean, months: number | null, notice: number | null, noticeUnit: "days" | "weeks" | "months" | "" }
"service-interval":    { what: string, recurrence: Recurrence | null, quantity: string, every: number | null, unit: string,
                         responsible: Role, /* 1.8 */ from: string /* Count from: a date or "" */ }
"identifier" (1.8):    { masked: string /* "··1234" */, hidden: boolean, value: string | null /* null while hidden */ }
```

A consumer gets a commitment schedule's occurrences in a segment with the SDK's
`occurrences(recurrence, due, …)`, keeping those in [`from`, `until`) (and `due` itself when
`recurrence` is null); one is late from the day after its date plus `graceDays`, when that is
above zero. A deposit's dates are worked out for it, in `flows`. A renewal's next date isn't a
field: it is the arrangement's `renews`, rolled on as "Terms" says, and the last day to give
notice is the arrangement's `notice-by` date; a service interval's next due point needs World's
events and readings, so only `reads`, its occurrence and the drawer say it.

**Who is in a role on a date.** `things` is today's. For a date D, take the role's `assignments`
with (`from` = "" or `from` ≤ D) and (`to` = "" or `to` ≥ D): `from` and `to` are inclusive. Their
`share`s are the split on D (adding up to at most 10,000; the rest unrecorded); the payer of a
commitment schedule's occurrence on D is the `debtor` role's things on D, split by their shares
when the role shares. Owners are the things in roles with `owns`, never a role found by its name.

**What an arrangement is (1.9).** `means` is one of the meanings in "What a kind is understood
as" above, and each role's `part` one of that meaning's parts: a consumer finds a loan by
`means === "loan"` and its borrower by `part === "borrower"`, whatever the person named them. A
consumer reads the meanings and parts it knows and ignores the rest (they are added without a
new major `api`), and assumes nothing is filled in: a needed part always has a role, but that
role can be empty on an arrangement, and no term is promised. `means` is null for a kind that is
only the person's, and then every `part` is null. `meansFrom` is the day the person said the
kind became this ("" when it always was): what the kind was before that day isn't answered, so a
consumer that calculates over earlier dates leaves them out. A meaning set, changed or cleared
signals `all`, as any change to a kind.

**Change signals (1.3).** With `services.changes` (optional; ToolBelt 0.47), World tells every
consumer allowed to use `subjects` what a change altered, once it has committed:

| Change | Signal |
| --- | --- |
| A thing, an arrangement or an event added, changed or deleted (in a drawer, a dialog, a revert, an agent's change, `recordEvent`) | `ids`: its id, and the ids of every other subject whose answer (with `get`'s `dates`) or the words `list` searches it by changed with it: renaming a thing renames the arrangements it's in and changes their parties' words, an arrangement's renewal is in its people's and things' dates, deleting a thing takes it out of its arrangements and events |
| A document added, changed or removed | `ids`: its thing's, when its title or expiry is in the thing's `dates` |
| A term added, changed (a correction or a change from a date) or deleted, or a share or its dates changed | `ids`: the arrangement's (`subjectAnswers` includes each arrangement's `ArrangementDetail`), and those of the occurrences in `list`'s window it added, removed or changed |
| An event added, changed or deleted that matches a service interval | also the ids of the due points it completed, reopened, added or removed |
| Money says an occurrence's status or outstanding amount changed (`onServiceChange("obligations")`) | `ids`: those occurrences' (Money's keys mapped); for Money's `all`, every payment occurrence (a schedule's or a deposit's) in `list`'s window |
| A kind or a kind of arrangement added, renamed, recolored, given another icon, reordered or deleted, or its roles or what it is understood as changed | no ids (`all`): it can change how many subjects read and the order `list` answers in |
| More than 100 subjects changed at once | no ids (`all`) |
| A measurement, a reminder, settings | none: not in any answer |

Ids are the subjects' ids, as `subjects` answers them. Time passing (an arrangement ending, a date
moving into the past) sends nothing; the next signal includes what it changed. The plugin
(`written` in `plugin.ts`) gets each record the store writes (`Store.onWrite`), and at the end of
the tick, once the change's transaction committed, compares every subject's answer
(`subjectAnswers`: an occurrence's is its name, dates and whether it's done or late; what it
asks for and who pays it are its arrangement's answer, so a change of amount signals the
arrangement and not every payment) with the last ones and sends one `ctx.services.notify("subjects", …)`. It
schedules that from the change's own async context, so an event recorded answering a consumer's
`recordEvent` reaches that consumer as `yours`. Without the capability it keeps no answers and
sends nothing.

### `tasks` (World uses, API 1.0; 1.3 for link policies)

OnTrack provides it. Its subjects are World's ids, kept apart from other callers' by the caller's
plugin id.

| Method | Params | Answer |
| --- | --- | --- |
| `about` | `{ subjects?, open? }`: World's ids (all of World's when left out); `open` (true) leaves settled and archived tasks out | `{ tasks: [{ id, number, title, state, stateLabel, done, due, subjects, screen? }] }`; `screen` (1.1) the provider's screen that shows the task, where `id` selects it |
| `create` | `{ title, subjects, due?, notes? }`: `due` `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, `notes` the description; from 1.3 a subject is an id or `{ id, policy? }`, `policy` the SDK's `LinkPolicy` | `{ id, number }` of the new task |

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
`tasks` is available, a thing's, an arrangement's and an event's facts say so (`tasks`), and
their drawers show **Tasks**: the open tasks about it, as `#42 Renew the car insurance` with the
state and due date; an arrangement's include those about its terms' occurrences (its reminder
tasks). While World isn't
allowed yet, the card says ToolBelt's reason; without OnTrack, or on older hosts, there is no card.
Make a task (all three) and Make a renewal task (arrangements with a renewal or end date: titled
"Renew …", due then, about the arrangement) open the Make a task dialog (`task-draft`: Task, Due,
About, Notes); its Save
(`save-task`, `external`) calls `create`, and OnTrack's refusal shows in the dialog. World records
nothing: the task is OnTrack's. With `ui.list-open` and `navigate.plugins` (ToolBelt 0.46), and
from a provider whose tasks say their `screen`, clicking a task opens it there (`open-task`:
`ctx.navigate(screen, { plugin: <the provider>, select: id })`), and Back returns; otherwise a task
isn't a link.

Reminders' tasks (below) are made with `create` too: with a provider at `tasks` 1.3 or later
(`TASKS_POLICY_API`, `Tasks.policies`) each names its subject as `{ id, policy }`; with an older one
as a plain id, without a policy, and the drawer's Reminders card says the person settles those
tasks themselves.

### `obligations` (World uses, API 1.0)

Money provides it; its contract is in Money's `docs/architecture.md`, "The obligations service".
World sends only the keys of the payment occurrences (commitment schedules' and deposits') it
answers, draws or reminds about.

| Method | Params | Answer |
| --- | --- | --- |
| `status` | `{ keys }`: at most 200 of Money's occurrence keys, `world:<termId>:<YYYY-MM-DD>` (`OBLIGATIONS_BATCH`) | `{ items: [{ key, status, amount, outstanding, currency, decimals, due, settledOn?, screen, select }] }`; a key Money keeps nothing for is left out |

`Obligations.paid` asks for the keys it has no answer for, or that Money said changed, in calls of
at most 200, waiting at most `OBLIGATIONS_WAIT_MS` (1.5 s): a slower answer leaves those
occurrences unknown (or at their last answer) for this answer, and when it comes World draws again,
tells `subjects` consumers their ids and runs the reminders. Answers are kept until Money says they
changed (`onServiceChange("obligations")`, by key or `all`), or, without `services.changes`, for
`OBLIGATIONS_FRESH_MS` (30 s). A change of the service's state, a failed call or Money going away
asks again but keeps each answer as the last known one until a new answer replaces it (in memory
only: a restart starts with none). A change from Money
draws again, tells `subjects` consumers the occurrences' ids and runs the reminders, so a paid
occurrence's pending reminder isn't made. In the arrangement drawer, with `ui.list-open` and
`navigate.plugins`, an occurrence of a schedule opens Money's obligation (`open-occurrence`:
`ctx.navigate(screen, { plugin: <the provider>, select })`), and a done service interval's due
point the event that completed it.

### `attributions` (World uses, API 1.0)

Money provides it; its contract is in Money's `docs/architecture.md`, "The attributions service".
World sends only the ids of the subjects it shows and keeps nothing of Money's beyond the answers
in memory.

| Method | Params | Answer |
| --- | --- | --- |
| `about` | `{ ids, as, from, to, lines }`: at most 100 of World's ids (`ATTRIBUTIONS_BATCH`); `as` `subject` for things (what money was for), `context` for arrangements and events (what it was part of); this year (`from` Jan 1, `to` Dec 31); `lines` 3 | `{ items: [{ id, currency, decimals, spent, earned, portions, lines: [{ entry, date, amount, counterparty, account, chart, screen, select }] }] }`, amounts in minor units, a line's `amount` money in (+) or out (−) |

When People & things, Arrangements or Events draw, World asks `about` (`Money.current`) for
that screen's things, or arrangements, or events it has no answer for, in calls of at most 100
ids, waiting at most `MONEY_WAIT_MS` (1.5 s); a slower answer draws the screen again when it
comes. Answers are kept by `as` and id for the year: when Money says some changed
(`onServiceChange("attributions")`, capability `services.changes`), World marks those ids (all of
them for `all`, including ones being asked) and draws again, and the render asks for them alone,
showing the old answer until the new one comes. Without `services.changes`, answers are fresh for
`MONEY_FRESH_MS` (30 s) and a screen coming into view asks again. A change of the service's state
(`onServiceState`) or a new year drops them. A failed call says why in the card and is asked again
at the next render.

While `attributions` is available, a thing's, an arrangement's (after Terms) and an event's
drawers show **Money**: Spent this year and Earned this year as figures (`stats`, typed amounts in
the currency Money answers), then the latest lines (counterparty, or the ledger account without
one; the account and date; the signed amount on the right, "+" for money in), or "Nothing in Money for it this year." ("… as part of it …" for a context). While World
isn't allowed yet, the card says ToolBelt's reason; without Money, or on older hosts, there is no
card. With `ui.list-open` and `navigate.plugins`, clicking a line opens its entry in Money
(`open-money-line`: `ctx.navigate(screen, { plugin: <the provider>, select })`); otherwise lines
are only text. World records nothing.

### `accounts` (World uses, API 1.0)

Money provides it; its contract is in Money's `docs/architecture.md`, "The accounts service". It's
a service of its own, so the person allows World to read balances apart from what was spent.
World sends only the ids of its arrangements and keeps nothing of Money's beyond the answers in
memory.

| Method | Params | Answer |
| --- | --- | --- |
| `linked` | `{ arrangements }`: at most 100 of World's arrangement ids (`ACCOUNTS_BATCH`) | `{ items: [{ arrangement, accounts: [{ id, name, kind, type, chart, currency, decimals, balance, cleared, opened, archived, screen, select }] }] }`, one per id; balances in minor units, signed as Money shows them (what a card or a loan owes is below zero) |

When Arrangements draws, World asks `linked` (`Balances.current`) for the arrangements it has no
answer for, beside `attributions` and as `attributions` is asked: in calls of at most 100 ids,
waiting at most `MONEY_WAIT_MS` (1.5 s), a slower answer drawing again when it comes; kept by id
until Money says some changed (`onServiceChange("accounts")`, by arrangement id or `all`), or,
without `services.changes`, for `MONEY_FRESH_MS` (30 s) and until the screen comes back into view.
A change of the service's state drops them; a failed call is asked again at the next render.

An arrangement with linked accounts shows a card first in its drawer, right after its fields.
Balances are never added up: linked accounts may be different things (a loan and its escrow
account) or in different currencies. A kind reads "Checking", "Credit card" and so on ("Account"
for a kind World doesn't know), each with its icon; with `ui.card-icon` the card has the (first)
account's icon. Both forms open an account with `open-money-account`, which navigates with
`ctx.navigate(screen, { plugin: <the provider>, select })`.

- **One account** (the usual case): **Balance**, with the account's name as its description (none when it reads as the
  arrangement's name, the drawer's title, case and spacing aside) and one figure (`stats`): the
  balance (typed money), without a label, as the card's title says it. It is alone so it gets the
  drawer's width: a mortgage's "-$255,598.63" doesn't fit two to a row in a 340 px drawer. Its hint says "Cleared …"
  (or "All cleared"), then the kind, the chart of accounts and "Archived" for one the person
  archived. With `navigate.plugins` the card's button, Open in Money, opens it (no `item`: the
  only account).
- **Several**: **Balances**, "N linked accounts" as its description, then a list of the accounts
  in Money's order: the name, a subtitle with the kind, "Cleared …" when it differs, the chart and
  "Archived", and the balance on the right (typed money). With `ui.list-open` and
  `navigate.plugins`, clicking one opens it (`item`: its index).

An arrangement nothing is linked to,
one Money hasn't answered for yet, a failed first call, no Money and older hosts show no card.
While World isn't allowed to use `accounts` yet, the arrangement's Money card ends with ToolBelt's
reason (a Money card holding only that line when `attributions` shows nothing). World records
nothing.

### What an arrangement tells Money

While World can use Money's `attributions` or `accounts` (so Money is running and allowed), the
drawer of an arrangement whose kind says what it is, and that hasn't ended, has a card after
Money's: **What this loan tells Money** (`tellsMoneyCard`, id `tells-money`; the meaning's label
in lower case). World writes it from its own registry, in text: that Money reads it as a loan
whatever its kind and roles are named; each part a role plays with who is in it ("The lender:
Harbor Bank"), a needed part nobody is in as a warning that names the role to fill, an optional
one nobody is in not at all; then which usual terms it says and, as a warning, which it doesn't
yet, with **Add term** as the card's action while one is missing. It says what World answers
through `subjects`, never what Money does with it: that is Money's to say. Without Money the
card isn't there, as the kind's meaning then serves only World.

## Reminders

World coordinates the reminder tasks for everything that comes from an arrangement's terms; Money
only says whether a payment is made, and OnTrack keeps the tasks. In an arrangement's drawer the
**Reminders** card lists each commitment schedule, deposit with money due and service interval,
its last day to cancel (when it has one), its last day to give notice (while it's ahead) and its
end (when it's ahead); a thing's drawer lists each document that expires. Each has an On or Off pill (`ui.cell-suffix`; "Off" as its line without it), an icon for
what it reminds about (a term's type's; the renewal's for the last day to cancel, the notice
period's for the last day to give notice, `calendar-x`
for the end; a bell, ringing while on, for an expiry and on hosts without pills), its date on
the right (the last day to cancel, titled Cancel by, the last day to give notice, titled Give
notice by, the end, the expiry), and how it reminds and what's next: "5 days
before each due date · next: Rent, Feb 2027 → OnTrack #142" (or "task on Jan 27, 2027" before it's
made, "asking OnTrack…" while pending; "No reminder" when off). The card's header says how many
are on. Days before is the host's number field (0–366). Its Remind me… (`remind`) opens the `reminder` dialog: a switch and Days before,
5 by default before each due date or due point (0: on the day), 14 before the last day to cancel
or to give notice, 30 before an end or an expiry. Save (`save-reminder`) writes the record; turning off one that was
never on changes nothing. While OnTrack's `tasks` isn't available the card says why; with an
OnTrack before 1.3 it says its tasks come without a link.

`ReminderRunner` makes the tasks, one run at a time (a run asked for during one runs again after
it): at start, every hour (`REMINDER_CHECK_MS`), after a change to a term, an arrangement, an event
or a document commits, when a reminder is saved, when OnTrack's or Money's service changes and
when Money signals or answers late. For each active reminder it takes the deadlines due from 7 days
ago (`GRACE_DAYS`: World may have been off) to `days` ahead, on or after `since`, leaving out a
service due point already done and a schedule occurrence Money says isn't open. A reminder for a
term's occurrences also takes those already overdue when it was turned on, due up to 60 days
before `since` (`OVERDUE_DAYS`), while known to be unpaid (Money says open) or undone (a service's
open due point), the latest three at most (`OVERDUE_TASKS`), one task each, so each settles with
its own payment; one Money keeps nothing for or can't answer gets none. While Money is starting or
its answer is on its way, a schedule occurrence waits for it rather than remind about a payment
already made; when Money can't be asked, the task is made. A deadline with a task kept is skipped,
so none is made twice. Otherwise World first keeps a pending entry, then calls
`create` with:

- `title` "Pay Rent, Jan 2027" when Me is in the role that pays that day ("Check Rent, Jan 2027
  was paid" when the schedule is paid automatically), "Check Rent, Jan 2027 is paid" when Me is in
  the role that's paid, else the occurrence's name; a deposit's by the same rule ("Pay Deposit" for
  who paid it, "Check Deposit return is paid" when it comes back to them; the holder's the other
  way round); "Car service 2027"; "Cancel Car insurance or let it renew"; "Give notice on Harbor
  View lease"; "Harbor View lease ends"; "Renew Passport";
- `subjects`: the occurrence's id, or the arrangement's, or the document's thing's, with (1.3) the
  policy `{ outcomes: ["succeeded", "failed", "canceled"], cancelWhen: ["archived", "deleted",
  "ended"], due: { date, daysBefore: 0 }, mirror: true }`, `date` `due` for an occurrence,
  `cancel-by`, `notice-by` or `ends` for an arrangement, `doc-<id>-expires` for an expiry; `outcomes` only for
  an occurrence, as arrangements and things have no status facet (`policyFor`);
- `due` the deadline, `notes` "From World: Rent, Jan 2027 (Harbor View lease).", "From World:
  Policy (Blue hatchback) expires.". The deadline's date is the task's own due date, which
  OnTrack shows by the person's preferences and the policy keeps in step; the notes name no date,
  as saved text can't follow a later region change.

It then keeps the task's id and number in place of the pending entry. A refusal drops the entry,
so the next run tries again, and the card shows OnTrack's words; no answer in time keeps it
pending. A pending entry found by a later run (World stopped, or OnTrack was slow) is looked for
among OnTrack's tasks about its subject (`about` with `open: false`) by its title, and kept when
found, before it's made again; if OnTrack can't say, it waits for the next run. Turning a reminder
off stops its future tasks and leaves those made: OnTrack settles, cancels or moves them by their
policies.

## Agents

The manifest declares `agent.access: "act"`. `declared.ts` is the map agents read and the
screens' only source of actions and forms; ToolBelt refuses a render that doesn't match it.
Opening a New dialog is `view`; its Save is the one change, so adding a record costs one approval.
Fields are set in drawers (`write` forms), each edit one approval unless the person allows more.
Deletes are `destructive` and always ask; Open and Show in Finder are `external`. Following a link
between screens (`open-arrangement`, `open-party`, `open-event`, `open-involved`, `open-linked`)
is the person's only.

**What the map prints.** ToolBelt computes the map from the declaration and shortens it: a
field's or a list's description to 400 characters, an action's to its first sentence and 110, a
fact's, a vocabulary's and a vocabulary entry's to 200, a screen's purpose to
`DECLARED_LIMITS.purpose`; of a vocabulary it prints the first 30 entries. What is cut never
reaches an agent, so every description here fits, and `test/map.test.ts` fails one that doesn't.
A rule that holds for several fields is said once, on the first, and the others point to it
("As repays2.").

**Setting a World up from what the person says.** The map says where each thing goes: New's
Name says to search first, that who someone is to the person is an arrangement, that a birthday
goes in Notes and that something to do is a task in OnTrack. New arrangement's Kind says how a
family is said: Partnership and Parenthood arrangements, parents with their children in one, a
grandparent as a parent's parent. The `arrangement-kind-names`
vocabulary gives each kind of arrangement with its roles in order and what each takes
(`rolesWords`: "Roles: Insurer (takes Organization), Insured (what it's about), Policyholder
(takes Person or Organization)"), which is what an agent needs to choose a kind and fill its
roles; a role field is labelled by its role, and an agent may pass it by that name (`{"Insurer":
…}`) or as `role1`…. ToolBelt takes a field by its id as well as its label, so no other field of
an arrangement's forms has a default role's name as its id or label (Part of is `partOf`, not
`parent`: Parent is a role), and `test/map.test.ts` fails one that does. The Missing filters (Screens, above) answer "what haven't we covered": things
in no arrangement, arrangements without terms, dates or someone in a role. Before ToolBelt
0.55.0 a row a step makes can't be named by a later step of the same batch, so a setup goes in
passes: people and things, then arrangements, then terms. From 0.55.0 a later step names it by
the words of its name, and a setup is one change with its steps in that order.

**The guide.** `src/guide.ts` holds what an assistant is told about World as a whole (`GUIDE`):
what is a thing and what an arrangement, what a new one needs before it is added, the order of
a change's steps, how a provider is switched, that nothing is guessed, what to ask after a
change (one short question naming what such an arrangement usually has), and how to lead the
person through their life by areas when they ask to be led. It is `declarePlugin`'s `guide` (capability `agent.guide`, required; ToolBelt 0.55.0), which
ToolBelt prints in the map above the screens as how to work in World.
`test/map.test.ts` holds it to the limit ToolBelt takes (`DECLARED_LIMITS.guide`, one paragraph) and
to the field labels and actions the map has. Each sentence answers something a small local
model did wrong in a setup conversation, and a reworded sentence changes what such a model does
elsewhere: change it with those conversations run before and after (ToolBelt's
`evals/agent-models`, `src/world-cases.ts` through `src/converse.ts`).

ToolBelt prepares each step of a batch on a copy of the screen and reads the copy shortly after
the plugin answers, so a slow redraw can leave a later step without the last value it was given
(ToolBelt 0.52.0; the step is then refused and the steps before it stay done). World keeps that
redraw short: a screen's render waits for OnTrack and Money first and reads its draft after the
last wait, a field typed in a dialog redraws only that dialog's screen, and the labels Replaces
and Part of offer are read once a page.

**One change for one thing said.** Add to role takes a role, who and the days together; Remind
me before sets a reminder as the term, arrangement or document is added (Reminders, above).
Replacing an arrangement is New arrangement with Replaces and the old one's Ends, two steps of one
batch.

**Vocabularies.** `involved` lists every thing by its label as flags, for an arrangement's roles,
and the person is Me; `shared-involved` the same for a role that shares, each with its share;
`involve-tag` and `about-tag` list things, arrangements and (for About) the newest events by
label, a key per type. An agent's value for a tags field replaces the list, so the descriptions
say to name what stays too. A declared tags field's keys must be its whole vocabulary, which is
why things are entries here though the map prints only the first 30: an agent names any other by
the person's words, and ToolBelt resolves it. `kinds` and `arrangement-kinds` list the kinds by id
(for filters and moves), `kind-names` and `arrangement-kind-names` by name for the Kind
comboboxes (each kind of arrangement with its roles as its values, by place: what a role field of
a dialog about an arrangement of that kind offers), `kind-flags` the kinds a role takes, `term-types` the types of term with what each is
for, `quantities` the readings World has, and `icon-tag` the icons by label. Replaces, Part of and
Add to role's Who take a row of a table (`options: { rows }`), named by the person's words and
never listed.

**Lists.** A thing's documents and measurements are lists (`agent.lists`): agents run an item's
action with row and item. An arrangement's `terms` are a list too: Add term opens `term-new`, and
an agent picks the type first (the `term-types` vocabulary says what each is for), then the fields
the type shows: its roles by what they do (`pays` and `receives`, `grantedBy`, or the label the
dialog shows: Pays, Granted by), as role names or positions, `"0"` or "Either party" in `noticeBy`;
amounts as text in the currency's way, "2,000.50" in USD or "2.000,50" in EUR, or plain digits;
choices by value; Repeats as a `Recurrence`; Repays as `repaysOne` or a position in `repaysN`.
Edit, Change from a date and Delete are item actions. A number or ID reads as its mask to an agent
wherever it's hidden; an agent may set `idValue` (the person approves it), and its description
says to pass a number only when the person gave it in the conversation; leaving the mask there
keeps the number. Show, Hide and Copy are the person's only (`agent: false`). A role that shares
is set with `shareN`, each pill's value its share ("60%"). Reminders are lists (`reminders` on
Arrangements, `expiry-reminders` on People & things): Remind me… (`remind`, `view`) opens the
dialog and its Save (`save-reminder`) is the one change. Opening an occurrence in Money or Events
(`open-occurrence`) is the person's only.

## Tests

`test/store.test.ts`: revisions and both times, unchanged changes, records by type, deletion and
ids, stable JSON, the schema check. `test/model.test.ts`: Me, checks, labels, the default kinds and
kinds of arrangement, editing, reordering and deleting them, roles that every arrangement of a
kind shares and what they take, changing an arrangement's kind, keeping things' and roles' kinds in
step, a role's pills and their dates, Replaces and Part of, how
arrangements read (with plural verbs), ended, deleting a party; events' checks, order and
deleting a thing; events that involve arrangements, and deleting one. `test/terms.test.ts`:
shares (parsing, sums over overlapping periods, a share changed over time, the role flags), money
by the person's region (an agent's plain digits, a code naming the currency, a region's own
format, refusals that say how, words with a US and a Hungarian region), exact rates and whole numbers, moving dates, every type's checks, readings,
briefs and round trip through the form (the renewal's next date and last day to cancel, rolled on
and passed, and its years; the service interval's next due point by date and reading, due now, none without
a last time, counted from a day, found on the subject from World's events and readings; a
schedule's escrow, grace and loan; `loanPayment` against known payments, interest only, without
interest and a balloon; a rate on savings with its balances; a credit line; a number's mask; the
last day to give notice by purpose), timelines (adding,
changing from a date for any type, correcting, merging, the segment on a day), how terms read,
kind changes and role removals that terms refuse, and deletes.
`test/upgrade.test.ts` upgrades the 0.1.0 fixture (kinds, roles, every revision, a failure that
leaves it as it was), the 0.4.0 fixture (the role flags, Ownership's new revision, a renamed
kind left alone, its happening an event, a failure), the schema 3 fixture (events with their ids,
states and both times of every revision, a failure), the schema 4 fixture (records unchanged, a
reminder added after, a failure that leaves it at 4) and the two 0.6.0 fixtures (Loan's roles as
one revision, the two kinds added, every other record and revision as it was, kept terms reading
with their new fields empty, the person's own "bank account" kind and "servicer" role left alone,
a renamed Loan or Lender left alone, a failure that leaves it at 5) and the two 0.7.0 fixtures (the
two family kinds added and nothing else changed, the person's own "partnership" left without a twin,
a renamed Person kind, a failure that leaves it at 6). `test/map.test.ts`: every description fits
what ToolBelt's map prints, every vocabulary entry's too, and each kind of arrangement names its
roles in order. `test/coordination.test.ts`: facets of each
type within the SDK's limits (archived things and document dates, arrangement phases and dates with
the last day to cancel, events), occurrence ids and Money's keys, `list`'s window and `get` of old,
unknown and deleted ids, statuses from a fake `obligations` (settled, partly paid with progress,
expected, voided, unknown), Money absent, not allowed and failing, a rent turning succeeded on
Money's signal with the occurrence's id signaled, a service interval done by an event recorded
about it and reopened when it's deleted, the drawer's occurrences (status pills, the Payments header, In words) opening Money's
obligation and the event, past payments Not confirmed without Money; Remind me for each kind of deadline with its policy and date id, one task per deadline
across reruns and restarts, a paid occurrence skipped, turning off, a pending task found in
OnTrack rather than made again, OnTrack refusing and not answering, and an OnTrack before 1.3; a
deposit's payment and return (in `list` and `get`, in Payments, reminded about by who Me is in
each, gone without an end), a payment within its days of grace (pill, header, summary, late the
day after), an automatic payment's task and the last day to give notice (facet, reminder, none
without an end). `test/services.test.ts` calls `subjects` as other plugins do and fakes OnTrack's `tasks`: lists,
refusals, callers written before 1.6 (`happening` in `types`, `recordHappening` leaving events out), Make a task and Make a renewal task, a failed and a slow provider, not allowed, absent,
and an older host; change signals: the ids a thing's, an arrangement's and an event's change
sends (with those it reaches), none for a measurement or an unchanged edit, no ids for a kind,
`yours` for an event recorded answering a call, nothing without the capability; OnTrack's
signals asking again and drawing only when the tasks differ, asking once more after an answer on
its way, and the timer off with signals and on without them or from an older provider;
`arrangements` (roles, shares, terms with resolved roles, every type's fields with a role of none as null, 1.8's fields, a hidden number absent from every answer, a deposit's flows, the loan a schedule repays, filters, refusals) and the signals terms
and shares send; Money's `attributions` (the Money card for a thing as subject, an arrangement and
an event as context, this year's params, lines opening in Money, asking again only for the ids
Money says changed, lines without links, not allowed, unavailable, a failure and absent) and
Money's `accounts` (the Balance card first in the drawer of an arrangement with a linked account,
none for the others, one and several accounts, opening one in Money, asking again only for the
arrangement Money says changed, not allowed in the Money card, a failure and absent). `test/plugin.test.ts` runs the plugin on the SDK's
fake host: every render is checked against the declaration (`host.rejected`) and every message
against the host's validators (`host.invalid`); it covers the four screens (Settings with its two tables and their dialogs), their drawers, New
dialogs and refusals, kind changes and role removals that ask first, Log an event from a thing, an agent's dialog apart from the person's, drawer edits as revisions,
Archive and its revert, deletes, links between screens, search and filters (Missing among them), Add to role, the Terms card and its dialogs (Add term, Edit by
Period on, Change from a date, Delete), share pills and Edit dates' Share, the settings' share and
owns switches, Add term for every type (fields a choice or a switch shows, either party, a reading's unit, money and number fields), an interest rate following Interest on (reset in Add term, only shown and hidden in Edit), a schedule repaying a loan (the switch, the choice among several, the payment worked out and filled, paid to the servicer, escrow, the loan deleted), a balloon loan, a credit line, a number or ID (its names, the mask, Show, Hide and Copy as the person's, sensitive records, an agent's Edit keeping the number), the smaller fields (a deposit's return, how notice is given and by when, a renewal in years, a yearly rate, a service counted from a day), a new type's Edit and Change from a date in euros (an agent's text, a currency picked in the field), a new term's currency by the newest term and the preferred one with each region's placeholder, the sandbox sample terms (a lease, a mortgage with its servicer, a car's services, a checking account and a credit card) and shares, the sample in miles and dollars or kilometres and euros and a live region change,
measurements and documents (opening through an injected opener, the sandbox's refusal to open, the
sample's relative paths), and hosts without `ui.history` or `ui.list-open`. `scripts/verify-package.ts` runs the built
archive as ToolBelt does, adds a thing through events and checks `world.sqlite` keeps it, then runs
`migrate.js` on copies of the 0.1.0, 0.4.0, schema 3, schema 4, both 0.6.0 and both 0.7.0 fixtures as ToolBelt's
migration request does, checking that no happening is left, that Loan has its Servicer and
Secured by and that Bank account, Credit card, Partnership and Parenthood are there
once each, the person's own left as they made them.

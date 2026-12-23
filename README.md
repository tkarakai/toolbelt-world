# Toolbelt World

The people, things and places in your life, and what happened to them, as a
[Toolbelt](https://github.com/tkarakai/toolbelt) plugin: your car, your home, your doctor, your
insurer. It sits beside [OnTrack](https://github.com/tkarakai/toolbelt-ontrack): World keeps what
is and what happened, OnTrack keeps what you're doing about it.

## Using it

**People & things** lists everyone and everything you've added, grouped by kind: people,
organizations, homes, vehicles, pets, devices and places to start with. Press **N** for a new one,
give it a name and a kind (type a new name for a new kind), and write what to remember about it in
its notes. Select one to change its name,
kind or notes in the details drawer; each change saves as you make it.

- **Search** finds words in names, kinds and notes. **Kind** narrows the list to some kinds.
  **Missing** shows what's in no arrangement yet.
- **Archive** (A) keeps something you no longer need out of the way; the **Archive** filter shows
  what you archived. **Delete** removes it for good.
- **Nothing is overwritten.** World keeps every version of everything you change, with when it
  changed. The drawer's **History** shows recent changes and can revert them.
- **Me** is you: World keeps it from the start. Give it your name if you like; search still finds
  it by "me". It can't be archived or deleted.
- **Kinds** are yours: in World's settings (ToolBelt's Settings → Plugin settings → World, or the
  cog in World's header), add, rename, reorder and delete them, and give each a
  color and an icon. Deleting a kind that's in use asks where its things go. A thing always has a
  kind: its Kind field is one choice, never empty.

**Arrangements** are the continuing relationships between them: who owns, insures, services,
employs or cares for what, a lease, a membership, a subscription, a warranty, a loan (with its
servicer and what secures it), a bank account, a credit card, and who people are to each other:
a partnership and parenthood ("Sam and I are partners", "Sam and I are parents of Robin"). Each has its
roles (Insurer, Insured, Policyholder), with any number of your people and things in each, added
and removed like tags; each keeps when it was in the arrangement, so "Sam joined the lease in
March" stays true. It has when it starts, renews and ends, what it replaced (last year's policy)
and what it's part of. It reads as "Harbor Mutual insures Blue hatchback" until you give it a name
of its own. Ended ones move to the bottom. A thing's drawer lists its arrangements; click one to go
there, and an arrangement's people and things take you back.

- **Add to role…**, in an arrangement's Dates & history, puts someone in a role with the days it
  holds in one step: someone who joined on a known day, or who was in it before.
- **Missing** shows the arrangements that don't say something yet: no terms, a term such an
  arrangement usually has (a lease's deposit, a policy's coverage), no dates, or a role nobody
  is in.
- **A kind that says what it is helps you fill it in.** Add term opens on the first term such an
  arrangement usually has and yours lacks, with the right roles already chosen (the policyholder
  pays the insurer, whatever you named them). With Money running, the drawer also has **What
  this loan tells Money**: who plays each part, and which usual terms are in or missing.

- **Arrangement kinds** are yours too, on the same settings page: how each reads ("insures"), its
  roles and what kinds each role takes, edited in one dialog (Edit, or E on a row). Roles belong to the kind: every arrangement of it has them,
  and renaming, adding, reordering or removing one changes them all (removing one that has people in
  it asks first, naming them). Changing an arrangement's kind moves each person or thing to the
  role of the same name; anyone the new kind has no place for is named first, and you choose.
- **Understood as.** A kind can say what it is, from a fixed list: ownership, a loan, an account,
  a credit card or line, a partnership, parenthood, insurance, a lease or employment. Each role
  then says which part it plays (the lender, the borrower, what secures it), and other plugins can
  rely on that whatever you named the kind and its roles: your "Mortgage" and "Student loan" are
  both loans. A new World's own kinds say it already; on a World from before this, and on kinds
  you make, you choose it in the kind's dialog, which offers each role its part by its name for
  you to check. A role that plays a part is a party or the subject as the part is, and a part the
  meaning needs can't be removed. Changing or clearing it on a kind you have asks since when: it
  always was, or from a date. "Only in World" keeps a kind entirely yours.
- **Shares.** A role can hold shares ("Me 60%, Sam 40%"), and can mean owning what the arrangement
  is about: both are switches on the role in the kind's dialog, on for Ownership's Owner. The
  drawer's pills show each share; click one's value to change it. A change keeps the old share in
  Dates & history (Me 100% until 2022, then 50%). Shares in a role add up to at most 100% at any
  time; the rest can stay unsaid.
- **Terms** are what an arrangement says in numbers and dates, each read in words. An arrangement
  can have any number, of any type:
  - a **commitment schedule**: who pays whom, how much and how often ("Rent: Tenants pay Landlord
    2.000 € monthly from Jan 1; 2.100 € from Mar 1, 2027"), whether it's paid automatically, after
    how many days it's late and the late fee. One that repays a loan says so, with the part that
    goes to escrow, and Add term works out what principal and interest come to each month from
    the loan and its rate;
  - an **interest rate**, on savings ("Bank pays Account holder 4% variable APY on balances from
    $10,000.00, compounded daily") or on borrowing ("Borrowers pay Lender 6.25% fixed APR,
    compounded monthly");
  - a **loan**: its principal, when it was paid out, its term and how it's repaid, with a balloon
    amount when it ends in one;
  - a **credit line** for a card, a HELOC or an overdraft: its limit, its cash advance limit, the
    days its statement closes and its payment is due, and the minimum payment;
  - a **deposit** ("Landlord holds a refundable $4,000 deposit from Tenants, returned within 30
    days of its end"), whose payment and return show among the payments;
  - a **billing rate** for a service agreement ("$120 an hour, invoiced monthly, net 30", or by the
    day, week, month or year);
  - **pay** for a job, as its contract states it ("Employer pays Employee $96,000.00 a year gross,
    paid monthly, for 40 hours a week"); each paycheck that arrives stays a commitment schedule;
  - a **coverage** for each thing a policy covers, named by it ("Collision: covers up to
    $50,000.00 per claim, $500.00 deductible"), with or without a limit and a deductible;
  - a **notice period** ("Notice: 60 days, by either party, to end it (in writing)"), with the last
    day to give notice worked out from the arrangement's end or its next renewal;
  - a **renewal**, for months or years, with the next renewal and the last day to cancel worked
    out from the arrangement's Renews date;
  - a **service interval** that isn't money ("Car service every 12 months or 10,000 mi"), with when
    it's next due from the last time you logged it and the odometer then, or, until you've logged
    one, from a day you give (the day you bought the car);
  - a **number or ID**: an account, routing, policy, loan or member number. One you hide reads as
    its last four characters ("··6031") everywhere, to agents and other plugins too; **Show**,
    **Hide** and **Copy** on its line are yours alone.

  Add term in the drawer's Terms card; **Change from a date** records a change in the world (the
  rent goes up), keeping what held before, and **Edit** corrects a mistake. Amounts, dates and
  readings follow ToolBelt's Settings → Language & Region: your region decides how numbers and
  dates are written ($2,000.50 in the US, 2.000,50 € in Germany), and the currency only gives its
  symbol and decimals. Amount and number fields read what you type the same way. A new term
  starts in the currency of your last one, else your default currency.

**Events** are what happened and when: an oil change, a vaccination, a purchase, a claim, with
the people, things and arrangements it involved (pick the kind first, then which ones) and notes
(mileage, cost, who did it). Only the past: something to do later is a task in OnTrack. A thing's
and an arrangement's drawers show what happened to them, newest first, with Log an event.

**Measurements and documents** live in a thing's drawer. A measurement is a reading on a day (the
car's odometer, the cat's weight): the drawer shows the latest of each and every reading. A
document is a link to one of your files where it is (a policy, a manual, a receipt), with when it
expires: World opens it or shows it in Finder, says when it's missing, and never copies, moves or
changes it.

- **OnTrack's tasks**: with OnTrack installed and World allowed to use its tasks (Settings →
  Plugins → Services), the drawers of things, arrangements and events list the open tasks
  about them and offer Make a task, and an arrangement with a renewal or end date offers Make a
  renewal task, due then. With ToolBelt 0.47 and an OnTrack that says when its tasks change, a
  change in OnTrack shows in World at once, and a change in World shows in OnTrack at once;
  otherwise a change in OnTrack shows when you open World, and within 30 seconds while it's open. World keeps no
  tasks itself: OnTrack does. OnTrack, allowed to use World's people and
  things, can say what a task is about and record what happened.
- **Remind me**: switch a reminder on once for a commitment schedule (a few days before each
  payment; "Check Rent was paid" for one paid automatically), a deposit, a service interval (when
  it's due), an arrangement's last day to cancel, its last day to give notice or its end, or a
  document's expiry, and World makes one task in OnTrack for each, shortly before it's needed,
  never twice. The drawer shows it ("5 days before each due date · next: Rent, Feb 2027 →
  OnTrack #142") and turns it off; tasks already made stay. **Remind me before** sets one as you
  add a term, an arrangement that ends or a document that expires: type how many days before. With OnTrack's tasks 1.3, each task is
  linked to what it's about, so OnTrack settles it when the rent is paid or the service logged.
- **Is it paid?**: an arrangement's Payments card shows each payment's and service's state as a
  pill (Settled, Overdue, Due in 5 days), from Money for payments and from your events for
  services, with how many are overdue and the next date in its header; a payment opens in Money.
  A payment past its due date but within its days of grace is "Due, late after Dec 16", not
  overdue. Without Money, a past payment is Not confirmed rather than overdue; one Money's books
  don't have (it was due before they start) is Not in Money.
- **Money's totals**: with Money installed and World allowed to use its attributions (Settings →
  Plugins → Services), the drawers of things, arrangements and events show what Money's books
  say was spent on and earned from them this year (Spent this year, Earned this year) and the
  latest transactions, each opening in Money. A change in Money shows within a moment.
- **Balances**: link a financial account to an arrangement in Money (its Arrangement in World:
  your checking account to the Bank account arrangement, a card to the Credit card one) and,
  once World is allowed to use Money's accounts (Settings → Plugins → Services), the
  arrangement's drawer starts with its **Balance**: the account's balance as a large figure,
  with what's cleared under it, and a button to open it in Money. Several
  linked accounts are listed each with its balance, never added up. A change in Money shows within a moment.
- **Agents** you allow in Settings → Agent Access can read World and add or change things; each
  change asks you first. An assistant can set your World up from what you tell it ("I rent my flat
  from Jordan, $2,000 on the 1st; Sam and I own the car"): what it reads about World says where
  each thing goes and each kind of arrangement's roles, and the Missing filters show what you
  haven't covered yet.

Your data stays on your Mac, in World's data folder. World never touches your files.

## For plugin authors

World provides `subjects`, the person's people, things and places (and, since API 1.1, their
arrangements and events), so a plugin can say what something is about and record what
happened. Declare it in `toolbelt.json` and call it through
ToolBelt:

```json
"services": { "uses": [{ "id": "subjects", "api": "1.10", "purpose": "Say which of your people, things and arrangements a task is about." }] }
```

```ts
const { subjects } = await ctx.services.call("subjects", "list", { query: "car", types: ["thing", "arrangement"] });
await ctx.services.call("subjects", "recordEvent", { title: "Oil change", subjects: [subjects[0].id] });
```

API 1.6 names what happened an event: type `event` and `recordEvent`. Plugins written for earlier
APIs keep working: docs/architecture.md, "Callers written before 1.6", says how.

Since API 1.4, `arrangements` answers arrangements in detail: each role's people and things with
their dates and shares (basis points), whether a role holds shares or owns the subject, and each
term's timeline, its roles resolved to the things in them. API 1.5 adds the types of term beyond
the commitment schedule (interest rate, loan, deposit, billing rate, notice period, renewal,
service interval; their fields are in docs/architecture.md); read the types you know and ignore
the rest:

```ts
const { arrangements } = await ctx.services.call("subjects", "arrangements", { termTypes: ["commitment-schedule"] });
```

Each subject says which World screen shows it (`screen`, API 1.2): with `navigate.plugins`,
`ctx.navigate(subject.screen, { plugin: "world", select: subject.id })` opens it there.

Since API 1.3, World says when its subjects change (capability `services.changes`, ToolBelt 0.47):
declare `services.changes` and `onServiceChange("subjects", change, ctx)` hears the ids of the
things, arrangements and events whose answer changed (`change.ids`, the same ids `subjects`
answers with, including ones a change reached indirectly and ones deleted), or `change.all` after
a change to a kind or a kind of arrangement, or when more than 100 changed. Ask again with `get` or
`list`. An event you record with `recordEvent` comes back as `yours`.

Since API 1.7, every subject has record facets (`facets`: existence, phase, dates, status,
progress, summary; the SDK's `RecordFacets`), and `subjects` answers **occurrences**: each due
point of a commitment schedule or service interval (`o<termId>-<YYYYMMDD>`, which is Money's key
`world:<termId>:<YYYY-MM-DD>`), with its status from Money or World's events:

```ts
const { subjects } = await ctx.services.call("subjects", "list", { types: ["occurrence"] });
// [{ id: "o12-20270101", name: "Rent, Jan 2027", facets: { status: { state: "open" }, dates: [{ id: "due", … }], … } }, …]
```

API 1.8 adds to `arrangements`, changing nothing a 1.4–1.7 consumer reads: two types of term
(`credit-line` and `identifier`, which answers `{ masked, hidden, value }` with `value` null while
the person hides it: a hidden number never leaves World in full); on a commitment schedule
`autopay`, `graceDays`, `lateFee`, `escrow` and `repays` (the loan term it repays, `{ term, name }`);
on an interest rate `on` (`savings` or `borrowing`), `balanceFrom`, `balanceTo` and `currency`, with
`apy` among `quoted` and `quarterly` and `none` among `compounding`; a loan's `balloon`; a notice
period's `how`; a service interval's `from`; `year` among a billing rate's `per`; and a deposit's
`returnDays` with its `flows`, the payment and the return as dated amounts between roles. A
deposit's two are occurrences too, and an arrangement's dates include `notice-by`, the last day to
give notice.

API 1.9 says what an arrangement is, whatever the person named its kind and roles: `means`, one
of a fixed list (`ownership`, `loan`, `account`, `credit-line`, `partnership`, `parenthood`,
`insurance`, `lease`, `employment`) or null, `meansFrom`, the day that holds from ("" when it
always did), and each role's `part` in it (a loan's `lender`, `borrower`, `servicer` and
`security`), or null. docs/architecture.md, "What a kind is understood as", lists every part and
the rules. Read the meanings and parts you know and ignore the rest.

API 1.10 adds two types of term: `pay` (what a job pays as its contract states it: `payer`,
`payee`, `amount`, `per`, `quoted` gross or net, `hours` a week, how often it's `paid`) and
`coverage` (one thing a policy covers, named by the term: `limit` and `limitPer`, `deductible` and
`deductiblePer`, `conditions`). Neither has occurrences: a paycheck and a premium are commitment
schedules.

World uses `tasks` (API 1.0), which OnTrack provides; when a task says the screen that shows it
(`screen`, `tasks` 1.1), World's drawers open it there, and from `tasks` 1.2, which says when its
tasks change, World stops asking on a timer. From `tasks` 1.3 it gives each reminder task a link
policy. It also uses Money's `attributions` (API 1.0) for
the Money card, Money's `obligations` (API 1.0) for whether each payment is made and Money's
`accounts` (API 1.0) for the balances of the accounts linked to an arrangement. The methods,
their limits and answers of all five are in [docs/architecture.md](docs/architecture.md#services). Check `ctx.services.state` and
keep a fallback: the person decides whether a provider is there.

## Development

Use Bun 1.4.4:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run package && bun scripts/verify-package.ts
```

Try a build in ToolBelt's plugin development mode with a sandboxed profile
([docs](https://github.com/tkarakai/toolbelt/blob/main/docs/plugin-development.md)): a sandboxed
profile starts with fictional data, including sample documents in World's own data folder. How it works:
[docs/architecture.md](docs/architecture.md). Releases: [docs/releases.md](docs/releases.md).

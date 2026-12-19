# Toolbelt World

The people, things and places in your life, and what happened to them, as a
[Toolbelt](https://github.com/tkarakai/toolbelt) plugin: your car, your home, your doctor, your
insurer. It sits beside [OnTrack](https://github.com/tkarakai/toolbelt-ontrack): World keeps what
is and what happened, OnTrack keeps what you're doing about it.

## Using it

**People & things** lists everyone and everything you've added, grouped by kind: people,
organizations, homes, vehicles, pets, devices and places. Press **N** for a new one, give it a name
and a kind, and write what to remember about it in its notes. Select one to change its name,
kind or notes in the details drawer; each change saves as you make it.

- **Search** finds words in names, kinds and notes. **Kind** narrows the list to some kinds.
- **Archive** (A) keeps something you no longer need out of the way; the **Archive** filter shows
  what you archived. **Delete** removes it for good.
- **Nothing is overwritten.** World keeps every version of everything you change, with when it
  changed. The drawer's **History** shows recent changes and can revert them.
- **Me** is you: World keeps it from the start. Rename it if you like; it can't be archived or
  deleted.

**Arrangements** are the continuing relationships between them: who owns, insures, services,
employs or cares for what, a lease, a membership, a subscription, a warranty, a loan. Each is
between two of your people and things, each in a role (Insurer and Insured), with when it starts,
renews and ends; it reads as "Harbor Mutual insures Blue hatchback" until you give it a name of
its own. Ended ones move to the bottom. A thing's drawer lists its arrangements; click one to go
there, and an arrangement's parties take you back.

**Happenings** are what happened and when: an oil change, a vaccination, a purchase, with who and
what it involved and notes (mileage, cost, who did it). Only the past: something to do later is a
task in OnTrack. A thing's drawer shows what happened to it, newest first, with Log a happening.

**Measurements and documents** live in a thing's drawer. A measurement is a reading on a day (the
car's odometer, the cat's weight): the drawer shows the latest of each and every reading. A
document is a link to one of your files where it is (a policy, a manual, a receipt), with when it
expires: World opens it or shows it in Finder, says when it's missing, and never copies, moves or
changes it.

- **OnTrack's tasks**: with OnTrack installed and World allowed to use its tasks (Settings →
  Plugins → Services), a thing's drawer lists the open tasks about it and offers Make a task, and
  an arrangement with a renewal or end date offers Make a renewal task, due then. A change in
  OnTrack shows when you open World, and within 30 seconds while it's open. World keeps no
  tasks and reminds of nothing itself: OnTrack does. OnTrack, allowed to use World's people and
  things, can say what a task is about and record what happened.
- **Agents** you allow in Settings → Agent Access can read World and add or change things; each
  change asks you first.

Your data stays on your Mac, in World's data folder. World never touches your files.

## For plugin authors

World provides `subjects`, the person's people, things and places, so a plugin can say what
something is about and record what happened. Declare it in `toolbelt.json` and call it through
ToolBelt:

```json
"services": { "uses": [{ "id": "subjects", "api": "1.0", "purpose": "Say which of your people and things a task is about." }] }
```

```ts
const { subjects } = await ctx.services.call("subjects", "list", { query: "car" });
await ctx.services.call("subjects", "recordHappening", { title: "Oil change", subjects: [subjects[0].id] });
```

World uses `tasks` (API 1.0), which OnTrack provides. The methods, their limits and answers of
both are in [docs/architecture.md](docs/architecture.md#services). Check `ctx.services.state` and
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

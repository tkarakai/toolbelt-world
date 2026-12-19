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
- **Agents** you allow in Settings → Agent Access can read World and add or change things; each
  change asks you first.

Your data stays on your Mac, in World's data folder. World never touches your files.

Work in progress: arrangements (who insures, owns or employs what), happenings (what happened:
an oil change, a vaccination, a purchase), measurements and documents come next, then links to
OnTrack's tasks.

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
profile starts with fictional people and things. How it works:
[docs/architecture.md](docs/architecture.md). Releases: [docs/releases.md](docs/releases.md).

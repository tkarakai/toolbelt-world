// ToolBelt's migration entry (manifest `migration`): upgrades World's data in the staged folder
// before the new version starts (upgrade.ts). A fresh install has no data yet: World makes it.
import { defineMigration } from "@toolbelt/sdk";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SCHEMA } from "./store";
import { upgrade } from "./upgrade";

defineMigration(({ toSchema, targetDir, progress }) => {
	if (toSchema !== SCHEMA) throw new Error(`This version of World writes data schema ${SCHEMA}, not ${toSchema}`);
	const file = join(targetDir, "world.sqlite");
	if (!existsSync(file)) return;
	const from = upgrade(file);
	if (from !== SCHEMA) progress(from < 4 ? "Kinds and kinds of arrangement are yours to edit; arrangements have roles of their own" : from < 5 ? "World keeps reminders now" : "Loans have a servicer and what secures them; bank accounts and credit cards are kinds of arrangement");
});

// Runs the built archive the way Toolbelt does: extracted into a temporary folder with no source
// checkout or node_modules and a fresh data directory. Its screen renders with Me only; New and
// Save add a thing of a kind, which the next render shows and world.sqlite keeps; then a clean
// prepare and shutdown. Its migration then upgrades a World 0.1.0, a World 0.4.0, a World 0.6.0 and a World 0.7.0
// database, as ToolBelt runs it.
import { $ } from "bun";
import { Database } from "bun:sqlite";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOST_VERSION } from "@toolbelt/sdk";
import { parsePackageManifest } from "@toolbelt/sdk/package";

const version = JSON.parse(await Bun.file("toolbelt.json").text()).version;
const archive = `artifacts/toolbelt-world-${version}-portable.tar.gz`;
const root = mkdtempSync(join(tmpdir(), "world-package-"));
try {
	const pkg = join(root, "package");
	const data = join(root, "data");
	mkdirSync(pkg);
	mkdirSync(data);
	await $`tar -xzf ${archive} -C ${pkg}`;
	const m = parsePackageManifest(await Bun.file(join(pkg, "toolbelt.json")).json());
	const env = { PATH: "/usr/bin:/bin", HOME: root, TOOLBELT_PLUGIN: m.id, TOOLBELT_PLUGIN_VERSION: m.version, TOOLBELT_DATA_DIR: data, TOOLBELT_PACKAGE_ROOT: pkg };
	const proc = Bun.spawn([process.execPath, join(pkg, "index.js")], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "inherit", timeout: 15000 });
	const send = (msg: unknown) => proc.stdin.write(JSON.stringify(msg) + "\n");
	const event = (id: string, name: string, payload: unknown) => send({ type: "event", id, surface: "screen:things", instance: "person", name, payload, origin: "person" });
	send({ type: "hello", protocol: m.protocol, capabilities: [...m.capabilities.required, ...m.capabilities.optional], plugin: { id: m.id }, host: { name: "verify", version: HOST_VERSION } });

	let buffer = "";
	let step = "ready";
	for await (const bytes of proc.stdout) {
		buffer += new TextDecoder().decode(bytes);
		for (let at; (at = buffer.indexOf("\n")) >= 0; ) {
			const line = buffer.slice(0, at);
			buffer = buffer.slice(at + 1);
			if (!line) continue;
			const msg = JSON.parse(line);
			if (msg.type === "result" && msg.error) throw Error(`Event ${msg.id} failed: ${msg.error}`);
			if (msg.type === "ready" && step === "ready") {
				step = "render";
				send({ type: "open", surface: "screen:things", instance: "person" });
			}
			if (msg.type === "render" && step === "render") {
				if (msg.tree.children[0].rows?.map((r: any) => r.cells.name.text).join() !== "Me") throw Error("Expected People & things to hold Me only");
				step = "new";
				event("new", "new-thing", {});
			}
			if (msg.type === "result" && msg.id === "new") {
				step = "name";
				event("name", "field", { form: "thing-draft", field: "name", value: "Blue hatchback" });
			}
			if (msg.type === "result" && msg.id === "name") {
				step = "kind";
				event("kind", "field", { form: "thing-draft", field: "kind", value: [{ key: "kind", value: "Vehicle" }] });
			}
			if (msg.type === "result" && msg.id === "kind") {
				step = "save";
				event("save", "save", { dialog: "thing-new" });
			}
			if (msg.type === "render" && msg.surface === "screen:things" && step === "save" && msg.tree.children[0].rows?.length === 2) {
				if (!msg.tree.children[0].rows.some((r: any) => r.cells.name.text === "Blue hatchback")) throw Error("Expected the new thing on the screen");
				step = "prepare";
				send({ type: "prepare", requestId: "verify", reason: "upgrade" });
			}
			if (msg.type === "prepared") {
				if (!msg.ready) throw Error("Expected readiness");
				step = "done";
				send({ type: "shutdown" });
				proc.stdin.end();
			}
		}
	}
	if ((await proc.exited) !== 0 || step !== "done") throw Error(`Package contract failed at ${step}`);
	const db = new Database(join(data, "world.sqlite"), { readonly: true });
	const states = (type: string) => db.query<{ id: number; state: string }, [string]>("select r.id, v.state from record r join revision v on v.record = r.id where r.type = ?").all(type);
	const vehicle = states("kind").find((k) => JSON.parse(k.state).name === "Vehicle")?.id;
	const kept = states("thing").map((r) => JSON.parse(r.state));
	db.close();
	if (!vehicle || !kept.some((t) => t.name === "Blue hatchback" && t.kind === vehicle)) throw Error(`Expected world.sqlite to keep the new vehicle, got ${JSON.stringify(kept)}`);

	// The migration, on copies of a World 0.1.0, a World 0.4.0, a schema 3 and 4 (unreleased), two World 0.6.0 and
	// two World 0.7.0 databases in staged folders: the second 0.6.0 one has the person's own kind named "bank
	// account" and their own "servicer" role on Loan, the second 0.7.0 one their own kind named "family".
	if (!m.migration) throw Error("Expected the manifest to declare a migration");
	for (const [fromVersion, fromSchema, fixture] of [["0.1.0", 1, "world-0.1.0"], ["0.4.0", 2, "world-0.4.0"], ["0.4.0", 3, "world-schema-3"], ["0.4.0", 4, "world-schema-4"], ["0.6.0", 5, "world-0.6.0"], ["0.6.0", 5, "world-0.6.0-own-kinds"], ["0.7.0", 6, "world-0.7.0"], ["0.7.0", 6, "world-0.7.0-own-kinds"]] as const) {
		const staged = join(root, `staged-${fixture}`);
		mkdirSync(staged);
		copyFileSync(`test/fixtures/${fixture}.sqlite`, join(staged, "world.sqlite"));
		const request = { type: "migrate", transactionId: "verify", fromVersion, toVersion: m.version, fromSchema, toSchema: m.data!.schema, sourceDir: data, targetDir: staged };
		const migrate = Bun.spawn([process.execPath, join(pkg, m.migration.entry)], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "inherit", timeout: 15000 });
		migrate.stdin.write(`${JSON.stringify(request)}\n`);
		migrate.stdin.end();
		const said = (await new Response(migrate.stdout).text()).trim().split("\n").map((l) => JSON.parse(l));
		if ((await migrate.exited) !== 0 || said.at(-1)?.type !== "migration-complete") throw Error(`Migration from ${fixture} failed: ${JSON.stringify(said)}`);
		const upgraded = new Database(join(staged, "world.sqlite"), { readonly: true });
		const schema = upgraded.query<{ value: string }, []>("select value from meta where key = 'schema'").get()?.value;
		const arrangement = upgraded.query<{ state: string }, []>("select v.state from record r join revision v on v.record = r.id where r.type = 'arrangement' order by r.id, v.rev limit 1").get();
		// Every arrangement kind's latest revision says whether each role holds shares and owns.
		const kinds = upgraded.query<{ state: string }, []>("select v.state from record r join revision v on v.record = r.id where r.type = 'arrangement-kind' and v.rev = (select max(rev) from revision where record = r.id)").all().map((k) => JSON.parse(k.state));
		// Happenings are events.
		const types = upgraded.query<{ type: string; n: number }, []>("select type, count(*) as n from record group by type").all();
		upgraded.close();
		if (types.some((t) => t.type === "happening") || !types.some((t) => t.type === "event" && t.n > 0)) throw Error(`Expected the migration from schema ${fromSchema} to make happenings events, got ${JSON.stringify(types)}`);
		if (schema !== String(m.data!.schema) || !JSON.parse(arrangement!.state).assignments) throw Error(`Expected the migration from schema ${fromSchema} to upgrade to schema ${m.data!.schema}, got ${schema}`);
		if (!kinds.length || !kinds.every((k) => k.roles.every((r: any) => typeof r.shares === "boolean" && typeof r.owns === "boolean"))) throw Error(`Expected the migration from ${fixture} to give every role its shares and owns flags`);
		const owner = kinds.find((k) => k.name === "Ownership")?.roles.find((r: any) => r.name === "Owner");
		if (!owner?.shares || !owner.owns) throw Error(`Expected Ownership's Owner to hold shares and own the subject after the migration from ${fixture}`);
		// Loan as World seeded it has its Servicer and Secured by; Bank account and Credit card are there once each,
		// and what the person made themselves is as they made it.
		const own = fixture === "world-0.6.0-own-kinds";
		const roles = (name: string) => kinds.filter((k) => k.name.toLowerCase() === name.toLowerCase()).map((k) => [k.name, ...k.roles.map((r: any) => r.name)].join(", "));
		// The family kinds are there once each too: the person's own "family" stays theirs.
		const expected = {
			Loan: own ? "Loan, Lender, Borrower, servicer" : "Loan, Lender, Borrower, Servicer, Secured by",
			"Bank account": own ? "bank account, Customer, Institution" : "Bank account, Bank, Account holder",
			"Credit card": "Credit card, Issuer, Cardholder",
			Partnership: "Partnership, Partner",
			"Parent and child": "Parent and child, Parent, Child",
			Family: fixture === "world-0.7.0-own-kinds" ? "family, Head, Member" : "Family, Relative",
		};
		for (const [name, want] of Object.entries(expected)) {
			if (roles(name).length !== 1 || roles(name)[0] !== want) throw Error(`Expected the migration from ${fixture} to leave one ${name} kind (${want}), got ${JSON.stringify(roles(name))}`);
		}
	}
	console.log("Clean package: screen, adding a thing, its revision in world.sqlite, prepare, shutdown and the migrations from World 0.1.0, 0.4.0, schemas 3 and 4 and World 0.6.0 and 0.7.0 pass.");
} finally {
	rmSync(root, { recursive: true, force: true });
}

// What agents read of World's declaration: ToolBelt's map keeps only so much of each description
// (docs/agent-interface.md in the ToolBelt repo, `declaredMap`), and cuts the rest without saying
// so in the declaration. These tests keep every description within what the map prints, so the
// words written for agents are the words they get.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DECLARED_LIMITS } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { ui } from "../src/declared";
import { DEFAULT_ARRANGEMENT_KINDS, World } from "../src/model";
import { world } from "../src/plugin";
import { Store } from "../src/store";
import { TERM_TYPES } from "../src/terms";
import manifest from "../toolbelt.json";

/** What the map keeps of each description, in characters (ToolBelt's `map.ts`). */
const MAP = {
	/** A field's, and a list's. */
	field: 400,
	/** An action's: its first sentence only, and this much of it. */
	action: 110,
	/** A fact's, a vocabulary's and a vocabulary entry's. */
	words: 200,
	/** A field kept for the person. */
	personOnly: 160,
};
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** An action's first sentence, as the map takes it. */
const firstSentence = (s: string) => oneLine(s).split(/(?<=[.!?])\s/)[0].replace(/\.$/, "");

const d = ui.declarations;

let dir: string;
let host: ReturnType<typeof fakeHost> | undefined;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "world-map-"));
});
afterEach(() => {
	host?.close();
	host = undefined;
	rmSync(dir, { recursive: true, force: true });
});

test("every description fits what the map prints of it", () => {
	const long: string[] = [];
	const check = (what: string, text: string | undefined, most: number) => {
		if (text !== undefined && oneLine(text).replace(/\.$/, "").length > most) long.push(`${what}: ${oneLine(text).length} > ${most}`);
	};
	check("purpose", d.purpose, DECLARED_LIMITS.purpose);
	for (const [id, s] of Object.entries(d.surfaces!)) {
		check(`${id} purpose`, s.purpose, DECLARED_LIMITS.purpose);
		for (const [fact, f] of Object.entries(s.facts ?? {})) check(`${id} fact ${fact}`, f.describe, MAP.words);
		for (const [table, t] of Object.entries(s.tables ?? {})) {
			for (const [fact, f] of Object.entries(t.facts ?? {})) check(`table ${table} fact ${fact}`, f.describe, MAP.words);
			for (const [list, l] of Object.entries(t.lists ?? {})) check(`list ${list}`, l.describe, MAP.field);
		}
	}
	// An action the map lists: one agents may use that is somewhere on a screen (a dialog's Save is named by its dialog).
	for (const [id, a] of Object.entries(d.actions)) if (a.agent !== false && a.on?.length && a.describe !== undefined && firstSentence(a.describe).length > MAP.action) long.push(`action ${id}'s first sentence: ${firstSentence(a.describe).length} > ${MAP.action}`);
	for (const [id, dialog] of Object.entries(d.dialogs ?? {})) for (const [fact, f] of Object.entries(dialog.facts ?? {})) check(`dialog ${id} fact ${fact}`, f.describe, MAP.words);
	for (const [id, f] of Object.entries(d.forms)) for (const [field, spec] of Object.entries(f.fields ?? {})) check(`form ${id} field ${field}`, spec.describe, spec.agent === false ? MAP.personOnly : MAP.field);
	for (const [id, v] of Object.entries(d.vocabularies ?? {})) check(`vocabulary ${id}`, v.describe, MAP.words);
	expect(long).toEqual([]);
});

test("every vocabulary entry's description fits, with the sample and with every default kind", async () => {
	host = fakeHost(world({ file: join(dir, "world.sqlite") }), { sandbox: true });
	await host.hello([...manifest.capabilities.required, ...manifest.capabilities.optional]);
	await host.open("screen:things");
	const long = Object.entries(host.vocabularies).flatMap(([id, entries]) => entries.filter((e) => e.describe !== undefined && oneLine(e.describe).replace(/\.$/, "").length > MAP.words).map((e) => `${id} ${e.label}: ${oneLine(e.describe!).length}`));
	expect(long).toEqual([]);
	expect(host.rejected).toEqual([]);
	expect(host.invalid).toEqual([]);
	// The types of term say what each is for.
	expect(host.vocabularies["term-types"].map((e) => e.id)).toEqual(TERM_TYPES.map((t) => t.id));
	expect(host.vocabularies["term-types"].every((e) => e.describe)).toBe(true);
});

test("each kind of arrangement names its roles in order, with what they take: a new arrangement needs no read of Settings", async () => {
	const file = join(dir, "world.sqlite");
	host = fakeHost(world({ file }), { sandbox: false });
	await host.hello([...manifest.capabilities.required, ...manifest.capabilities.optional]);
	await host.open("screen:things");
	const roles = Object.fromEntries(host.vocabularies["arrangement-kind-names"].map((e) => [e.label, e.describe]));
	expect(Object.keys(roles)).toEqual(DEFAULT_ARRANGEMENT_KINDS.map((k) => k.name));
	expect(roles).toMatchObject({
		Ownership: "Roles: Owner (holds shares, owning the subject), Owned (what it's about)",
		Insurance: "Roles: Insurer (takes Organization), Insured (what it's about), Policyholder (takes Person or Organization)",
		Lease: "Roles: Landlord, Tenant, Leased (what it's about)",
		Loan: "Roles: Lender, Borrower, Servicer (takes Organization), Secured by (what it's about)",
		Partnership: "Roles: Partner (takes Person)",
		Parenthood: "Roles: Parent (takes Person), Child (takes Person)",
	});
	// The ids, for filters and moves, say it once less.
	expect(host.vocabularies["arrangement-kinds"].every((e) => e.describe === undefined)).toBe(true);
	// It follows the person's changes: a role renamed, and one with more kinds than fit.
	host.close();
	host = undefined;
	const w = new World(new Store(file), () => Date.now());
	const lease = w.arrangementKindNamed("Lease")!;
	w.changeTemplate(lease.id, lease.roles[1].id, { name: "Renter" });
	for (let i = 0; i < 12; i++) w.addKind({ name: `A rather long kind of thing ${i}` });
	w.changeTemplate(lease.id, lease.roles[2].id, { kinds: w.kinds().map((k) => k.id) });
	w.store.close();
	host = fakeHost(world({ file }), { sandbox: false });
	await host.hello([...manifest.capabilities.required, ...manifest.capabilities.optional]);
	await host.open("screen:things");
	expect(host.vocabularies["arrangement-kind-names"].find((e) => e.label === "Lease")!.describe).toBe("Roles: Landlord, Renter, Leased (what it's about)");
	expect(host.rejected).toEqual([]);
});

test("a role goes by its name: no default role is named as another field of an arrangement is, by id or label", () => {
	// An agent passes a field by its id or its label, and a role's field is labelled with the role's name:
	// a role named as another field's id (Parent, when Part of was `parent`) would set that field instead.
	const slot = /^(role|share)\d$/;
	for (const form of ["arrangement", "arrangement-draft"]) {
		const fields = Object.entries((d.forms as Record<string, { fields: Record<string, { label?: string }> }>)[form].fields).filter(([id]) => !slot.test(id));
		const taken = new Set(fields.flatMap(([id, f]) => [id, f.label ?? id]).map((s) => s.toLowerCase()));
		const clashes = DEFAULT_ARRANGEMENT_KINDS.flatMap((k) => k.roles.filter((r) => taken.has(r.name.toLowerCase())).map((r) => `${k.name}: ${r.name}`));
		expect([form, clashes]).toEqual([form, []]);
	}
});

test("a role field is declared once, its choices the roles of the arrangement's kind; two dialogs about different kinds show their own", async () => {
	const fields = (d.forms as Record<string, { fields: Record<string, { options?: unknown }> }>)["term-fields"].fields;
	const follows = { vocabulary: "arrangement-kind-names", entryFrom: "kind" };
	expect([fields.pays.options, fields.receives.options, fields.noticeBy.options]).toEqual([follows, follows, { ...follows, also: [{ value: "0", label: "Either party" }] }]);
	expect((d.forms as Record<string, { fields: Record<string, { options?: unknown }> }>)["assignment-new-draft"].fields.into.options).toEqual(follows);
	// None per number of roles, as a select with fixed options needed.
	expect(Object.keys(d.forms).flatMap((form) => Object.keys((d.forms as Record<string, { fields?: object }>)[form].fields ?? {})).filter((id) => /^(pays|receives|roleA|roleB|noticeBy|into)\d$/.test(id))).toEqual([]);
	expect(manifest.capabilities.required).toContain("agent.entry-options");
	host = fakeHost(world({ file: join(dir, "world.sqlite") }), { sandbox: true });
	await host.hello([...manifest.capabilities.required, ...manifest.capabilities.optional]);
	const A = "screen:arrangements";
	await host.open(A);
	// The vocabulary holds each kind's roles as its values, by place.
	expect(host.vocabularies["arrangement-kind-names"].find((e) => e.label === "Insurance")!.values).toEqual([{ value: "1", label: "Insurer" }, { value: "2", label: "Insured" }, { value: "3", label: "Policyholder" }]);
	// The person adds a term to a lease while an agent's copy adds one to an insurance: each dialog offers its kind's roles.
	const rows = (host.tree(A) as any).children.flatMap((n: any) => (n.type === "table" ? n.rows : [])).flatMap(function all(r: any): any[] { return [r, ...(r.children ?? []).flatMap(all)]; });
	const named = (title: string) => rows.find((r: any) => JSON.stringify(r.cells).includes(title)).id;
	const agent = { instance: "agent:test:arrangements", origin: "agent" as const, agent: "test" };
	await host.open(A, agent.instance);
	await host.event(A, "add-term", { rowId: named("Harbor View lease") });
	await host.event(A, "add-term", { rowId: named("Car insurance") }, agent);
	await host.idle();
	const pays = (instance?: string) => (host!.tree(A, instance) as any).dialog.children.flatMap((n: any) => (n.type === "form" ? n.fields : [])).find((f: any) => f.id === "pays");
	expect([(host.tree(A) as any).dialog.facts.kind, pays().options.map((o: any) => o.label)]).toEqual(["Lease", ["Landlord", "Tenant", "Leased"]]);
	expect([(host.tree(A, agent.instance) as any).dialog.facts.kind, pays(agent.instance).options.map((o: any) => o.label)]).toEqual(["Insurance", ["Insurer", "Insured", "Policyholder"]]);
	expect(host.rejected).toEqual([]);
});

// The guide is declared (`agent.guide`, ToolBelt 0.55.0) and printed in the map as it is: what is
// cut never reaches an agent.
test("the guide for assistants fits what ToolBelt takes, and names the fields as the dialogs do", async () => {
	const { GUIDE } = await import("../src/guide");
	expect(ui.declarations.guide).toBe(GUIDE);
	expect(GUIDE.length).toBeLessThanOrEqual(DECLARED_LIMITS.guide);
	expect(GUIDE).not.toContain("\n");
	// What it tells an assistant to pass is what the map offers.
	const d = ui.declarations;
	const labels = new Set(Object.values(d.forms).flatMap((f) => Object.values((f as { fields?: Record<string, { label?: string }> }).fields ?? {}).map((x) => x.label)));
	for (const label of ["Name", "Starts", "Renews", "Ends", "Replaces"]) {
		expect(GUIDE).toContain(label);
		expect(labels.has(label)).toBe(true);
	}
	for (const action of ["New", "New arrangement", "Add term", "Edit"]) expect(Object.values(d.actions).some((a) => (a as { label?: string }).label === action)).toBe(true);
});

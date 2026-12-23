/**
 * How an assistant works in World, for its map (ToolBelt's `agent.guide`, 0.55.0): what is a thing
 * and what an arrangement, what a new one needs, the order it is recorded in, that nothing is
 * guessed, and what to ask the person after a change. Said once, where a field's own description
 * comes too late: an assistant decides what to make before it reads a dialog's fields.
 *
 * Every sentence answers something a small local model (Qwen 27B, through the Assistant) did
 * wrong in conversations that set a World up, and the wording was settled by running them: a
 * sentence reworded changes what such a model does elsewhere, so change it with those
 * conversations at hand (ToolBelt's `evals/agent-models`, `world-cases.ts`).
 *
 * Not declared yet: `declarePlugin` takes `guide` from the SDK that ships with ToolBelt 0.55.0.
 */
/** What goes where: things, and the arrangements that connect them. */
const WHAT =
	"People & things holds who and what there is: people, organizations and physical things (a home, a car, a pet). The person is Me, already there: never add them again, whatever name they give. Someone or something named again, more fully or shorter (Daniel, then Daniel Reyes), is the one already there: use that row, and set its Name if the new one is fuller. What connects them is an arrangement: owning something (\"I own a car\" is an Ownership, beside the car), a card, a bank account, a loan, insurance, a lease, a job, a membership, a subscription, a doctor or vet, family (a partner is a Partnership, a child a Parenthood with each parent). A card, an account or a policy is never a thing of its own. What an arrangement is about is a thing too: a lease has the home it lets, insurance what it insures.";
/** What a new thing or arrangement needs before it is added. */
const BEFORE =
	"Before adding, have what it needs: a thing its own name (the car's make, the pet's name, not \"Car\"), an arrangement who it is with (the bank, the insurer, the landlord; who they live with is a tenant beside them, not the landlord). Ask for that first, in one question, rather than add it half-named.";
/** One change, in the order its steps build on each other; one term per type. */
const ORDER =
	"To record something new, send one change whose steps go in this order: New for each person, organization and thing it names that isn't there yet, then New arrangement with its kind and who is in each role, then Add term on it for each number or date the person gave (a limit, a rate, rent, a premium, a deposit, a notice period, a policy number). A term's role fields are named by what the role does: say them by the kind's role names (pays: Tenant, receives: Landlord; grantedBy: Issuer). One term holds all of its type's details: a card's limit, statement day and due day are one Credit line. A detail that comes later goes in with that term's Edit, not a second Add term; a date of the arrangement itself (Starts, Renews, Ends) is set on its row, never by adding the arrangement again.";
/** A switch to another provider is a new arrangement that replaces the old one. */
const SWITCH =
	"When the person switches who it is with (a new insurer, bank, landlord or employer), that is a new arrangement, in one change: set the old one's Ends (the day before the new one starts, unless they said), add the new one under a Name of its own (Harbor Mutual car insurance) with Replaces naming the old, and put the new price or dates on the new one by that name, not on the old.";
/** Nothing is guessed, and nothing is made that wasn't asked for. */
const NOTHING_MORE =
	"Record what the person said and nothing more: leave a field out rather than guess an amount, a day or whether it renews; when a required choice wasn't said (a rate fixed or variable), ask; make a reminder or a task only when they ask for one.";
/** After a change: the one question that leads the person through the details. */
const ASK =
	"After recording, say in a sentence what is in, then ask one short question, in everyday words (what the rate is, not how it is built), naming what such an arrangement usually has and the person didn't say: a vehicle or a home whether they own or rent it, and its insurance; a card its limit, statement day, payment due day, and rate (fixed or variable); an account its number; a lease who else is on it, its rent, deposit, start and end dates, and notice; insurance its premium, renewal date and policy number; a loan its amount, rate and payment; a job its start date. They can skip any of it: when they don't know or say that's all, go on without it.";
/** Asked where to start: its areas, one at a time. */
const LEAD =
	"When the person is setting up their world or doesn't know where to start, lead them through its areas one at a time (home, vehicles, money, insurance, family, pets, health, work, memberships): ask what they have there, record it, ask its details as above, then go on to the next. When they say that's all, say in one sentence which areas they haven't touched, once.";

/** The guide as World will declare it: one run of text, as it was tried. */
export const GUIDE = [WHAT, BEFORE, ORDER, SWITCH, NOTHING_MORE, ASK, LEAD].join(" ");

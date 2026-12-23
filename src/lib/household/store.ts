import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { currentUserId, mine } from "@/lib/auth/current-user";
import { adapterMode } from "@/lib/adapters/mode";
import { getDb, type Db } from "@/lib/db";
import { people, settings } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { addTerms, needsSuggestions, newRule, parseRuleInput, removeTerms, starterTerms, upgradeRule } from "./rules";
import {
  DEFAULT_EQUIPMENT,
  EMPTY_PREFERENCES,
  LIMITS,
  type HardRule,
  type Household,
  type MacroTargets,
  type Person,
  type Preferences,
  type RuleKind,
  type Settings,
} from "./types";

export class HouseholdError extends UserError {
  constructor(message: string, status: 400 | 404 = 400) {
    super(message, status);
    this.name = "HouseholdError";
  }
}

const toPerson = (row: typeof people.$inferSelect): Person => ({
  id: row.id,
  name: row.name,
  isPrimary: row.isPrimary,
  // Every reader of the household, the planner's safety check included, goes through here.
  hardRules: row.hardRules.map(upgradeRule),
  preferences: row.preferences,
  macroTargets: row.macroTargets,
});

export async function listPeople(db?: Db): Promise<Person[]> {
  const rows = await (db ?? (await getDb())).select().from(people).where(mine(people)).orderBy(asc(people.id));
  return rows.map(toPerson);
}

async function settingsRow() {
  const db = await getDb();
  const [row] = await db.select().from(settings).where(eq(settings.id, currentUserId()));
  if (row) return row;
  await db.insert(settings).values({ id: currentUserId(), equipment: DEFAULT_EQUIPMENT }).onConflictDoNothing();
  return (await db.select().from(settings).where(eq(settings.id, currentUserId())))[0];
}

export async function getHousehold(): Promise<Household> {
  // The save key has its own request, and is never sent with the rest of the settings.
  const { id: _id, onboardedAt, saveKey: _key, basicsAskedAt: _asked, ...current } = await settingsRow();
  void _id;
  void _key;
  void _asked;
  const members = await listPeople();
  const mode = adapterMode("ai");
  return {
    people: members,
    settings: current,
    onboarded: onboardedAt !== null,
    pendingSuggestions: members.flatMap((person) => person.hardRules).filter((rule) => needsSuggestions(rule, mode))
      .length,
  };
}

/** The first person added is the primary one. */
export async function addPerson(name: string): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const existing = await tx.select({ id: people.id }).from(people).where(mine(people));
    if (existing.length >= LIMITS.people) throw new HouseholdError(`A household can have up to ${LIMITS.people} people.`);
    await tx.insert(people).values({
      name,
      isPrimary: existing.length === 0,
      hardRules: [],
      preferences: EMPTY_PREFERENCES,
    });
  });
}

export interface PersonPatch {
  name?: string;
  /** Only `true`: to move the primary flag, give it to someone else. */
  isPrimary?: true;
  preferences?: Preferences;
  macroTargets?: MacroTargets | null;
}

const notFound = () => new HouseholdError("That person is no longer in the household.", 404);

export async function updatePerson(id: number, patch: PersonPatch): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ id: people.id }).from(people).where(mine(people, eq(people.id, id))).for("update");
    if (!row) throw notFound();
    if (patch.isPrimary) await tx.update(people).set({ isPrimary: false }).where(mine(people, ne(people.id, id)));
    if (Object.keys(patch).length) await tx.update(people).set(patch).where(mine(people, eq(people.id, id)));
  });
}

/** Removes the person and their hard rules. Another person becomes primary if needed. */
export async function removePerson(id: number): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(people).where(mine(people)).orderBy(asc(people.id)).for("update");
    const target = rows.find((row) => row.id === id);
    if (!target) throw notFound();
    if (rows.length === 1) throw new HouseholdError("Your household needs at least one person.");
    await tx.delete(people).where(mine(people, eq(people.id, id)));
    if (target.isPrimary) {
      const next = rows.find((row) => row.id !== id)!;
      await tx.update(people).set({ isPrimary: true }).where(mine(people, eq(people.id, next.id)));
    }
  });
}

/** Reads and rewrites one person's rules without losing a concurrent change. */
export async function changeRules(id: number, change: (rules: HardRule[]) => HardRule[]): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(people).where(mine(people, eq(people.id, id))).for("update");
    if (!row) throw notFound();
    await tx.update(people).set({ hardRules: change(row.hardRules.map(upgradeRule)) }).where(mine(people, eq(people.id, id)));
  });
}

/** Adds rules with their built-in terms. No AI call: see `expandPendingRules`. */
export async function addRules(id: number, text: string, kind: RuleKind): Promise<void> {
  const specs = parseRuleInput(text, kind);
  if (!specs.length) throw new HouseholdError("Type a food or diet, such as “sesame” or “vegetarian”.");
  await changeRules(id, (rules) => {
    const have = new Set(rules.map((rule) => rule.key));
    const next = [...rules, ...specs.filter((spec) => !have.has(spec.key)).map(newRule)];
    if (next.length > LIMITS.rulesPerPerson) {
      throw new HouseholdError(`Each person can have up to ${LIMITS.rulesPerPerson} rules.`);
    }
    return next;
  });
}

export async function removeRule(id: number, key: string): Promise<void> {
  await changeRules(id, (rules) => rules.filter((rule) => rule.key !== key));
}

export interface TermChange {
  add?: string[];
  remove?: string[];
  /** Puts back any built-in terms that were removed. */
  restore?: boolean;
}

export async function editRuleTerms(id: number, key: string, change: TermChange): Promise<void> {
  await changeRules(id, (rules) => {
    if (!rules.some((rule) => rule.key === key)) throw new HouseholdError("That rule no longer exists.", 404);
    return rules.map((rule) => {
      if (rule.key !== key) return rule;
      let next = removeTerms(rule, change.remove ?? []);
      next = addTerms(next, [...(change.add ?? []), ...(change.restore ? starterTerms(key) : [])]);
      if (rule.terms.length && !next.terms.length) {
        throw new HouseholdError("A rule needs at least one food. Remove the whole rule instead.");
      }
      return next;
    });
  });
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  await settingsRow();
  if (!Object.keys(patch).length) return;
  await (await getDb()).update(settings).set(patch).where(eq(settings.id, currentUserId()));
}

/** Whether the user has already been asked which kitchen basics they have, answered or skipped. */
export async function basicsAsked(): Promise<boolean> {
  return (await settingsRow()).basicsAskedAt !== null;
}

/**
 * Remembers the question was asked, so it isn't asked again. Asking twice changes nothing.
 * Inside a transaction (`within`) the settings row must already exist: reading it here would
 * wait on the transaction's own connection. `basicsAsked` makes sure of it.
 */
export async function markBasicsAsked(within?: Db): Promise<void> {
  if (!within) await settingsRow();
  await (within ?? (await getDb()))
    .update(settings)
    .set({ basicsAskedAt: new Date() })
    .where(and(eq(settings.id, currentUserId()), isNull(settings.basicsAskedAt)));
}

export async function completeOnboarding(): Promise<void> {
  await settingsRow();
  if (!(await listPeople()).length) throw new HouseholdError("Add at least one person first.");
  await (await getDb()).update(settings).set({ onboardedAt: new Date() }).where(eq(settings.id, currentUserId()));
}

import { asc, eq, ne } from "drizzle-orm";
import { adapterMode } from "@/lib/adapters/mode";
import { getDb, type Db } from "@/lib/db";
import { people, settings } from "@/lib/db/schema";
import { addTerms, needsSuggestions, newRule, parseRuleInput, removeTerms, starterTerms } from "./rules";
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

/** A problem the user can fix. The message is shown as is. */
export class HouseholdError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
    this.name = "HouseholdError";
  }
}

const toPerson = (row: typeof people.$inferSelect): Person => ({
  id: row.id,
  name: row.name,
  isPrimary: row.isPrimary,
  hardRules: row.hardRules,
  preferences: row.preferences,
  macroTargets: row.macroTargets,
});

export async function listPeople(db?: Db): Promise<Person[]> {
  const rows = await (db ?? (await getDb())).select().from(people).orderBy(asc(people.id));
  return rows.map(toPerson);
}

async function settingsRow() {
  const db = await getDb();
  const [row] = await db.select().from(settings).where(eq(settings.id, 1));
  if (row) return row;
  await db.insert(settings).values({ id: 1, equipment: DEFAULT_EQUIPMENT }).onConflictDoNothing();
  return (await db.select().from(settings).where(eq(settings.id, 1)))[0];
}

export async function getHousehold(): Promise<Household> {
  const { id: _id, onboardedAt, ...current } = await settingsRow();
  void _id;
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
    const existing = await tx.select({ id: people.id }).from(people);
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
    const [row] = await tx.select({ id: people.id }).from(people).where(eq(people.id, id)).for("update");
    if (!row) throw notFound();
    if (patch.isPrimary) await tx.update(people).set({ isPrimary: false }).where(ne(people.id, id));
    if (Object.keys(patch).length) await tx.update(people).set(patch).where(eq(people.id, id));
  });
}

/** Removes the person and their hard rules. Another person becomes primary if needed. */
export async function removePerson(id: number): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(people).orderBy(asc(people.id)).for("update");
    const target = rows.find((row) => row.id === id);
    if (!target) throw notFound();
    if (rows.length === 1) throw new HouseholdError("Your household needs at least one person.");
    await tx.delete(people).where(eq(people.id, id));
    if (target.isPrimary) {
      const next = rows.find((row) => row.id !== id)!;
      await tx.update(people).set({ isPrimary: true }).where(eq(people.id, next.id));
    }
  });
}

/** Reads and rewrites one person's rules without losing a concurrent change. */
export async function changeRules(id: number, change: (rules: HardRule[]) => HardRule[]): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(people).where(eq(people.id, id)).for("update");
    if (!row) throw notFound();
    await tx.update(people).set({ hardRules: change(row.hardRules) }).where(eq(people.id, id));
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
  await (await getDb()).update(settings).set(patch).where(eq(settings.id, 1));
}

export async function completeOnboarding(): Promise<void> {
  await settingsRow();
  if (!(await listPeople()).length) throw new HouseholdError("Add at least one person first.");
  await (await getDb()).update(settings).set({ onboardedAt: new Date() }).where(eq(settings.id, 1));
}

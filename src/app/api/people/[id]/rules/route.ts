import { apiRoute, readBody } from "@/lib/api";
import { addRules, editRuleTerms, getHousehold, removeRule } from "@/lib/household/store";
import { newRuleBody, personId, removeRuleBody, ruleTermsBody } from "@/lib/household/validation";

type Context = { params: Promise<{ id: string }> };

const idFrom = async ({ params }: Context) => personId.parse((await params).id);

/** Add rules. They apply at once with their built-in terms; AI suggestions are a separate call. */
export const POST = apiRoute<Context>(async (request, context) => {
  const { text, kind } = await readBody(request, newRuleBody);
  await addRules(await idFrom(context), text, kind);
  return getHousehold();
});

/** Edit one rule's terms. */
export const PATCH = apiRoute<Context>(async (request, context) => {
  const { key, ...change } = await readBody(request, ruleTermsBody);
  await editRuleTerms(await idFrom(context), key, change);
  return getHousehold();
});

export const DELETE = apiRoute<Context>(async (request, context) => {
  const { key } = await readBody(request, removeRuleBody);
  await removeRule(await idFrom(context), key);
  return getHousehold();
});

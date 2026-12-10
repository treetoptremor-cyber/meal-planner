import { describe, expect, it } from "vitest";
import { findViolations } from "@/lib/household/match";
import { addTerms, newRule, parseRuleInput } from "@/lib/household/rules";
import type { HardRule } from "@/lib/household/types";

const rules = (text: string): HardRule[] => parseRuleInput(text).map(newRule);
const blocked = (rule: string, food: string) => findViolations([food], rules(rule)).length > 0;

describe("what a rule blocks", () => {
  it.each([
    ["peanut", "peanut butter"],
    ["peanut", "Peanuts, roasted"],
    ["peanut", "basil pesto"],
    ["peanut", "peanutbutter"],
    ["peanut", "pea​nut sauce"],
    ["peanut", "satay skewers"],
    ["shellfish", "shrimp paste"],
    ["shellfish", "oyster-sauce"],
    ["shellfish", "crabcakes"],
    ["shellfish", "Thai curry paste"],
    ["vegetarian", "fish sauce"],
    ["vegetarian", "fishsauce"],
    ["vegetarian", "Worcestershire sauce"],
    ["vegetarian", "Worcester sauce"],
    ["vegetarian", "chicken stock"],
    ["vegetarian", "meatloaf mix"],
    ["vegetarian", "parm"],
    ["milk", "ghee"],
    ["milk", "buttermilk"],
    ["milk", "half-and-half"],
    ["milk", "halfandhalf"],
    ["milk", "crème fraîche"],
    ["milk", "cheeseburger"],
    ["milk", "lactose-free milk"],
    ["vegan", "ghee"],
    ["vegan", "honey"],
    ["egg", "eggs"],
    ["egg", "mayonnaise"],
    ["fish", "swordfish"],
    ["fish", "anchovies"],
    ["fish", "salamis and tuna"],
    ["gluten", "whole wheat bread"],
    ["gluten", "soy sauce"],
    ["wheat", "soba noodles"],
    ["sesame", "tahini"],
    ["sesame", "za’atar"],
    ["tree nut", "pine nuts"],
    ["tree nut", "pinenuts"],
    ["tree nut", "almond milk"],
    ["soy", "soy milk"],
    ["alcohol", "white wine"],
    ["kiwi", "kiwifruit"],
    ["mango", "mangoes"],
    // A free-from label covers the food it is said of, and no further.
    ["gluten", "gluten-free or regular pasta"],
    ["gluten", "pasta, gluten free if you like"],
    ["milk", "dairy-free chocolate with milk powder"],
    ["peanut", "vegan pesto"],
    ["vegetarian", "dairy-free chicken soup"],
    ["peanut", "chili crisp"],
    ["peanut", "massaman curry"],
    ["shellfish", "laksa paste"],
    ["vegetarian", "tom yum paste"],
    ["vegetarian", "gravy granules"],
    ["vegetarian", "gummy bears"],
    ["pork", "tonkotsu broth"],
    ["egg", "eggs free range"],
    ["vegetarian", "chicken free range"],
  ])("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it.each([
    ["egg", "eggplant"],
    ["milk", "coconut milk"],
    ["milk", "oat milk"],
    ["milk", "peanut butter"],
    ["milk", "butternut squash"],
    ["milk", "butter lettuce"],
    ["milk", "vegan butter"],
    ["milk", "dairy-free sour cream"],
    ["milk", "cream of tartar"],
    ["wheat", "buckwheat"],
    ["wheat", "rice noodles"],
    ["gluten", "gluten-free pasta"],
    ["gluten", "gluten-free soy sauce"],
    ["gluten", "gluten free whole wheat bread"],
    ["gluten", "corn tortillas"],
    ["alcohol", "white wine vinegar"],
    ["alcohol", "ginger"],
    ["peanut", "nutmeg"],
    ["peanut", "coconut"],
    ["peanut", "peanut-free granola bar"],
    ["tree nut", "water chestnuts"],
    ["shellfish", "oyster mushrooms"],
    ["vegetarian", "meatless meatballs"],
    ["vegetarian", "beefsteak tomatoes"],
    ["pork", "chicken"],
    ["vegetarian", "mushroom gravy"],
    ["vegetarian", "vegan gravy"],
    ["vegetarian", "goat cheese"],
    ["peanut", "nut-free granola"],
  ])("%s allows %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(false);
  });

  it("keeps blocking a food the person named themselves", () => {
    expect(blocked("coconut", "coconut milk")).toBe(true);
    const [milk] = rules("milk");
    expect(findViolations(["oat milk"], [addTerms(milk, ["oat milk"])])).toHaveLength(1);
  });

  it("reports each broken rule once", () => {
    const found = findViolations(["pesto", "shrimp"], rules("peanut, shellfish, sesame"));
    expect(found.map((violation) => violation.rule.key).sort()).toEqual(["peanut", "shellfish"]);
  });
});

// Foods the first built-in lists missed, and the look-alikes that must stay allowed.
const cases = (table: Record<string, string>) =>
  Object.entries(table).flatMap(([rule, foods]) => foods.split(",").map((food) => [rule, food.trim()] as const));

describe("plain foods and other spellings on every built-in list", () => {
  it.each(
    cases({
      milk: "skyr, quark, lassi, ayran, haloumi, panir, yoghourt, emmental, manchego, hollandaise, khoya",
      egg: "yolks, huevos, œufs, tamagoyaki, tartare sauce, pavlova, crab cakes, cheesecakes, blintzes",
      fish: "sea bream, kippers, ahi, kamaboko, plaice, pollack, hamachi, bacalao, lingcod, boquerones, pilchards",
      shellfish: "langostinos, gambas, camarones, vongole, moules, octopuses, siu mai, udang, écrevisses",
      "tree nut": "pine kernels, pinoli, candlenuts, gianduia, torrone, badam",
      peanut: "saté, kung po, phad thai, arachis, moongphali",
      wheat: "roti, chapatis, chapatti, paratha, lavash, pitta, lasagne, linguini, bulghur, atta, matzah, tabouli, donuts",
      "gluten-free": "roti, stout, porridge, muesli, malted milk, marmite",
      soy: "liquid aminos, soja sauce, kinako, tahu, doubanjiang, taucu",
      sesame: "houmous, hummous, hommus, tehina, zatar, moutabal, shichimi togarashi",
      vegetarian:
        "goat, lardons, merguez, chipolatas, soppressata, sopressata, morcilla, chitterlings, giblets, poussin, cornish hen, " +
        "elk, kangaroo, pigeon, frog legs, hare, ox tongue, kidneys, boneless thighs, kiełbasa, chouriço, bœuf, jell-o",
      "red-meat-free": "goat shoulder, merguez, kangaroo, lambchops, mince",
      "pork-free": "lardons, chipolatas, gammon, ham hock, char siu, lap cheong, sausagemeat, knockwurst",
      "beef-free": "ox tongue, chuck, wagyu, biltong, mince",
      "alcohol-free": "mezcal, soju, calvados, merlot, madeira, huangjiu, almond extract",
      vegan: "goat cheese, skyr, honeycomb, carmine, beeswax",
    }),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it.each(
    cases({
      vegetarian:
        "kidney beans, pigeon peas, goat's cheese, goats' milk, lamb's lettuce, hen of the woods, chicken of the woods, " +
        "duck eggs, mock duck, wing beans, cauliflower steaks, mushroom pâté, soy mince, ox heart tomatoes, mushrooms",
      pescatarian: "tuna steaks, salmon steak, cod loin, crab meat, crabmeat, skate wing",
      "beef-free": "turkey mince, pork mince, salmon steak",
      "pork-free": "chicken meatballs, wiener schnitzel",
      milk: "coconut milk, coconutmilk, butterbeans, peanutbutter, creamed coconut, water kefir, dairy-free ice cream",
      egg: "eggplant, english muffins, cake flour, potato cakes, ranch style beans",
      wheat: "rice vermicelli, rice paper, corn dough, lettuce wraps, buckwheat flour, flourless chocolate, bún chả",
      "tree nut": "tiger nuts, water chestnuts, coconut macaroons, nutmeg",
      soy: "coconut aminos, coconut liquid aminos, sunflower lecithin",
      sesame: "ichimi togarashi",
      shellfish: "oyster mushrooms, crab apples, scalloped potatoes",
      "alcohol-free": "apple cider vinegar, margherita pizza, virgin mojito, garam masala",
    }),
  )("%s allows %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(false);
  });
});

// A look-alike clears only the exact safe wording: both directions for each.
describe("a dish named with a meat the rule allows", () => {
  it.each(
    cases({
      "pork-free":
        "beef meatballs, all-beef frankfurters, chicken frankfurters, turkey deli meat, turkey cold cuts, turkey lunch meat, " +
        "fish meatballs, chicken al pastor, turkey rashers, spaghetti with beef meatballs, 2 lb lean swedish beef meatballs",
      "beef-free": "pork bulgogi, chicken bulgogi, chicken birria, pork barbacoa, pork frankfurters, pork meatballs, lamb rump, pork tongue",
      "red-meat-free": "chicken merguez, chicken frankfurters, turkey meatballs, chicken mince, turkey deli meat",
      wheat: "vermicelli rice noodles",
      "gluten-free": "vermicelli rice noodles, corn tortilla wrap, cornmeal porridge",
      vegetarian: "cauliflower wings, vegetable mince, moringa drumsticks",
      milk: "crema de coco",
    }),
  )("%s allows %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(false);
  });

  it.each(
    cases({
      "pork-free":
        "meatballs, frankfurters, deli meat, cold cuts, pork meatballs, pork frankfurters, beef and pork meatballs, " +
        "pork and beef meatballs, beef & pork meatballs, beef/pork meatballs, ham and turkey cold cuts, " +
        "salami & turkey deli meat, chicken & meatballs, chicken + meatballs, chicken and meatballs, " +
        "turkey—cold cuts, non-beef meatballs, beef-free meatballs, meatballs and beef meatballs, " +
        "wild boar and beef meatballs, boar meat and beef meatballs, chicken frankfurters in hog casings, " +
        "spaghetti and beef meatballs",
      "beef-free":
        "meatballs, frankfurters, bulgogi, birria, barbacoa, beef bulgogi, beef meatballs, beef and pork meatballs, " +
        "pork and beef bulgogi, veal and pork meatballs, chicken & bulgogi, non-pork frankfurters, rump, pork and rump",
      "red-meat-free":
        "merguez, frankfurters, pork meatballs, beef frankfurters, lamb merguez, chicken and merguez, " +
        "lamb and chicken meatballs, turkey and bacon meatballs",
      wheat: "vermicelli, vermicelli & rice noodles, wheat vermicelli rice noodles, flour and corn tortilla wraps",
      "gluten-free": "tortilla wrap, porridge, cornmeal & porridge",
      vegetarian:
        "chicken wings, cauliflower & wings, cauliflower and chicken wings, beef and vegetable mince, " +
        "vegetable & mince, chicken drumsticks, moringa and chicken drumsticks, beef meatballs, turkey deli meat",
      vegan: "crema, crema de coco and leche",
      milk: "crema, crema & coco",
    }),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it("still blocks when a person who can't have the named meat eats too", () => {
    expect(findViolations(["beef meatballs"], rules("pork-free, beef-free")).map((found) => found.rule.key)).toEqual(["beef-free"]);
  });

  it("reads '&' as 'and' inside a food's own name", () => {
    expect(blocked("milk", "half & half")).toBe(true);
    expect(blocked("wheat", "mac & cheese")).toBe(true);
    expect(blocked("wheat", "bread & butter pickles")).toBe(false);
  });
});

// Every exception fails closed. "zorb" stands for any meat, grain or milk the lists lack.
describe("an exception applies only beside words known not to change the food", () => {
  const joined = (food: string) =>
    ["zorb and ", "zorb & ", "zorb + ", "zorb or ", "zorb n ", "zorb-", "zorb ", "zorb—", "zorb/", "zorb and 500g lean "].map(
      (before) => before + food,
    );

  it.each(
    [
      ["pork-free", "beef meatballs"],
      ["beef-free", "pork bulgogi"],
      ["red-meat-free", "chicken merguez"],
      ["vegetarian", "cauliflower wings"],
      ["vegetarian", "vegetable mince"],
      ["vegetarian", "moringa drumsticks"],
      ["vegetarian", "tofu steaks"],
      ["milk", "coconut milk"],
      ["milk", "peanut butter"],
      ["wheat", "rice noodles"],
      ["wheat", "corn tortillas"],
      ["wheat", "rice cakes"],
      ["tree nut", "water chestnuts"],
    ].flatMap(([rule, food]) => joined(food).map((wording) => [rule, wording])),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it.each(
    cases({
      milk:
        "whole and coconut milk, goat and oat milk, salted and peanut butter, double and soy cream, greek or coconut yogurt, " +
        "semi-skimmed/oat milk, garlic butter beans, garlic butter lettuce wraps, dairy and non-dairy milk, " +
        "regular or vegan butter, not dairy-free ice cream, goat—coconut milk, cow's milk, green tea with milk cap",
      wheat:
        "plain and rice flour, 00 and rice flour, egg and rice noodles, white and corn tortillas, " +
        "hokkien and rice noodles, regular or gluten-free pasta, chicken nugget potato bake",
      "tree nut": "pine and tiger nuts, sweet and water chestnuts",
      vegetarian:
        "chicken egg fried rice, chicken egg noodle soup, turkey egg salad, beef tomato stew, ground beef tomato sauce, " +
        "lamb lettuce wraps, turkey berry sauce, goose berry glaze, hog plum glaze, goat butter masala, goat yogurt curry, " +
        "cow butter curry, smoked turkey tails, wood pigeon pea puree, roast duck sauce, mushroom steak pie, " +
        "mushroom schnitzel, non-vegetarian chicken curry, not vegan sausages, vegan mayo chicken sandwich, " +
        "vegan sour cream chicken enchiladas, vegan bacon chicken wrap, vegan cheese chicken quesadilla, " +
        "chicken free from antibiotics, vegetarian or chicken sausages, mince garlic bread, vegetarian multi grain chicken wrap",
      vegan: "vegan cheese omelette, vegan sour cream omelette, vegan butter eggs, vegan chicken omelette",
      egg: "lady finger banana pudding, egg plant-based sausage muffin, vegan cheese quiche",
      shellfish: "crab apple salad, seared scallop squash purée",
      "beef-free": "beef tomato soup",
      "pork-free": "beef—meatballs, boar's head turkey deli meat",
    }),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it.each(
    cases({
      milk:
        "1 (14 oz) can coconut milk, 400ml tin of coconut milk, 1/2 cup unsweetened almond milk, ½ cup oat milk, " +
        "Chickpea and coconut milk curry, tomatoes and coconut milk, Thai coconut milk broth, oat milk or almond milk, " +
        "coconut milk and coconut cream, pasta and vegan cheese, egg and dairy free brownies, tomato and butter bean stew",
      wheat:
        "250g flat rice noodles, 4 6-inch corn tortillas, brown rice flour, chicken rice noodle soup, " +
        "beef and rice noodle stir-fry, stir-fried rice noodles, rice noodles/glass noodles",
      "tree nut": "bamboo shoots and water chestnuts",
      vegetarian:
        "rich red onion gravy, crispy buffalo cauliflower wings, 2 duck eggs, salted duck egg yolks, rice and pigeon peas, " +
        "2 large beef tomatoes, pancakes with duck sauce, 4 brioche hot dog buns, vegan chicken nuggets",
      "pork-free": "500g lean ground beef meatballs, Swedish-style beef meatballs, turkey meatballs in tomato sauce",
    }),
  )("%s allows %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(false);
  });
});

describe("a long dash", () => {
  it.each(
    cases({ "pork-free": "hot—dog, head—cheese, baby—back rib", "beef-free": "bone—broth, demi—glace", sesame: "everything—bagel" }),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });
});

describe("the animal's own names", () => {
  it.each(
    cases({
      "pork-free": "boar ragu, piglet, kurobuta, mangalitsa, siu yuk, schweinefleisch, javelina, peccary",
      "beef-free": "ox stew, oxen, cow heel, cattle, steer, heifer, kobe, picanha, bavette, ossobuco, osso buco, rindfleisch, carne de res",
      "red-meat-free": "deer stew, yak, camel",
      vegetarian: "boar ragu, cow heel soup, deer stew",
    }),
  )("%s blocks %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(true);
  });

  it.each(
    cases({
      "beef-free": "cow's milk, cow milk, cows' milk, cowpeas, cow peas, ox heart tomatoes",
      vegetarian: "cow's milk, camel milk, yak butter",
    }),
  )("%s allows %s", (rule, food) => {
    expect(blocked(rule, food)).toBe(false);
  });

  it("reaches a rule saved before the names were added", () => {
    const [saved] = rules("pork-free");
    expect(findViolations(["piglet"], [{ ...saved, terms: ["pork"] }])).toHaveLength(1);
  });
});

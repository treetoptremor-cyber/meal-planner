// Foods a typed dish plainly leaves out. When in doubt the text stays whole, so a hard rule still finds the food.
import { describe, expect, it } from "vitest";
import { withoutLeftOut } from "@/lib/plan/left-out";

describe("leaves out", () => {
  it.each([
    ["noodle bowl without peanuts", "noodle bowl"],
    ["noodle bowl, no peanuts", "noodle bowl"],
    ["Noodle bowl, leave out the peanuts", "Noodle bowl"],
    ["noodle bowl (no peanuts)", "noodle bowl"],
    ["Curry w/o peanuts please", "Curry"],
    ["satay without peanuts or sesame, with rice", "satay, with rice"],
    ["noodles without peanut butter", "noodles"],
    ["noodles without peanuts with chicken", "noodles with chicken"],
    ["Mum's chili, NO dairy, extra beans", "Mum's chili, extra beans"],
  ])("%s", (text, rest) => expect(withoutLeftOut(text)).toBe(rest));
});

describe("keeps a food that may still be there", () => {
  it.each([
    "no peanuts, just peanut butter",
    "no peanuts but peanut sauce",
    "not without peanuts",
    "no added salt, peanuts",
    "no salt peanuts",
    "no bake peanut cookies",
    "peanuts without shells",
    "don't leave out the peanuts",
    "dont leave out the peanuts",
    "no peanuts, except a few on top",
    "no peanuts, only a handful",
    "no peanuts, for the kids",
    "half without peanuts",
    "noodles, no peanuts for Ben",
    "without nuts and peanuts",
    "no shrimp peanuts lime",
    "sauce: no\npeanuts",
    "no peanuts? peanuts",
    "no peanuts, peanut sauce",
    "never without peanuts",
    "no peanuts",
  ])("%s", (text) => expect(withoutLeftOut(text)).toMatch(/peanut/));

  it("keeps it when the text names someone in the household, whose plate it may be about", () => {
    expect(withoutLeftOut("noodles, Ben without peanuts", ["Ana", "Ben"])).toMatch(/peanut/);
    expect(withoutLeftOut("Benny's noodles without peanuts", ["Ben"])).toBe("Benny's noodles");
  });
});

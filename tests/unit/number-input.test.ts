import { describe, expect, it } from "vitest";
import { readNumber } from "@/lib/number-input";

const amount = { what: "an amount" };

describe("reading a typed number", () => {
  it("accepts a decimal point, a single decimal comma and whole numbers, trimmed", () => {
    expect(readNumber(" 1.5 ", amount)).toEqual({ value: 1.5 });
    expect(readNumber("1,5", amount)).toEqual({ value: 1.5 });
    expect(readNumber("12", amount)).toEqual({ value: 12 });
    expect(readNumber(".5", amount)).toEqual({ value: 0.5 });
  });

  it("refuses mixed separators, negatives, non-numbers and empty text, with a message", () => {
    for (const text of ["1,234.5", "1.234,5", "1,2,3", "1..2"]) expect(readNumber(text, amount), text).toHaveProperty("error");
    for (const text of ["-2", "−2", "-0"]) expect(readNumber(text, amount), text).toHaveProperty("error");
    for (const text of ["abc", "2 cups", "Infinity", "NaN", "1e3", "0x10", ""]) expect(readNumber(text, amount), text).toHaveProperty("error");
    expect(readNumber("1,5.2", amount)).toMatchObject({ error: expect.stringContaining("one decimal") });
    expect(readNumber("-2", amount)).toMatchObject({ error: "An amount can't be negative." });
  });

  it("holds the limits, and zero only where it is allowed", () => {
    expect(readNumber("0", amount)).toHaveProperty("error");
    expect(readNumber("0", { ...amount, allowZero: true })).toEqual({ value: 0 });
    expect(readNumber("6000", { what: "the weight", max: 5000 })).toMatchObject({ error: "The weight can be at most 5000." });
    expect(readNumber("1.5", { what: "the days", whole: true })).toMatchObject({ error: "Enter the days as a whole number." });
  });
});

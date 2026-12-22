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

describe("production review: thousands commas and whole numbers", () => {
  const whole = { what: "cooking time in minutes", whole: true, min: 5, max: 480 };

  it("refuses one comma before exactly three digits, saying how to write it", () => {
    for (const text of ["1,000", "2,500", "12,000", " 12,500 ", "100,000"]) {
      const read = readNumber(text, amount);
      expect(read, text).toHaveProperty("error");
      expect((read as { error: string }).error, text).toContain(`Write ${text.trim().replace(",", "")} without the comma`);
    }
    expect(readNumber("1,000", amount)).toEqual({ error: "Write 1000 without the comma, or 1.5 with a point." });
    expect(readNumber("1,250", amount)).toEqual({ error: "Write 1250 without the comma, or 1.25 with a point." });
    expect(readNumber("1,000", whole)).toEqual({ error: "Write 1000 without the comma." });
  });

  it("keeps the other decimal commas", () => {
    expect(readNumber("1,5", amount)).toEqual({ value: 1.5 });
    expect(readNumber("1,25", amount)).toEqual({ value: 1.25 });
    expect(readNumber("1,2500", amount)).toEqual({ value: 1.25 });
    expect(readNumber("1.000", amount)).toEqual({ value: 1 });
    // No one groups thousands after a zero, so this can only be a decimal.
    expect(readNumber("0,125", amount)).toEqual({ value: 0.125 });
  });

  it("gives whole-number examples where only a whole number will do", () => {
    for (const text of ["1,2.5", "soon"]) {
      const { error } = readNumber(text, whole) as { error: string };
      expect(error, text).toContain("whole number");
      expect(error, text).not.toMatch(/\d[.,]\d/);
    }
  });
});

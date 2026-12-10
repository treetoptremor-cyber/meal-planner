import { describe, expect, it } from "vitest";
import { stripInstructions } from "@/lib/adapters/fetcher/instructions";

describe("stripInstructions", () => {
  it("keeps ingredients and details", () => {
    const text = ["Ingredients", "1 lb ground turkey", "1 cup chopped onion", "Cook time: 20 minutes", "Cream cheese"];
    expect(stripInstructions(text.join("\n"))).toBe(text.join("\n"));
  });

  it("removes instruction sections, steps and directions in prose", () => {
    const result = stripInstructions(
      [
        "A cozy soup. Preheat the oven to 400 degrees. It freezes well.",
        "1. Heat the oil.",
        "Step 2: Pour in the stock.",
        "Then simmer for 20 minutes.",
        "You should leave it to cook for about 15 minutes.",
        "Method:",
        "Gently marry the flavours.",
        "Notes",
        "Good with bread.",
      ].join("\n"),
    );
    expect(result).toBe("A cozy soup. It freezes well.\nNotes\nGood with bread.");
  });
});

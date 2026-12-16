// Fixture pages written for this project; no content comes from a real website.

const recipeJsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Recipe",
      name: "Lemon Chickpea Skillet",
      description: "A bright one-pan dinner with chickpeas and greens.",
      author: { "@type": "Person", name: "Test Kitchen" },
      recipeIngredient: ["1 can chickpeas", "1 bunch kale", "1 lemon", "2 cloves garlic"],
      cookTime: "PT20M",
      totalTime: "PT30M",
      recipeCuisine: "Mediterranean",
      recipeCategory: "Dinner",
      recipeYield: "4 servings",
      recipeInstructions: [
        { "@type": "HowToStep", text: "FIXTURE-STEP: Warm the oil in a wide skillet." },
        { "@type": "HowToStep", text: "FIXTURE-STEP: Fold in the greens until wilted." },
      ],
    },
  ],
});

export const PAGE_FIXTURES: Record<string, () => string> = {
  "https://recipes.example.com/lemon-chickpea-skillet": () => `<!doctype html><html><head>
    <title>Lemon Chickpea Skillet</title>
    <script type="application/ld+json">${recipeJsonLd}</script>
    </head><body><h1>Lemon Chickpea Skillet</h1>
    <ol><li>FIXTURE-STEP: Warm the oil in a wide skillet.</li></ol></body></html>`,

  "https://blog.example.com/weeknight-tofu": () => `<!doctype html><html><head><title>Weeknight Tofu</title></head>
    <body><article><h1>Weeknight Tofu</h1>
    <p>A quick dinner for two.</p>
    <h2>Ingredients</h2><ul><li>14 oz firm tofu</li><li>1 head broccoli</li><li>2 tbsp soy sauce</li></ul>
    <h2>Instructions</h2>
    <p>FIXTURE-STEP: Press the tofu and cube it.</p>
    <ol><li>FIXTURE-STEP: Brown the cubes on all sides.</li></ol>
    <h2>Notes</h2><p>Keeps for three days.</p>
    </article></body></html>`,

  "https://recipes.example.com/lentil-apple-salad": () => `<!doctype html><html><head><title>Lentil Apple Salad</title>
    <script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Lentil Apple Salad",
      author: "Test Kitchen",
      recipeIngredient: ["200 g lentils", "2 apples", "1 lemon"],
      totalTime: "PT25M",
      recipeCuisine: "French",
      recipeCategory: "Lunch",
      recipeYield: "2 servings",
      recipeInstructions: "FIXTURE-STEP: Simmer the lentils until tender.",
    })}</script>
    </head><body><h1>Lentil Apple Salad</h1></body></html>`,

  "https://blog.example.com/banana-oat-bowl": () => `<!doctype html><html><head><title>Banana Oat Bowl</title></head>
    <body><article><h1>Banana Oat Bowl</h1>
    <h2>Ingredients</h2><ul><li>2 bananas</li><li>1 cup rolled oats</li><li>1 cup greek yogurt</li></ul>
    <h2>Method</h2><p>FIXTURE-STEP: Soak the oats overnight.</p>
    </article></body></html>`,

  "https://big.example.com/huge": () => `<!doctype html><html><body>${"x".repeat(10 * 1024 * 1024)}</body></html>`,
};

/** Fixture sites that turn the app away, with the status they answer. */
export const BLOCKED_FIXTURES: Record<string, number> = {
  "https://blocked.example.com/miso-noodles": 403,
};

import { test } from "node:test";
import assert from "node:assert/strict";
import { extractRecipes } from "./structured-recipe";
import { pastedRecipe, readYield } from "./capture";
const url = "https://recipes.test/menu";
function script(input: unknown) {
  return '<script type="application/ld+json">' + JSON.stringify(input) + "</script>";
}
test("extracts multiple structured recipes, nested sections and references ahead of model fallback", () => {
  const html =
    '<script type="application/ld+json">invalid</script><script>ignore me</script><p>Hello</p>' +
    script([
      {
        "@graph": [
          { "@id": "#stir", "@type": "HowToStep", text: "<b>Mix</b> for 1.5 minutes." },
          {
            "@type": ["Thing", "Recipe"],
            name: "Rolls &amp; butter",
            recipeYield: ["6", "6 servings"],
            recipeIngredient: ["1 1/2 cups flour", "salt to taste"],
            recipeInstructions: [
              { "@type": "HowToSection", name: "Dough", itemListElement: [{ "@id": "#stir" }] },
            ],
            prepTime: "PT20M",
            cookTime: "PT1H10M",
            image: [{ url: "/roll.jpg" }],
            nutrition: { calories: "300 kcal", fatContent: "1.5 g" },
          },
        ],
      },
      {
        "@type": "https://schema.org/Recipe",
        name: "Another",
        recipeYield: "4–6 servings",
        recipeIngredient: ["1 pear"],
        recipeInstructions: "Slice.",
      },
    ]);
  const { recipes, text } = extractRecipes(html, url);
  assert.equal(text, "Hello");
  assert.equal(recipes.length, 2);
  const r = recipes.find((r) => r.name.includes("Rolls"))!;
  assert.equal(r.name, "Rolls & butter");
  assert.equal(r.servings, 6);
  assert.equal(r.steps[0].section, "Dough");
  assert.equal(r.steps[0].timer_sec, 90);
  assert.equal(r.time_min, 90);
  assert.equal(r.image_url, "https://recipes.test/roll.jpg");
  assert.equal(r.kcal, 300);
  assert.equal(r.protein, null);
  assert.equal(r.ingredients[0].qty, 1.5);
  assert.equal(r.ingredients[1].qty, 0);
  assert.equal(recipes.find((r) => r.name === "Another")?.servings, null);
});
test("pasting and plain-page fallback retain readable source without made-up values", () => {
  const text =
    "Pear salad\nServes 2\nIngredients:\n1 pear\nDressing:\nOil as needed\nMethod:\n1. Slice the pear.\n2. Drizzle.";
  const recipe = pastedRecipe(text);
  assert.equal(recipe.source_text, text);
  assert.equal(recipe.name, "Pear salad");
  assert.equal(recipe.servings, 2);
  assert.equal(recipe.ingredients[1].section, "Dressing");
  assert.equal(recipe.steps.length, 2);
  assert.equal(readYield("1 cake"), null);
  assert.equal(readYield("4-6"), null);
  const result = extractRecipes("<style>skip</style><h1>Apple</h1><p>Cut</p>", url);
  assert.equal(result.recipes.length, 0);
  assert.equal(result.text, "Apple\nCut");
});

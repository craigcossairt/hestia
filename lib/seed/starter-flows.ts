import type { Flow, Use } from "@/lib/recipes/flow";
import type { Ingredient, Step } from "@/lib/types/database";

// Compact authoring notation for our reviewed examples. Reference ingredient
// and step positions only here, then persist stable IDs in each recipe.
type Part = number | [ingredient: number, amount: number | "rest", literal?: string];
type Row = [
  action: string,
  result: string,
  uses: Part[],
  inputs?: number[],
  wait?: number[],
  timer?: number,
  equipment?: string,
  unattended?: boolean,
];
const maps: Record<string, Row[]> = {
  "Greek yogurt parfait with walnuts": [
    ["Spoon yogurt", "Yogurt in glass", [1]],
    ["Layer toppings", "Parfait", [2, 3, 4, 5], [1]],
  ],
  "Veggie scramble with toast": [
    ["Heat oil", "Warm pan", [6], [], [], 0, "Pan"],
    ["Soften vegetables", "Soft vegetables", [3, 2], [1], [], 60, "Pan"],
    ["Whisk and pour", "Eggs and vegetables", [1, 7], [2]],
    ["Stir gently", "Scramble", [], [3], [], 90, "Pan"],
    ["Toast and serve", "Breakfast plate", [4, 5], [4]],
  ],
  "Overnight oats with peanut butter": [
    ["Mix oats", "Oat mixture", [1, 2, 3, 4, 6]],
    ["Chill overnight", "Chilled oats", [], [1], [], 0, "Fridge", true],
    ["Top with banana", "Overnight oats", [5], [2]],
  ],
  "Chicken caesar lunch bowl": [
    ["Season", "Seasoned chicken", [1, 7, 8]],
    ["Sear", "Seared chicken", [6], [1], [], 240, "Pan"],
    ["Rest and slice", "Sliced chicken", [], [2], [], 180],
    ["Dress salad", "Dressed salad", [2, 3, 5]],
    ["Assemble", "Caesar bowl", [4], [3, 4]],
  ],
  "Turkey hummus wrap": [
    ["Spread hummus", "Tortilla with hummus", [1, 3]],
    ["Layer filling", "Filled tortilla", [2, 4, 5, 6], [1]],
    ["Roll and slice", "Wrap", [], [2]],
  ],
  "Quinoa power bowl": [
    ["Simmer quinoa", "Cooked quinoa", [1, [9, 1, "1 cup"]], [], [], 900, "Pot", true],
    ["Roast chickpeas", "Roasted chickpeas", [2, 8], [], [], 900, "Oven", true],
    ["Massage kale", "Tender kale", [3, 10]],
    ["Mix dressing", "Tahini dressing", [6, 7, [11, 1, "1 tbsp"]]],
    ["Build bowl", "Quinoa bowl", [4, 5], [1, 2, 3, 4]],
  ],
  "Sheet pan salmon and broccoli": [
    ["Preheat", "Hot oven", [], [], [], 0, "Oven", true],
    ["Season broccoli", "Broccoli on pan", [2, [3, 1, "1 tbsp"], 5, 6, 7]],
    ["Add salmon", "Prepared pan", [1, [3, "rest"], [4, 0.25]], [2]],
    ["Roast", "Roasted salmon", [], [1, 3], [], 840, "Oven", true],
    ["Finish", "Salmon and broccoli", [[4, "rest"]], [4]],
  ],
  "Chicken stir-fry with brown rice": [
    ["Cook rice", "Cooked rice", [2], [], [], 1500, "Rice pot", true],
    ["Season chicken", "Seasoned chicken", [1, [7, 1, "1 tbsp"]]],
    ["Heat oil", "Hot wok", [8], [], [2], 0, "Wok"],
    ["Sear and set aside", "Seared chicken", [], [2, 3], [], 180, "Wok"],
    ["Stir-fry vegetables", "Stir-fried vegetables", [4, 3, 5, 6], [], [4], 180, "Wok"],
    ["Return chicken and glaze", "Glazed stir-fry", [[7, "rest"], 9], [5, 4], [], 60, "Wok"],
    ["Serve over rice", "Dinner", [], [1, 6]],
  ],
  "Black bean tacos": [
    ["Season beans", "Warm beans", [1, 7, 8, 9, [10, 2, "2 tbsp"]]],
    ["Mash", "Mashed beans", [], [1]],
    ["Char tortillas", "Warm tortillas", [2], [], [], 30, "Burner"],
    ["Fill tacos", "Filled tacos", [3, 4, 5], [2, 3]],
    ["Squeeze lime", "Tacos", [6], [4]],
  ],
  "Spaghetti with garlic shrimp": [
    ["Boil spaghetti", "Cooked pasta", [1, 8], [], [], 0, "Pot", true],
    ["Reserve water and drain", "Pasta and reserved water", [], [1]],
    ["Warm aromatics", "Garlic oil", [3, 4, 5], [], [], 0, "Pan"],
    ["Cook shrimp", "Garlic shrimp", [2], [3], [], 120, "Pan"],
    ["Toss together", "Shrimp spaghetti", [6, 7], [2, 4]],
  ],
  "Turkey chili": [
    ["Soften aromatics", "Aromatics", [8, 4, 5], [], [], 240, "Pot"],
    ["Brown turkey", "Browned turkey", [1], [1], [], 420, "Pot"],
    ["Season", "Seasoned turkey", [6, 7, 9], [2]],
    ["Add vegetables", "Chili base", [3, 2], [3]],
    ["Simmer", "Chili", [], [4], [], 1500, "Pot", true],
    ["Taste and serve", "Turkey chili", [], [5]],
  ],
  "Mediterranean chicken bowl": [
    ["Marinate", "Marinated chicken", [1, [7, 1, "1 tbsp"], 10, 9, 11, [8, 0.25]], [], [], 600, "Bowl", true],
    ["Prepare couscous", "Fluffed couscous", [2]],
    ["Sear", "Seared chicken", [], [1], [], 300, "Pan"],
    ["Assemble", "Chicken bowl", [4, 3, 5, 6], [2, 3]],
    [
      "Dress",
      "Finished bowl",
      [
        [7, "rest"],
        [8, "rest"],
      ],
      [4],
    ],
  ],
};

// Optional, editable planning estimates in minutes. Never turn estimates
// into timer instructions. "Overnight" and package-dependent times need input.
const planning: Record<string, [number, string][]> = {
  "Greek yogurt parfait with walnuts": [
    [2, "None"],
    [3, "None"],
  ],
  "Veggie scramble with toast": [
    [2, "Pan"],
    [2, "Pan"],
    [2, "Pan"],
    [1.5, "Pan"],
    [3, "Toaster"],
  ],
  "Overnight oats with peanut butter": [
    [3, "None"],
    [0, "Fridge"],
    [2, "None"],
  ],
  "Chicken caesar lunch bowl": [
    [2, "None"],
    [8, "Pan"],
    [4, "Board"],
    [3, "Bowl"],
    [2, "None"],
  ],
  "Turkey hummus wrap": [
    [2, "None"],
    [4, "None"],
    [2, "Board"],
  ],
  "Quinoa power bowl": [
    [16, "Pot, Burner"],
    [18, "Oven"],
    [3, "Bowl"],
    [2, "None"],
    [3, "None"],
  ],
  "Sheet pan salmon and broccoli": [
    [10, "Oven"],
    [5, "Sheet pan"],
    [3, "Sheet pan"],
    [14, "Oven, Sheet pan"],
    [1, "None"],
  ],
  "Chicken stir-fry with brown rice": [
    [25, "Rice pot, Burner"],
    [5, "Board"],
    [1, "Wok, Burner 2"],
    [3, "Wok, Burner 2"],
    [3, "Wok, Burner 2"],
    [1, "Wok, Burner 2"],
    [1, "None"],
  ],
  "Black bean tacos": [
    [5, "Pan, Burner"],
    [2, "Pan"],
    [3, "Burner"],
    [4, "Board"],
    [1, "None"],
  ],
  "Spaghetti with garlic shrimp": [
    [0, "Pot, Burner"],
    [1, "Pot"],
    [3, "Pan, Burner 2"],
    [4, "Pan, Burner 2"],
    [2, "Pan"],
  ],
  "Turkey chili": [
    [4, "Pot, Burner"],
    [7, "Pot, Burner"],
    [1, "Pot, Burner"],
    [2, "Pot, Burner"],
    [25, "Pot, Burner"],
    [1, "None"],
  ],
  "Mediterranean chicken bowl": [
    [10, "Bowl"],
    [0, "Pot"],
    [10, "Pan"],
    [5, "Board"],
    [1, "None"],
  ],
};
export function starterFlow(name: string, ingredients: Ingredient[], steps: Step[]) {
  const rows = maps[name];
  if (!rows || steps.length !== rows.length || planning[name]?.length !== steps.length)
    throw new Error("Update the reviewed starter map for " + name);
  const ingredients_json = ingredients.map((line, i) => ({ ...line, id: "item-" + (i + 1) }));
  const steps_json = steps.map((step, i) => {
    const timer = rows[i][5];
    return {
      ...step,
      id: "step-" + (i + 1),
      ...(timer ? { timer_sec: timer } : {}),
      ...(/per side/i.test(step.text) ? { timer_note: "Per side · restart after turning" } : {}),
    };
  });
  const key = (n: number) => "step-" + n;
  const flow_json: Flow = {
    version: 1,
    reviewed: true,
    nodes: rows.map(([title, result, parts, inputs = [], after = [], , , unattended], i) => ({
      id: key(i + 1),
      title,
      result,
      inputs: inputs.map(key),
      after: after.map(key),
      equipment: planning[name][i][1],
      ...(planning[name][i][0] ? { minutes: planning[name][i][0] } : {}),
      unattended: !!unattended,
      uses: parts.map((part): Use => {
        const [n, value, literal] = typeof part === "number" ? [part] : part;
        const ingredientId = "item-" + n;
        if (value === "rest") return { ingredientId, kind: "remaining" };
        if (value === undefined) return { ingredientId, kind: "all" };
        return { ingredientId, kind: "quantity", value, ...(literal ? { literal } : {}) };
      }),
    })),
  };
  return { ingredients_json, steps_json, flow_json };
}

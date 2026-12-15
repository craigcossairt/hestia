// "Hestia spotted" — a Noom-style behavioural nudge surfaced once a day on the
// Today screen. Distilled from prompt #8 in the source thread.

import { withBaseSystem, nutritionModeInstruction } from "./system";

interface InsightContext {
  name?: string | null;
  nutrition_tracking?: boolean;
  goal: string | null;
  kcalTarget: number | null;
  kcalLoggedToday: number | null;
  proteinTarget: number | null;
  proteinLoggedToday: number | null;
  recentMeals: string[]; // names of last few logged meals
  pantryHighlights: string[]; // names of pantry items worth using soon
}

export function insightPrompt(ctx: InsightContext) {
  return withBaseSystem(`Write ONE short, warm observation (2 sentences max,
under 35 words) the user will see on their Today screen. It should feel
earned — not generic — and pair an observation with a tiny, specific action.

Today so far:
${nutritionModeInstruction(ctx.nutrition_tracking)}
${ctx.nutrition_tracking === false ? "- Focus this observation on a practical meal, using pantry ingredients, or making cooking easier." : `- Goal: ${ctx.goal ?? "not specified"}\n- kcal logged: ${ctx.kcalLoggedToday ?? "incomplete nutrition data"}; target: ${ctx.kcalTarget ?? "not set"}\n- protein logged: ${ctx.proteinLoggedToday ?? "incomplete nutrition data"} g; target: ${ctx.proteinTarget ?? "not set"}`}
- recent meals: ${ctx.recentMeals.join(", ") || "none yet"}
- pantry to use soon: ${ctx.pantryHighlights.join(", ") || "nothing flagged"}

Speak in first person ("I noticed…", "Want me to…"). No emoji. No hashtags.
No greeting. Just the observation.`);
}

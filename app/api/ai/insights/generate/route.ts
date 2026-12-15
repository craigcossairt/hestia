import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getModelOpts } from "@/lib/ai/provider";
import { insightPrompt } from "@/lib/ai/prompts/insight";
import { nutritionContext } from "@/lib/ai/nutrition-context";
import { dateInTimeZone, dayBoundsUtc, normalizeTimeZone } from "@/lib/dates";

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("name,goal,kcal_target,protein_target,nutrition_tracking,timezone,onboarded_at").eq("id", user.id).maybeSingle();
  if (!profile?.onboarded_at) return NextResponse.json({ error: "Complete setup first." }, { status: 412 });
  const quota = await checkAiQuota(supabase, user.id);
  if (!quota.ok && quota.response) return quota.response;
  const timeZone = normalizeTimeZone(profile.timezone);
  const bounds = dayBoundsUtc(dateInTimeZone(new Date(), timeZone), timeZone);
  const [{ data: logs, error: logError }, { data: pantry, error: pantryError }] = await Promise.all([
    supabase.from("meal_logs").select("custom_name,kcal,protein,recipes:recipe_id(name)").eq("user_id", user.id).is("family_member_id", null).gte("logged_at", bounds.start).lt("logged_at", bounds.end).order("logged_at", { ascending: false }),
    supabase.from("pantry_items").select("name,expires_at").eq("user_id", user.id).gt("qty", 0).not("expires_at", "is", null).lte("expires_at", new Date(Date.now() + 4 * 86400_000).toISOString()).order("expires_at").limit(8),
  ]);
  if (logError || pantryError) return NextResponse.json({ error: "Could not load the context for an insight. Try again." }, { status: 503 });
  type Log = { custom_name: string | null; kcal: number | null; protein: number | null; recipes: { name: string } | null };
  const meals = (logs ?? []) as unknown as Log[];
  const nutrition = nutritionContext(profile);
  try {
    const { text } = await generateText({ model: getModel("fast"), ...getModelOpts(), prompt: insightPrompt({
      name: profile.name, nutrition_tracking: nutrition.nutrition_tracking, goal: nutrition.goal,
      kcalTarget: nutrition.kcal_target, proteinTarget: nutrition.protein_target,
      kcalLoggedToday: meals.some((meal) => meal.kcal == null) ? null : meals.reduce((sum, meal) => sum + (meal.kcal ?? 0), 0),
      proteinLoggedToday: meals.some((meal) => meal.protein == null) ? null : meals.reduce((sum, meal) => sum + (meal.protein ?? 0), 0),
      recentMeals: meals.map((meal) => meal.recipes?.name ?? meal.custom_name ?? "").filter(Boolean).slice(0, 6),
      pantryHighlights: (pantry ?? []).map((item: { name: string }) => item.name),
    }) });
    const { data, error } = await supabase.from("insights").insert({ user_id: user.id, kind: "daily_spot", body: text.trim() }).select("id,body").single();
    if (error) return NextResponse.json({ error: "Could not save the insight." }, { status: 500 });
    return NextResponse.json(data);
  } catch { return NextResponse.json({ error: "Could not generate an insight. Try again." }, { status: 502 }); }
}

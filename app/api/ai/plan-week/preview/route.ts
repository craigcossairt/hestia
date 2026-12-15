import { selectedSlots } from "@/lib/plans/selection";
import { selectDiners, conflicts } from "@/lib/recipes/diners";
import { addDays, dateInTimeZone, isCalendarDate, mondayOfWeek, normalizeTimeZone } from "@/lib/dates";
import { nutritionContext } from "@/lib/ai/nutrition-context";
import { type NextRequest } from "next/server";
import { streamText } from "ai";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getModelOpts, getProviderOptions, getProviderId, getModelId } from "@/lib/ai/provider";
import { planWeekPrompt, type PlanSlot } from "@/lib/ai/prompts/plan-week";
import { buildProgramContext } from "@/lib/programs";
import { weekPlanTextStreamResponse } from "@/lib/plan/week-preview-stream";
import type { FamilyMember } from "@/lib/family";

// Streams the AI's plan as it's generated. The client renders meal cards
// progressively; once the stream completes, the client POSTs the final
// result to /save for photo resolution + DB writes.
//
// Photos and DB inserts intentionally do NOT happen here — the goal is to
// keep this endpoint short-lived so the client sees content as soon as
// possible.

// 21 recipes generated sequentially can run 90-180s of model output;
// 300s is Vercel's default function timeout — give the route headroom.
export const maxDuration = 300;

interface RequestBody {
  week_start?: string;
  include_snack?: boolean;
  include_dessert?: boolean;
  include_beverage?: boolean;
  dinners_only?: boolean;
  regenerate?: boolean;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as RequestBody | null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!body || (body.week_start != null && !isCalendarDate(body.week_start)))
    return Response.json({ error: "Select a valid week." }, { status: 400 });

  const [{ data: profile }, { data: pantry }, { data: recent }] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "nutrition_tracking, timezone, goal, protein_target, dietary_restrictions, allergies, disliked_foods, medical_conditions, active_programs, family_json",
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("pantry_items")
      .select("name")
      .eq("user_id", user.id)
      .gt("qty", 0)
      .or("expires_at.is.null,expires_at.gte.now")
      .limit(60),
    supabase
      .from("recipes")
      .select("name")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const userProgramIds = (profile as { active_programs?: string[] | null } | null)?.active_programs ?? [];
  if (!profile) return Response.json({ error: "Household settings unavailable." }, { status: 503 });
  const diners = selectDiners(profile);
  const family = ((profile as { family_json?: FamilyMember[] | null } | null)?.family_json ?? []).filter(
    (f) => f.name && f.name.trim().length > 0,
  );

  const programContext = buildProgramContext({
    userProgramIds,
    members: family,
  });

  const householdAllergies = Array.from(
    new Set([...(profile?.allergies ?? []), ...family.flatMap((f) => f.allergies ?? [])]),
  );
  const householdDislikes = Array.from(
    new Set([...(profile?.disliked_foods ?? []), ...family.flatMap((f) => f.disliked_foods ?? [])]),
  );
  const householdMedical = Array.from(
    new Set([...(profile?.medical_conditions ?? []), ...family.flatMap((f) => f.medical_conditions ?? [])]),
  );

  const slots = selectedSlots(body);
  const requestedWeek =
    body?.week_start && isCalendarDate(body.week_start)
      ? body.week_start
      : dateInTimeZone(new Date(), normalizeTimeZone(profile?.timezone));
  const start = mondayOfWeek(requestedWeek);
  const dates = Array.from({ length: 7 }, (_, index) => addDays(start, index));

  const { data: occupied, error: planError } = await supabase
    .from("meal_plan_entries")
    .select("id,date,slot,status")
    .eq("user_id", user.id)
    .gte("date", dates[0])
    .lte("date", dates[6])
    .in("slot", slots);
  if (planError) return Response.json({ error: "Couldn’t check your week." }, { status: 503 });
  const protectedIds = new Set<string>();
  if (body.regenerate && occupied?.length) {
    const { data: batches, error } = await supabase
      .from("cooking_batches")
      .select("plan_entry_id")
      .eq("user_id", user.id)
      .in(
        "plan_entry_id",
        occupied.map((o) => o.id),
      );
    if (error) return Response.json({ error: "Couldn’t confirm cooked meals." }, { status: 503 });
    for (const batch of batches ?? []) protectedIds.add(batch.plan_entry_id);
  }
  const existing = (occupied ?? [])
    .filter((r) => !body.regenerate || r.status !== "planned" || protectedIds.has(r.id))
    .map((r) => ({ date: r.date as string, slot: r.slot as PlanSlot }));
  if (existing.length === dates.length * slots.length)
    return Response.json(
      { error: "Every selected slot is already filled. No new meals were generated." },
      { status: 409 },
    );
  const quota = await checkAiQuota(supabase, user.id);
  if (!quota.ok && quota.response) return quota.response;

  // useObject concatenates a JSON *text* stream and parsePartialJsons it.
  // streamObject / Output.object send xAI json_schema (strict). That path
  // either buffers the whole 21-recipe blob or 400s; toTextStreamResponse
  // then swallows the error and the client sees an empty 200 (0 meals).
  // Plain streamText emits `{ "meals": [` token-by-token. /save still
  // validates PlanWeekSchema.
  //
  // Do not pass abortSignal: req.signal — Next.js can abort the incoming
  // Request when this handler returns the streaming Response.
  const modelId = getModelId("bulk");
  const provider = getProviderId();
  console.info("plan-week/preview", { model: modelId, role: "bulk", provider });
  const result = streamText({
    model: getModel("bulk"),
    // Disable search for the bulk plan generator. With auto-search the
    // model issues a search per recipe BEFORE streaming any tokens, which
    // can stack 60+ seconds of dead time. The photo chain still has Pexels
    // + Wikimedia Commons as fast/free fallbacks.
    // reasoningEffort none: grok-4.3 otherwise thinks before the first
    // JSON token and blows the 300s budget.
    providerOptions: getProviderOptions({
      disableSearch: true,
      reasoningEffort: "none",
      modelId,
    }),
    ...getModelOpts(),
    prompt: planWeekPrompt({
      week_dates: dates,
      slots,
      existing,
      ...nutritionContext(profile),
      dietary_restrictions: diners.dietary_restrictions,
      household_allergies: householdAllergies,
      household_dislikes: householdDislikes,
      household_medical: householdMedical,
      pantry_hints: (pantry ?? [])
        .map((p: { name: string }) => p.name)
        .filter((name) => !conflicts(name, diners).length),
      recent_recipe_names: (recent ?? []).map((r: { name: string }) => r.name),
      household_size: 1 + family.length,
      active_program_context: programContext,
      family: family.map((f) => ({
        name: f.name,
        age: f.age,
        dietary_restrictions: f.dietary_restrictions ?? [],
        allergies: f.allergies ?? [],
        disliked_foods: f.disliked_foods ?? [],
        medical_conditions: f.medical_conditions ?? [],
        portion_modifier: f.portion_modifier,
        notes: f.notes,
      })),
    }),
  });

  return weekPlanTextStreamResponse({
    fullStream: result.fullStream,
    headers: { "X-Hestia-Model": modelId, "X-Hestia-Provider": provider },
    modelId,
    provider,
  });
}

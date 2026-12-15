import { nutritionContext } from "@/lib/ai/nutrition-context";
import { NextResponse, type NextRequest } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getProviderOptions } from "@/lib/ai/provider";
import { selectDiners, conflicts, suggestionConflicts } from "@/lib/recipes/diners";
import { SundayPrepSchema, sundayPrepPrompt } from "@/lib/ai/prompts/sunday-prep";

export const maxDuration = 30;

const Body = z.object({
  user_request: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const json = await req.json().catch(() => ({}));
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [{ data: profile }, { data: pantry }] = await Promise.all([
    supabase
      .from("profiles")
      .select("nutrition_tracking, goal, protein_target, dietary_restrictions, allergies, family_json")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("pantry_items")
      .select("name")
      .eq("user_id", user.id)
      .gt("qty", 0)
      .or("expires_at.is.null,expires_at.gte.now")
      .limit(40),
  ]);

  try {
    if (!profile)
      return NextResponse.json({ error: "Unable to read household exclusions." }, { status: 503 });
    const diners = selectDiners(profile);
    const model = getModel("fast");
    const quota = await checkAiQuota(supabase, user.id);
    if (!quota.ok && quota.response) return quota.response;
    const { object } = await generateObject({
      model,
      providerOptions: getProviderOptions({ disableSearch: true }),
      schema: SundayPrepSchema,
      prompt: sundayPrepPrompt({
        ...nutritionContext(profile),
        dietary_restrictions: diners.dietary_restrictions,
        allergies: diners.allergies,
        pantry_hints: (pantry ?? [])
          .map((p: { name: string }) => p.name)
          .filter((name) => !conflicts(name, diners).length),
        user_request: parsed.data.user_request,
      }),
    });
    const blocked = suggestionConflicts(object, diners);
    if (blocked.length)
      return NextResponse.json(
        { error: "This plan mentions " + blocked.join(", ") + ". Check household exclusions and try again." },
        { status: 422 },
      );
    return NextResponse.json(object);
  } catch {
    return NextResponse.json(
      { error: "Prep planning is unavailable. Check your AI configuration and try again." },
      { status: 500 },
    );
  }
}

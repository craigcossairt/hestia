import { NextResponse, type NextRequest } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getProviderOptions } from "@/lib/ai/provider";
import { selectDiners, conflicts, filterSwaps } from "@/lib/recipes/diners";
import { substitutionPrompt, SubstitutionsSchema } from "@/lib/ai/prompts/recipe";

const Body = z.object({
  ingredient: z.string().min(1),
  diners: z.array(z.string().min(1).max(100)).min(1).max(40).optional(),
  recipe_name: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const json = await req.json().catch(() => null);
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
      .select("dietary_restrictions,allergies,disliked_foods,family_json")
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

  if (!profile)
    return NextResponse.json({ error: "Could not check your household. Try again." }, { status: 503 });
  let diners;
  try {
    diners = selectDiners(profile, parsed.data.diners);
  } catch {
    return NextResponse.json({ error: "Refresh and choose who is eating." }, { status: 409 });
  }
  try {
    const model = getModel("fast");
    const quota = await checkAiQuota(supabase, user.id);
    if (!quota.ok && quota.response) return quota.response;
    const { object } = await generateObject({
      model,
      providerOptions: getProviderOptions({ disableSearch: true }),
      schema: SubstitutionsSchema,
      prompt: substitutionPrompt({
        ingredient: parsed.data.ingredient,
        recipe_name: parsed.data.recipe_name,
        pantry_hints: (pantry ?? []).map((p) => p.name).filter((name) => !conflicts(name, diners).length),
        ...diners,
      }),
    });
    return NextResponse.json({ options: filterSwaps(object.options, diners), checked: diners });
  } catch {
    return NextResponse.json(
      { error: "Swaps are unavailable. Check your AI configuration or try again later." },
      { status: 500 },
    );
  }
}

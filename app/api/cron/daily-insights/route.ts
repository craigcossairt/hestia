import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { generateText } from "ai";
import { createAdminClient } from "@/lib/supabase/admin";
import { getModel } from "@/lib/ai/provider";
import { insightPrompt } from "@/lib/ai/prompts/insight";
import { isEmailAllowed } from "@/lib/auth/allowlist";
import { dateInTimeZone, dayBoundsUtc, normalizeTimeZone } from "@/lib/dates";
import { nutritionContext } from "@/lib/ai/nutrition-context";

export const maxDuration = 60;
export const runtime = "nodejs";

function bearerMatches(authHeader: string | null, secret: string): boolean {
  if (!authHeader?.startsWith("Bearer ")) return false;
  const token = authHeader.slice("Bearer ".length);
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// Vercel Cron hits this once a day. For each onboarded user that doesn't
// already have a fresh insight today, generate one with prompt #8 (Noom-
// style behavioural nudge). Authenticated via the CRON_SECRET env var that
// Vercel passes as Bearer token. proxy.ts treats /api/cron as public so
// the request reaches this handler without a Supabase session.
export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 },
    );
  }
  if (!bearerMatches(req.headers.get("authorization"), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();

  // Pull every onboarded user.
  const { data: profiles, error: profilesErr } = await admin
    .from("profiles")
    .select(
      "id, name, goal, kcal_target, protein_target, dietary_restrictions, timezone, nutrition_tracking",
    )
    .not("onboarded_at", "is", null);
  if (profilesErr) {
    return NextResponse.json({ error: profilesErr.message }, { status: 500 });
  }

  type Profile = {
    id: string;
    name: string | null;
    goal: string | null;
    kcal_target: number | null;
    protein_target: number | null;
    dietary_restrictions: string[];
    timezone: string;
    nutrition_tracking: boolean;
  };
  let model;
  try {
    model = getModel("fast");
  } catch {
    return NextResponse.json(
      { error: "AI provider not configured" },
      { status: 500 },
    );
  }

  const results: Array<{ user_id: string; status: string; error?: string }> = [];

  for (const profile of (profiles ?? []) as Profile[]) {
    if (process.env.SIGNUP_ALLOWLIST?.trim()) {
      const { data, error } = await admin.auth.admin.getUserById(profile.id);
      if (error || !data.user || !isEmailAllowed(data.user.email)) {
        results.push({ user_id: profile.id, status: "skipped:not_allowed" });
        continue;
      }
    }
    const timezone = normalizeTimeZone(profile.timezone);
    const bounds = dayBoundsUtc(dateInTimeZone(new Date(), timezone), timezone);
    const todayStart = bounds.start;
    const nutrition = nutritionContext(profile);

    // Skip if today already has a daily_spot insight.
    const { data: existing } = await admin
      .from("insights")
      .select("id")
      .eq("user_id", profile.id)
      .eq("kind", "daily_spot")
      .gte("created_at", todayStart)
      .lt("created_at", bounds.end)
      .limit(1)
      .maybeSingle();
    if (existing) {
      results.push({ user_id: profile.id, status: "skipped:already_today" });
      continue;
    }

    // Hydrate context: today's logs + near-expiry pantry items.
    const [{ data: logs }, { data: pantry }] = await Promise.all([
      admin
        .from("meal_logs")
        .select("custom_name, kcal, protein, recipes:recipe_id(name)")
        .eq("user_id", profile.id)
        .gte("logged_at", todayStart)
        .lt("logged_at", bounds.end)
        .is("family_member_id", null)
        .order("logged_at", { ascending: false }),
      admin
        .from("pantry_items")
        .select("name, expires_at")
        .eq("user_id", profile.id)
        .not("expires_at", "is", null)
        .lte(
          "expires_at",
          new Date(Date.now() + 4 * 86400_000).toISOString(),
        )
        .limit(8),
    ]);

    type LogRow = {
      custom_name: string | null;
      kcal: number | null;
      protein: number | null;
      recipes: { name: string } | null;
    };
    const recentMeals = ((logs ?? []) as unknown as LogRow[])
      .map((l) => l.recipes?.name ?? l.custom_name ?? "")
      .filter(Boolean).slice(0, 6);
    const totals = ((logs ?? []) as unknown as LogRow[]).reduce(
      (acc, l) => ({
        kcal: acc.kcal + (l.kcal ?? 0),
        protein: acc.protein + (l.protein ?? 0),
      }),
      { kcal: 0, protein: 0 },
    );
    const pantryHighlights = (pantry ?? [])
      .map((p: { name: string }) => p.name)
      .slice(0, 6);

    try {
      const { text } = await generateText({
        model,
        prompt: insightPrompt({
          name: profile.name,
          nutrition_tracking: nutrition.nutrition_tracking,
          goal: nutrition.goal,
          kcalTarget: nutrition.kcal_target,
          kcalLoggedToday: ((logs ?? []) as unknown as LogRow[]).some((log) => log.kcal == null) ? null : totals.kcal,
          proteinTarget: nutrition.protein_target,
          proteinLoggedToday: ((logs ?? []) as unknown as LogRow[]).some((log) => log.protein == null) ? null : totals.protein,
          recentMeals,
          pantryHighlights,
        }),
      });
      await admin.from("insights").insert({
        user_id: profile.id,
        kind: "daily_spot",
        body: text.trim(),
      });
      results.push({ user_id: profile.id, status: "generated" });
    } catch (err) {
      results.push({
        user_id: profile.id,
        status: "error",
        error: (err as Error).message,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    processed: results.length,
    summary: results.reduce<Record<string, number>>((acc, r) => {
      acc[r.status] = (acc[r.status] ?? 0) + 1;
      return acc;
    }, {}),
    results,
  });
}

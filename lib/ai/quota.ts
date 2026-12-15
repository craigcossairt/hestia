import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { hasAIProvider } from "./configured";

// Count AI requests per user and database day. Individual requests can
// involve multiple model calls, searches and photo lookups.
const DEFAULT_DAILY_LIMIT = 100;

function getDailyLimit(): number {
  const raw = process.env.AI_DAILY_LIMIT_PER_USER;
  if (!raw) return DEFAULT_DAILY_LIMIT;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DAILY_LIMIT;
}

export interface QuotaResult {
  ok: boolean;
  used: number;
  limit: number;
  // When ok=false, an already-built NextResponse the route can return
  // directly. Saves the route from constructing the 429 body itself.
  response?: NextResponse;
}

// Increments the user's daily counter (atomic via the security-definer
// SQL function) and returns whether they're under the limit. Routes
// should call this immediately after the auth check and before any
// AI work / DB writes.
//
// A failed quota read pauses paid AI work while the rest of the app remains usable.
export async function checkAiQuota(supabase: SupabaseClient, userId: string): Promise<QuotaResult> {
  const limit = getDailyLimit();
  if (!hasAIProvider()) {
    return {
      ok: false,
      used: 0,
      limit,
      response: NextResponse.json(
        {
          error:
            "AI isn’t set up for this household. You can still add recipes by hand, plan meals and cook.",
        },
        { status: 503 },
      ),
    };
  }
  let used: number;
  try {
    const { data, error } = await supabase.rpc("increment_daily_ai_usage", {
      p_user_id: userId,
    });
    if (error) throw error;
    if (typeof data !== "number" || !Number.isFinite(data)) throw new Error("Invalid quota response");
    used = data;
  } catch (err) {
    console.warn("ai-quota: increment failed", err);
    return {
      ok: false,
      used: 0,
      limit,
      response: NextResponse.json(
        { error: "AI is temporarily unavailable. Your saved meals are still available. Try again shortly." },
        { status: 503 },
      ),
    };
  }

  if (used > limit) {
    return {
      ok: false,
      used,
      limit,
      response: NextResponse.json(
        {
          error: `Daily AI limit reached (${limit} calls). Resets at midnight UTC.`,
          used,
          limit,
        },
        { status: 429 },
      ),
    };
  }

  return { ok: true, used, limit };
}

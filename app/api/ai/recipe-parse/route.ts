import { NextResponse, type NextRequest } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { extractRecipes } from "@/lib/recipes/structured-recipe";
import { safeFetchUrl } from "@/lib/http/safe-fetch";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getModelOpts, getProviderOptions } from "@/lib/ai/provider";
import { transcription } from "@/lib/recipes/capture";
import { parseRecipeFromUrlPrompt, TranscriptionSchema } from "@/lib/ai/prompts/recipe";

const Body = z.object({ url: z.string().url().max(5000), useAI: z.boolean().default(false) });

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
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

    let html = "";
    try {
      const res = await safeFetchUrl(parsed.data.url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Hestia recipe parser; contact: support@hestia.local)",
          Accept: "text/html",
        },
        timeoutMs: 10_000,
        maxBytes: 2_000_000,
        contentTypes: ["text/html", "application/xhtml+xml"],
      });
      if (!res.ok) {
        // Friendlier per-status messages so the modal doesn't surface
        // bare codes like "Gone" or "Forbidden".
        const friendly =
          res.status === 410
            ? "That recipe page is gone — the site removed it. Try a different URL."
            : res.status === 404
              ? "Couldn't find that page (404). Double-check the URL."
              : res.status === 403 || res.status === 401
                ? "That site blocked the request. Try a different recipe source."
                : res.status === 429
                  ? "That site is rate-limiting requests. Try again in a minute."
                  : res.status >= 500
                    ? "The recipe site is having issues right now. Try again later."
                    : `Couldn't fetch the page (${res.status} ).`;
        return NextResponse.json({ error: friendly }, { status: 422 });
      }
      html = await res.text();
    } catch (err) {
      const msg = (err as Error).message;
      const friendly = /timeout|aborted/i.test(msg)
        ? "The recipe page took too long to load. Try again, or pick a faster source."
        : /enotfound|getaddrinfo/i.test(msg)
          ? "Couldn't reach that domain. Check the URL is correct."
          : `Couldn't fetch the page: ${msg}`;
      return NextResponse.json({ error: friendly }, { status: 422 });
    }

    const { recipes, text, image } = extractRecipes(html, parsed.data.url);
    if (recipes.length || !parsed.data.useAI) {
      return NextResponse.json({ recipes, excerpt: recipes.length ? "" : text, usedAI: false });
    }
    const quota = await checkAiQuota(supabase, user.id);
    if (!quota.ok && quota.response) return quota.response;
    let object;
    try {
      const result = await generateObject({
        model: getModel("fast"),
        schema: TranscriptionSchema,
        // Disable xAI's auto live-search for this route. We already
        // have the page's HTML, so search is at best wasted budget and
        // at worst a source of opaque errors (xAI's search subsystem
        // has been known to surface "Gone" / "503" type errors when a
        // searched host blocks its crawler — those bubble up as the
        // generateObject error message even though our own fetch
        // returned 200).
        providerOptions: getProviderOptions({ disableSearch: true }),
        ...getModelOpts(),
        prompt: parseRecipeFromUrlPrompt({
          url: parsed.data.url,
          htmlExcerpt: text,
        }),
      });
      object = transcription(result.object, "url");
    } catch (err) {
      // Log the full error server-side so future failures are
      // diagnosable from Vercel logs (the user only sees the friendly
      // message). Categorise into something actionable when we can.
      const e = err as Error & { name?: string; cause?: unknown };
      console.error("recipe-parse failed", {
        name: e.name,
        message: e.message,
        cause: e.cause,
      });
      const lower = (e.message || "").toLowerCase();
      const friendly =
        lower.includes("zod") || lower.includes("schema") || lower.includes("validation")
          ? "Hestia couldn't read this page as a recipe — the page layout might be too unusual. Try a simpler recipe URL."
          : lower.includes("timeout") || lower.includes("timed out")
            ? "The model took too long to parse this page. Try again."
            : lower.includes("rate") || lower.includes("429")
              ? "The model is rate-limited right now. Try again in a minute."
              : `Couldn't parse the page: ${e.message || "unknown error"}.`;
      return NextResponse.json({ error: friendly }, { status: 500 });
    }

    return NextResponse.json({
      recipes: [{ ...object, source_url: parsed.data.url, image_url: image }],
      excerpt: text,
      usedAI: true,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Server error: ${(err as Error).message ?? "unknown"}` },
      { status: 500 },
    );
  }
}

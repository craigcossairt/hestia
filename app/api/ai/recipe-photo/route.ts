// Recipe import from a photo (cookbook page, magazine clipping,
// restaurant menu, screenshot). Vision model + the photo-specific
// prompt that already lives in lib/ai/prompts/recipe.ts.
//
// Save the transcription before any optional photo enrichment.

import { NextResponse, type NextRequest } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkAiQuota } from "@/lib/ai/quota";
import { getModel, getModelOpts, getProviderOptions, getModelId } from "@/lib/ai/provider";
import { sourcePhoto } from "@/lib/recipes/capture-schema";
import { transcription } from "@/lib/recipes/capture";
import { TranscriptionSchema, parseRecipeFromPhotoPrompt } from "@/lib/ai/prompts/recipe";

export const maxDuration = 60;

const Body = z.object({
  // data URL like "data:image/jpeg;base64,...."
  image_data_url: sourcePhoto,
});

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

    const quota = await checkAiQuota(supabase, user.id);
    if (!quota.ok && quota.response) return quota.response;

    let object;
    try {
      const result = await generateObject({
        model: getModel("vision"),
        schema: TranscriptionSchema,
        // Search would re-fetch any URLs the AI sees in the image. For
        // a cookbook page that's pointless — disable so we don't burn
        // search budget or surface opaque "Gone" errors from blocked
        // crawls.
        providerOptions: getProviderOptions({
          disableSearch: true,
          modelId: getModelId("vision"),
        }),
        ...getModelOpts(),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: parseRecipeFromPhotoPrompt() },
              { type: "image", image: parsed.data.image_data_url },
            ],
          },
        ],
      });
      object = transcription(result.object, "photo");
    } catch (err) {
      const e = err as Error;
      console.error("recipe-photo failed", {
        name: e.name,
        message: e.message,
      });
      const lower = (e.message || "").toLowerCase();
      const friendly =
        lower.includes("zod") || lower.includes("schema")
          ? "Hestia couldn't read this image as a recipe. Try a clearer photo with the full ingredients + steps visible."
          : lower.includes("timeout")
            ? "The model took too long. Try a smaller image."
            : lower.includes("rate") || lower.includes("429")
              ? "The model is rate-limited right now. Try again in a minute."
              : `Couldn't read the photo: ${e.message || "unknown error"}.`;
      return NextResponse.json({ error: friendly }, { status: 500 });
    }

    return NextResponse.json(object);
  } catch (err) {
    return NextResponse.json(
      { error: `Server error: ${(err as Error).message ?? "unknown"}` },
      { status: 500 },
    );
  }
}

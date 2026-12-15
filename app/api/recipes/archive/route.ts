import { appOrigin } from "@/lib/http/app-origin";
import { type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { safeFetchUrl } from "@/lib/http/safe-fetch";
import { getViewer } from "@/lib/supabase/viewer";
import { ARCHIVE_LIMIT, checkedRecord, packRecipe, restoreBody } from "@/lib/recipes/archive";
import type { Recipe } from "@/lib/types/database";

const uuid = z.string().uuid();
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
async function photo(src: string | null, linked: boolean, viewer: Awaited<ReturnType<typeof getViewer>>) {
  if (!src || !viewer.user) return null;
  if (src.startsWith("/api/recipes/photos/")) {
    const { data, error } = await viewer.supabase
      .from("recipe_dishes")
      .select("dish")
      .eq("user_id", viewer.user.id)
      .eq("id", src.slice(src.lastIndexOf("/") + 1))
      .maybeSingle();
    if (error || !data?.dish) throw new Error("Could not read the photo.");
    return data.dish as string;
  }
  try {
    const url = new URL(src),
      prefix = "/storage/v1/object/public/recipe-photos/";
    let bytes: Buffer, type: string;
    if (
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      url.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin &&
      url.pathname.startsWith(prefix + viewer.user.id + "/")
    ) {
      const { data } = await viewer.supabase.storage
        .from("recipe-photos")
        .download(decodeURIComponent(url.pathname.slice(prefix.length)));
      if (!data || data.size > 1740000) return null;
      type = data.type;
      bytes = Buffer.from(await data.arrayBuffer());
    } else {
      if (!linked) return null;
      const image = await safeFetchUrl(src, { contentTypes: imageTypes, maxBytes: 1740000, timeoutMs: 5000 });
      if (!image.ok) return null;
      type = image.headers.get("content-type")?.split(";")[0].trim() ?? "";
      bytes = image.bytes();
    }
    return bytes.length && imageTypes.includes(type)
      ? "data:" + type + ";base64," + bytes.toString("base64")
      : null;
  } catch {
    return null;
  }
}
export async function GET(req: NextRequest) {
  const viewer = await getViewer();
  const { supabase, user } = viewer;
  if (!user) return json({ error: "Sign in to export." }, 401);
  const query = req.nextUrl.searchParams;
  const id = query.get("id"),
    after = query.get("after");
  if (!id) {
    if (after && !uuid.safeParse(after).success) return json({ error: "Invalid page." }, 400);
    const { data, error } = await supabase.rpc("recipe_archive_index", { p_after: after });
    return error
      ? json({ error: "Couldn’t read the recipe list." }, 503)
      : json({ items: data, owner: user.id });
  }
  if (
    !uuid.safeParse(id).success ||
    !uuid.safeParse(query.get("revision")).success ||
    query.get("owner") !== user.id
  )
    return json({ error: "Check the signed-in account and try again." }, 409);
  const [row, scan, saved, stepPhotos] = await Promise.all([
    supabase.from("recipes").select("*").eq("id", id).eq("revision", query.get("revision")).maybeSingle(),
    supabase
      .from("recipe_originals")
      .select("photo_data")
      .eq("user_id", user.id)
      .eq("recipe_id", id)
      .maybeSingle(),
    supabase
      .from("saved_recipes")
      .select("recipe_id")
      .eq("user_id", user.id)
      .eq("recipe_id", id)
      .maybeSingle(),
    supabase
      .from("recipe_dishes")
      .select("step_id,dish")
      .eq("recipe_id", id)
      .eq("user_id", user.id)
      .neq("step_id", ""),
  ]);
  if (
    !row.data ||
    row.error ||
    scan.error ||
    stepPhotos.error ||
    saved.error ||
    (!row.data.owner_id && !saved.data)
  )
    return json({ error: "Library changed. Refresh and try again." }, 409);
  const recipe = row.data as Recipe;
  try {
    const dish = await photo(recipe.photo_url, query.get("linked") === "1", viewer);
    const record = packRecipe(recipe, {
      photo: dish,
      stepPhotos: (stepPhotos.data ?? []).map((p) => ({ step: p.step_id, photo: p.dish })),
      scan: scan.data?.photo_data,
      notes: query.get("notes") === "1",
      saved: !!saved.data,
    });
    return json(checkedRecord(record));
  } catch {
    return json({ error: "Couldn’t package " + recipe.name + ". Check its source, yield and photo." }, 422);
  }
}
export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== appOrigin(req)) return json({ error: "Check site origin." }, 403);
  if (Number(req.headers.get("content-length")) > ARCHIVE_LIMIT + 500)
    return json({ error: "Entry too large." }, 413);
  const { supabase, user } = await getViewer();
  if (!user || req.headers.get("x-hestia-account") !== user.id)
    return json({ error: "Check your signed-in account." }, 409);
  const parsed = restoreBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid archive entry." }, 400);
  let record;
  try {
    record = checkedRecord(parsed.data.record);
  } catch {
    return json({ error: "Invalid recipe or chart." }, 400);
  }
  const { data, error } = await supabase.rpc("restore_recipe_copy", {
    p_archive: parsed.data.archive,
    p_record: record,
  });
  if (error)
    return json({ error: "Restore stopped at " + record.name + ". Retry this file to resume." }, 503);
  revalidatePath("/recipes", "layout");
  return json({ id: data });
}

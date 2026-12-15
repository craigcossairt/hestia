import { z } from "zod";
import { getViewer } from "@/lib/supabase/viewer";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getViewer();
  if (!user || !z.string().uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const { data } = await supabase
    .from("recipe_dishes")
    .select("dish")
    .eq("user_id", user.id)
    .eq("id", id)
    .maybeSingle();
  const match =
    typeof data?.dish === "string"
      ? /^data:(image\/(?:jpeg|png|webp|gif));base64,([\w+/]+={0,2})$/.exec(data.dish)
      : null;
  if (!match) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(Buffer.from(match[2], "base64")), {
    headers: {
      "Content-Type": match[1],
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

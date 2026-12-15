import { appOrigin } from "@/lib/http/app-origin";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { refreshTrip } from "@/lib/grocery/load-trip";
import { reconcileChecks } from "@/lib/grocery/trip";
import { isCalendarDate } from "@/lib/dates";
const Body = z.object({
  from: z.string().refine(isCalendarDate).optional(),
  ownerId: z.string().uuid(),
  changes: z
    .array(
      z.object({
        key: z.string().min(1).max(500),
        checked: z.boolean(),
        revision: z.number().int().nonnegative(),
      }),
    )
    .max(300),
});
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== appOrigin(request))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid checkoffs" }, { status: 400 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to sync" }, { status: 401 });
  if (parsed.data.ownerId !== user.id)
    return NextResponse.json({ error: "Account changed" }, { status: 409 });
  const sent = [...new Map(parsed.data.changes.map((change) => [change.key, change])).values()];
  // Old offline saves without a date have no stable trip or demand signature.
  let changes: typeof sent = [];
  if (sent.length && parsed.data.from) {
    try {
      const { list } = await refreshTrip(supabase, user.id, parsed.data.from);
      changes = reconcileChecks(list, sent).current;
    } catch {
      return NextResponse.json({ error: "Couldn’t check demand. Retry." }, { status: 503 });
    }
  }
  if (changes.length) {
    const { error } = await supabase.from("grocery_overrides").upsert(
      changes.map((change) => ({
        user_id: user.id,
        item_key: change.key,
        checked: change.checked,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "user_id,item_key" },
    );
    if (error) return NextResponse.json({ error: "Checkoffs were not saved. Retry." }, { status: 503 });
    revalidatePath("/shop");
  }
  return NextResponse.json(
    { ok: true, skipped: sent.filter((row) => !changes.includes(row)).map((row) => row.key) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

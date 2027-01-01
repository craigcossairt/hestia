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
        at: z.number().int().nonnegative().max(8.64e15).optional(),
      }),
    )
    .max(300),
});
/** The server's time, so a phone can tell whether its own clock is wrong. */
export async function GET(request: NextRequest) {
  void request.headers; // Reads the request, so the answer is never cached at build time.
  return NextResponse.json({ now: Date.now() }, { headers: { "Cache-Control": "private, no-store" } });
}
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
  const now = Date.now();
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
  let newer: { key: string; checked: boolean }[] = [];
  if (changes.length) {
    // Keeps whichever checkoff was made last, even if this phone synced late.
    const { data, error } = await supabase.rpc("sync_checkoffs", {
      p_changes: changes.map((change) => ({
        key: change.key,
        checked: change.checked,
        // Saves from before phones recorded a time count as made now.
        made_at: new Date(Math.min(change.at ?? now, now)).toISOString(),
      })),
    });
    if (error) return NextResponse.json({ error: "Checkoffs were not saved. Retry." }, { status: 503 });
    const mine = new Map(changes.map((change) => [change.key, change.checked]));
    newer = ((data ?? []) as { item_key: string; checked: boolean }[])
      .filter((row) => row.checked !== mine.get(row.item_key))
      .map((row) => ({ key: row.item_key, checked: row.checked }));
    revalidatePath("/shop");
  }
  return NextResponse.json(
    { ok: true, newer, skipped: sent.filter((row) => !changes.includes(row)).map((row) => row.key) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

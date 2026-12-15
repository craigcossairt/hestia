import type { ThemeMode } from "@/lib/types/database";
import { AppShell } from "@/components/shell/app-shell";
import { PlanStalePrompt } from "@/components/plan/plan-stale-prompt";
import { getAppearance } from "@/lib/supabase/viewer";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { readPlanStaleHintCookie } from "@/lib/plans/staleness";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let user: { name: string | null; email: string } | null = null;
  let theme: ThemeMode = "system";
  let pinInventory = false;

  if (isSupabaseConfigured()) {
    try {
      const { user: authUser, profile } = await getAppearance();
      if (authUser) {
        user = {
          name: profile?.name ?? null,
          email: authUser.email ?? "",
        };
        theme = profile?.theme_mode ?? "system";
        pinInventory = !!profile?.pin_inventory;
      }
    } catch {
      // unauthenticated — fine
    }
  }

  // Mounted globally so any mutating action that sets the cookie gets
  // its prompt rendered on the next page load (including after the
  // redirect that removeMember triggers). The dialog itself dismisses
  // + clears the cookie when the user picks an option.
  const planStaleHint = user ? await readPlanStaleHintCookie() : null;

  return (
    <AppShell user={user} theme={theme} pinInventory={pinInventory}>
      {children}
      {planStaleHint ? <PlanStalePrompt hint={planStaleHint} /> : null}
    </AppShell>
  );
}

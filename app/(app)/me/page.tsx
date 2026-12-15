import { TimingPanel } from "@/components/me/timing-panel";
import { RecipeArchive } from "@/components/me/recipe-archive";
import { HouseholdPreferences } from "@/components/me/household-preferences";
import Link from "next/link";
import { redirect } from "next/navigation";
import { H, Body, Btn, Label, Card, Mono } from "@/components/ds";
import { LogoutForm } from "@/components/shell/logout-form";
import { getViewer } from "@/lib/supabase/viewer";
import { ProfileSection } from "@/components/me/profile-section";
import { DietSection } from "@/components/me/diet-section";
import { HealthSection } from "@/components/me/health-section";
import { ScheduleSection } from "@/components/me/schedule-section";
import { AppearanceSection } from "@/components/me/appearance-section";
import { CookingSection } from "@/components/me/cooking-section";
import { KrogerSection } from "@/components/me/kroger-section";
import { NeverShopSection } from "@/components/me/never-shop-section";
import { WeightSection } from "@/components/me/weight-section";
import type { AccentPreset } from "@/lib/types/database";

export default async function MePage() {
  const { supabase, user } = await getViewer();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "name, sex, age, height_cm, weight_kg, activity, goal, kcal_target, protein_target, carbs_target, fat_target, dietary_restrictions, allergies, disliked_foods, medical_conditions, schedule_json, accent_preset, theme_mode, pin_inventory, auto_decrement_pantry, onboarded_at, preferred_kroger_location_id, preferred_kroger_location_name, preferred_kroger_zip, kroger_user_id, kroger_token_expires_at, usual_staples, never_shop_items, timezone, nutrition_tracking",
    )
    .eq("id", user.id)
    .maybeSingle();

  if (!profile?.onboarded_at) redirect("/onboard");

  // Best-effort: weight_logs table may not exist yet if migrations haven't been
  // run. Tolerate the failure — the WeightSection still renders for logging,
  // just without the recent list. Self-only logs (family_member_id is null).
  let recentWeights: Array<{ id: string; value_kg: number; logged_at: string }> = [];
  try {
    const { data } = await supabase
      .from("weight_logs")
      .select("id, value_kg, logged_at")
      .eq("user_id", user.id)
      .is("family_member_id", null)
      .order("logged_at", { ascending: false })
      .limit(5);
    recentWeights = data ?? [];
  } catch {
    // table doesn't exist yet — ignore
  }

  const schedule = (profile.schedule_json as {
    breakfast?: string;
    lunch?: string;
    dinner?: string;
  } | null) ?? { breakfast: "08:00", lunch: "12:30", dinner: "19:00" };

  return (
    <div className="px-6 md:px-12 py-8 md:py-12 max-w-2xl mx-auto flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Label>profile</Label>
        <H size="xl" as="h1">
          Me
        </H>
        <Body size="lg" dim>
          Edit anything below — Hestia uses it to compute targets and generate recipes. Manage household
          members on{" "}
          <Link href="/family" className="text-accent underline underline-offset-2">
            Family
          </Link>
          .
        </Body>
      </header>

      <AppearanceSection
        initialAccent={(profile.accent_preset as AccentPreset) ?? "dusk"}
        theme={profile.theme_mode ?? "system"}
        pinInventory={!!profile.pin_inventory}
      />
      <HouseholdPreferences
        timeZone={profile.timezone ?? "UTC"}
        nutritionTracking={profile.nutrition_tracking !== false}
      />

      <ProfileSection
        profile={{
          name: profile.name,
          sex: profile.sex,
          age: profile.age,
          height_cm: profile.height_cm,
          weight_kg: profile.weight_kg,
          activity: profile.activity,
          goal: profile.goal,
          kcal_target: profile.kcal_target,
          protein_target: profile.protein_target,
          carbs_target: profile.carbs_target,
          fat_target: profile.fat_target,
        }}
      />

      <WeightSection currentKg={profile.weight_kg} recent={recentWeights} />

      <DietSection
        initial={{
          dietary_restrictions: profile.dietary_restrictions ?? [],
          allergies: profile.allergies ?? [],
          disliked_foods: profile.disliked_foods ?? [],
        }}
      />

      <HealthSection initial={profile.medical_conditions ?? []} />

      <ScheduleSection
        initial={{
          breakfast: schedule.breakfast ?? "08:00",
          lunch: schedule.lunch ?? "12:30",
          dinner: schedule.dinner ?? "19:00",
        }}
      />

      <CookingSection initialAutoDecrement={profile.auto_decrement_pantry ?? false} />

      <div id="staples">
        <NeverShopSection initial={profile.usual_staples ?? []} staples />
      </div>
      <NeverShopSection
        initial={(profile as { never_shop_items?: string[] | null }).never_shop_items ?? []}
      />

      <RecipeArchive owner={user.id} />

      <KrogerSection
        initialLocationId={
          (profile as { preferred_kroger_location_id?: string | null }).preferred_kroger_location_id ?? null
        }
        initialLocationName={
          (profile as { preferred_kroger_location_name?: string | null }).preferred_kroger_location_name ??
          null
        }
        initialZip={(profile as { preferred_kroger_zip?: string | null }).preferred_kroger_zip ?? null}
        // Use the kroger_user_id when present, otherwise fall back to a
        // stable placeholder string so the UI can detect "connected"
        // without needing the Kroger user id specifically (the token
        // alone is enough — kroger_user_id is just for display).
        initialConnectedKrogerUserId={
          (profile as { kroger_token_expires_at?: string | null }).kroger_token_expires_at
            ? ((profile as { kroger_user_id?: string | null }).kroger_user_id ?? "connected")
            : null
        }
      />

      <TimingPanel />
      <Card className="p-6 flex flex-col gap-3">
        <Label accent>account</Label>
        <Body size="sm">
          Signed in as <Mono className="text-ink">{user.email}</Mono>.
        </Body>
        <LogoutForm>
          <Btn variant="outline" type="submit">
            sign out
          </Btn>
        </LogoutForm>
      </Card>
    </div>
  );
}

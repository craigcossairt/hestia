import { Suspense } from "react";
import { TonightPanel } from "@/components/today/tonight-panel";
import { dateInTimeZone, dayBoundsUtc, isCalendarDate, normalizeTimeZone } from "@/lib/dates";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { H, Body, Label, Mono, Ring, Bar } from "@/components/ds";
import { portionsLabel } from "@/lib/recipes/amount";
import { intake } from "@/lib/nutrition/coverage";
import { preferences, type TonightPreferences, type TonightSlot } from "@/lib/plans/tonight";
import { getViewer } from "@/lib/supabase/viewer";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import {
  EmptyMealCard,
  LoggedSlotCard,
  LogAnythingButton,
  PlannedMealCard,
  RemoveLogButton,
} from "@/components/today/meal-card";
import { MemberSwitcher } from "@/components/family/member-switcher";
import { DateNavigator } from "@/components/today/date-navigator";
import { Greeting } from "@/components/today/greeting";
import { getProgram } from "@/lib/programs";
import type { FamilyMember } from "@/lib/family";

const SLOTS = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"] as const;

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const viewAs = sp?.as ?? null;
  const now = new Date();
  let timeZone = "UTC";
  let date = sp?.date && isCalendarDate(sp.date) ? sp.date : dateInTimeZone(now, timeZone);
  let nutritionTracking = true;

  const { supabase, user } = isSupabaseConfigured() ? await getViewer() : { supabase: null, user: null };
  let prefs: TonightPreferences | undefined;
  let profile: {
    name: string | null;
    kcal_target: number | null;
    protein_target: number | null;
    carbs_target: number | null;
    fat_target: number | null;
    schedule_json: Record<string, string> | null;
  } | null = null;
  let userActiveProgramIds: string[] = [];
  let family: FamilyMember[] = [];
  type PlanRow = TonightSlot & {
    id: string;
    slot: string;
    servings_used: number | null;
    status: string;
    recipe_id: string | null;
    recipes: {
      name: string;
      kcal: number | null;
      protein: number | null;
      photo_url: string | null;
      nutrition_source: string;
    } | null;
  };
  let plan: PlanRow[] = [];
  type LogRow = {
    id: string;
    name: string | null;
    carbs: number | null;
    fat: number | null;
    portions: number | null;
    slot: string | null;
    kcal: number | null;
    protein: number | null;
    recipe_id: string | null;
  };
  let logs: LogRow[] = [];

  let viewedMember: FamilyMember | null = null;
  let viewedScopeLabel: string | null = null;

  if (user && supabase) {
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select(
        "name, kcal_target, protein_target, carbs_target, fat_target, schedule_json, onboarded_at, active_programs, family_json, timezone, nutrition_tracking,usual_staples,never_shop_items,allergies,disliked_foods,dietary_restrictions",
      )
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error("Could not load your household. Please retry.");
    timeZone = normalizeTimeZone(data?.timezone);
    date = sp?.date && isCalendarDate(sp.date) ? sp.date : dateInTimeZone(now, timeZone);
    nutritionTracking = data?.nutrition_tracking !== false;
    if (!data?.onboarded_at) redirect("/onboard");

    prefs = preferences(data);
    const familyRaw = (data?.family_json as FamilyMember[] | null | undefined) ?? [];
    family = familyRaw.filter((m) => m.name?.trim());

    if (viewAs && viewAs !== "self") {
      viewedMember = family.find((m) => m.id === viewAs) ?? null;
      if (viewedMember) viewedScopeLabel = `for ${viewedMember.name}`;
    }

    if (viewedMember) {
      profile = {
        name: viewedMember.name,
        kcal_target: viewedMember.kcal_target ?? null,
        protein_target: viewedMember.protein_target ?? null,
        carbs_target: viewedMember.carbs_target ?? null,
        fat_target: viewedMember.fat_target ?? null,
        schedule_json: (viewedMember.schedule_json as Record<string, string> | null) ?? null,
      };
    } else {
      profile = data;
    }
    userActiveProgramIds = (data as { active_programs?: string[] | null }).active_programs ?? [];

    const planned = !viewedMember
      ? supabase
          .from("scheduled_meal_cards")
          .select(
            "id,slot,status,recipe_id,is_leftover_of,batch_servings,servings_used,prepared,ingredients_json,recipes",
          )
          .eq("user_id", user.id)
          .eq("date", date)
      : null;
    const dayBounds = dayBoundsUtc(date, timeZone);
    let logQuery = supabase
      .from("logged_meal_cards")
      .select("id,name,slot,kcal,protein,carbs,fat,portions,recipe_id")
      .eq("user_id", user.id)
      .gte("logged_at", dayBounds.start)
      .lt("logged_at", dayBounds.end)
      .order("logged_at", { ascending: false });
    logQuery = viewedMember
      ? logQuery.eq("family_member_id", viewedMember.id)
      : logQuery.is("family_member_id", null);
    const [plans, { data: logRows, error: logError }] = await Promise.all([planned, logQuery]);
    if (plans?.error) throw new Error("Couldn’t load your plan for this day.");
    plan = (plans?.data ?? []) as unknown as PlanRow[];
    if (logError) throw new Error("Could not load your meals. Please retry.");
    logs = (logRows ?? []) as unknown as LogRow[];
  }
  const totals = intake(logs);
  const planned = plan.filter((p) => p.status === "planned" && p.recipes);
  const plannedKnown = planned.filter(
    (p) => p.recipes?.kcal != null && p.recipes.nutrition_source !== "unknown",
  ).length;
  const today = dateInTimeZone(now, timeZone);
  const isToday = date === today;
  if (viewedMember) nutritionTracking = Boolean(viewedMember.kcal_target);
  const name = profile?.name?.split(" ")[0] ?? "there";
  const kcalTarget = profile?.kcal_target ?? 0;
  const proteinTarget = profile?.protein_target ?? 0;
  const carbsTarget = profile?.carbs_target ?? 0;
  const fatTarget = profile?.fat_target ?? 0;
  const schedule = profile?.schedule_json ?? {
    breakfast: "08:00",
    lunch: "12:30",
    dinner: "19:00",
  };
  const planBySlot = Object.fromEntries(plan.map((p) => [p.slot, p])) as Record<
    (typeof SLOTS)[number],
    PlanRow | undefined
  >;

  const logBySlot: Partial<Record<(typeof SLOTS)[number], LogRow>> = {};
  for (const log of logs) {
    if (
      log.slot &&
      (SLOTS as readonly string[]).includes(log.slot) &&
      !logBySlot[log.slot as (typeof SLOTS)[number]]
    ) {
      logBySlot[log.slot as (typeof SLOTS)[number]] = log;
    }
  }

  // Active programs to surface in the header. When viewing a member, show
  // the programs assigned to them; otherwise the user's own.
  const activeProgramsForView = (viewedMember ? (viewedMember.active_programs ?? []) : userActiveProgramIds)
    .map((id) => getProgram(id))
    .filter((p): p is NonNullable<ReturnType<typeof getProgram>> => !!p);

  const headerName = viewedMember ? viewedMember.name : name;

  return (
    <div className="px-4 md:px-10 py-6 md:py-9 max-w-5xl mx-auto flex flex-col gap-6">
      {activeProgramsForView.length > 0 ? (
        <div className="flex items-center flex-wrap gap-2 -mb-4">
          <Sparkles size={14} strokeWidth={1.5} className="text-accent" />
          <span className="font-mono text-[10.5px] uppercase tracking-[1.4px] text-ink-3 mr-1">
            {viewedMember ? `${headerName}'s programs` : "Active"}
          </span>
          {activeProgramsForView.map((p) => (
            <Link
              key={p.id}
              href={`/programs/${p.id}`}
              className="flex items-center gap-2 px-2.5 py-1 rounded-full border border-accent bg-accent-tint hover:bg-[color-mix(in_oklab,var(--color-accent)_12%,transparent)] transition-colors"
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: p.hero_color }} />
              <span className="font-sans text-[12px] text-ink font-medium">{p.name}</span>
            </Link>
          ))}
        </div>
      ) : null}

      <header className="flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <DateNavigator date={date} today={today} timeZone={timeZone} />
          <MemberSwitcher
            selectedId={viewedMember?.id ?? null}
            members={family.map((m) => ({ id: m.id, name: m.name }))}
          />
        </div>
        <H size="xl" as="h1" className="text-[32px] leading-tight sm:text-[44px] [overflow-wrap:anywhere]">
          {!isToday ? (
            viewedMember ? (
              headerName
            ) : date > today ? (
              "Looking ahead"
            ) : (
              "Looking back"
            )
          ) : viewedMember ? (
            <>
              Today, <span className="text-accent">{headerName}</span>.
            </>
          ) : (
            <Greeting name={headerName} initialTime={now.getTime()} timeZone={timeZone} />
          )}
        </H>
      </header>

      {user && prefs && isToday && !viewedMember && (
        <Suspense
          fallback={
            <Body role="status" dim>
              Checking dinner…
            </Body>
          }
        >
          <TonightPanel
            userId={user.id}
            date={date}
            timeZone={timeZone}
            prefs={prefs}
            entry={planBySlot.dinner}
            nutrition={nutritionTracking}
          />
        </Suspense>
      )}
      {nutritionTracking && (
        <section className="grid gap-1">
          <Label>Logged intake</Label>
          <Body size="sm">
            {logs.length
              ? totals.kcal.known + " of " + logs.length + " logged meals have calorie values."
              : "No meals logged."}
            {!!logs.length && !totals.kcal.complete && " Only known amounts are included."}
          </Body>
          {planned.length > 0 && (
            <p className="text-sm text-ink-2">
              Still planned · {plannedKnown} of {planned.length} meals have calories per serving. These are
              excluded from intake.
            </p>
          )}
        </section>
      )}
      {nutritionTracking && kcalTarget > 0 ? (
        <section className="grid md:grid-cols-[auto_1fr] gap-10 items-center">
          <Ring
            value={Math.min(1, (totals.kcal.total ?? 0) / kcalTarget)}
            size={200}
            stroke={10}
            label={totals.kcal.total?.toLocaleString() ?? "—"}
            sub={
              totals.kcal.known && !totals.kcal.complete
                ? "known kcal"
                : `of ${kcalTarget.toLocaleString()} kcal`
            }
          />
          <div className="flex flex-col gap-4 w-full">
            <MacroRow label="protein" measure={totals.protein} target={proteinTarget} unit="g" />
            <MacroRow label="carbs" measure={totals.carbs} target={carbsTarget} unit="g" />
            <MacroRow label="fat" measure={totals.fat} target={fatTarget} unit="g" />
            {user ? (
              <div className="pt-2">
                <LogAnythingButton
                  date={date}
                  timeZone={timeZone}
                  familyMemberId={viewedMember?.id ?? null}
                  scopeLabel={viewedScopeLabel ?? undefined}
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <LogAnythingButton
            date={date}
            timeZone={timeZone}
            familyMemberId={viewedMember?.id ?? null}
            scopeLabel={viewedScopeLabel ?? undefined}
          />
          {!viewedMember && (
            <Link href="/me" className="text-sm text-accent underline">
              Set up optional nutrition targets
            </Link>
          )}
        </div>
      )}

      <section className="flex flex-col gap-4">
        <Label>
          {viewedMember ? `${headerName}'s meals` : isToday ? "Today’s meals" : "Meals for this day"}
        </Label>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4 items-start">
          {SLOTS.map((slot) => {
            const entry = planBySlot[slot];
            const logged = logBySlot[slot];
            const time = schedule[slot];
            if (entry?.recipes && entry.recipe_id) {
              return (
                <PlannedMealCard
                  key={slot}
                  planEntryId={entry.id}
                  date={date}
                  slot={slot}
                  time={time}
                  name={entry.recipes.name}
                  kcal={
                    nutritionTracking && entry.recipes.nutrition_source !== "unknown"
                      ? entry.recipes.kcal
                      : null
                  }
                  protein={
                    nutritionTracking && entry.recipes.nutrition_source !== "unknown"
                      ? entry.recipes.protein
                      : null
                  }
                  source={entry.recipes.nutrition_source}
                  leftover={!!entry.is_leftover_of}
                  reservedPortions={entry.servings_used}
                  prepared={entry.prepared}
                  status={entry.status as "planned" | "logged" | "skipped"}
                  recipeId={entry.recipe_id}
                  photoUrl={entry.recipes.photo_url}
                />
              );
            }
            if (logged) {
              return (
                <LoggedSlotCard
                  key={slot}
                  logId={logged.id}
                  slot={slot}
                  time={time}
                  name={logged.name ?? "logged meal"}
                  kcal={nutritionTracking ? logged.kcal : null}
                  protein={nutritionTracking ? logged.protein : null}
                />
              );
            }
            return (
              <EmptyMealCard
                key={slot}
                slot={slot}
                time={time}
                date={date}
                timeZone={timeZone}
                familyMemberId={viewedMember?.id ?? null}
                scopeLabel={viewedScopeLabel ?? undefined}
              />
            );
          })}
        </div>
      </section>

      {logs.length > 0 ? (
        <section className="flex flex-col gap-3">
          <Label>logged {isToday ? "today" : "that day"}</Label>
          <ul className="flex flex-col rounded-card border border-ink-l overflow-hidden bg-card">
            {logs.map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-ink-l/40 last:border-b-0"
              >
                <div className="flex flex-col flex-auto min-w-0 basis-36">
                  <Body size="sm" className="text-ink [overflow-wrap:anywhere]">
                    {log.name ?? "untitled meal"}
                  </Body>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3">
                    {log.slot ?? "unsorted"}
                    {log.portions ? " · " + portionsLabel(log.portions) : ""}
                  </span>
                </div>
                {nutritionTracking && (
                  <Mono className="text-ink-3 text-[12px]">
                    {log.kcal == null ? "Nutrition unknown" : `${log.kcal} kcal`}
                    {log.protein != null ? ` · ${log.protein}g protein` : ""}
                  </Mono>
                )}
                <RemoveLogButton logId={log.id} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!user ? (
        <section className="border border-dashed border-ink-l rounded-card p-6">
          <Body size="sm" dim>
            You&apos;re viewing the demo Today screen unauthenticated. Configure Supabase + sign in to see
            your real targets and meals.
          </Body>
        </section>
      ) : null}
    </div>
  );
}

function MacroRow({
  label,
  measure,
  target,
  unit,
}: {
  label: string;
  measure: ReturnType<typeof intake>["kcal"];
  target: number;
  unit: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between items-baseline">
        <Label>{label}</Label>
        <Mono className="text-ink-2 text-[12px]">
          {measure.total ?? "—"} {measure.total != null && !measure.complete ? "known" : ""}
          {target > 0 ? " / " + target : ""} {unit}
        </Mono>
      </div>
      {measure.complete && target > 0 && <Bar value={(measure.total ?? 0) / target} />}
    </div>
  );
}

import { addDays, dateInTimeZone, isCalendarDate, mondayOfWeek, normalizeTimeZone } from "@/lib/dates";
import Link from "next/link";
import { getDinners, type Dinner } from "@/lib/plans/dinners";
import { DinnerQueue } from "@/components/plan/dinner-queue";
import { H, Body, Label } from "@/components/ds";
import { getViewer } from "@/lib/supabase/viewer";
import { PlanGrid, type PlanCellEntry } from "@/components/plan/plan-grid";
import { GenerateWeekButton } from "@/components/plan/generate-week-button";
import { RefinePlanForm } from "@/components/plan/refine-plan-form";
import { WeekNavigator } from "@/components/plan/week-navigator";
import { inferSlotDefaults } from "@/lib/programs";
import type { Slot } from "@/lib/types/database";

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

// Slots always rendered as rows on the plan grid.
const BASE_SLOTS: Slot[] = ["breakfast", "lunch", "dinner"];
// Optional slots — rendered only when at least one entry exists for them
// in the current week.
const OPTIONAL_SLOTS: Slot[] = ["snack", "dessert", "beverage"];

function nextDays(start: string, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(start, i);
    const instant = new Date(date + "T12:00:00Z");
    return { date, weekday: WEEKDAY.format(instant).toLowerCase(), dayNum: String(instant.getUTCDate()) };
  });
}

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; refine?: string }>;
}) {
  const sp = await searchParams;
  const initialRefineText = sp?.refine?.trim() || undefined;
  const { supabase, user } = await getViewer();

  const { data: profileRow } = user
    ? await supabase
        .from("profiles")
        .select("active_programs,timezone,nutrition_tracking")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };
  const timeZone = normalizeTimeZone(profileRow?.timezone);
  const today = dateInTimeZone(new Date(), timeZone);
  const thisWeekStr = mondayOfWeek(today);
  const nutrition = profileRow?.nutrition_tracking === true;
  let dinners: Dinner[] = [];
  const start = sp?.week && isCalendarDate(sp.week) ? mondayOfWeek(sp.week) : thisWeekStr;
  const days = nextDays(start, 7);
  const dateRange = { from: days[0].date, to: days[6].date };
  const weekStartStr = start;
  const isCurrentWeek = weekStartStr === thisWeekStr;

  const entries: Record<string, Record<Slot, PlanCellEntry | undefined>> = {};
  const weekStats = { planned: 0, known: 0, dinners: 0, leftovers: 0 };
  const slotsWithEntries = new Set<Slot>();
  let userActivePrograms: string[] = [];
  // entry id → "Mon dinner — Sheet pan chicken" (for the Refine diff preview).
  const entryLabels: Record<string, string> = {};

  if (user) {
    userActivePrograms = (profileRow as { active_programs?: string[] | null } | null)?.active_programs ?? [];

    const [{ data, error }, flex] = await Promise.all([
      supabase
        .from("scheduled_meal_cards")
        .select("id,date,slot,status,recipe_id,batch_servings,cook_label,is_leftover_of,prepared,recipes")
        .eq("user_id", user.id)
        .gte("date", dateRange.from)
        .lte("date", dateRange.to),
      getDinners(supabase, user.id, start),
    ]);
    if (error) throw new Error("Unable to load this week’s plan.");
    dinners = flex;

    type Row = {
      id: string;
      date: string;
      slot: Slot;
      status: string;
      prepared: boolean;
      batch_servings: number | null;
      cook_label: string | null;
      recipe_id: string | null;
      is_leftover_of: string | null;
      recipes: {
        servings: number;
        nutrition_source: string;
        name: string;
        kcal: number | null;
        photo_url: string | null;
      } | null;
    };
    const rows = (data ?? []) as unknown as Row[];

    // Build a map of entry_id → "Mon dinner" for the leftover badge.
    const labelByEntryId = new Map<string, string>();
    for (const row of rows) {
      const dateLabel = new Date(`${row.date}T00:00:00Z`).toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: "UTC",
      });
      labelByEntryId.set(row.id, `${dateLabel.toLowerCase()} ${row.slot}`);
    }

    for (const row of rows) {
      const cell: PlanCellEntry | undefined =
        row.recipes && row.recipe_id
          ? {
              id: row.id,
              recipeId: row.recipe_id,
              recipeName: row.recipes.name,
              kcal: nutrition && row.recipes.nutrition_source !== "unknown" ? row.recipes.kcal : null,
              batch: row.batch_servings ?? row.recipes.servings,
              status: row.status,
              prepared: row.prepared,
              cook: row.cook_label,
              photoUrl: row.recipes.photo_url,
              leftoverOfLabel: row.is_leftover_of
                ? (labelByEntryId.get(row.is_leftover_of) ?? "a previous meal")
                : null,
            }
          : undefined;
      if (!entries[row.date]) entries[row.date] = {} as Record<Slot, PlanCellEntry | undefined>;
      entries[row.date][row.slot] = cell;
      slotsWithEntries.add(row.slot);
      if (cell && row.status !== "skipped") {
        weekStats.planned++;
        if (cell.kcal != null) weekStats.known++;
        if (row.slot === "dinner") weekStats.dinners++;
        if (row.is_leftover_of) weekStats.leftovers++;
      }
      const dateLabel = new Date(`${row.date}T00:00:00Z`).toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: "UTC",
      });
      entryLabels[row.id] = `${dateLabel.toLowerCase()} ${row.slot} — ${row.recipes?.name ?? "?"}`;
    }
  }

  // Render base slots always; show optional slots only when populated.
  const slots: Slot[] = [...BASE_SLOTS, ...OPTIONAL_SLOTS.filter((s) => slotsWithEntries.has(s))];
  const occupied = days.filter((d) => entries[d.date]?.dinner).map((d) => d.date);
  return (
    <div className="px-4 md:px-10 py-6 md:py-9 max-w-6xl mx-auto flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <Label>plan</Label>
          <WeekNavigator weekStart={weekStartStr} currentMonday={thisWeekStr} />
        </div>
        <div className="flex gap-3 justify-between items-center flex-wrap">
          <H size="xl" as="h1">
            {isCurrentWeek ? "Plan" : start < thisWeekStr ? "Past week" : "Week ahead"}
          </H>
          <Link className="kitchen-action kitchen-primary" href={"/shop?week=" + start}>
            Shop this week
          </Link>
        </div>
        <Body dim>
          {weekStats.dinners} of 7 dinners scheduled · {weekStats.leftovers} leftover{" "}
          {weekStats.leftovers === 1 ? "meal" : "meals"}
          {nutrition && weekStats.planned > 0
            ? " · " + weekStats.known + " of " + weekStats.planned + " meals have calories per serving"
            : ""}
        </Body>
      </header>
      {user && <DinnerQueue key={start} {...{ today, occupied, nutrition, week: start, dinners }} />}
      <PlanGrid
        key={weekStartStr}
        nutrition={nutrition}
        today={today}
        days={days}
        entries={entries}
        slots={slots}
      />
      {user ? (
        <GenerateWeekButton
          weekStart={weekStartStr}
          inferredDefaults={inferSlotDefaults(userActivePrograms)}
        />
      ) : null}

      {user ? (
        <RefinePlanForm
          weekStart={weekStartStr}
          entryLabels={entryLabels}
          hasEntries={weekStats.planned > 0}
          initialRefineText={initialRefineText}
        />
      ) : null}
    </div>
  );
}

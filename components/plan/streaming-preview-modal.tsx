"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { experimental_useObject as useObject } from "@ai-sdk/react";
import { Sparkles, Check } from "lucide-react";
import { Dialog, H, Body, Btn, Label, Mono } from "@/components/ds";
import { checkLabel } from "@/lib/recipes/diners";
import { chooseMeals, selectedSlots, toggleChoice } from "@/lib/plans/selection";
import { PlanWeekSchema, type PlanWeekResult } from "@/lib/ai/prompts/plan-week";
import { cloneStreamedMeals, reviewableMeals } from "@/lib/plan/week-plan-result";
import { FIRST_MEAL_STALL_SECONDS, STALLED_WEEK_STREAM_MESSAGE } from "@/lib/plan/week-stream-watch";
import { cn } from "@/lib/utils";

interface StreamingPreviewModalProps {
  open: boolean;
  onClose: () => void;
  weekStart?: string;
  dinnersOnly: boolean;
  includeSnack: boolean;
  includeDessert: boolean;
  includeBeverage: boolean;
  regenerate: boolean;
}

type Phase = "streaming" | "review" | "saving" | "done" | "error";

const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack", "dessert", "beverage"] as const;

const DAY_FMT = new Intl.DateTimeFormat("en-US", { weekday: "short" });

export function StreamingPreviewModal(props: StreamingPreviewModalProps) {
  return props.open ? <StreamingPreviewSession {...props} /> : null;
}
function StreamingPreviewSession({
  open,
  onClose,
  weekStart,
  includeSnack,
  dinnersOnly,
  includeDessert,
  includeBeverage,
  regenerate,
}: StreamingPreviewModalProps) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("streaming");
  const [preview, setPreview] = useState<PlanWeekResult | null>(null);
  const [chosen, setChosen] = useState(new Set<number>());
  const [error, setError] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<{
    created: number;
    skipped: number;
  } | null>(null);
  const submittedRef = useRef(false);
  const savedRef = useRef(false);
  const [retryDraft, setRetryDraft] = useState<unknown | null>(null);
  const requestIdRef = useRef<string | null>(null);
  // AbortController for the /save fetch. Closing the modal mid-save used
  // to leave the request running for up to 5min on the server, with the
  // setState chain in the .then handler firing into an unmounted
  // component. Worse, an impatient user who closed + re-clicked Generate
  // would stack a second concurrent save against the same rows.
  const saveCtrlRef = useRef<AbortController | null>(null);

  const completed = useRef<unknown[]>([]);
  const [recovered, setRecovered] = useState(false);
  const requested = selectedSlots({
    dinners_only: dinnersOnly,
    include_snack: includeSnack,
    include_dessert: includeDessert,
    include_beverage: includeBeverage,
  });

  function interrupted(message: string) {
    const meals = reviewableMeals(completed.current, requested);
    if (!meals.length) {
      setError(message);
      setPhase("error");
      return;
    }
    setPreview({ meals });
    setChosen(new Set());
    setRecovered(true);
    setPhase("review");
  }

  const { object, submit, stop } = useObject({
    api: "/api/ai/plan-week/preview",
    schema: PlanWeekSchema,
    onFinish({ object: finished, error: streamError }) {
      if (streamError || !finished) {
        interrupted("The generator returned an incomplete plan. Try a smaller set of meals.");
        return;
      }
      const options = chooseMeals(
        finished.meals,
        new Set(finished.meals.flatMap((m, i) => (requested.includes(m.slot) ? [i] : []))),
      );
      if (!options.length) {
        setError("No matching meals in the preview.");
        setPhase("error");
        return;
      }
      setPreview({ meals: options });
      setChosen(new Set(options.keys()));
      setPhase("review");
    },
    onError(err) {
      interrupted(err.message || "Couldn’t finish generating meals.");
    },
  });

  // The final item may end mid-sentence even when a partial JSON parser can
  // close its braces. A subsequent item proves the previous one finished.
  useEffect(() => {
    const meals = object?.meals;
    if (Array.isArray(meals) && meals.length > completed.current.length + 1) {
      completed.current = cloneStreamedMeals(meals.slice(0, -1));
    }
  }, [object?.meals, object?.meals?.length]);

  const [elapsed, setElapsed] = useState(0);

  // Kick off the stream once when the modal opens.
  // `submit` from useObject is a new function reference every render
  // (the SDK does not memoize it). Including it in deps would fire this
  // effect on every render — the submittedRef guard makes that safe but
  // wasteful, so we omit it explicitly via lint-disable.
  useEffect(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    submit({
      week_start: weekStart,
      dinners_only: dinnersOnly,
      include_snack: includeSnack,
      include_dessert: includeDessert,
      include_beverage: includeBeverage,
      regenerate,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, weekStart, dinnersOnly, includeSnack, includeDessert, includeBeverage, regenerate]);

  // Abort any in-flight save when the component unmounts. handleClose
  // also aborts proactively (more reliable than relying on unmount
  // because the parent may keep the dialog mounted with open=false).
  useEffect(() => {
    return () => {
      saveCtrlRef.current?.abort();
    };
  }, []);

  // 1Hz timer while the request is in flight so the long wait feels
  // intentional. Counter resets on close.
  useEffect(() => {
    if (!open || phase !== "streaming") return;
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [open, phase]);

  // Save only the meals confirmed in review. Validate the complete selection again.
  async function saveDraft(draft: unknown) {
    if (savedRef.current) return;
    const parsed = PlanWeekSchema.safeParse(draft);
    if (!parsed.success || !parsed.data.meals.length) {
      setError("Generator returned an incomplete plan.");
      setPhase("error");
      return;
    }
    savedRef.current = true;
    requestIdRef.current ??= crypto.randomUUID();
    setRetryDraft(parsed.data);
    setPhase("saving");
    setError(null);
    const controller = new AbortController();
    saveCtrlRef.current = controller;
    try {
      const response = await fetch("/api/ai/plan-week/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          week_start: weekStart,
          dinners_only: dinnersOnly,
          include_snack: includeSnack,
          include_dessert: includeDessert,
          include_beverage: includeBeverage,
          regenerate,
          result: parsed.data,
          request_id: requestIdRef.current,
        }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? "The plan could not be saved.");
      setSavedSummary({ created: result.created?.length ?? 0, skipped: result.skipped ?? 0 });
      setPhase("done");
      router.refresh();
    } catch (error) {
      if (controller.signal.aborted) return;
      setError((error as Error).message);
      setPhase("error");
    }
  }

  function handleClose() {
    if (phase === "saving") return;
    if (phase === "streaming") stop();
    saveCtrlRef.current?.abort();
    onClose();
  }

  // Translate raw error messages into something actionable. Vercel's
  // FUNCTION_INVOCATION_TIMEOUT and similar opaque platform codes get a
  // friendlier explanation.
  function friendlyError(raw: string): string {
    try {
      raw = JSON.parse(raw).error ?? raw;
    } catch {
      /* Already plain text. */
    }
    const lower = raw.toLowerCase();
    if (lower.includes("function_invocation_timeout") || lower.includes("timed out")) {
      return "The plan took too long to generate and timed out. The model is on a slow path right now — try again, or try with fewer optional slots (snack/dessert/beverage).";
    }
    if (lower.includes("non-json") || lower.includes("unexpected token")) {
      return "The server returned an unexpected response. Wait a moment and try again.";
    }
    if (lower.includes("rate limit") || lower.includes("rate_limit") || lower.includes("429")) {
      return "Hit a rate limit on the AI provider. Wait a minute and try again.";
    }
    return raw;
  }

  // Group streamed meals by date for the preview list. Memoized on the
  // meals array so the Map rebuild + sort doesn't re-run on every
  // unrelated render (the 1Hz timer alone forces a re-render every
  // second; previously each one rebuilt this structure from scratch,
  // which compounded with useObject's per-chunk re-renders during a
  // 21-meal stream to noticeably pin the main thread).
  const suggestions = object?.meals;
  const { mealsByDate, orderedDates, total, named } = useMemo(() => {
    const byDate = new Map<string, Array<{ slot: string; name: string | null; isLeftover: boolean }>>();
    const meals = Array.isArray(suggestions) ? suggestions : [];
    for (const m of meals) {
      if (!m?.date || !m?.slot) continue;
      const arr = byDate.get(m.date) ?? [];
      arr.push({
        slot: m.slot,
        name: m.recipe?.name ?? null,
        isLeftover: typeof m.is_leftover_of_index === "number",
      });
      byDate.set(m.date, arr);
    }
    const dates = [...byDate.keys()].sort();
    const namedCount = meals.filter(
      (m) => m?.recipe?.name || typeof m?.is_leftover_of_index === "number",
    ).length;
    return {
      mealsByDate: byDate,
      orderedDates: dates,
      total: meals.length,
      named: namedCount,
    };
  }, [suggestions]);

  // Rotating progress hint while we wait for the stream's first tokens.
  // Once meals start arriving, the meal list itself is the progress.
  const waitingHint =
    elapsed < 8
      ? "Reading your inventory, family, and programs…"
      : elapsed < 20
        ? "Drafting recipe ideas…"
        : elapsed < 40
          ? "Balancing macros and ingredient overlap…"
          : elapsed < 70
            ? "Almost there — finalizing the week…"
            : "This is taking longer than usual. Hestia is still working.";

  const stalled = phase === "streaming" && elapsed > 90 && total === 0;
  useEffect(() => {
    if (phase !== "streaming" || total || elapsed < FIRST_MEAL_STALL_SECONDS) return;
    const id = window.setTimeout(() => {
      stop();
      setError(STALLED_WEEK_STREAM_MESSAGE);
      setPhase("error");
    }, 0);
    return () => window.clearTimeout(id);
  }, [phase, elapsed, total, stop]);

  if (phase === "review" && preview) {
    const approved = chooseMeals(preview.meals, chosen);
    return (
      <Dialog open={open} onClose={handleClose} size="lg" title="Review meal suggestions">
        <div className="max-h-[85dvh] flex flex-col p-4 sm:p-6 gap-3">
          <div className="flex items-center justify-between">
            <H size="md" as="h2">
              Review meals
            </H>
            <button onClick={handleClose} className="min-h-11 p-2">
              Cancel
            </button>
          </div>
          <p className="text-sm text-ink-2">
            {recovered && (
              <strong className="block">
                Generation stopped early. Choose from the complete meals below. Nothing has been saved.
              </strong>
            )}
            {regenerate ? "Only selected meals can replace your plans." : "Only open slots will be filled."}{" "}
            {checkLabel}
          </p>
          <div className="flex gap-4 text-sm">
            <button className="underline min-h-10" onClick={() => setChosen(new Set(preview.meals.keys()))}>
              Select all
            </button>
            <button className="underline min-h-10" onClick={() => setChosen(new Set())}>
              Clear selection
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto">
            {preview.meals.map((meal, i) => {
              const source = meal.is_leftover_of_index;
              const recipe = source == null ? meal.recipe : preview.meals[source].recipe;
              return (
                <div key={i} className="py-2 border-t border-ink-l">
                  <label className="flex min-h-11 gap-3 items-center">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0"
                      checked={chosen.has(i)}
                      onChange={() => setChosen(toggleChoice(preview.meals, chosen, i))}
                    />
                    <span>
                      <span className="block text-sm text-ink-3">
                        {meal.date} · {meal.slot}
                      </span>
                      {source != null ? "Leftovers · " : ""}
                      {recipe?.name}
                    </span>
                  </label>
                  {source != null ? (
                    <p className="ml-8 text-sm">
                      Also selects {preview.meals[source].date} {preview.meals[source].slot}.
                    </p>
                  ) : (
                    <details className="ml-8 text-sm">
                      <summary className="min-h-10 cursor-pointer py-2 text-accent">
                        Review ingredients and steps
                      </summary>
                      <ul>
                        {recipe?.ingredients.map((item, j) => (
                          <li key={j}>
                            {item.qty} {item.unit} {item.name}
                          </li>
                        ))}
                      </ul>
                      <ol className="mt-2 list-decimal pl-4 grid gap-2">
                        {recipe?.steps.map((step, j) => (
                          <li key={j}>{step.text}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          <button
            disabled={!approved.length}
            onClick={() => void saveDraft({ meals: approved })}
            className="kitchen-action kitchen-primary"
          >
            Save {approved.length} selected {approved.length === 1 ? "meal" : "meals"}
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={handleClose} size="lg">
      <div className="p-6 flex flex-col gap-5 max-h-[80vh]">
        <div className="flex items-center justify-between">
          <Label accent>generating plan</Label>
          <button
            onClick={handleClose}
            disabled={phase === "saving"}
            className="text-ink-3 hover:text-ink text-[13px]"
          >
            {phase === "streaming" ? "Cancel" : "Close"}
          </button>
        </div>
        <div className="flex flex-col gap-1">
          <H size="md" as="h2">
            {phase === "streaming"
              ? "Drafting your week…"
              : phase === "saving"
                ? "Saving your plan…"
                : phase === "done"
                  ? "Plan saved."
                  : "Something went wrong."}
          </H>
          <Body size="sm" dim>
            {phase === "streaming" && total > 0 && (
              <>
                Drafted {named} of {total} meals · {elapsed}s elapsed
              </>
            )}
            {phase === "streaming" && total === 0 && (
              <>
                {waitingHint} · {elapsed}s elapsed
              </>
            )}
            {phase === "saving" && <>Saving the selected meals. Photos can fill in afterward.</>}
            {phase === "done" && savedSummary && (
              <>
                Added {savedSummary.created} meal
                {savedSummary.created === 1 ? "" : "s"}
                {savedSummary.skipped ? `, skipped ${savedSummary.skipped} (already filled).` : "."}
              </>
            )}
            {phase === "error" && error ? friendlyError(error) : null}
            {phase === "error" && retryDraft != null && (
              <Btn
                type="button"
                onClick={() => {
                  savedRef.current = false;
                  void saveDraft(retryDraft);
                }}
              >
                Retry saving this plan
              </Btn>
            )}
          </Body>
        </div>

        <div className="flex-1 overflow-auto -mx-2 px-2 flex flex-col gap-4">
          {orderedDates.length === 0 && phase === "streaming" ? (
            <div className="flex flex-col items-center gap-3 py-8 text-ink-3">
              <div className="flex items-center gap-2">
                <Sparkles size={14} strokeWidth={1.5} className="animate-pulse" />
                <Body size="sm" dim>
                  {waitingHint}
                </Body>
              </div>
              {stalled ? (
                <div className="rounded-thumb border border-warn/40 bg-warn/5 px-4 py-3 text-center max-w-md">
                  <Body size="xs" className="text-warn">
                    The model hasn&apos;t streamed any data yet. Network issues or a slow upstream can cause
                    this — try Cancel and Generate again.
                  </Body>
                </div>
              ) : null}
            </div>
          ) : null}
          {phase === "streaming" &&
            orderedDates.map((date) => {
              const dayLabel =
                /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
                  ? DAY_FMT.format(new Date(`${date}T12:00:00`))
                  : "…";
              const meals = mealsByDate.get(date) ?? [];
              const sorted = [...meals].sort(
                (a, b) =>
                  SLOT_ORDER.indexOf(a.slot as (typeof SLOT_ORDER)[number]) -
                  SLOT_ORDER.indexOf(b.slot as (typeof SLOT_ORDER)[number]),
              );
              return (
                <div key={date} className="flex flex-col gap-1.5">
                  <Mono className="text-ink-3 text-[10.5px] uppercase tracking-[1.4px]">
                    {dayLabel.toLowerCase()}
                  </Mono>
                  <ul className="flex flex-col rounded-card border border-ink-l overflow-hidden bg-card">
                    {sorted.map((m, i) => (
                      <li
                        key={`${m.slot}-${i}`}
                        className="flex items-center gap-3 px-3 py-2 border-b border-ink-l/40 last:border-b-0"
                      >
                        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3 w-16 shrink-0">
                          {m.slot}
                        </span>
                        <div className="flex-1 min-w-0">
                          {m.name ? (
                            <Body size="sm" className="text-ink truncate">
                              {m.isLeftover ? "(leftover) " : ""}
                              {m.name}
                            </Body>
                          ) : m.isLeftover ? (
                            <Body size="sm" dim className="italic">
                              leftover from earlier this week
                            </Body>
                          ) : (
                            <Body size="sm" dim className="italic animate-pulse">
                              …
                            </Body>
                          )}
                        </div>
                        {m.name ? (
                          <Check size={12} strokeWidth={2.2} className="text-success shrink-0" />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-ink-l/40">
          {phase === "error" ? (
            <Btn variant="primary" onClick={handleClose}>
              Close
            </Btn>
          ) : phase === "done" ? (
            <Btn variant="primary" onClick={handleClose}>
              View plan
            </Btn>
          ) : (
            <Btn
              variant="ghost"
              onClick={handleClose}
              disabled={phase === "saving"}
              className={cn(phase === "saving" && "pointer-events-none opacity-50")}
            >
              {phase === "streaming" ? "Cancel" : "Saving…"}
            </Btn>
          )}
        </div>
      </div>
    </Dialog>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Wand2 } from "lucide-react";
import { Btn, Body, Mono } from "@/components/ds";
import { rescaleUpcomingPlan } from "@/app/actions/rescale-household-plan";
import { parseHouseholdChange } from "@/lib/plans/household-rescale";
import dynamic from "next/dynamic";
import { DialogLoading } from "@/components/ds/dialog-loading";

const RefinePlanModal = dynamic(() => import("./refine-plan-modal").then(m => m.RefinePlanModal), { loading: DialogLoading });

interface RefinePlanFormProps {
  weekStart?: string;
  // entry id → "Mon dinner — Sheet pan chicken" so the diff preview can
  // surface what's being removed.
  entryLabels: Record<string, string>;
  // Disable when the plan is empty — there's nothing to refine.
  hasEntries: boolean;
  // Pre-fill the input from a deep link. Set by /plan when navigated
  // from the plan-stale prompt (`/plan?refine=...`). When non-empty
  // and the plan has entries, the refine modal auto-opens with this
  // text submitted, so the user lands on the streaming preview
  // directly without retyping.
  initialRefineText?: string;
}

const EXAMPLES = [
  "Swap Tuesday dinner for something vegetarian",
  "Use up the chicken on Wednesday",
  "Make Friday dinner faster — under 25 min",
  "Add a snack each day this week",
];

export function RefinePlanForm({
  weekStart,
  entryLabels,
  hasEntries,
  initialRefineText,
}: RefinePlanFormProps) {
  const [text, setText] = useState(initialRefineText ?? "");
  const [open, setOpen] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const [resizeNote, setResizeNote] = useState<string | null>(null);
  const [resizeError, setResizeError] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const resizeStarted = useRef(false);

  async function resizeHousehold(reason: string) {
    if (resizeStarted.current) return;
    resizeStarted.current = true;
    setResizing(true);
    setResizeError(null);
    setResizeNote(null);
    const result = await rescaleUpcomingPlan(reason);
    setResizing(false);
    if ("error" in result) {
      resizeStarted.current = false;
      setResizeError(result.error);
      return;
    }
    setResizeNote(result.summary);
  }

  function refine() {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (parseHouseholdChange(trimmed)) {
      void resizeHousehold(trimmed);
      return;
    }
    setSubmitted(trimmed);
    setOpen(true);
  }

  // Auto-fire when arriving via the plan-stale prompt deep link. Only
  // runs once per mount, guarded on hasEntries so we don't hit a
  // disabled state. The setState calls are intentional here — we
  // need to react to a query-string-driven prop on mount, which is
  // exactly the "synchronise to external system" exception the
  // react-hooks/set-state-in-effect rule allows.
  //
  // A household add/remove link must not open the refine modal. That
  // model deletes meals. The click handler resizes portions instead.
  useEffect(() => {
    if (!initialRefineText || !hasEntries) return;
    if (parseHouseholdChange(initialRefineText)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSubmitted(initialRefineText);
    setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className="min-w-0 rounded-card border border-ink-l bg-card p-4 flex flex-col gap-3 max-w-2xl">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <Mono className="text-ink-3 text-[10.5px] uppercase tracking-[1.4px]">
            Refine
          </Mono>
          {!hasEntries ? (
            <Body size="xs" dim>
              Generate a plan first.
            </Body>
          ) : null}
        </div>
        <div className="flex gap-2 flex-wrap items-stretch">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                refine();
              }
            }}
            disabled={!hasEntries}
            placeholder="Tell Hestia how to adjust this plan…"
            aria-label="Adjust this plan" className="min-w-0 flex-[1_1_9rem] px-3 py-2 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[14px] outline-none focus:border-accent disabled:opacity-50"
          />
          <Btn
            variant="primary"
            onClick={refine}
            disabled={!hasEntries || resizing || text.trim().length < 3}
          >
            <Wand2 size={14} strokeWidth={1.5} />
            {resizing ? "Updating…" : "Refine"}
          </Btn>
        </div>
        {resizeNote ? (
          <Body size="sm">{resizeNote}</Body>
        ) : null}
        {resizeError ? (
          <Body size="sm" className="text-danger">
            {resizeError}
          </Body>
        ) : null}
        {hasEntries ? (
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setText(ex)}
                className="px-2.5 py-1 rounded-full border border-ink-l text-ink-3 hover:text-ink hover:border-ink-3 font-sans text-[11.5px] transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {open && <RefinePlanModal
        open={open}
        onClose={() => setOpen(false)}
        weekStart={weekStart}
        userRequest={submitted}
        entryLabels={entryLabels}
      />}
    </>
  );
}

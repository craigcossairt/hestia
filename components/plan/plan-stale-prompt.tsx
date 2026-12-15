"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Wand2 } from "lucide-react";
import { Dialog, H, Body, Btn } from "@/components/ds";
import { dismissPlanStaleHint } from "@/app/actions/plan-stale-hint";
import { rescaleUpcomingPlan } from "@/app/actions/rescale-household-plan";
import { recomputeTargets } from "@/app/(app)/me/actions";
import { parseHouseholdChange } from "@/lib/plans/household-rescale";
import type { PlanStaleHint } from "@/lib/plans/staleness";

interface PlanStalePromptProps {
  hint: PlanStaleHint;
}

// One-shot dialog mounted by (app)/layout.tsx whenever the
// plan_stale_hint cookie is present. The cookie is set by mutating
// server actions (updateProfile, updateMember, removeMember,
// addMember, activate/deactivateProgram) when the change might affect
// upcoming planned meals.
//
// Two paths:
// 1. Household add/remove → resize the recipes already on the plan.
//    The refine model can only delete meals or insert new ones, so sending
//    "X was removed from the household" through it wiped the week.
// 2. Everything else → deep-link to /plan?refine={reason}, which
//    RefinePlanForm reads to auto-open the refine modal.
//    Optional checkbox "Also recompute my daily targets" when
//    hint.offerTargetRecompute is set (body-data edits, program changes).
//    The recompute runs before the navigate so the new plan refines
//    against the new targets.
export function PlanStalePrompt({ hint }: PlanStalePromptProps) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [recompute, setRecompute] = useState(false);
  const [pending, setPending] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const householdChange = parseHouseholdChange(hint.reason);

  function dismiss() {
    setOpen(false);
    void dismissPlanStaleHint();
  }

  function viewPlan() {
    void dismissPlanStaleHint();
    router.push("/plan");
    setOpen(false);
  }

  async function update() {
    if (started.current) return;
    started.current = true;
    setPending(true);
    setError(null);

    if (householdChange) {
      const result = await rescaleUpcomingPlan(hint.reason);
      if ("error" in result) {
        started.current = false;
        setPending(false);
        setError(result.error);
        return;
      }
      setSummary(result.summary);
      setPending(false);
      return;
    }

    void dismissPlanStaleHint();
    if (recompute && hint.offerTargetRecompute) {
      const r = await recomputeTargets();
      // If recompute fails (missing body data, AI hiccup), log and
      // continue to the refine flow anyway — failing the navigate
      // would leave the user stranded with the dialog closed.
      if (r?.error) {
        console.warn("Target recompute skipped:", r.error);
      }
    }
    router.push(`/plan?refine=${encodeURIComponent(hint.reason)}`);
  }

  const meal = hint.upcomingCount === 1 ? "meal" : "meals";

  return (
    <Dialog open={open} onClose={dismiss} size="sm">
      <div className="p-6 flex flex-col gap-4">
        <H size="md" as="h2">
          {summary ? "Portions updated." : "Update upcoming plans?"}
        </H>
        {summary ? (
          <Body>{summary}</Body>
        ) : (
          <Body>
            {hint.reason}. You have <strong>{hint.upcomingCount}</strong>{" "}
            upcoming planned {meal}.{" "}
            {householdChange
              ? "Those meals stay on the calendar. Hestia resizes each recipe for the household you have now."
              : "They may need adjusting."}
          </Body>
        )}
        {error ? (
          <Body size="sm" className="text-danger">
            {error}
          </Body>
        ) : null}
        {!summary && hint.offerTargetRecompute ? (
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recompute}
              onChange={(e) => setRecompute(e.target.checked)}
              className="w-4 h-4 accent-accent cursor-pointer"
              disabled={pending}
            />
            <Body size="sm">Also recompute my daily targets</Body>
          </label>
        ) : null}
        <div className="flex gap-2 justify-end">
          {summary ? (
            <Btn variant="primary" onClick={viewPlan}>
              View plan
            </Btn>
          ) : (
            <>
              <Btn variant="outline" onClick={dismiss} disabled={pending}>
                Not now
              </Btn>
              <Btn variant="primary" onClick={update} disabled={pending}>
                <Wand2 size={14} strokeWidth={1.5} />
                {pending
                  ? recompute
                    ? "Recomputing…"
                    : "Updating…"
                  : householdChange
                    ? "Update portions"
                    : "Update plans"}
              </Btn>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

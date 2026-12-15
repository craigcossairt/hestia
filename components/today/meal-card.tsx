"use client";

import { SkipMealButton } from "./skip-meal-button";
import { portionsLabel } from "@/lib/recipes/amount";
import { recipeHref } from "@/lib/plans/meal-link";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { Card, FoodImage, Label, H, Mono, Chip, Btn } from "@/components/ds";
import { logPlannedMeal, removeMealLog } from "@/app/(app)/today/log-actions";
import dynamic from "next/dynamic";
import { DialogLoading } from "@/components/ds/dialog-loading";

const LogMealModal = dynamic(() => import("./log-meal-modal").then((m) => m.LogMealModal), {
  loading: DialogLoading,
});
import type { Slot } from "@/lib/types/database";

interface PlannedMealCardProps {
  date: string;
  planEntryId: string;
  source?: string;
  leftover?: boolean;
  reservedPortions?: number | null;
  prepared?: boolean;
  slot: string;
  time?: string;
  name: string;
  kcal?: number | null;
  protein?: number | null;
  status: "planned" | "logged" | "skipped";
  recipeId: string;
  photoUrl?: string | null;
}

export function PlannedMealCard({
  date,
  planEntryId,
  source,
  leftover,
  reservedPortions,
  prepared,
  slot,
  time,
  name,
  kcal,
  protein,
  status,
  recipeId,
  photoUrl,
}: PlannedMealCardProps) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="overflow-hidden flex flex-col w-full [overflow-wrap:anywhere]">
      <Link href={recipeHref(recipeId, planEntryId)} aria-label={name}>
        <FoodImage name={name} src={photoUrl ?? undefined} height={140} rounded={false} showLabel={false} />
      </Link>
      <div className="p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>
            {slot}
            {time ? ` · ${time}` : ""}
          </Label>
          <Chip
            variant={status === "logged" ? "success" : status === "skipped" ? "dim" : "default"}
            className="capitalize"
          >
            {status === "planned" && prepared && !leftover ? "Cooked" : status}
          </Chip>
        </div>
        <Link href={recipeHref(recipeId, planEntryId)}>
          <H size="sm">{name}</H>
        </Link>
        {leftover && (
          <p className="text-sm text-accent">
            Leftovers
            {status === "planned" && (
              <>
                {" "}
                · {portionsLabel(reservedPortions ?? 1)} {prepared ? "reserved" : "planned"}
              </>
            )}
          </p>
        )}
        {kcal != null || protein != null ? (
          <Mono className="text-ink-2 text-[12.5px]">
            {kcal != null ? `${kcal} kcal` : null}
            {kcal != null && protein != null ? " · " : null}
            {protein != null ? `${protein} g protein` : null}
            {" / serving"}
            {source === "estimated"
              ? " · estimated"
              : source === "verified"
                ? " · verified"
                : source === "source"
                  ? " · source"
                  : ""}
          </Mono>
        ) : null}
        {status === "planned" && leftover && !prepared ? (
          <p className="text-sm">Finish cooking the original batch before logging these leftovers.</p>
        ) : status === "planned" ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn
              variant="primary"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  try {
                    const result = await logPlannedMeal({ id: planEntryId, recipeId, date, slot });
                    if (result?.error) setError(result.error);
                  } catch {
                    setError("Could not log this meal. Please retry.");
                  }
                })
              }
            >
              <Check size={14} strokeWidth={2} /> Mark eaten
            </Btn>
            <SkipMealButton
              id={planEntryId}
              recipeId={recipeId}
              date={date}
              slot={slot}
              skipped={false}
              disabled={pending}
            />
          </div>
        ) : status === "skipped" ? (
          <SkipMealButton id={planEntryId} recipeId={recipeId} date={date} slot={slot} skipped />
        ) : null}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

// Card variant for an ad-hoc log attached to a slot (no recipe). Looks like
// a planned card visually so the slot reads as "filled", but with a remove
// affordance for quick correction.
export interface LoggedSlotCardProps {
  logId: string;
  slot: string;
  time?: string;
  name: string;
  kcal: number | null;
  protein: number | null;
}

export function LoggedSlotCard({ logId, slot, time, name, kcal, protein }: LoggedSlotCardProps) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="p-4 flex flex-col gap-2 min-h-[180px] justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>
          {slot}
          {time ? ` · ${time}` : ""}
        </Label>
        <Chip variant="success" className="capitalize">
          logged
        </Chip>
      </div>
      <div className="flex flex-col gap-1.5 flex-1">
        <H size="sm">{name}</H>
        {kcal != null || protein != null ? (
          <Mono className="text-ink-2 text-[12.5px]">
            {kcal != null ? `${kcal} kcal` : null}
            {kcal != null && protein != null ? " · " : null}
            {protein != null ? `${protein} g protein` : null}
          </Mono>
        ) : null}
      </div>
      <div className="flex gap-2 pt-1">
        <Btn
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                const result = await removeMealLog(logId);
                if (result?.error) setError(result.error);
              } catch {
                setError("Could not remove this log. Please retry.");
              }
            })
          }
        >
          <X size={13} strokeWidth={1.8} />
          Remove
        </Btn>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

interface EmptyMealCardProps {
  slot: string;
  time?: string;
  familyMemberId?: string | null;
  scopeLabel?: string;
  date?: string;
  timeZone?: string;
}

export function EmptyMealCard({
  slot,
  time,
  familyMemberId,
  scopeLabel,
  date,
  timeZone,
}: EmptyMealCardProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Card className="px-4 py-3 flex flex-wrap items-center gap-2 border-dashed bg-paper-2/40 justify-between">
        <div>
          <Label>
            {slot}
            {time ? ` · ${time}` : ""}
          </Label>
          <div className="text-ink-3 text-sm mt-0.5">Nothing planned</div>
        </div>
        <Btn variant="outline" size="sm" aria-label={`Log a meal for ${slot}`} onClick={() => setOpen(true)}>
          Log a meal
        </Btn>
      </Card>
      {open && (
        <LogMealModal
          open={open}
          onClose={() => setOpen(false)}
          defaultSlot={slot as Slot}
          familyMemberId={familyMemberId ?? null}
          scopeLabel={scopeLabel}
          date={date}
          timeZone={timeZone}
        />
      )}
    </>
  );
}

// Floating "log anything" entry point — for today's standing macro bar.
export function LogAnythingButton({
  familyMemberId,
  scopeLabel,
  date,
  timeZone,
}: {
  familyMemberId?: string | null;
  scopeLabel?: string;
  date?: string;
  timeZone?: string;
} = {}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn variant="outline" onClick={() => setOpen(true)}>
        + Log a meal
      </Btn>
      {open && (
        <LogMealModal
          open={open}
          onClose={() => setOpen(false)}
          familyMemberId={familyMemberId ?? null}
          scopeLabel={scopeLabel}
          date={date}
          timeZone={timeZone}
        />
      )}
    </>
  );
}

// Inline "remove" affordance on the "logged today" list rows.
export function RemoveLogButton({ logId }: { logId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            try {
              const result = await removeMealLog(logId);
              if (result?.error) setError(result.error);
            } catch {
              setError("Could not remove this log. Please retry.");
            }
          })
        }
        aria-label="Remove meal log"
        className="text-ink-3 hover:text-danger disabled:opacity-50 min-w-11 min-h-11 flex items-center justify-center"
      >
        <X size={18} strokeWidth={1.8} />
      </button>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

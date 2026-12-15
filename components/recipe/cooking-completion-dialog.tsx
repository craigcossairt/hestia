"use client";

import { portionsLabel } from "@/lib/recipes/amount";

import { note as recordMetric } from "@/lib/diagnostics";
import { useState, useTransition } from "react";
import { Dialog, H, Btn } from "@/components/ds";
import { completeCooking, type CookingCompletion } from "@/app/actions/complete-cooking";
import { addDays, dateInTimeZone, localDateTimeToUtc, timeInTimeZone } from "@/lib/dates";
import type { Ingredient, Slot } from "@/lib/types/database";

interface Props {
  recipeId: string;
  planEntryId: string | null;
  servings: number;
  members: Array<{ id: string; name: string }>;
  profileName: string;
  initialDate: string;
  preparedAt?: number;
  initialSlot: Slot;
  timezone: string;
  revision: string;
  requestId: string;
  plannedBatch: number | null;
  cookLabel: string;
  optional: Ingredient[];
  checked: string[];
  retry?: CookingCompletion;
  onQueue: (payload: CookingCompletion) => boolean;
  onRecorded: () => void;
  onClose: () => void;
  onContinue: () => void;
}
const slots: Slot[] = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"];
const control = "border border-ink-l bg-card rounded-thumb p-3 text-ink min-h-11 w-full";

export function CookingCompletionDialog({
  recipeId,
  planEntryId,
  servings,
  members,
  profileName,
  initialDate,
  initialSlot,
  preparedAt,
  timezone,
  revision,
  requestId,
  plannedBatch,
  cookLabel,
  optional,
  checked,
  retry,
  onQueue,
  onRecorded,
  onClose,
  onContinue,
}: Props) {
  const [cooked, setCooked] = useState(String(retry?.servings ?? servings));
  const [note, setNote] = useState(retry?.note ?? "");
  const [again, setAgain] = useState(retry?.makeAgain === undefined ? "" : String(retry.makeAgain));
  const [cook, setCook] = useState(retry?.cookLabel ?? cookLabel);
  const [frozen, setFrozen] = useState(String(retry?.frozen ?? 0));
  const [thaw, setThaw] = useState(retry?.thawOn ?? "");
  const [used, setUsed] = useState<string[]>(
    retry?.optionalIds ?? optional.filter((i) => i.id && checked.includes(i.id)).map((i) => i.id!),
  );
  const [portions, setPortions] = useState<Record<string, string>>(() =>
    retry
      ? Object.fromEntries((retry.eaters ?? []).map((e) => [e.familyMemberId ?? "self", String(e.portions)]))
      : { self: "1" },
  );
  // The planned day is locked by the meal entry, even when the cook finished
  // after midnight offline. Keep the actual clock time for the review.
  const [date, setDate] = useState(() => {
    if (planEntryId) return initialDate;
    if (retry?.loggedAt) return dateInTimeZone(retry.loggedAt, timezone);
    return preparedAt ? dateInTimeZone(new Date(preparedAt), timezone) : initialDate;
  });
  const [time, setTime] = useState(() =>
    timeInTimeZone(retry?.loggedAt ?? new Date(preparedAt ?? Date.now()), timezone),
  );
  const [slot, setSlot] = useState(retry?.slot ?? initialSlot);
  const [scheduleLeftovers, setScheduleLeftovers] = useState(!!retry?.leftover);
  const [leftoverDate, setLeftoverDate] = useState(retry?.leftover?.date ?? addDays(initialDate, 1));
  const [leftoverSlot, setLeftoverSlot] = useState<Slot>(retry?.leftover?.slot ?? "lunch");
  const [leftoverPortions, setLeftoverPortions] = useState(String(retry?.leftover?.portions ?? 1));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ remaining: number; unmatched: string[] } | null>(null);
  const [pending, start] = useTransition();
  const people = [{ id: "self", name: profileName }, ...members];
  const eaten = Object.values(portions).reduce((sum, value) => sum + Number(value || 0), 0);
  const remaining = Number(cooked) - eaten - Number(frozen);

  function save() {
    setError(null);
    const eaters = Object.entries(portions).map(([id, value]) => ({
      familyMemberId: id === "self" ? null : id,
      portions: Number(value),
    }));
    if (
      !Number.isFinite(Number(cooked)) ||
      Number(cooked) <= 0 ||
      eaters.some((person) => !Number.isFinite(person.portions) || person.portions <= 0) ||
      eaten > Number(cooked)
    ) {
      setError("Enter positive portions. Portions eaten cannot exceed portions cooked.");
      return;
    }
    if (remaining < 0) {
      setError("Frozen and eaten portions exceed the cooked amount.");
      return;
    }
    if (scheduleLeftovers && (Number(leftoverPortions) <= 0 || Number(leftoverPortions) > remaining)) {
      setError("Choose leftover portions up to the amount remaining.");
      return;
    }
    let loggedAt: string;
    try {
      loggedAt = localDateTimeToUtc(date, time, timezone);
    } catch (cause) {
      setError((cause as Error).message);
      return;
    }
    const payload: CookingCompletion = {
      recipeId,
      requestId,
      recipeRevision: revision,
      planEntryId,
      servings: Number(cooked),
      ingredientPortions: servings,
      eaters,
      loggedAt,
      slot,
      note,
      cookLabel: cook,
      optionalIds: used,
      frozen: Number(frozen),
      ...(Number(frozen) > 0 && thaw ? { thawOn: thaw } : {}),
      ...(again ? { makeAgain: again === "true" } : {}),
      ...(planEntryId ? { planDate: initialDate, plannedBatch } : {}),
      ...(scheduleLeftovers
        ? { leftover: { date: leftoverDate, slot: leftoverSlot, portions: Number(leftoverPortions) } }
        : {}),
    };
    const queued = onQueue(payload);
    start(async () => {
      try {
        const result = await completeCooking(payload);
        if ("error" in result) {
          recordMetric("save-error");
          setError(result.error);
          return;
        }
        setSaved({ remaining: result.remainingPortions, unmatched: result.inventoryUnmatched ?? [] });
        onRecorded();
      } catch {
        recordMetric("save-error");
        setError(
          queued
            ? "Save pending on this device. Reconnect and retry this batch once."
            : "Couldn’t reach Hestia or store this save. Keep this screen open and retry.",
        );
      }
    });
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      size="lg"
      title="Finish cooking"
    >
      <div className="p-6 flex flex-col gap-5">
        <H as="h2" size="md">
          Finish cooking
        </H>
        {saved ? (
          <>
            <p role="status">
              Cooking saved. {saved.remaining} {saved.remaining === 1 ? "portion remains" : "portions remain"}
              .
            </p>
            {saved.unmatched.length ? (
              <p className="text-sm text-ink-2">
                Check these inventory quantities manually: {saved.unmatched.join(", ")}.
              </p>
            ) : null}
            <Btn variant="primary" onClick={onClose}>
              Done
            </Btn>
            <Btn onClick={onContinue}>Add a photo</Btn>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
            className="flex flex-col gap-4"
          >
            <p className="text-sm text-ink-2">
              Record this batch, who ate, and any leftovers. If inventory tracking is enabled in Me,
              ingredients are used once when cooking is recorded.
            </p>
            <fieldset disabled={pending} className="flex flex-col gap-4">
              <label className="text-sm flex flex-col gap-1">
                Portions cooked
                <input
                  type="number"
                  min="0.25"
                  max="100"
                  step="0.25"
                  value={cooked}
                  onChange={(event) => setCooked(event.target.value)}
                  required
                  className={control}
                />
              </label>
              {Number(cooked) !== servings && (
                <p className="text-sm text-ink-3">
                  Inventory uses the ingredients for the {portionsLabel(servings)} you prepared. The finished
                  yield is {cooked}.
                </p>
              )}
              {optional.length > 0 && (
                <fieldset>
                  <legend>Which optional ingredients did you use?</legend>
                  {optional.map((i) => (
                    <label key={i.id} className="flex gap-2 items-center min-h-11">
                      <input
                        type="checkbox"
                        checked={used.includes(i.id!)}
                        onChange={(e) =>
                          setUsed(e.target.checked ? [...used, i.id!] : used.filter((id) => id !== i.id))
                        }
                      />
                      {i.name}
                    </label>
                  ))}
                </fieldset>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium mb-2">
                  Who ate? Leave everyone unchecked to save for later.
                </legend>
                {people.map((person) => (
                  <div key={person.id} className="flex items-center gap-3">
                    <label className="flex-1 flex items-center gap-2 min-h-11 text-sm">
                      <input
                        type="checkbox"
                        checked={person.id in portions}
                        onChange={(event) =>
                          setPortions((current) => {
                            const next = { ...current };
                            if (event.target.checked) next[person.id] = "1";
                            else delete next[person.id];
                            return next;
                          })
                        }
                      />
                      {person.name}
                    </label>
                    {person.id in portions ? (
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          aria-label={`Portions eaten by ${person.name}`}
                          type="number"
                          min="0.25"
                          max="100"
                          step="0.25"
                          value={portions[person.id]}
                          onChange={(event) => setPortions({ ...portions, [person.id]: event.target.value })}
                          className={`${control} max-w-24`}
                          required
                        />
                        portions
                      </label>
                    ) : null}
                  </div>
                ))}
              </fieldset>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="text-sm flex flex-col gap-1">
                  Date
                  <input
                    type="date"
                    required
                    disabled={!!planEntryId}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className={control}
                  />
                </label>
                <label className="text-sm flex flex-col gap-1">
                  Time
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(event) => setTime(event.target.value)}
                    className={control}
                  />
                </label>
                <label className="text-sm flex flex-col gap-1">
                  Meal
                  <select
                    disabled={!!planEntryId}
                    value={slot}
                    onChange={(event) => setSlot(event.target.value as Slot)}
                    className={control}
                  >
                    {slots.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-sm flex flex-col gap-1">
                  Portions to freeze
                  <input
                    className={control}
                    type="number"
                    step=".25"
                    min="0"
                    max={Math.max(0, Number(cooked) - eaten)}
                    value={frozen}
                    onChange={(e) => setFrozen(e.target.value)}
                  />
                </label>
                {Number(frozen) > 0 && (
                  <label className="text-sm flex flex-col gap-1">
                    Thaw on (optional)
                    <input
                      type="date"
                      min={date}
                      className={control}
                      value={thaw}
                      onChange={(e) => setThaw(e.target.value)}
                    />
                  </label>
                )}
              </div>
              <p className="text-sm text-ink-3">
                Times use {timezone}. {portionsLabel(remaining)} left after eating and freezing.
              </p>
              <label className="flex items-center gap-2 min-h-11 text-sm">
                <input
                  type="checkbox"
                  disabled={!planEntryId}
                  checked={scheduleLeftovers}
                  onChange={(event) => setScheduleLeftovers(event.target.checked)}
                />
                Plan a leftover meal
              </label>
              {!planEntryId && (
                <p className="text-sm text-ink-3">
                  Add this recipe to your plan before cooking to schedule its leftovers.
                </p>
              )}
              {scheduleLeftovers ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="text-sm flex flex-col gap-1">
                    Leftover date
                    <input
                      type="date"
                      min={date}
                      value={leftoverDate}
                      onChange={(event) => setLeftoverDate(event.target.value)}
                      required
                      className={control}
                    />
                  </label>
                  <label className="text-sm flex flex-col gap-1">
                    Meal
                    <select
                      value={leftoverSlot}
                      onChange={(event) => setLeftoverSlot(event.target.value as Slot)}
                      className={control}
                    >
                      {slots.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm flex flex-col gap-1">
                    Portions
                    <input
                      type="number"
                      min="0.25"
                      max={remaining}
                      step="0.25"
                      value={leftoverPortions}
                      onChange={(event) => setLeftoverPortions(event.target.value)}
                      required
                      className={control}
                    />
                  </label>
                </div>
              ) : null}
              <label className="text-sm">
                Cook (optional)
                <input
                  className={control}
                  maxLength={80}
                  value={cook}
                  onChange={(e) => setCook(e.target.value)}
                />
              </label>
              <label className="text-sm">
                Make again?
                <select className={control} value={again} onChange={(e) => setAgain(e.target.value)}>
                  <option value="">No rating</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              </label>
              <label className="text-sm">
                Note for next time
                <textarea
                  className={control}
                  maxLength={3000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Half the lemon next time"
                />
              </label>
              {error ? (
                <p role="alert" className="text-danger text-sm">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Btn type="submit" variant="primary">
                  {pending ? "Saving..." : "Save cooking"}
                </Btn>
                <Btn type="button" onClick={onClose}>
                  Back to recipe steps
                </Btn>
              </div>
              <button type="button" onClick={onContinue} className="text-sm underline text-ink-3 min-h-11">
                Skip recording and add a photo
              </button>
            </fieldset>
          </form>
        )}
      </div>
    </Dialog>
  );
}

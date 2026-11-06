"use client";

import { useState, useTransition, type RefObject } from "react";
import { Dialog, H, Btn } from "@/components/ds";
import { completeCooking } from "@/app/actions/complete-cooking";
import { addDays, localDateTimeToUtc, timeInTimeZone } from "@/lib/dates";
import type { Slot } from "@/lib/types/database";

interface Props {
  recipeId: string;
  planEntryId: string | null;
  servings: number;
  members: Array<{ id: string; name: string }>;
  profileName: string;
  initialDate: string;
  initialSlot: Slot;
  timezone: string;
  requestIdRef: RefObject<string | null>;
  onClose: () => void;
  onContinue: () => void;
}
const slots: Slot[] = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"];
const control = "border border-ink-l bg-card rounded-thumb p-3 text-ink min-h-11 w-full";

export function CookingCompletionDialog({ recipeId, planEntryId, servings, members, profileName, initialDate, initialSlot, timezone, requestIdRef, onClose, onContinue }: Props) {
  const [cooked, setCooked] = useState(String(servings));
  const [portions, setPortions] = useState<Record<string, string>>({ self: "1" });
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(() => timeInTimeZone(new Date(), timezone));
  const [slot, setSlot] = useState(initialSlot);
  const [scheduleLeftovers, setScheduleLeftovers] = useState(false);
  const [leftoverDate, setLeftoverDate] = useState(addDays(initialDate, 1));
  const [leftoverSlot, setLeftoverSlot] = useState<Slot>("lunch");
  const [leftoverPortions, setLeftoverPortions] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ remaining: number; unmatched: string[] } | null>(null);
  const [pending, start] = useTransition();
  const people = [{ id: "self", name: profileName }, ...members];
  const eaten = Object.values(portions).reduce((sum, value) => sum + Number(value || 0), 0);
  const remaining = Math.max(0, Number(cooked) - eaten);

  function save() {
    setError(null);
    const eaters = Object.entries(portions).map(([id, value]) => ({ familyMemberId: id === "self" ? null : id, portions: Number(value) }));
    if (!Number.isFinite(Number(cooked)) || Number(cooked) <= 0 || eaters.some((person) => !Number.isFinite(person.portions) || person.portions <= 0) || eaten > Number(cooked)) {
      setError("Enter positive portions. Portions eaten cannot exceed portions cooked."); return;
    }
    if (scheduleLeftovers && (Number(leftoverPortions) <= 0 || Number(leftoverPortions) > remaining)) {
      setError("Choose leftover portions up to the amount remaining."); return;
    }
    let loggedAt: string;
    try { loggedAt = localDateTimeToUtc(date, time, timezone); } catch (cause) { setError((cause as Error).message); return; }
    const storageKey = `hestia:cook-request:${recipeId}:${planEntryId ?? "unplanned"}`;
    if (!requestIdRef.current) {
      try { requestIdRef.current = sessionStorage.getItem(storageKey); } catch { /* Optional. */ }
      requestIdRef.current ??= crypto.randomUUID();
      try { sessionStorage.setItem(storageKey, requestIdRef.current); } catch { /* Stable in-memory for retries. */ }
    }
    const stableRequestId = requestIdRef.current;
    start(async () => {
      try {
        const result = await completeCooking({ recipeId, planEntryId, servings: Number(cooked), requestId: stableRequestId, eaters, loggedAt, slot, ...(scheduleLeftovers ? { leftover: { date: leftoverDate, slot: leftoverSlot, portions: Number(leftoverPortions) } } : {}) });
        if ("error" in result) { setError(result.error); return; }
        setSaved({ remaining: result.remainingPortions, unmatched: result.inventoryUnmatched ?? [] });
        try { sessionStorage.removeItem(storageKey); } catch { /* Optional. */ }
      } catch { setError("We couldn't confirm the save. Retry to safely check the same cooking session."); }
    });
  }

  return <Dialog open onClose={() => { if (!pending) onClose(); }} size="lg" title="Finish cooking">
    <div className="p-6 flex flex-col gap-5">
      <H as="h2" size="md">Dinner is ready.</H>
      {saved ? <>
        <p role="status">Cooking saved. {saved.remaining} {saved.remaining === 1 ? "portion remains" : "portions remain"}.</p>
        {saved.unmatched.length ? <p className="text-sm text-ink-2">Check these inventory quantities manually: {saved.unmatched.join(", ")}.</p> : null}
        <Btn variant="primary" onClick={onContinue}>Continue to optional photo</Btn>
      </> : <form onSubmit={(event) => { event.preventDefault(); save(); }} className="flex flex-col gap-4">
        <p className="text-sm text-ink-2">Record this batch, who ate, and any leftovers. If inventory tracking is enabled in Me, ingredients are used once when cooking is recorded.</p>
        <fieldset disabled={pending} className="flex flex-col gap-4">
          <label className="text-sm flex flex-col gap-1">Portions cooked<input type="number" min="0.25" max="100" step="0.25" value={cooked} onChange={(event) => setCooked(event.target.value)} required className={control} /></label>
          <fieldset className="flex flex-col gap-2"><legend className="text-sm font-medium mb-2">Who ate? Leave everyone unchecked to save for later.</legend>
            {people.map((person) => <div key={person.id} className="flex items-center gap-3">
              <label className="flex-1 flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={person.id in portions} onChange={(event) => setPortions((current) => { const next = { ...current }; if (event.target.checked) next[person.id] = "1"; else delete next[person.id]; return next; })} />{person.name}</label>
              {person.id in portions ? <label className="flex items-center gap-2 text-xs"><input aria-label={`Portions eaten by ${person.name}`} type="number" min="0.25" max="100" step="0.25" value={portions[person.id]} onChange={(event) => setPortions({ ...portions, [person.id]: event.target.value })} className={`${control} max-w-24`} required />portions</label> : null}
            </div>)}
          </fieldset>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-sm flex flex-col gap-1">Date<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className={control} /></label>
            <label className="text-sm flex flex-col gap-1">Time<input type="time" required value={time} onChange={(event) => setTime(event.target.value)} className={control} /></label>
            <label className="text-sm flex flex-col gap-1">Meal<select value={slot} onChange={(event) => setSlot(event.target.value as Slot)} className={control}>{slots.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          </div>
          <p className="text-xs text-ink-3">Times use {timezone}. {remaining} portions left after this meal.</p>
          <label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" disabled={!planEntryId} checked={scheduleLeftovers} onChange={(event) => setScheduleLeftovers(event.target.checked)} />Plan a leftover meal</label>
          {!planEntryId && <p className="text-sm text-ink-3">Add this recipe to your plan before cooking to schedule its leftovers.</p>}
          {scheduleLeftovers ? <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-sm flex flex-col gap-1">Leftover date<input type="date" min={date} value={leftoverDate} onChange={(event) => setLeftoverDate(event.target.value)} required className={control} /></label>
            <label className="text-sm flex flex-col gap-1">Meal<select value={leftoverSlot} onChange={(event) => setLeftoverSlot(event.target.value as Slot)} className={control}>{slots.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            <label className="text-sm flex flex-col gap-1">Portions<input type="number" min="0.25" max={remaining} step="0.25" value={leftoverPortions} onChange={(event) => setLeftoverPortions(event.target.value)} required className={control} /></label>
          </div> : null}
          {error ? <p role="alert" className="text-danger text-sm">{error}</p> : null}
          <div className="flex flex-wrap gap-2"><Btn type="submit" variant="primary">{pending ? "Saving..." : "Save cooking"}</Btn><Btn type="button" onClick={onClose}>Back to recipe steps</Btn></div>
          <button type="button" onClick={onContinue} className="text-sm underline text-ink-3 min-h-11">Skip recording; continue to optional photo</button>
        </fieldset>
      </form>}
    </div>
  </Dialog>;
}

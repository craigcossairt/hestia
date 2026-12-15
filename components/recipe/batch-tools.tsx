"use client";
import { mealDay } from "./meal-context";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarPlus, Minus, Plus, X } from "lucide-react";
import { Dialog } from "@/components/ds";
import { sizeBatch, addToPlan } from "@/app/(app)/recipes/[id]/kitchen-actions";
import { recipeHref, type CookingSlot } from "@/lib/plans/meal-link";
import { quantity, portionsLabel } from "@/lib/recipes/amount";
import type { Slot } from "@/lib/types/database";

export function BatchTools({
  id,
  today,
  yieldSize,
  batch,
  slot,
  started,
  onChoose,
  onClose,
  plan = false,
  household,
}: {
  id: string;
  today: string;
  yieldSize: number;
  batch: number;
  slot: CookingSlot | null;
  started: boolean;
  onChoose: (size: number, slot: CookingSlot | null) => void;
  onClose: () => void;
  plan?: boolean;
  household: number;
}) {
  const [size, setSize] = useState(String(batch));
  const [eat, setEat] = useState(String(slot?.portions_today ?? Math.min(batch, household)));
  const [cook, setCook] = useState(slot?.cook_label ?? "");
  const [date, setDate] = useState(slot?.date ?? today);
  const [meal, setMeal] = useState<Slot>(slot?.slot ?? "dinner");
  const [saveToPlan, setSaveToPlan] = useState(plan || !!slot);
  const [ack, setAck] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const n = Number(size);
  const confirm = started && n !== batch;
  function apply() {
    if (!saveToPlan) {
      onChoose(n, slot);
      return;
    }
    start(async () => {
      try {
        if (slot) {
          const result = await sizeBatch(slot, n, Number(eat), cook);
          if ("error" in result) {
            setError(result.error);
            return;
          }
          onChoose(n, { ...slot, batch_servings: n, portions_today: Number(eat), cook_label: cook });
        } else {
          const result = await addToPlan({ id, date, slot: meal, batch: n, eat: Number(eat), cook });
          if (result.planId) {
            onClose();
            router.push(recipeHref(id, result.planId));
          } else setError(result.error || "Couldn’t add to plan.");
        }
      } catch {
        setError("Couldn’t save this meal. Please check your plan.");
      }
    });
  }
  return (
    <Dialog
      open
      title="Batch size"
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <form
        className="p-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-display">How much to make?</h2>
          <button
            disabled={pending}
            type="button"
            className="tool-button"
            onClick={onClose}
            aria-label="Close"
          >
            <X />
          </button>
        </div>
        <p>Original recipe · {portionsLabel(yieldSize)}</p>
        <div className="flex gap-2 items-center">
          <button
            type="button"
            className="tool-button"
            aria-label="Decrease portions"
            onClick={() => setSize(String(Math.max(0.25, n - 1)))}
          >
            <Minus />
          </button>
          <input
            type="number"
            className="kitchen-field grow w-24 text-center"
            aria-label="Portions to prepare"
            required
            min={0.25}
            step={0.25}
            max={100}
            value={size}
            onChange={(e) => setSize(e.target.value)}
          />
          <button
            type="button"
            className="tool-button"
            aria-label="Increase portions"
            onClick={() => setSize(String(Math.min(100, n + 1)))}
          >
            <Plus />
          </button>
        </div>
        <div className="flex gap-2 flex-wrap">
          {[0.5, 1, 2].map((k) => (
            <button
              type="button"
              className="kitchen-action"
              key={k}
              onClick={() => setSize(String(yieldSize * k))}
            >
              {quantity(k)}×
            </button>
          ))}
          <button type="button" className="kitchen-action" onClick={() => setSize(String(household))}>
            Household · {household}
          </button>
        </div>
        <label className="flex items-center gap-2 min-h-11">
          <input type="checkbox" checked={saveToPlan} onChange={(e) => setSaveToPlan(e.target.checked)} />
          {slot ? "Update this meal and shopping list" : "Add to plan and shopping list"}
        </label>
        {saveToPlan && (
          <>
            {slot ? (
              <strong>{mealDay(slot)}</strong>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                <label>
                  Date
                  <input
                    type="date"
                    className="kitchen-field w-full"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  Meal
                  <select
                    value={meal}
                    className="kitchen-field w-full"
                    onChange={(e) => setMeal(e.target.value as Slot)}
                  >
                    {["breakfast", "lunch", "dinner", "snack", "beverage", "dessert"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <label>
              Eat now{" "}
              <input
                className="kitchen-field w-24"
                type="number"
                step={0.25}
                min={0}
                max={n}
                required
                value={eat}
                onChange={(e) => setEat(e.target.value)}
              />{" "}
              · Save {quantity(Math.max(0, n - Number(eat)))}
            </label>
            <label>
              Cook (optional)
              <input
                className="kitchen-field w-full"
                maxLength={80}
                value={cook}
                onChange={(e) => setCook(e.target.value)}
              />
            </label>
          </>
        )}
        {confirm && (
          <label className="flex gap-3 items-center text-warm">
            <input required type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I’ll
            recheck anything already measured. This changes amounts in every view.
          </label>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <button className="kitchen-action kitchen-primary" disabled={pending || (confirm && !ack)}>
          {saveToPlan ? (
            <>
              <CalendarPlus size={18} />
              {slot ? "Save meal" : "Add to plan"}
            </>
          ) : (
            "Use for this cook"
          )}
        </button>
      </form>
    </Dialog>
  );
}

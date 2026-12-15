"use client";
import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { addShoppingItem, startTrip } from "@/app/(app)/shop/actions";
import { AISLE_ORDER, type Aisle } from "@/lib/grocery/derive";

export function TripTools({ trip }: { trip: string }) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("each");
  const [aisle, setAisle] = useState<Aisle>("household");
  function submit() {
    start(async () => {
      try {
        const r = await addShoppingItem({ name, qty: Number(qty), unit, aisle, trip });
        if (r.error) setMessage(r.error);
        else {
          setName("");
          setQty("1");
          setUnit("each");
          setMessage("Added " + name + ".");
        }
      } catch {
        setMessage("Couldn’t add this item. Try again.");
      }
    });
  }
  function reset() {
    if (
      !window.confirm(
        "Start a fresh trip? This clears checkmarks and removes checked extras. Your outstanding items and plan stay.",
      )
    )
      return;
    start(async () => {
      try {
        const r = await startTrip(trip);
        setMessage(r.error || "New trip started.");
      } catch {
        setMessage("Couldn’t start a new trip. Refresh and try again.");
      }
    });
  }
  return (
    <div className="text-sm">
      <div className="flex flex-wrap justify-between items-start gap-2">
        <details className="grow min-w-0">
          <summary className="cursor-pointer text-accent flex gap-2 items-center min-h-11 font-medium">
            <Plus size={17} />
            Add an item
          </summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2"
          >
            <label className="col-span-full">
              Item
              <input
                className="w-full kitchen-field"
                placeholder="Coffee, dish soap…"
                value={name}
                maxLength={160}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label>
              Amount
              <input
                className="w-full kitchen-field"
                type="number"
                step="any"
                min="0.001"
                max={10000}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
              />
            </label>
            <label>
              Unit
              <input
                className="w-full kitchen-field"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                required
              />
            </label>
            <label>
              Aisle
              <select
                className="w-full kitchen-field"
                value={aisle}
                onChange={(e) => setAisle(e.target.value as Aisle)}
              >
                {AISLE_ORDER.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <button className="self-end kitchen-action kitchen-primary" disabled={busy}>
              Add to trip
            </button>
          </form>
        </details>
        <button type="button" disabled={busy} onClick={reset} className="min-h-11 px-2 underline">
          Start new trip
        </button>
      </div>
      <p role="status">{message}</p>
    </div>
  );
}

"use client";
import { useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { Card, FoodImage } from "@/components/ds";
import { correctStock } from "@/app/(app)/inventory/actions";
import { addDays, dateInTimeZone } from "@/lib/dates";
export function PantryItemCard({
  id,
  name,
  qty,
  unit,
  pack,
  expiresAt,
  photoUrl,
  timeZone,
  today,
  location,
}: {
  id: string;
  name: string;
  qty: number;
  unit: string;
  pack: string | null;
  expiresAt: string | null;
  photoUrl: string | null;
  timeZone: string;
  today: string;
  location: string;
}) {
  const date = expiresAt ? dateInTimeZone(expiresAt, timeZone) : "";
  const [expiry, setExpiry] = useState(date);
  const [amount, setAmount] = useState(String(qty));
  const [measure, setMeasure] = useState(unit);
  const [size, setSize] = useState(pack ?? "");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const edited = date !== expiry || amount !== String(qty) || measure !== unit || size !== (pack ?? "");
  function change(next: number, nextUnit = unit, nextPack = pack) {
    if (next === 0 && !window.confirm("Remove " + name + " from " + location + "?")) return;
    start(async () => {
      try {
        const result = await correctStock({
          id,
          qty: next,
          was: { qty, unit, pack, expiresAt },
          unit: nextUnit,
          size: nextPack,
          useBy: date === expiry ? undefined : expiry || null,
        });
        setMessage(result.error || "Saved.");
      } catch {
        setMessage("Couldn’t confirm the change. Refresh inventory.");
      }
    });
  }
  return (
    <Card className="flex flex-col gap-2 p-4 min-w-0">
      <div className="flex gap-3 items-center">
        <div className="w-14 shrink-0">
          <FoodImage name={name} src={photoUrl ?? undefined} height={56} showLabel={false} />
        </div>
        <div className="min-w-0">
          <h3 className="text-lg font-medium capitalize leading-tight break-words">{name}</h3>
          <p className="text-sm text-ink-2 capitalize">
            {location}
            {pack && " · " + pack + " each"}
          </p>
        </div>
      </div>
      <fieldset disabled={pending} className="flex gap-1 items-center flex-wrap min-w-0">
        <button
          type="button"
          disabled={edited}
          onClick={() => change(Math.max(0, qty - 1))}
          className="tool-button"
          aria-label={"Decrease " + name}
        >
          <Minus size={17} />
        </button>
        <input
          type="number"
          step="any"
          min="0"
          inputMode="decimal"
          aria-label={name + " amount"}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="kitchen-field w-20 text-center [appearance:textfield]"
        />
        <button
          type="button"
          disabled={edited}
          onClick={() => change(qty + 1)}
          className="tool-button"
          aria-label={"Increase " + name}
        >
          <Plus size={17} />
        </button>
        <span className="text-sm text-ink-2 break-words">{unit}</span>
      </fieldset>
      {date && (
        <p
          className={
            "text-sm " +
            (date < today ? "text-danger" : date <= addDays(today, 4) ? "text-accent" : "text-ink-2")
          }
        >
          {date < today
            ? "Past recorded date · excluded from stock"
            : date <= addDays(today, 4)
              ? "Use soon"
              : "Use by"}{" "}
          · {date}
        </p>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer underline min-h-11 py-3">Units, package size &amp; date</summary>
        <fieldset className="grid gap-2" disabled={pending}>
          <label>
            Unit
            <input
              value={measure}
              maxLength={80}
              onChange={(e) => setMeasure(e.target.value)}
              className="kitchen-field w-full"
            />
          </label>
          <label>
            Package size (optional)
            <input
              value={size}
              maxLength={60}
              onChange={(e) => setSize(e.target.value)}
              className="kitchen-field w-full"
              placeholder="e.g. 14 oz"
            />
          </label>
          <label>
            Use-by date
            <input
              type="date"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="kitchen-field w-full min-w-0"
            />
          </label>
        </fieldset>
      </details>
      {edited ? (
        <div className="flex flex-wrap gap-2">
          <button
            disabled={pending || amount === ""}
            className="kitchen-action kitchen-primary"
            onClick={() => change(Number(amount), measure, size || null)}
          >
            Save stock
          </button>
          <button
            disabled={pending}
            className="kitchen-action"
            onClick={() => {
              setAmount(String(qty));
              setSize(pack ?? "");
              setMeasure(unit);
              setExpiry(date);
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={() => change(0)}
          className="text-sm text-ink-2 min-h-11 underline self-start"
        >
          Used up
        </button>
      )}
      <p className="text-sm" role="status">
        {message}
      </p>
    </Card>
  );
}

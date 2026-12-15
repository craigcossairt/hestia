"use client";
import { useState, useTransition, useRef } from "react";
import Link from "next/link";
import { dateInTimeZone } from "@/lib/dates";
import { quantity } from "@/lib/recipes/amount";
import type { Slot } from "@/lib/types/database";
import { eatLeftovers, storePortions } from "@/app/(app)/today/log-actions";
import { freePortions, type Leftover } from "@/lib/plans/leftovers";
import { recipeHref } from "@/lib/plans/meal-link";

export function Leftovers({ batches, zone, today }: { batches: Leftover[]; zone: string; today: string }) {
  const [status, setStatus] = useState("");
  return (
    <section id="leftovers" className="scroll-mt-8 grid gap-2">
      {(batches.length > 0 || status) && <h2 className="text-2xl font-display">Cooked portions</h2>}
      <p className="text-sm" role="status">
        {status}
      </p>
      {batches.map((b) => (
        <Batch
          key={[b.id, b.remaining_portions, b.frozen_portions, b.thaw_on, b.reserved].join("/")}
          {...{ b, zone, setStatus, today }}
        />
      ))}
    </section>
  );
}

function Batch({
  b,
  zone,
  today,
  setStatus,
}: {
  b: Leftover;
  zone: string;
  today: string;
  setStatus: (message: string) => void;
}) {
  const request = useRef<string | null>(null);
  const [slot, setSlot] = useState<Slot>("lunch");
  const available = freePortions(b);
  const [qty, setQty] = useState(String(Math.min(1, available)));
  const [frozen, setFrozen] = useState(String(b.frozen_portions));
  const [thaw, setThaw] = useState(b.thaw_on ?? "");
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const edited = String(b.frozen_portions) !== frozen || thaw !== (b.thaw_on ?? "");
  function save(eat: boolean) {
    setError("");
    setStatus("");
    start(async () => {
      try {
        if (eat) request.current ??= crypto.randomUUID();
        const r = eat
          ? await eatLeftovers({ id: b.id, slot, portions: Number(qty), request: request.current! })
          : await storePortions({
              id: b.id,
              frozen: Number(frozen),
              previous: b.frozen_portions,
              thaw: thaw || null,
              previousDate: b.thaw_on,
            });
        if (r.error) {
          setError(r.error);
          return;
        }
        request.current = null;
        setStatus(
          eat
            ? "Logged " + qty + " of " + b.name + ". You can undo this in Today."
            : "Updated " + b.name + ".",
        );
      } catch {
        setError("Couldn’t confirm this change. Check Today before retrying.");
      }
    });
  }
  return (
    <details className="border-b border-ink-l text-sm pb-2">
      <summary className="py-2 min-h-11 cursor-pointer">
        <strong className="text-base">{b.name}</strong> · Cooked {dateInTimeZone(b.cooked_at, zone)}
        <span className="block text-ink-2 mt-1">
          {quantity(available)} available · {quantity(b.reserved)} reserved · {quantity(b.frozen_portions)}{" "}
          frozen
        </span>
        {b.thaw_on && (
          <span className={b.thaw_on <= today ? "text-accent" : ""}>Thaw reminder · {b.thaw_on}</span>
        )}
      </summary>
      <fieldset disabled={busy} className="grid gap-3 py-2">
        <div className="flex flex-wrap gap-2 items-end">
          <label>
            Frozen portions
            <input
              className="kitchen-field block w-28"
              type="number"
              step="any"
              min="0"
              max={b.remaining_portions - b.reserved}
              value={frozen}
              onChange={(e) => setFrozen(e.target.value)}
            />
          </label>
          <label>
            Thaw reminder
            <input
              className="kitchen-field block max-w-full"
              type="date"
              disabled={Number(frozen) <= 0}
              value={thaw}
              onChange={(e) => setThaw(e.target.value)}
            />
          </label>
          <button className="kitchen-action" disabled={!edited || !frozen} onClick={() => save(false)}>
            Update freezer
          </button>
        </div>
        <p className="text-ink-2">
          Reduce the frozen count when you thaw portions. Reminders leave your counts unchanged.
        </p>
        {available > 0 && (
          <div className="flex gap-2 items-end flex-wrap">
            <label>
              My meal today
              <select
                className="kitchen-field block"
                value={slot}
                onChange={(e) => setSlot(e.target.value as Slot)}
              >
                {["breakfast", "lunch", "dinner", "snack", "dessert", "beverage"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Portions
              <input
                className="kitchen-field block w-24"
                type="number"
                step="any"
                min=".01"
                max={available}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </label>
            <button
              className="kitchen-action kitchen-primary"
              disabled={edited || !(Number(qty) > 0 && Number(qty) <= available)}
              onClick={() => save(true)}
            >
              Log eaten
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-4">
          <Link href={recipeHref(b.recipe_id, b.plan_entry_id)} className="underline py-2">
            View recipe
          </Link>
          {!!b.reserved && (
            <Link href="/plan" className="underline py-2">
              Log reserved portions from Plan
            </Link>
          )}
        </div>
      </fieldset>
    </details>
  );
}

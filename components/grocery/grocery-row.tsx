"use client";
import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { removeExtra, toggleGroceryItem } from "@/app/(app)/shop/actions";
import { amount } from "@/lib/recipes/amount";
import type { GroceryItem } from "@/lib/grocery/derive";
import { useGroceryPrices } from "./price-provider";

export function GroceryRow({
  item,
  initialChecked,
  from,
}: {
  item: GroceryItem;
  initialChecked: boolean;
  from: string;
}) {
  const { matches } = useGroceryPrices();
  const match = matches[item.name.toLowerCase()];
  const cents = match?.salePriceCents ?? match?.priceCents;
  const [error, setError] = useState("");
  const [checked, mark] = useOptimistic(initialChecked);
  const [pending, start] = useTransition();
  const label = amount(item);
  function change(value: boolean) {
    setError("");
    start(async () => {
      mark(value);
      try {
        const r = await toggleGroceryItem(item.key, value, from);
        if (r.error) setError(r.error);
      } catch {
        setError("Couldn’t save. Try again or open your saved offline list.");
      }
    });
  }
  return (
    <li className="grid gap-1 py-2 border-b border-ink-l last:border-b-0">
      <label className="flex min-h-12 items-center cursor-pointer gap-3">
        <input
          type="checkbox"
          className="size-5 shrink-0"
          aria-label={item.name + " · " + label}
          checked={checked}
          disabled={pending}
          onChange={(e) => change(e.target.checked)}
        />
        <span
          className={
            "grow min-w-0 text-ink break-words capitalize " + (checked ? "line-through text-ink-3" : "")
          }
        >
          {item.name}
        </span>
        <span className="max-w-[45%] text-end font-medium tabular-nums break-words">{label}</span>
      </label>
      <div className="pl-8 flex flex-wrap gap-2 items-baseline justify-between text-sm text-ink-3">
        {match?.description && (
          <span>
            {match.aisleNumber ? "Aisle " + match.aisleNumber + " · " : ""}
            {match.description}
          </span>
        )}
        {cents != null && (
          <span>{(cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} each</span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {item.changed && !checked && (
        <p className="pl-8 text-sm text-warm">
          Demand changed since you checked this item. Review what you bought.
        </p>
      )}
      {item.review && <p className="pl-8 text-sm text-warm">{item.review} before buying.</p>}
      <div className="ml-8 text-sm">
        {item.extraId ? (
          <button
            onClick={() =>
              start(async () => {
                try {
                  const r = await removeExtra(item.extraId!);
                  if (r.error) setError(r.error);
                } catch {
                  setError("Couldn’t remove this item.");
                }
              })
            }
            disabled={pending}
            className="underline min-h-11"
          >
            Remove extra
          </button>
        ) : (
          <details>
            <summary className="cursor-pointer text-ink-3 min-h-10 py-2 break-words">
              {item.fromRecipes.slice(0, 2).join(" · ")}
              {item.fromRecipes.length > 2 ? " +" + (item.fromRecipes.length - 2) : ""}
            </summary>
            <ul className="grid gap-1 mb-2">
              {item.breakdown.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <Link
              href={"/inventory?item=" + encodeURIComponent(item.name)}
              className="inline-flex items-center min-h-11 underline"
            >
              Check inventory
            </Link>
          </details>
        )}
      </div>
    </li>
  );
}

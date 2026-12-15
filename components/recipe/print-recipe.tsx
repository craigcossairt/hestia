"use client";
import { useState } from "react";
import { Printer } from "lucide-react";
import { portionsLabel, amount } from "@/lib/recipes/amount";
import type { Action, Line } from "@/lib/recipes/flow";
import type { Recipe } from "@/lib/types/database";

export function PrintRecipe({
  recipe,
  items,
  actions,
  batch,
}: {
  recipe: Recipe;
  items: Line[];
  actions: Action[];
  batch: number;
}) {
  const [card, setCard] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(false);
  return (
    <>
      <div className="flex flex-wrap gap-3 items-center my-5 print:hidden">
        <label>
          Format{" "}
          <select
            aria-label="Format"
            className="kitchen-field"
            value={card ? "card" : "page"}
            onChange={(e) => setCard(e.target.value === "card")}
          >
            <option value="page">Full page</option>
            <option value="card">4 × 6 cards</option>
          </select>
        </label>
        {recipe.recipe_notes && (
          <label className="flex items-center gap-2 min-h-11">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
            />{" "}
            Include my notes
          </label>
        )}
        <button onClick={() => window.print()} className="kitchen-action kitchen-primary">
          <Printer size={17} /> Print or save PDF
        </button>
        {card && (
          <p className="w-full text-sm text-ink-3">
            Choose 4 × 6 in your printer settings. Long methods continue on the next card.
          </p>
        )}
      </div>
      <style>{card ? "@page {size:4in 6in;margin:0.25in}" : "@page {size:auto;margin:0.6in}"}</style>
      <article className="print-sheet" data-card={card}>
        <h1>{recipe.name}</h1>
        <p>
          {portionsLabel(batch)} {recipe.time_min ? " · " + recipe.time_min + " min" : ""}
        </p>
        {batch !== recipe.servings && (
          <p>Scaled from {portionsLabel(recipe.servings)}. Check unlinked amounts in the directions.</p>
        )}
        <h2>Ingredients</h2>
        <ul>
          {items.map((line, i) => (
            <li key={line.id}>
              {line.section && items[i - 1]?.section !== line.section && <h3>{line.section}</h3>}
              <strong>{amount(line)}</strong> {line.name}
              {line.optional ? " (optional)" : ""}
            </li>
          ))}
        </ul>
        <h2>Method</h2>
        <ol>
          {actions.map((a, i) => (
            <li key={a.id}>
              {a.step.section && actions[i - 1]?.step.section !== a.step.section && <h3>{a.step.section}</h3>}
              <b>{a.number}.</b> {a.text}
              {a.allocations.length > 0 && (
                <small>
                  {a.allocations.map((alloc) => alloc.label + " " + alloc.ingredient.name).join(" · ")}
                </small>
              )}
            </li>
          ))}
        </ol>
        {includeNotes && <p className="whitespace-pre-line">{recipe.recipe_notes}</p>}
        {recipe.source_url && <small>{recipe.source_url}</small>}
      </article>
    </>
  );
}

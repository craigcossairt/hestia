"use client";

import { Plus, X } from "lucide-react";
import { parseMethod, type Capture } from "@/lib/recipes/capture";
import { parseIngredientPaste } from "@/lib/recipes/parse-ingredient-line";
import { stepTimer } from "@/lib/recipes/parse-step-timer";
import { measured } from "@/lib/recipes/amount";
import type { Ingredient, Step } from "@/lib/types/database";

export function CaptureReview({
  value,
  change,
  lines,
  method,
  setLines,
  setMethod,
}: {
  value: Capture;
  change: (delta: Partial<Capture>) => void;
  lines: string;
  method: string;
  setLines: (v: string) => void;
  setMethod: (v: string) => void;
}) {
  const ingredients = value.ingredients,
    steps = value.steps;
  function ingredient(i: number, patch: Partial<Ingredient>) {
    change({ ingredients: ingredients.map((line, index) => (index === i ? { ...line, ...patch } : line)) });
  }
  function direction(i: number, patch: Partial<Step>) {
    change({ steps: steps.map((s, index) => (i === index ? { ...s, ...patch } : s)) });
  }
  function appendLines() {
    const added = parseIngredientPaste(lines);
    change({ ingredients: [...ingredients, ...added] });
    setLines("");
  }
  function appendSteps() {
    change({ steps: [...steps, ...parseMethod(method)] });
    setMethod("");
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label>
          Servings
          <input
            type="number"
            min={1}
            max={100}
            className="kitchen-field w-full"
            value={value.servings ?? ""}
            placeholder="Confirm yield"
            onChange={(e) => change({ servings: e.target.value ? e.target.valueAsNumber : null })}
          />
        </label>
        <label>
          Total minutes
          <input
            type="number"
            min={0}
            className="kitchen-field w-full"
            value={value.time_min ?? ""}
            placeholder="Unknown"
            onChange={(e) => change({ time_min: e.target.value ? e.target.valueAsNumber : null })}
          />
        </label>
      </div>
      {value.yield_text && <p>Source yield · {value.yield_text}</p>}
      <h3 className="text-2xl font-display">Ingredients</h3>
      <ol>
        {ingredients.map((row, i) => (
          <li key={i} className="grid gap-2 py-3 border-t border-ink-l">
            {row.section && row.section !== ingredients[i - 1]?.section && <b>{row.section}</b>}
            {row.raw && <small className="text-ink-3 text-sm break-words">{row.raw}</small>}
            <div className="flex gap-2">
              <input
                aria-label={"Ingredient " + (i + 1)}
                className="kitchen-field grow"
                placeholder="Ingredient"
                value={row.name}
                onChange={(e) => ingredient(i, { name: e.target.value })}
              />
              <button
                type="button"
                aria-label={"Remove ingredient " + (i + 1)}
                className="w-11 shrink-0 grid place-items-center"
                onClick={() => change({ ingredients: ingredients.filter((_, j) => i !== j) })}
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <input
                aria-label={"Quantity " + (i + 1)}
                type="number"
                min={0}
                step="any"
                className="kitchen-field"
                placeholder="Unknown"
                value={row.qty || ""}
                onChange={(e) =>
                  ingredient(i, {
                    qty: e.target.valueAsNumber || 0,
                    amount_kind:
                      row.amount_kind === "range" ? "range" : e.target.valueAsNumber ? "exact" : "unknown",
                    qty_max: row.amount_kind === "range" ? row.qty_max : undefined,
                  })
                }
              />
              <input
                aria-label={"Unit " + (i + 1)}
                className="kitchen-field"
                placeholder="Unit"
                value={row.unit}
                onChange={(e) => ingredient(i, { unit: e.target.value })}
              />
              <select
                className="kitchen-field"
                aria-label={"Measure " + (i + 1)}
                value={row.amount_kind ?? (row.qty ? "exact" : "unknown")}
                onChange={(e) =>
                  ingredient(i, {
                    amount_kind: e.target.value as Ingredient["amount_kind"],
                    ...(!["exact", "range"].includes(e.target.value) ? { qty: 0, qty_max: undefined } : {}),
                  })
                }
              >
                {["exact", "range", "as needed", "to taste", "unknown"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              {row.amount_kind === "range" && (
                <input
                  aria-label={"Upper quantity " + (i + 1)}
                  type="number"
                  placeholder="Up to"
                  min={row.qty}
                  step="any"
                  className="kitchen-field"
                  value={row.qty_max ?? ""}
                  onChange={(e) => ingredient(i, { qty_max: e.target.valueAsNumber || undefined })}
                />
              )}
              {(row.package_size || /^(can|jar|box|bag|package|bottle)s?$/.test(row.unit)) && (
                <input
                  className="kitchen-field"
                  placeholder="Pack size"
                  aria-label={"Package size " + (i + 1)}
                  value={row.package_size ?? ""}
                  onChange={(e) => ingredient(i, { package_size: e.target.value })}
                />
              )}
              <label className="min-h-11 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!row.optional}
                  onChange={(e) => ingredient(i, { optional: e.target.checked })}
                />{" "}
                Optional
              </label>
            </div>
            {!measured(row) && (
              <div className="text-warm">Check amount · excluded from automatic shopping and pantry use.</div>
            )}
          </li>
        ))}
      </ol>
      <label>
        Paste or type ingredients, one per line
        <textarea
          rows={3}
          className="kitchen-field w-full"
          value={lines}
          placeholder={"1 ½ cups flour\nSalt to taste"}
          onChange={(e) => setLines(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="kitchen-action justify-self-start"
        onClick={() => {
          if (lines.trim()) appendLines();
          else change({ ingredients: [...ingredients, { name: "", unit: "each", qty: 0 }] });
        }}
      >
        <Plus size={17} />
        {lines.trim() ? "Read ingredients" : "Add a row"}
      </button>
      <h3 className="text-2xl font-display">Method</h3>
      <ol>
        {steps.map((step, i) => (
          <li key={i} className="py-2 border-t border-ink-l">
            {step.section && step.section !== steps[i - 1]?.section && <b>{step.section}</b>}
            <div className="flex gap-1 items-start">
              <label className="grow">
                Step {i + 1}
                <textarea
                  rows={3}
                  className="kitchen-field w-full mt-1"
                  value={step.text}
                  onChange={(e) =>
                    direction(i, {
                      text: e.target.value,
                      timer_note: undefined,
                      timer_sec: undefined,
                      ...stepTimer(e.target.value),
                    })
                  }
                />
              </label>
              <button
                type="button"
                aria-label={"Remove step " + (i + 1)}
                className="min-h-11 w-11 grid place-items-center"
                onClick={() => change({ steps: steps.filter((_, j) => j !== i) })}
              >
                <X size={18} />
              </button>
            </div>
            <label className="flex items-center gap-2">
              Timer (sec)
              <input
                type="number"
                min="0"
                className="kitchen-field w-28"
                value={step.timer_sec ?? ""}
                onChange={(e) => direction(i, { timer_sec: e.target.valueAsNumber || undefined })}
              />
            </label>
            {step.timer_note && <p className="text-warm">{step.timer_note}</p>}
          </li>
        ))}
      </ol>
      <label>
        Paste or type steps, one per line
        <textarea
          rows={3}
          className="kitchen-field w-full"
          value={method}
          placeholder={"Stir until smooth.\nRest for 10 minutes."}
          onChange={(e) => setMethod(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="kitchen-action justify-self-start"
        onClick={() => {
          if (method.trim()) appendSteps();
          else change({ steps: [...steps, { text: "" }] });
        }}
      >
        <Plus size={17} />
        {method.trim() ? "Read steps" : "Add a step"}
      </button>
      <label>
        Tags, separated by commas
        <input
          className="kitchen-field w-full"
          value={value.tags.join(",")}
          onChange={(e) => change({ tags: e.target.value.split(",") })}
        />
      </label>
      <details open={value.nutrition_source !== "unknown"}>
        <summary className="cursor-pointer py-3">Nutrition per serving · {value.nutrition_source}</summary>
        <p>Leave unknowns empty. Check that the serving size matches the source.</p>
        <div className="grid grid-cols-2 gap-2 my-2">
          {(["kcal", "protein", "carbs", "fat"] as const).map((key) => (
            <label key={key}>
              {key === "kcal" ? "Calories" : key + " (g)"}
              <input
                type="number"
                min={0}
                className="kitchen-field w-full"
                value={value[key] ?? ""}
                placeholder="Unknown"
                onChange={(e) =>
                  change({
                    [key]: e.target.value ? e.target.valueAsNumber : null,
                    nutrition_source:
                      value.nutrition_source === "unknown" ? "source" : value.nutrition_source,
                  })
                }
              />
            </label>
          ))}
        </div>
        <label>
          Nutrition source{" "}
          <select
            className="kitchen-field"
            value={value.nutrition_source}
            onChange={(e) => change({ nutrition_source: e.target.value as Capture["nutrition_source"] })}
          >
            {["unknown", "source", "estimated", "verified"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </details>
      {!!value.tips?.length && (
        <label>
          Tips
          <textarea
            className="kitchen-field w-full"
            value={value.tips.join("\n")}
            onChange={(e) => change({ tips: e.target.value.split("\n") })}
          />
        </label>
      )}
      {value.family_modifications?.map((n, i) => (
        <label key={i}>
          {n.member_name}’s serving
          <input
            className="kitchen-field w-full"
            value={n.notes}
            onChange={(e) =>
              change({
                family_modifications: value.family_modifications?.map((note, j) =>
                  i === j ? { ...note, notes: e.target.value } : note,
                ),
              })
            }
          />
        </label>
      ))}
    </>
  );
}

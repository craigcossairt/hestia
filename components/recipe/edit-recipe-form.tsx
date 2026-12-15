"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Upload, Image as ImageIcon } from "lucide-react";
import { Card, Label, Body, Btn, Mono, Chip } from "@/components/ds";
import {
  updateRecipe,
  uploadRecipePhoto,
  deleteRecipe,
  recalculateRecipeMacros,
  type RecipePatch,
} from "@/app/(app)/recipes/actions";
import { StepPhotoControl } from "./step-photo-control";
import { newEditableStep } from "@/lib/recipes/editable-step";
import { quantity } from "@/lib/recipes/amount";
import { RECIPE_UNIT_OPTIONS } from "@/lib/recipes/quantity";
import { preparePhoto } from "@/lib/recipes/photo";
import type { Ingredient, Step, NutritionSource } from "@/lib/types/database";
import type { ParsedIngredient } from "@/lib/recipes/parse-ingredient-line";
import {
  leadingNumber,
  parseIngredientLine,
  parseIngredientPaste,
} from "@/lib/recipes/parse-ingredient-line";
import { parseStepTimer, stepTimer } from "@/lib/recipes/parse-step-timer";
import { combineStepTimer, splitStepTimer } from "@/lib/recipes/step-timer-display";
import { normalizeIngredients, normalizeSteps, normalizeTips } from "@/lib/recipes/normalize-recipe-form";
import { cn } from "@/lib/utils";

const COMMON_TAGS = [
  "breakfast",
  "lunch",
  "dinner",
  "dessert",
  "snack",
  "beverage",
  "high-protein",
  "vegetarian",
  "vegan",
  "under-30min",
  "one-pan",
  "low-carb",
  "gluten-free",
];

const AISLE_OPTIONS = ["produce", "protein", "dairy", "pantry", "frozen", "spices", "bakery"] as const;

function readAmount(raw: string) {
  const text = raw.trim();
  if (!text || text === "0") return 0;
  const parsed = leadingNumber(text);
  return parsed && !parsed.rest.trim() ? parsed.value : null;
}

interface InitialRecipe {
  name: string;
  photo_url: string | null;
  time_min: number | null;
  nutrition_source: NutritionSource;
  revision: string;
  yield_confirmed: boolean;
  prep_min?: number | null;
  cook_min?: number | null;
  servings: number;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  ingredients: Ingredient[];
  steps: Step[];
  tags: string[];
  tips: string[];
}

interface FormState extends InitialRecipe {
  prep_min: number | null;
  cook_min: number | null;
}

function buildInitialForm(initial: InitialRecipe): FormState {
  return {
    ...initial,
    tips: normalizeTips(initial.tips),
    ingredients: normalizeIngredients(initial.ingredients),
    steps: normalizeSteps(initial.steps),
    prep_min: initial.prep_min ?? null,
    cook_min: initial.cook_min ?? null,
  };
}

interface EditRecipeFormProps {
  back: string;
  recipeId: string;
  initial: InitialRecipe;
}

export function EditRecipeForm({ recipeId, initial, back }: EditRecipeFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => buildInitialForm(initial));
  const [pending, start] = useTransition();
  const [changingPhoto, setChangingPhoto] = useState(false);
  const [photoEdited, setPhotoEdited] = useState(false);
  const [macroPending, startMacro] = useTransition();
  const [status, setStatus] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState<Record<number, string>>({});

  const totalMin =
    form.prep_min === initial.prep_min && form.cook_min === initial.cook_min
      ? form.time_min
      : form.prep_min === null && form.cook_min === null
        ? null
        : (form.prep_min ?? 0) + (form.cook_min ?? 0);

  function patch<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((cur) => ({
      ...cur,
      [key]: value,
      ...(["kcal", "protein", "carbs", "fat"].includes(key) && cur.nutrition_source === "unknown"
        ? { nutrition_source: "source" as const }
        : {}),
      ...(key === "servings" ? { yield_confirmed: true } : {}),
    }));
  }

  function mergeParsedIngredient(ing: Ingredient, parsed: ParsedIngredient): Ingredient {
    return {
      ...ing,
      ...parsed,
      qty_max: parsed.qty_max,
      package_size: parsed.package_size,
      aisle: ing.aisle ?? parsed.aisle,
    };
  }

  function parseIngredientRow(index: number, raw: string) {
    const parsed = parseIngredientLine(raw);
    if (!parsed) return;
    setQtyDrafts((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
    setForm((cur) => ({
      ...cur,
      ingredients: cur.ingredients.map((x, j) => (j === index ? mergeParsedIngredient(x, parsed) : x)),
    }));
  }

  function commitQtyDraft(index: number, raw: string) {
    const parsed = readAmount(raw);
    if (parsed == null) return;
    setQtyDrafts((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
    setForm((cur) => ({
      ...cur,
      ingredients: cur.ingredients.map((x, j) =>
        j === index
          ? { ...x, qty: parsed, amount_kind: parsed > 0 ? "exact" : "unknown", qty_max: undefined }
          : x,
      ),
    }));
  }

  function parseAllIngredients() {
    setQtyDrafts({});
    setForm((cur) => ({
      ...cur,
      ingredients: cur.ingredients.map((ing) => {
        const parsed = parseIngredientLine(ing.name);
        if (!parsed) return ing;
        return mergeParsedIngredient(ing, parsed);
      }),
    }));
  }

  function handleIngredientPaste(e: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("\n")) return;
    e.preventDefault();
    const rows = parseIngredientPaste(text);
    if (rows.length === 0) return;
    setQtyDrafts({});
    setForm((cur) => {
      const next = [...cur.ingredients];
      next[index] = mergeParsedIngredient(next[index], rows[0]);
      for (let i = 1; i < rows.length; i++) {
        next.splice(index + i, 0, rows[i]);
      }
      return { ...cur, ingredients: next };
    });
  }

  function parseStepRow(index: number) {
    setForm((cur) => {
      const step = cur.steps[index];
      if (!step?.text.trim()) return cur;
      if (step.timer_sec != null && step.timer_sec > 0) return cur;
      const sec = parseStepTimer(step.text);
      if (sec == null) return cur;
      return {
        ...cur,
        steps: cur.steps.map((x, j) => (j === index ? { ...x, ...stepTimer(step.text) } : x)),
      };
    });
  }

  function parseAllStepTimers() {
    setForm((cur) => ({
      ...cur,
      steps: cur.steps.map((step) => {
        if (step.timer_sec != null && step.timer_sec > 0) return step;
        const sec = parseStepTimer(step.text);
        if (sec == null) return step;
        return { ...step, ...stepTimer(step.text) };
      }),
    }));
  }

  function recalcMacros() {
    setStatus(null);
    startMacro(async () => {
      const r = await recalculateRecipeMacros(recipeId, {
        ingredients: form.ingredients,
        servings: form.servings,
      });
      if (r?.error) {
        setStatus(`Error: ${r.error}`);
        return;
      }
      if (!r?.ok) return;
      setForm((cur) => ({
        ...cur,
        nutrition_source: "estimated",
        kcal: r.kcal ?? cur.kcal,
        protein: r.protein ?? cur.protein,
        carbs: r.carbs ?? cur.carbs,
        fat: r.fat ?? cur.fat,
      }));
      const cov = r.coverage != null ? ` (${Math.round(r.coverage * 100)}% ingredients matched)` : "";
      setStatus(`Estimate ready${cov}. Review it before saving.`);
    });
  }

  function save() {
    if (Object.values(qtyDrafts).some((raw) => readAmount(raw) == null)) {
      setStatus("Check the amounts. Use a number or a fraction like 1 1/2.");
      return;
    }
    setStatus(null);
    const payload: RecipePatch = {
      name: form.name,
      ...(photoEdited ? { photo_url: form.photo_url } : {}),
      time_min: totalMin,
      revision: form.revision,
      yield_confirmed: form.yield_confirmed,
      nutrition_source: form.nutrition_source,
      prep_min: form.prep_min,
      cook_min: form.cook_min,
      servings: form.servings,
      kcal: form.kcal,
      protein: form.protein,
      carbs: form.carbs,
      fat: form.fat,
      ingredients: form.ingredients,
      steps: form.steps,
      tags: form.tags,
      tips: form.tips.filter((t) => t.trim()),
    };
    start(async () => {
      try {
        const r = await updateRecipe(recipeId, payload);
        if (r.error) {
          setStatus("Error · " + r.error);
          return;
        }
        router.push(back);
      } catch {
        setStatus("Error · Couldn’t save. Your edits are still here.");
      }
    });
  }

  function doDelete() {
    start(async () => {
      try {
        const result = await deleteRecipe(recipeId, form.revision);
        if (result?.error) setStatus("Error · " + result.error);
      } catch {
        setStatus("Error · Check your connection before trying again.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <PhotoEditor
        recipeId={recipeId}
        currentUrl={form.photo_url}
        onChanging={setChangingPhoto}
        onChange={(url, alreadySaved) => {
          patch("photo_url", url);
          setPhotoEdited(!alreadySaved);
        }}
      />

      <Card className="p-6 flex flex-col gap-4">
        <Label accent>basics</Label>
        <Field label="Name">
          <input value={form.name} onChange={(e) => patch("name", e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Prep (min)">
            <input
              type="number"
              min={0}
              max={480}
              value={form.prep_min ?? ""}
              onChange={(e) => patch("prep_min", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
          <Field label="Cook / bake (min)">
            <input
              type="number"
              min={0}
              max={480}
              value={form.cook_min ?? ""}
              onChange={(e) => patch("cook_min", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
          <Field label="Total (min)">
            <input
              type="number"
              readOnly
              value={totalMin ?? ""}
              className={cn(inputClass, "bg-paper-2 text-ink-3 cursor-default")}
              aria-label="Total time in minutes"
            />
          </Field>
          <Field label="Servings">
            <input
              type="number"
              min={1}
              max={100}
              value={form.servings}
              onChange={(e) => patch("servings", Number(e.target.value) || 1)}
              className={inputClass}
            />
          </Field>
        </div>
        <label className="flex gap-2 items-center min-h-11">
          <input
            type="checkbox"
            checked={form.yield_confirmed}
            onChange={(e) => patch("yield_confirmed", e.target.checked)}
          />{" "}
          I checked that this makes {form.servings} servings
        </label>
        <Body dim size="sm">
          Changes to ingredients, amounts, servings or steps may require another Flow review.
        </Body>
      </Card>

      <Card className="p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label accent>macros (per serving)</Label>
          <div className="flex items-center gap-2">
            <Body size="xs" dim className="hidden sm:inline">
              Leave missing values blank.
            </Body>
            <Btn variant="outline" size="sm" onClick={recalcMacros} disabled={macroPending || pending}>
              {macroPending ? "Calculating…" : "Recalculate macros"}
            </Btn>
          </div>
        </div>
        <label>
          Nutrition source{" "}
          <select
            className="kitchen-field"
            value={form.nutrition_source}
            onChange={(e) => patch("nutrition_source", e.target.value as NutritionSource)}
          >
            {["unknown", "source", "estimated", "verified"].map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Field label="kcal">
            <input
              type="number"
              min={0}
              value={form.kcal ?? ""}
              onChange={(e) => patch("kcal", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
          <Field label="protein">
            <input
              type="number"
              min={0}
              value={form.protein ?? ""}
              onChange={(e) => patch("protein", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
          <Field label="carbs">
            <input
              type="number"
              min={0}
              value={form.carbs ?? ""}
              onChange={(e) => patch("carbs", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
          <Field label="fat">
            <input
              type="number"
              min={0}
              value={form.fat ?? ""}
              onChange={(e) => patch("fat", e.target.value ? e.target.valueAsNumber : null)}
              className={inputClass}
            />
          </Field>
        </div>
      </Card>

      <Card className="p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label accent>ingredients</Label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={parseAllIngredients}
              className="text-ink-3 hover:text-ink text-[12px]"
            >
              parse quantities
            </button>
            <button
              type="button"
              onClick={() =>
                patch("ingredients", [
                  ...form.ingredients,
                  { name: "", qty: 0, unit: "each", amount_kind: "unknown" },
                ])
              }
              className="text-ink-3 hover:text-ink text-[12px] flex items-center gap-1"
            >
              <Plus size={12} /> add row
            </button>
          </div>
        </div>
        <ul className="flex flex-col gap-2">
          {form.ingredients.map((ing, i) => (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] sm:grid-cols-[minmax(0,1fr)_70px_90px_100px_44px] gap-2 items-center border-t border-ink-l py-2"
            >
              {(ing.section || (ing.amount_kind && ing.amount_kind !== "exact")) && (
                <span className="col-span-full text-sm text-ink-3">
                  {ing.section} {ing.amount_kind === "range" ? ing.qty + "–" + ing.qty_max : ing.amount_kind}
                </span>
              )}
              <input
                aria-label={"Ingredient " + (i + 1)}
                value={ing.name}
                onChange={(e) =>
                  patch(
                    "ingredients",
                    form.ingredients.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                  )
                }
                onBlur={(e) => parseIngredientRow(i, e.target.value)}
                onPaste={(e) => handleIngredientPaste(e, i)}
                placeholder="ingredient"
                className={cn(inputClass, "col-span-2 sm:col-span-1")}
              />
              <div>
                <input
                  type="text"
                  aria-label={"Amount " + (i + 1)}
                  aria-invalid={qtyDrafts[i] !== undefined && readAmount(qtyDrafts[i]) === null}
                  value={qtyDrafts[i] ?? (ing.qty ? quantity(ing.qty) : "")}
                  onChange={(e) => setQtyDrafts({ ...qtyDrafts, [i]: e.target.value })}
                  onBlur={(e) => {
                    if (qtyDrafts[i] !== undefined) commitQtyDraft(i, e.target.value);
                  }}
                  className={inputClass}
                />
                {qtyDrafts[i] !== undefined && readAmount(qtyDrafts[i]) === null && (
                  <p className="text-xs">Use 1 or 1/2</p>
                )}
              </div>
              {i === 0 && (
                <datalist id="recipe-units">
                  {RECIPE_UNIT_OPTIONS.map((unit) => (
                    <option key={unit} value={unit} />
                  ))}
                </datalist>
              )}
              <input
                list="recipe-units"
                aria-label={"Unit " + (i + 1)}
                value={ing.unit}
                onChange={(e) =>
                  patch(
                    "ingredients",
                    form.ingredients.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)),
                  )
                }
                placeholder="unit"
                className={inputClass}
              />
              <select
                aria-label={"Aisle " + (i + 1)}
                value={ing.aisle ?? ""}
                onChange={(e) =>
                  patch(
                    "ingredients",
                    form.ingredients.map((x, j) =>
                      j === i
                        ? {
                            ...x,
                            aisle: (e.target.value || undefined) as Ingredient["aisle"] | undefined,
                          }
                        : x,
                    ),
                  )
                }
                className={inputClass}
              >
                <option value="">—</option>
                {AISLE_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setQtyDrafts(
                    Object.fromEntries(
                      Object.entries(qtyDrafts)
                        .filter(([key]) => Number(key) !== i)
                        .map(([key, value]) => [Number(key) > i ? Number(key) - 1 : Number(key), value]),
                    ),
                  );
                  patch(
                    "ingredients",
                    form.ingredients.filter((_, j) => j !== i),
                  );
                }}
                className="text-ink-3 hover:text-danger grid place-items-center min-h-11 rounded"
                aria-label={"Remove ingredient " + (i + 1)}
              >
                <Trash2 size={14} />
              </button>
              <div className="col-span-full flex flex-wrap gap-3 text-sm">
                <label className="flex gap-2 min-h-11 items-center">
                  <input
                    type="checkbox"
                    checked={!!ing.optional}
                    onChange={(e) =>
                      patch(
                        "ingredients",
                        form.ingredients.map((x, j) => (i === j ? { ...x, optional: e.target.checked } : x)),
                      )
                    }
                  />{" "}
                  Optional
                </label>
                {(ing.package_size || /^(?:jar|can|package|bottle|bag|box)/.test(ing.unit)) && (
                  <input
                    aria-label={"Pack size " + (i + 1)}
                    placeholder="Pack size"
                    className="kitchen-field"
                    value={ing.package_size ?? ""}
                    onChange={(e) =>
                      patch(
                        "ingredients",
                        form.ingredients.map((x, j) =>
                          i === j ? { ...x, package_size: e.target.value } : x,
                        ),
                      )
                    }
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label accent>steps</Label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={parseAllStepTimers}
              className="text-ink-3 hover:text-ink text-[12px]"
            >
              parse timers
            </button>
            <button
              type="button"
              onClick={() => patch("steps", [...form.steps, newEditableStep()])}
              className="text-ink-3 hover:text-ink text-[12px] flex items-center gap-1"
            >
              <Plus size={12} /> add step
            </button>
          </div>
        </div>
        <ol className="flex flex-col gap-3">
          {form.steps.map((step, i) => (
            <li
              key={step.id ?? ("clientKey" in step ? String(step.clientKey) : i)}
              className="flex flex-wrap gap-2 items-start"
            >
              <Mono className="text-ink-3 text-[14px] mt-2 w-7 shrink-0">
                {String(i + 1).padStart(2, "0")}
              </Mono>
              {step.id && (
                <StepPhotoControl
                  recipeId={recipeId}
                  revision={initial.revision}
                  stepId={step.id}
                  number={i + 1}
                  photoUrl={step.photo_url}
                  disabled={pending}
                />
              )}
              <textarea
                aria-label={"Step " + (i + 1)}
                value={step.text}
                onChange={(e) =>
                  patch(
                    "steps",
                    form.steps.map((x, j) =>
                      j === i
                        ? { ...x, text: e.target.value, timer_note: undefined, timer_sec: undefined }
                        : x,
                    ),
                  )
                }
                onBlur={() => parseStepRow(i)}
                rows={2}
                className={cn(inputClass, "flex-auto sm:flex-1 resize-y")}
              />
              <div className="flex gap-1 mt-1 shrink-0">
                {(() => {
                  const { hours, minutes } = splitStepTimer(step.timer_sec);
                  return (
                    <>
                      <input
                        type="number"
                        min={0}
                        placeholder="h"
                        aria-label="timer hours"
                        value={hours > 0 ? hours : ""}
                        onChange={(e) => {
                          const h = e.target.value === "" ? 0 : Number(e.target.value);
                          patch(
                            "steps",
                            form.steps.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    timer_sec: combineStepTimer(h, splitStepTimer(x.timer_sec).minutes),
                                  }
                                : x,
                            ),
                          );
                        }}
                        className={cn(inputClass, "w-12")}
                      />
                      <input
                        type="number"
                        min={0}
                        max={59}
                        placeholder="m"
                        aria-label="timer minutes"
                        value={minutes > 0 ? minutes : ""}
                        onChange={(e) => {
                          const m = e.target.value === "" ? 0 : Number(e.target.value);
                          patch(
                            "steps",
                            form.steps.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    timer_sec: combineStepTimer(splitStepTimer(x.timer_sec).hours, m),
                                  }
                                : x,
                            ),
                          );
                        }}
                        className={cn(inputClass, "w-12")}
                      />
                    </>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() =>
                  patch(
                    "steps",
                    form.steps.filter((_, j) => j !== i),
                  )
                }
                className="text-ink-3 hover:text-danger p-1 rounded mt-2"
                aria-label="remove step"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="p-6 flex flex-col gap-3">
        <Label accent>tags</Label>
        <div className="flex flex-wrap gap-2">
          {COMMON_TAGS.map((t) => (
            <Chip
              key={t}
              variant={form.tags.includes(t) ? "fill" : "default"}
              interactive
              onClick={() =>
                patch("tags", form.tags.includes(t) ? form.tags.filter((x) => x !== t) : [...form.tags, t])
              }
            >
              {t}
            </Chip>
          ))}
        </div>
      </Card>

      <Card className="p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label accent>tips</Label>
          <button
            type="button"
            onClick={() => patch("tips", [...form.tips, ""])}
            className="text-ink-3 hover:text-ink text-[12px] flex items-center gap-1"
          >
            <Plus size={12} /> add tip
          </button>
        </div>
        <ol className="flex flex-col gap-2">
          {form.tips.map((tip, i) => (
            <li key={i} className="flex gap-2 items-start">
              <Mono className="text-ink-3 text-[14px] mt-2 w-7 shrink-0">
                {String(i + 1).padStart(2, "0")}
              </Mono>
              <textarea
                value={tip}
                onChange={(e) =>
                  patch(
                    "tips",
                    form.tips.map((x, j) => (j === i ? e.target.value : x)),
                  )
                }
                rows={2}
                placeholder="Tip for best results…"
                className={cn(inputClass, "flex-1 resize-y")}
              />
              <button
                type="button"
                onClick={() =>
                  patch(
                    "tips",
                    form.tips.filter((_, j) => j !== i),
                  )
                }
                className="text-ink-3 hover:text-danger p-1 rounded mt-2"
                aria-label="remove tip"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ol>
        {form.tips.length === 0 ? (
          <Body size="xs" dim>
            No tips yet — add one above.
          </Body>
        ) : null}
      </Card>

      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 bg-paper/90 backdrop-blur p-3 rounded-card border border-ink-l/40">
        <div className="flex items-center gap-3">
          <Btn variant="primary" onClick={save} disabled={pending || macroPending || changingPhoto}>
            {pending ? "Saving…" : "Save changes"}
          </Btn>
          <Btn variant="ghost" onClick={() => router.push(back)}>
            Cancel
          </Btn>
        </div>
        {status ? (
          <Body size="xs" className={status.startsWith("Error") ? "text-danger" : "text-success"}>
            {status}
          </Body>
        ) : null}
      </div>

      <Card className="p-5 border-danger/30 flex flex-col gap-3">
        <Label className="text-danger">danger zone</Label>
        <Body size="sm" dim>
          Deleting a recipe permanently removes its versions, scans, private dish photo, bookmarks, ratings
          and associated batches, including leftovers. Scheduled slots lose the recipe. Saved offline copies
          on other devices may remain.
        </Body>
        {confirmingDelete ? (
          <div className="flex items-center gap-2">
            <Btn
              variant="primary"
              onClick={doDelete}
              disabled={pending || changingPhoto}
              className="!bg-danger !border-danger"
            >
              Yes, delete forever
            </Btn>
            <Btn variant="ghost" onClick={() => setConfirmingDelete(false)}>
              Cancel
            </Btn>
          </div>
        ) : (
          <Btn variant="outline" onClick={() => setConfirmingDelete(true)} className="self-start">
            Delete recipe
          </Btn>
        )}
      </Card>
    </div>
  );
}

const inputClass =
  "w-full min-w-0 min-h-11 px-2 py-1.5 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[13px] outline-none focus:border-accent";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3">{label}</span>
      {children}
    </label>
  );
}

// ────────────────────────────────────────────────────────────────────
// Photo: private image upload OR URL paste OR keep current.
// Persists immediately on upload so the form state and the DB stay in
// sync — the rest of the form's "Save changes" button doesn't gate the
// photo specifically.
// ────────────────────────────────────────────────────────────────────
function PhotoEditor({
  recipeId,
  currentUrl,
  onChange,
  onChanging,
}: {
  recipeId: string;
  currentUrl: string | null;
  onChange: (url: string | null, alreadySaved?: boolean) => void;
  onChanging: (value: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, start] = useTransition();
  const [urlInput, setUrlInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleFile(file: File) {
    setError(null);
    onChanging(true);
    start(async () => {
      try {
        const { base64, contentType } = await preparePhoto(file);
        const r = await uploadRecipePhoto({ recipeId, base64, contentType });
        if (r.error) setError(r.error);
        else if (r.url) onChange(r.url, true);
      } catch (error) {
        setError(
          error instanceof Error ? error.message : "Couldn’t upload this photo. Your edits are still here.",
        );
      } finally {
        onChanging(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    });
  }

  function applyUrl() {
    setError(null);
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    try {
      if (!/^https?:$/.test(new URL(trimmed).protocol)) throw new Error("Invalid link");
    } catch {
      setError("That doesn't look like a URL.");
      return;
    }
    onChange(trimmed);
    setUrlInput("");
  }

  return (
    <Card className="p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Label accent>photo</Label>
        {error ? (
          <Body size="xs" className="text-danger">
            {error}
          </Body>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-4 items-start">
        <div className="w-32 h-32 shrink-0 rounded-card overflow-hidden border border-ink-l bg-paper-2 flex items-center justify-center">
          {currentUrl ? (
            // Plain <img> rather than next/image so non-allowlisted hosts
            // (Pexels, Wikimedia Commons, user uploads) just work.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={currentUrl} alt="recipe photo" className="w-full h-full object-cover" />
          ) : (
            <ImageIcon size={28} className="text-ink-3" />
          )}
        </div>
        <fieldset disabled={uploading} className="flex-1 flex flex-col gap-3 min-w-[min(100%,15rem)]">
          <div className="flex flex-col gap-1">
            <Body size="xs" dim>
              Choose a private photo to save immediately
            </Body>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = ""; // allow re-upload of same file
              }}
            />
            <Btn variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              <span className="inline-flex items-center gap-1.5">
                <Upload size={14} />
                {uploading ? "Uploading…" : "Choose file"}
              </span>
            </Btn>
          </div>
          <div className="flex flex-col gap-1">
            <Body size="xs" dim>
              …or paste an image URL
            </Body>
            <div className="flex gap-2">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://…"
                className={inputClass}
              />
              <Btn variant="ghost" size="sm" onClick={applyUrl}>
                Use
              </Btn>
            </div>
          </div>
          {currentUrl ? (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="self-start text-ink-3 hover:text-danger min-h-11 text-sm"
            >
              Remove photo
            </button>
          ) : null}
        </fieldset>
      </div>
    </Card>
  );
}

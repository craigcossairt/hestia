"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Dialog, H, Body, Btn, Label, Mono } from "@/components/ds";
import { logCustomMeal } from "@/app/(app)/today/log-actions";
import { createClient } from "@/lib/supabase/client";
import { dateInTimeZone, localDateTimeToUtc, timeInTimeZone } from "@/lib/dates";
import { parseNutrition, validateNutritionEstimate, type NutritionValues } from "@/lib/nutrition/log-values";
import type { Slot } from "@/lib/types/database";
import { cn } from "@/lib/utils";

type Mode = "library" | "quick";
interface RecipeRow extends NutritionValues { id: string; name: string; }
interface LogMealModalProps {
  open: boolean; onClose: () => void; defaultSlot?: Slot | null;
  familyMemberId?: string | null; scopeLabel?: string; date?: string; timeZone?: string;
}
interface EntryProps {
  defaultSlot: Slot | null; familyMemberId: string | null; onLogged: () => void;
  date: string; timeZone: string; onBusy: (busy: boolean) => void;
}
const inputClass = "w-full px-3 py-3 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[14px] focus-visible:outline-2 focus-visible:outline-accent";

export function LogMealModal({ open, onClose, defaultSlot, familyMemberId, scopeLabel, date, timeZone = "UTC" }: LogMealModalProps) {
  const [mode, setMode] = useState<Mode>("library");
  const [busy, setBusy] = useState(false);
  const selectedDate = date ?? dateInTimeZone(new Date(), timeZone);
  const props: EntryProps = { defaultSlot: defaultSlot ?? null, familyMemberId: familyMemberId ?? null,
    date: selectedDate, timeZone, onLogged: onClose, onBusy: setBusy };
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} size="lg">
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <Label accent>log a meal</Label>
          <Btn variant="ghost" size="sm" disabled={busy} onClick={onClose}>Close</Btn>
        </div>
        <div>
          <H size="md" as="h2">What did you eat?</H>
          <Body size="sm" dim>Logging {scopeLabel ?? "for you"} on {selectedDate} ({timeZone}).</Body>
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 bg-paper-2 rounded-thumb" aria-label="Entry method">
          {(["library", "quick"] as Mode[]).map((m) => (
            <button key={m} type="button" disabled={busy} aria-pressed={mode === m} onClick={() => setMode(m)}
              className={cn("px-3 py-3 rounded-thumb font-sans text-sm", mode === m ? "bg-card text-ink shadow-[var(--shadow-1)]" : "text-ink-3")}>
              {m === "library" ? "From recipes" : "Quick entry"}
            </button>
          ))}
        </div>
        {mode === "library" ? <LibraryMode key={selectedDate} {...props} /> : <QuickMode key={selectedDate} {...props} />}
      </div>
    </Dialog>
  );
}

function LibraryMode({ defaultSlot, familyMemberId, onLogged, date, timeZone, onBusy }: EntryProps) {
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [slot, setSlot] = useState<Slot | null>(defaultSlot);
  const [time, setTime] = useState(() => timeInTimeZone(new Date(), timeZone));
  const requestId = useRef<{ signature: string; id: string } | null>(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      let request = createClient().from("recipes").select("id, name, kcal, protein, carbs, fat")
        .order("created_at", { ascending: false }).limit(limit + 1);
      if (query.trim()) request = request.ilike("name", "%" + query.trim().replace(/[%_\\]/g, "\\$&") + "%");
      const { data, error: fetchError } = await request;
      if (!active) return;
      setError(fetchError?.message ?? null);
      setRecipes((data ?? []).slice(0, limit));
      setHasMore((data?.length ?? 0) > limit);
      setLoading(false);
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [query, limit]);
  function pick(recipe: RecipeRow) {
    onBusy(true);
    start(async () => {
      try {
        const signature = JSON.stringify({ recipe: recipe.id, slot, familyMemberId, date, time });
        if (requestId.current?.signature !== signature) requestId.current = { signature, id: crypto.randomUUID() };
        const result = await logCustomMeal({ recipe_id: recipe.id, slot, family_member_id: familyMemberId,
          request_id: requestId.current.id, logged_at: localDateTimeToUtc(date, time, timeZone),
          kcal: recipe.kcal, protein: recipe.protein, carbs: recipe.carbs, fat: recipe.fat });
        if (result?.error) setError(result.error);
        else onLogged();
      } catch (err) { setError((err as Error).message); }
      finally { onBusy(false); }
    });
  }
  return (
    <fieldset disabled={pending} className="flex flex-col gap-3 min-w-0">
      <SlotPicker slot={slot} onChange={setSlot} />
      <TimePicker time={time} onChange={setTime} />
      <input aria-label="Search all recipes" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(40); }} placeholder="Search all recipes" className={inputClass} />
      {error && <Body role="alert" className="text-danger">{error}</Body>}
      {loading && <Body role="status" dim>Loading recipes...</Body>}
      {!loading && !recipes.length && <Body dim>No matching recipes. Try another name or use Quick entry.</Body>}
      <div className="flex flex-col max-h-80 overflow-auto">
        {recipes.map((recipe) => (
          <button key={recipe.id} type="button" onClick={() => pick(recipe)} className="text-left px-3 py-3 rounded-thumb hover:bg-paper-2 flex gap-3 items-center">
            <div className="flex-1"><Body>{recipe.name}</Body><Mono className="text-ink-3 text-xs">{recipe.kcal == null ? "Nutrition unknown" : recipe.kcal + " kcal"}</Mono></div>
            <span>Log</span>
          </button>
        ))}
      </div>
      {hasMore && <Btn onClick={() => setLimit((value) => value + 40)} disabled={loading}>Load more</Btn>}
    </fieldset>
  );
}

function QuickMode({ defaultSlot, familyMemberId, onLogged, date, timeZone, onBusy }: EntryProps) {
  const [name, setName] = useState("");
  const [values, setValues] = useState({ kcal: "", protein: "", carbs: "", fat: "" });
  const [slot, setSlot] = useState<Slot | null>(defaultSlot);
  const [time, setTime] = useState(() => timeInTimeZone(new Date(), timeZone));
  const [pending, start] = useTransition();
  const [estimating, setEstimating] = useState(false);
  const [basis, setBasis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<{ signature: string; id: string } | null>(null);
  async function fetchEstimate(): Promise<NutritionValues> {
    const res = await fetch("/api/ai/estimate-macros", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: name.trim() }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Estimation failed. Retry, enter nutrition, or save without nutrition.");
    const nutrition = validateNutritionEstimate(data);
    setValues({ kcal: String(nutrition.kcal), protein: String(nutrition.protein), carbs: String(nutrition.carbs), fat: String(nutrition.fat) });
    setBasis(typeof data.basis === "string" ? data.basis : "AI estimate; review before logging.");
    return nutrition;
  }
  async function estimate() {
    if (!name.trim()) { setError("Type what you ate first."); return; }
    setError(null); setEstimating(true); onBusy(true);
    try { await fetchEstimate(); } catch (err) { setError((err as Error).message); }
    finally { setEstimating(false); onBusy(false); }
  }
  function save(withoutNutrition = false) {
    if (!name.trim()) { setError("Give it a name."); return; }
    setError(null); onBusy(true);
    start(async () => {
      try {
        let nutrition = withoutNutrition ? { kcal: null, protein: null, carbs: null, fat: null } : parseNutrition(values);
        if (!withoutNutrition && Object.values(nutrition).every((value) => value == null)) nutrition = await fetchEstimate();
        const signature = JSON.stringify({ name, slot, familyMemberId, date, time, nutrition });
        if (requestId.current?.signature !== signature) requestId.current = { signature, id: crypto.randomUUID() };
        const result = await logCustomMeal({ custom_name: name.trim(), slot, family_member_id: familyMemberId,
          request_id: requestId.current.id, logged_at: localDateTimeToUtc(date, time, timeZone), ...nutrition });
        if (result?.error) setError(result.error);
        else onLogged();
      } catch (err) {
        setError((err as Error).message + " Your meal has not been saved. Retry or enter nutrition manually.");
      } finally { onBusy(false); }
    });
  }
  return (
    <fieldset disabled={pending || estimating} className="flex flex-col gap-3 min-w-0">
      <SlotPicker slot={slot} onChange={setSlot} />
      <TimePicker time={time} onChange={setTime} />
      <input aria-label="Meal description" value={name} onChange={(e) => { setName(e.target.value); setBasis(null); }} placeholder="What did you eat?" className={inputClass} />
      <div className="flex items-center justify-between"><Label>Nutrition per portion eaten</Label>
        <Btn variant="ghost" size="sm" type="button" onClick={estimate}><Sparkles size={14} />{estimating ? "Estimating..." : "Estimate"}</Btn>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(Object.keys(values) as Array<keyof typeof values>).map((key) => (
          <label key={key} className="flex flex-col gap-1 text-xs">
            {key === "kcal" ? "kcal" : key + " (g)"}
            <input type="number" min="0" step="any" inputMode="decimal" placeholder="Unknown" value={values[key]}
              onChange={(e) => setValues((current) => ({ ...current, [key]: e.target.value }))} className={inputClass} />
          </label>
        ))}
      </div>
      <Body size="sm" dim>{basis ?? "Blank nutrition is estimated when you log. You can also explicitly save it as unknown."}</Body>
      {error && <Body role="alert" className="text-danger">{error}</Body>}
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" type="button" onClick={() => save()}>{pending ? "Logging..." : "Log meal"}</Btn>
        <Btn variant="ghost" type="button" onClick={() => save(true)}>Save without nutrition</Btn>
      </div>
    </fieldset>
  );
}

const SLOTS: Slot[] = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"];
function SlotPicker({ slot, onChange }: { slot: Slot | null; onChange: (s: Slot | null) => void }) {
  return <div className="flex gap-2 flex-wrap" aria-label="Meal slot">{SLOTS.map((s) => (
    <button key={s} type="button" aria-pressed={slot === s} onClick={() => onChange(slot === s ? null : s)}
      className={cn("px-3 py-2.5 rounded-full text-sm border capitalize", slot === s ? "bg-ink text-paper border-ink" : "text-ink-2 border-ink-l hover:bg-paper-2")}>{s}</button>
  ))}</div>;
}
function TimePicker({ time, onChange }: { time: string; onChange: (t: string) => void }) {
  return <label className="flex items-center gap-3 text-sm">Meal time
    <input type="time" value={time} onChange={(e) => onChange(e.target.value)} className="bg-card text-ink p-2 border border-ink-l rounded-thumb" />
  </label>;
}

"use client";

import { useEffect, useState, useTransition } from "react";
import { Dialog, H, Body, Btn, Label, Mono } from "@/components/ds";
import {checkLabel} from "@/lib/recipes/diners";
import { setPlanSlot } from "@/app/(app)/plan/actions";
import { createClient } from "@/lib/supabase/client";
import type { Slot } from "@/lib/types/database";

interface RecipeRow {
  id: string;
  name: string;
  kcal: number | null;
  protein: number | null;
  time_min: number | null;
  tags: string[] | null;
}

interface RecipePickerProps {
  open: boolean;
  onClose: () => void;
  date: string;
  slot: Slot;
  nutrition?:boolean;
  onSelect?:(id:string)=>Promise<{error?:string}>;
}

export function RecipePicker(props: RecipePickerProps) {
  return props.open ? <RecipePickerSession {...props} /> : null;
}
function RecipePickerSession({ open, onClose, date, slot,onSelect,nutrition=true }: RecipePickerProps) {
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      let request = createClient().from("recipes").select("id, name, kcal, protein, time_min, tags")
        .order("created_at", { ascending: false }).limit(80);
      if (query.trim()) request = request.ilike("name", "%" + query.trim().replace(/[%_\\\\]/g, "\\\\$&") + "%");
      const { data, error: fetchError } = await request;
      if (!active) return;
      setError(fetchError?.message ?? null);
      setRecipes(data ?? []);
      setLoading(false);
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);
  const filtered = recipes;

  function pick(id: string) {
    start(async () => {
      try{const result = onSelect?await onSelect(id):await setPlanSlot({ date, slot, recipe_id: id });
      if (result?.error) setError(result.error);
      else onClose();}catch{setError("Couldn’t save. Check the plan before trying again.");}
    });
  }

  return (
    <Dialog open={open} onClose={onClose} size="lg" title={onSelect?"Choose a dinner":"Pick a recipe"}>
      <div className="p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <Label>
            {onSelect?"Flexible dinner · Week of":slot+" ·"} {new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}
          </Label>
          <button onClick={onClose} className="min-h-11 px-2 text-ink-3 hover:text-ink text-sm">
            Close
          </button>
        </div>
        <H size="md" as="h2">
          {onSelect?"Choose a dinner":"Pick a recipe"}
        </H>
        <p className="text-sm text-ink-2">{checkLabel}</p>
        <input
          type="text"
          aria-label="Search recipes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search recipes…"
          className="px-4 py-3 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[14px] outline-none focus:border-accent"
        />
        {loading ? (
          <Body size="sm" dim>
            Loading…
          </Body>
        ) : null}
        {error ? <Body size="sm" className="text-danger">{error}</Body> : null}
        {!loading && filtered.length === 0 ? (
          <Body size="sm" dim>
            No recipes match. Add one from the Recipes tab.
          </Body>
        ) : null}
        <div className="flex flex-col max-h-96 overflow-auto -mx-2">
          {filtered.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={pending}
              onClick={() => pick(r.id)}
              className="text-left px-3 py-3 mx-2 rounded-thumb hover:bg-paper-2 transition-colors flex items-center gap-3"
            >
              <div className="flex-1">
                <div className="text-ink font-sans text-[14px]">{r.name}</div>
                <Mono className="text-ink-3 text-[11px]">
                  {r.time_min ? `${r.time_min} min` : "—"}
                  {nutrition&&r.kcal != null ? ` · ${r.kcal} kcal` : ""}
                  {nutrition&&r.protein != null ? ` · ${r.protein}g protein` : ""}
                </Mono>
              </div>
              <span className="text-ink-3">→</span>
            </button>
          ))}
        </div>
        <div className="flex justify-end pt-2">
          <Btn variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Btn>
        </div>
      </div>
    </Dialog>
  );
}

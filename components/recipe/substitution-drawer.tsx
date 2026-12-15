"use client";

import { useState } from "react";
import { checkLabel, type Diner, type Diners } from "@/lib/recipes/diners";
import { Drawer, H, Body, Label, Btn, Card, Mono } from "@/components/ds";

interface Substitution {
  name: string;
  qty_text: string;
  reason: string;
}

interface SubstitutionDrawerProps {
  open: boolean;
  onClose: () => void;
  ingredient: string;
  recipeName: string;
  diners?: Diner[];
  selected?: string[];
  onSelect?: (ids: string[]) => void;
}

export function SubstitutionDrawer({
  open,
  onClose,
  ingredient,
  recipeName, diners = [], selected, onSelect,
}: SubstitutionDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Diners | null>(null);
  const [options, setOptions] = useState<Substitution[]>([]);

  async function fetchOptions() {
    setError(null);
    setLoading(true);
    setOptions([]);
    try {
      const res = await fetch("/api/ai/substitutions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingredient, recipe_name: recipeName, diners: selected }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setOptions(json.options);
      setChecked(json.checked);
      if (!json.options.length) setError("No options passed these checks. Try a different ingredient.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} side="right">
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <Label>substitute</Label>
          <button onClick={onClose} className="text-ink-3 hover:text-ink text-[13px]">
            Close
          </button>
        </div>
        <H size="md" as="h2">
          {ingredient}
        </H>
        <Body size="sm" dim>
          Choose who will eat this dish. Recorded allergies and exclusions apply to everyone selected. Dislikes are preferences.
        </Body>
        {selected && diners.length>0 && <fieldset disabled={loading}>
          <legend className="text-sm font-medium">Cooking for</legend>
          {diners.map(diner => <label key={diner.id} className="flex gap-2 items-center min-h-11">
            <input type="checkbox" checked={selected.includes(diner.id)}
              onChange={event => {
                onSelect?.(event.target.checked ? [...selected,diner.id] : selected.filter(id=>id!==diner.id));
                setChecked(null); setOptions([]); setError(null);
              }}/>
            {diner.name}
          </label>)}
        </fieldset>}
        {checked && <div role="status" className="text-sm">
          <p>Allergies · {checked.allergies.join(", ") || "None recorded"}</p>
          <p>Dietary restrictions · {checked.dietary_restrictions.join(", ") || "None recorded"}</p>
          <p>Dislikes · {checked.dislikes.join(", ") || "None recorded"}</p>
        </div>}
        <p className="text-sm text-ink-2">{checkLabel} <a className="underline" href="https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies" target="_blank" rel="noreferrer">FDA guidance</a></p>

        {options.length === 0 && !loading ? (
          <Btn variant="primary" disabled={selected?.length === 0} onClick={fetchOptions}>
            Ask Hestia
          </Btn>
        ) : null}

        {loading ? (
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-20 rounded-card border border-ink-l bg-paper-2/40 animate-pulse"
              />
            ))}
          </div>
        ) : null}

        {error ? (
          <Body size="sm" className="text-danger">
            {error}
          </Body>
        ) : null}

        {options.length > 0 ? (
          <div className="flex flex-col gap-3">
            {options.map((opt, i) => (
              <Card key={i} className="p-4 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <Body className="text-ink font-medium">{opt.name}</Body>
                  <Mono className="text-ink-3 text-[12px]">{opt.qty_text}</Mono>
                </div>
                <Body size="sm" dim>
                  {opt.reason}
                </Body>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}

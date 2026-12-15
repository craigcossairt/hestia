"use client";

import { useState, useTransition } from "react";
import { Card, H, Body } from "@/components/ds";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { updateAppearance } from "@/app/(app)/me/actions";
import type { AccentPreset, ThemeMode } from "@/lib/types/database";

const presets: Record<AccentPreset, string> = {
  dusk: "#ffcea2",
  charcoal: "#45414a",
  terracotta: "#b54a25",
  forest: "#395933",
  ink: "#1e3a8a",
};

export function AppearanceSection({
  initialAccent,
  theme,
  pinInventory,
}: {
  initialAccent: AccentPreset;
  theme: ThemeMode;
  pinInventory: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  function save(args: { accent_preset?: AccentPreset; pin_inventory?: boolean }) {
    setError(false);
    if (args.accent_preset) document.documentElement.setAttribute("data-accent", args.accent_preset);
    start(async () => {
      try {
        const result = await updateAppearance(args);
        if (result.error) throw new Error(result.error);
      } catch {
        document.documentElement.setAttribute("data-accent", initialAccent);
        setError(true);
      }
    });
  }
  return (
    <Card className="p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap">
        <H size="sm" as="h2">
          Appearance
        </H>
        <ThemeToggle theme={theme} />
      </div>
      <Body dim size="sm">
        System follows the light or dark setting on this device. Your accent stays the same.
      </Body>
      <fieldset disabled={pending}>
        <legend className="text-sm mb-2">Accent</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(presets).map(([id, color]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === initialAccent}
              onClick={() => save({ accent_preset: id as AccentPreset })}
              className="min-h-11 px-3 capitalize text-sm rounded-thumb border border-ink-l inline-flex gap-2 items-center aria-pressed:ring-2 ring-ink"
            >
              <span className="rounded-full size-5 border border-ink/20" style={{ background: color }} />
              {id}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-3 text-sm min-h-11">
        <input
          className="size-5"
          type="checkbox"
          disabled={pending}
          checked={pinInventory}
          onChange={(e) => save({ pin_inventory: e.target.checked })}
        />
        Pin Inventory in place of Recipes on the mobile bar
      </label>
      {error && <p role="alert">Couldn’t save appearance. Try again.</p>}
    </Card>
  );
}

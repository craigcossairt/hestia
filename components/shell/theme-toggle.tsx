"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Sun, Moon, Monitor } from "lucide-react";
import { updateAppearance } from "@/app/(app)/me/actions";
import type { ThemeMode } from "@/lib/types/database";

export function ThemeToggle({ theme, collapsed }: { theme: ThemeMode; collapsed?: boolean }) {
  const [value, setValue] = useOptimistic(theme);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const Icon = value === "system" ? Monitor : value === "dark" ? Moon : Sun;

  function change(next: ThemeMode) {
    setError(false);
    document.documentElement.setAttribute("data-theme", next);
    start(async () => {
      setValue(next);
      try {
        const result = await updateAppearance({ theme_mode: next });
        if (result.error) throw new Error(result.error);
      } catch {
        document.documentElement.setAttribute("data-theme", theme);
        setError(true);
      }
    });
  }

  return (
    <div>
      <label
        title={`Theme · ${value}`}
        className="relative min-h-11 min-w-11 flex items-center justify-center gap-2 rounded-thumb hover:bg-paper-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent px-2 text-sm text-ink"
      >
        <Icon size={18} aria-hidden />
        <select
          aria-label="Theme"
          value={value}
          disabled={pending}
          onChange={(e) => change(e.target.value as ThemeMode)}
          className={
            collapsed ? "absolute inset-0 opacity-0 cursor-pointer" : "min-h-11 bg-transparent cursor-pointer"
          }
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      {error && (
        <p className="text-danger text-xs" role="alert">
          Couldn’t save theme
        </p>
      )}
    </div>
  );
}

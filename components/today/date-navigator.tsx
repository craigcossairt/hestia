"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Calendar } from "lucide-react";
import { addDays, dateInTimeZone } from "@/lib/dates";
import { Label } from "@/components/ds";

interface DateNavigatorProps {
  // YYYY-MM-DD — the date currently shown.
  date: string;
  today: string;
  timeZone: string;
}

const FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});

function relativeLabel(date: string, today: string): string | null {
  if (date === today) return "today";
  if (date === addDays(today, -1)) return "yesterday";
  if (date === addDays(today, 1)) return "tomorrow";
  return null;
}

export function DateNavigator({ date, today, timeZone }: DateNavigatorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Update a page left open overnight. Explicit dates stay anchored in the URL.
  useEffect(() => {
    function checkDay() {
      if (!document.hidden && dateInTimeZone(Date.now(), timeZone) !== today) router.refresh();
    }
    const timer = window.setInterval(checkDay, 60_000);
    document.addEventListener("visibilitychange", checkDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkDay);
    };
  }, [timeZone, today, router]);

  useEffect(() => {
    if (!pickerOpen) return;
    function onDocClick(e: MouseEvent) {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setPickerOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  function goTo(next: string) {
    const params = new URLSearchParams(search?.toString());
    if (next === today) params.delete("date");
    else params.set("date", next);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  const rel = relativeLabel(date, today);
  const dateObj = new Date(`${date}T12:00:00Z`);
  const formatted =
    FORMATTER.format(dateObj) + (date.slice(0, 4) === today.slice(0, 4) ? "" : ", " + date.slice(0, 4));

  return (
    <div className="relative flex max-w-full items-center gap-1">
      <button
        type="button"
        onClick={() => goTo(addDays(date, -1))}
        aria-label="Previous day"
        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-thumb text-ink-3 hover:text-ink hover:bg-paper-2 transition-colors"
      >
        <ChevronLeft size={14} strokeWidth={1.6} />
      </button>
      <div ref={pickerRef} className="min-w-0">
        <button
          type="button"
          onClick={() => setPickerOpen((v) => !v)}
          aria-label="Pick a date"
          aria-expanded={pickerOpen}
          className="flex flex-wrap min-h-11 items-center justify-center gap-x-1.5 px-1.5 py-1 rounded-thumb hover:bg-paper-2 transition-colors"
        >
          <Calendar size={12} strokeWidth={1.6} className="text-ink-3" />
          <Label as="span" className="text-sm">
            {rel ?? formatted}
          </Label>
          {rel && rel !== "today" ? (
            <span className="text-sm text-ink-3 normal-case">· {formatted}</span>
          ) : null}
        </button>
        {pickerOpen ? (
          <div className="absolute z-50 mt-1 left-0 w-[min(16rem,calc(100vw-2rem))] p-3 rounded-thumb border border-ink-l bg-card shadow-[var(--shadow-2)] flex flex-col gap-2">
            <input
              type="date"
              aria-label="Date to view"
              value={date}
              onChange={(e) => {
                if (e.target.value) {
                  goTo(e.target.value);
                  setPickerOpen(false);
                }
              }}
              className="min-h-11 min-w-0 w-full bg-card text-ink font-mono text-base outline-none px-2.5 py-1.5 rounded-thumb border border-ink-l focus:border-accent"
            />
            <button
              type="button"
              onClick={() => {
                goTo(today);
                setPickerOpen(false);
              }}
              className="min-h-11 text-ink-2 hover:text-ink font-sans text-sm text-left px-2 py-1 rounded-thumb hover:bg-paper-2"
            >
              Jump to today
            </button>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => goTo(addDays(date, 1))}
        aria-label="Next day"
        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-thumb text-ink-3 hover:text-ink hover:bg-paper-2 transition-colors"
      >
        <ChevronRight size={14} strokeWidth={1.6} />
      </button>
    </div>
  );
}

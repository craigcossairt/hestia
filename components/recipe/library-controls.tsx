"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Mic, Search, X } from "lucide-react";
import { Chip, Body } from "@/components/ds";
import { RecipeCard } from "./recipe-card";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { LibrarySearch } from "@/lib/recipes/library-search";

type AttrFilterId = "under-30min" | "high-protein" | "vegetarian" | "pantry-ready";
type MealTypeId = "breakfast" | "lunch" | "dinner" | "dessert" | "snack" | "beverage";
type SourceId = "ai" | "url" | "manual" | "seed";

const ATTR_FILTERS: Array<{ id: AttrFilterId; label: string }> = [
  { id: "under-30min", label: "Under 30 min" },
  { id: "high-protein", label: "High protein" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "pantry-ready", label: "Mostly in stock" },
];

const MEAL_TYPES: Array<{ id: MealTypeId; label: string }> = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "dessert", label: "Dessert" },
  { id: "snack", label: "Snack" },
  { id: "beverage", label: "Beverage" },
];

const SOURCES: Array<{ id: SourceId; label: string }> = [
  { id: "ai", label: "AI generated" },
  { id: "url", label: "From URL" },
  { id: "manual", label: "Manual" },
  { id: "seed", label: "Starter library" },
];

interface RecipeRow {
  id: string;
  name: string;
  photo_url: string | null;
  kcal: number | null;
  time_min: number | null;
  protein: number | null;
  tags: string[];
  ingredients_json?: Array<{ name: string }>;
  owner_id?: string | null;
  source_url?: string | null;
}

interface LibraryControlsProps {
  recipes: RecipeRow[];
  saved: Set<string>;
  ratings: Map<string, number>;
  emptyMessage: string;
  search: LibrarySearch;
  total: number;
  page: number;
  pageSize: number;
}

export function LibraryControls({ recipes, saved, ratings, emptyMessage, search, total, page, pageSize }: LibraryControlsProps) {
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(search.q);
  const [pending, startTransition] = useTransition();
  const filters = new Set(search.filters);
  const mealTypes = new Set(search.meals);
  const sources = new Set(search.sources);
  const filtered = recipes;

  function update(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value); else next.delete(key);
    next.delete("page");
    startTransition(() => router.push(`/recipes?${next}`, { scroll: false }));
  }
  function toggleChoice(key: string, selected: Set<string>, value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value); else next.add(value);
    update(key, [...next].join(","));
  }
  const toggle = (id: AttrFilterId) => toggleChoice("filter", filters, id);
  const toggleMealType = (id: MealTypeId) => toggleChoice("meal", mealTypes, id);
  const toggleSource = (id: SourceId) => toggleChoice("source", sources, id);
  function pageHref(nextPage: number) {
    const next = new URLSearchParams(params.toString());
    next.set("page", String(nextPage));
    return `/recipes?${next}`;
  }
  const totalFilters = filters.size + mealTypes.size + sources.size;

  return (
    <div className="flex flex-col gap-5">
      <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); update("q", query); }}>
        <SearchInput value={query} onChange={setQuery} />
        <button type="submit" disabled={pending} className="rounded-thumb bg-ink text-paper px-4 py-3">Search</button>
      </form>
      {search.ingredient && <Chip interactive onClick={() => update("ingredient", "")}>Using {search.ingredient} ? Clear</Chip>}
      <label className="flex items-center gap-2 text-sm">Sort
        <select value={search.sort} onChange={(event) => update("sort", event.target.value)} className="rounded-thumb border border-ink-l p-2 bg-card">
          <option value="newest">Newest</option><option value="name">Name</option><option value="rating">Highest rated</option>
        </select>
      </label>
      <p role="status" className="text-sm text-ink-2">{pending ? "Searching your library..." : `${total} matching recipes`}</p>

      <div className="flex flex-wrap gap-2 items-center">
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3 mr-1">
          meal
        </span>
        {MEAL_TYPES.map((m) => (
          <Chip
            key={m.id}
            variant={mealTypes.has(m.id) ? "fill" : "default"}
            interactive
            onClick={() => toggleMealType(m.id)}
            aria-pressed={mealTypes.has(m.id)}
          >
            {m.label}
          </Chip>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3 mr-1">
          attributes
        </span>
        {ATTR_FILTERS.map((f) => (
          <Chip
            key={f.id}
            variant={filters.has(f.id) ? "fill" : "default"}
            interactive
            onClick={() => toggle(f.id)}
            aria-pressed={filters.has(f.id)}
          >
            {f.label}
          </Chip>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3 mr-1">
          source
        </span>
        {SOURCES.map((s) => (
          <Chip
            key={s.id}
            variant={sources.has(s.id) ? "fill" : "default"}
            interactive
            onClick={() => toggleSource(s.id)}
            aria-pressed={sources.has(s.id)}
          >
            {s.label}
          </Chip>
        ))}
        {totalFilters > 0 ? (
          <Chip
            variant="dim"
            interactive
            onClick={() => {
              const next = new URLSearchParams(params.toString());
              for (const key of ["filter", "meal", "source", "page"]) next.delete(key);
              startTransition(() => router.push(`/recipes?${next}`, { scroll: false }));
            }}
          >
            Clear ×
          </Chip>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-card border border-dashed border-ink-l p-10 text-center">
          <Body dim>
            {recipes.length === 0
              ? emptyMessage
              : "Nothing matches those filters. Loosen them or clear to see all."}
          </Body>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
          {filtered.map((r) => (
            <RecipeCard
              key={r.id}
              id={r.id}
              name={r.name}
              photoUrl={r.photo_url}
              kcal={r.kcal}
              timeMin={r.time_min}
              rating={ratings.get(r.id) ?? 0}
              saved={saved.has(r.id)}
              tags={r.tags ?? []}
            />
          ))}
        </div>
      )}
      {total > pageSize && <nav aria-label="Recipe pages" className="flex items-center justify-between gap-4">
        {page > 1 ? <Link href={pageHref(page - 1)} className="underline">Previous</Link> : <span />}
        <span>Page {page} of {Math.ceil(total / pageSize)}</span>
        {page * pageSize < total ? <Link href={pageHref(page + 1)} className="underline">Next</Link> : <span />}
      </nav>}
    </div>
  );
}

function SearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<unknown>(null);
  const supportedRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const SR =
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    supportedRef.current = !!SR;
  }, []);

  function toggleVoice() {
    if (typeof window === "undefined") return;
    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SR) return;

    if (listening) {
      const r = recognitionRef.current as { stop?: () => void } | null;
      r?.stop?.();
      setListening(false);
      return;
    }
    type SRInstance = {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: Array<Array<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
    const recognition = new (SR as new () => SRInstance)();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? "";
      if (transcript) onChange(transcript);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
    recognitionRef.current = recognition;
    setListening(true);
  }

  return (
    <div className="relative flex-1 flex items-center">
      <Search
        size={16}
        strokeWidth={1.5}
        className="absolute left-3 text-ink-3"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search your entire recipe library"
        placeholder="Search recipes…"
        className="flex-1 pl-9 pr-20 py-3 rounded-thumb border border-ink-l bg-card text-ink font-sans text-[14px] outline-none focus:border-accent"
      />
      <div className="absolute right-2 flex items-center gap-1">
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="p-1.5 rounded-full text-ink-3 hover:text-ink hover:bg-paper-2"
            aria-label="clear"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? "stop listening" : "voice search"}
          className={cn(
            "p-1.5 rounded-full transition-colors",
            listening
              ? "bg-accent text-paper animate-pulse"
              : "text-ink-3 hover:text-ink hover:bg-paper-2",
          )}
        >
          <Mic size={14} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

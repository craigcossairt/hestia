"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "all", label: "All" },
  { id: "saved", label: "Saved" },
  { id: "rated", label: "Rated" },
] as const;

export type RecipeTab = (typeof TABS)[number]["id"];

export function LibraryTabs() {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = (params.get("tab") as RecipeTab | null) ?? "all";

  return (
    <div className="flex gap-1 p-1 bg-paper-2 rounded-thumb w-fit max-w-full flex-wrap">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={(() => { const next = new URLSearchParams(params.toString()); next.set("tab", t.id); next.delete("page"); return `${pathname}?${next}`; })()}
          aria-current={active === t.id ? "page" : undefined}
          scroll={false}
          className={cn(
            "min-h-11 inline-flex items-center px-4 py-1.5 rounded-thumb font-sans text-sm transition-colors",
            active === t.id
              ? "bg-card text-ink shadow-[var(--shadow-1)]"
              : "text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

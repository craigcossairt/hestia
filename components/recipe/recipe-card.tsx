"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Bookmark } from "lucide-react";
import { Card, FoodImage, H, Mono, Label } from "@/components/ds";
import { StarRating } from "./star-rating";
import { setSavedRecipe } from "@/app/(app)/recipes/actions";
import { cn } from "@/lib/utils";

interface RecipeCardProps {
  id: string;
  name: string;
  photoUrl: string | null;
  kcal: number | null;
  timeMin: number | null;
  origin?: string;
  nutritionSource?: string | null;
  rating?: number;
  saved?: boolean;
  tags?: string[];
}

export function RecipeCard({
  id,
  name,
  photoUrl,
  kcal,
  timeMin,
  origin,
  nutritionSource,
  rating = 0,
  saved = false,
  tags = [],
}: RecipeCardProps) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <Card className="overflow-hidden flex flex-col group relative">
      <button
        type="button"
        disabled={pending}
        onClick={(e) => {
          e.preventDefault();
          setError("");
          start(async () => {
            try {
              const result = await setSavedRecipe(id, !saved);
              if (result.error) setError(result.error);
            } catch {
              setError("Check your connection and try bookmarking again.");
            }
          });
        }}
        className={cn(
          "absolute top-2 right-2 z-10 min-w-11 min-h-11 grid place-items-center rounded-full bg-card/80 backdrop-blur border border-ink-l/50 transition-colors",
          saved ? "text-accent" : "text-ink-3 hover:text-ink",
        )}
        aria-pressed={saved}
        aria-label={`Bookmark ${name}`}
      >
        <Bookmark size={16} strokeWidth={1.5} fill={saved ? "currentColor" : "transparent"} />
      </button>
      <Link href={`/recipes/${id}`} className="flex flex-col flex-1">
        <FoodImage
          name={name}
          alt=""
          src={photoUrl ?? undefined}
          height={140}
          rounded={false}
          showLabel={false}
        />
        <div className="p-4 flex flex-col gap-2">
          <H size="md">{name}</H>
          <Mono className="text-ink-3 text-[12px]">
            {timeMin ? `${timeMin} min` : "—"}
            {kcal != null ? ` · ${nutritionSource === "estimated" ? "≈" : ""}${kcal} kcal` : ""}
          </Mono>
          {(tags[0] || origin) && (
            <Label>
              {[origin === "seed" ? "Starter" : origin, tags.find((tag) => tag !== "auto-generated")]
                .filter(Boolean)
                .join(" · ")}
            </Label>
          )}
        </div>
      </Link>
      <div className="px-2 pb-1">
        {error && (
          <p role="alert" className="p-2 text-danger text-sm">
            {error}
          </p>
        )}
        <StarRating recipeId={id} initialRating={rating} size={17} label={name} />
      </div>
    </Card>
  );
}

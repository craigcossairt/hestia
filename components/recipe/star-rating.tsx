"use client";

import { useState, useTransition } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { rateRecipe } from "@/app/(app)/recipes/actions";

interface StarRatingProps {
  recipeId: string;
  label?: string;
  initialRating?: number;
  size?: number;
  readOnly?: boolean;
}

export function StarRating({
  recipeId,
  label = "this recipe",
  initialRating = 0,
  size = 18,
  readOnly = false,
}: StarRatingProps) {
  const [rating, setRating] = useState(initialRating);
  const [hover, setHover] = useState(0);
  const [pending, start] = useTransition();
  const display = hover || rating;
  const [error,setError]=useState("");

  return (
    <div role="group" className="flex flex-wrap max-w-full" aria-label={`Rate ${label}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} ${n === 1 ? "star" : "stars"} for ${label}`}
          aria-pressed={rating === n}
          disabled={readOnly || pending}
          onMouseEnter={() => !readOnly && setHover(n)}
          onMouseLeave={() => !readOnly && setHover(0)}
          onClick={() => {
            if (readOnly) return;
            setError('');
            setRating(n);
            start(async () => {
              try{
                const result=await rateRecipe(recipeId,n);
                if(result.error){setRating(rating);setError(result.error);}
              }catch{setRating(rating);setError("Check your connection and try rating again.");}
            });
          }}
          className={cn(
            "transition-colors flex justify-center items-center rounded-thumb",
            !readOnly && "min-h-11 w-11",
            !readOnly && "cursor-pointer",
            display >= n ? "text-accent" : "text-ink-3",
          )}
        >
          <Star
            size={size}
            strokeWidth={1.5}
            fill={display >= n ? "currentColor" : "transparent"}
          />
        </button>
      ))}
      {error&&<p role="alert" className="w-full p-2 text-danger text-sm">{error}</p>}
    </div>
  );
}

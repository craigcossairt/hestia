"use client";

import { useState, useTransition } from "react";
import { Btn } from "@/components/ds";
import { skipPlannedMeal } from "@/app/(app)/today/log-actions";

export function SkipMealButton({
  id,
  recipeId,
  date,
  slot,
  skipped,
  disabled,
}: {
  id: string;
  recipeId: string;
  date: string;
  slot: string;
  skipped: boolean;
  disabled?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <div>
      <Btn
        variant="ghost"
        size="sm"
        disabled={disabled || pending}
        onClick={() =>
          start(async () => {
            setError("");
            try {
              const result = await skipPlannedMeal({ id, recipeId, date, slot }, !skipped);
              if (result.error) setError(result.error);
            } catch {
              setError("Couldn’t update this meal. Check your connection.");
            }
          })
        }
      >
        {skipped ? "Undo skip" : "Skip"}
      </Btn>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

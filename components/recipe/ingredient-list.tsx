"use client";

import { ArrowLeftRight, Check } from "lucide-react";
import { amount } from "@/lib/recipes/amount";
import type { Line } from "@/lib/recipes/flow";
import type { Readiness } from "@/lib/grocery/availability";

export function IngredientList({
  ingredients,
  checked,
  onCheck,
  onSwap,
  levels,
}: {
  ingredients: (Line & { shown?: string })[];
  checked: string[];
  onCheck?: (id: string) => void;
  onSwap?: (line: Line) => void;
  levels?: Readiness[];
}) {
  return (
    <ul className="ingredient-lines">
      {ingredients.map((line, i) => {
        const done = checked.includes(line.id);
        return (
          <li key={line.id}>
            {line.section && ingredients[i - 1]?.section !== line.section && (
              <h4 className="font-semibold pt-4">{line.section}</h4>
            )}
            <div className="flex gap-1 items-center">
              {!onCheck ? (
                <div className="ingredient-line">
                  <span className="col-span-2">
                    {line.name}
                    {line.optional ? " · optional" : ""}
                  </span>
                  <span className="font-semibold tabular-nums text-right">{line.shown ?? amount(line)}</span>
                </div>
              ) : (
                <button className="ingredient-line" aria-pressed={done} onClick={() => onCheck(line.id)}>
                  <span className="ingredient-box">{done && <Check size={16} />}</span>
                  <span>
                    <span className={done ? "line-through text-ink-3" : ""}>{line.name}</span>
                    {line.optional && !levels && <small> · optional</small>}
                    {levels && (
                      <small className={levels[i]?.state === "short" ? "text-warm" : "text-ink-3"}>
                        {levels[i]?.label}
                      </small>
                    )}
                  </span>
                  <span className="font-semibold tabular-nums text-right">{line.shown ?? amount(line)}</span>
                </button>
              )}
              {onSwap && (
                <button
                  className="tool-button"
                  title="Find a substitute"
                  aria-label={"Find a substitute for " + line.name}
                  onClick={() => onSwap(line)}
                >
                  <ArrowLeftRight size={18} />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

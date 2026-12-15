"use client";

import { useState } from "react";
import { Sparkles, ChevronDown } from "lucide-react";
import { Btn, Body, Chip } from "@/components/ds";
import dynamic from "next/dynamic";
import { DialogLoading } from "@/components/ds/dialog-loading";

const StreamingPreviewModal = dynamic(() => import("./streaming-preview-modal").then(m => m.StreamingPreviewModal), { loading: DialogLoading });

interface SlotConfig {
  snack: boolean;
  dessert: boolean;
  beverage: boolean;
}

interface GenerateWeekButtonProps {
  weekStart?: string;
  // Inferred from active programs (16-8 IF off snacks; Workout Fuel on
  // snacks + beverages). User can still flip individually before generating.
  inferredDefaults?: SlotConfig;
}

export function GenerateWeekButton({
  weekStart,
  inferredDefaults,
}: GenerateWeekButtonProps) {
  const [showOptions, setShowOptions] = useState(false);
  const [slots, setSlots] = useState<SlotConfig>(
    inferredDefaults ?? { snack: false, dessert: false, beverage: false },
  );
  const [dinnersOnly,setDinnersOnly]=useState(false);
  const [regenerate, setRegenerate] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  function toggleSlot(key: keyof SlotConfig) {
    setSlots((cur) => ({ ...cur, [key]: !cur[key] }));
  }



  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Btn variant="primary" onClick={() => setModalOpen(true)}>
            <Sparkles size={14} strokeWidth={1.5} />
            {regenerate?"Preview replacements":"Fill gaps only"}{dinnersOnly?" · Dinners":""}
          </Btn>
          <Btn
            variant="ghost"
            size="sm"
            onClick={() => setShowOptions((v) => !v)}
            aria-expanded={showOptions}
          >
            Options
            <ChevronDown
              size={12}
              strokeWidth={1.6}
              className={
                showOptions
                  ? "rotate-180 transition-transform"
                  : "transition-transform"
              }
            />
          </Btn>
        </div>

        {showOptions ? (
          <div className="rounded-card border border-ink-l bg-card p-4 flex flex-col gap-3 max-w-2xl">
            <label className="flex items-center gap-2 min-h-11"><input className="size-5" type="checkbox" checked={dinnersOnly} onChange={e=>setDinnersOnly(e.target.checked)}/>Dinners only</label>
            {!dinnersOnly&&<>
            <Body size="sm">Breakfast, lunch and dinner, plus any of these meals</Body>
            <div className="flex flex-wrap gap-2">
              <Chip
                variant={slots.snack ? "fill" : "default"}
                interactive
                onClick={() => toggleSlot("snack")}
              >
                Snack
              </Chip>
              <Chip
                variant={slots.dessert ? "fill" : "default"}
                interactive
                onClick={() => toggleSlot("dessert")}
              >
                Dessert
              </Chip>
              <Chip
                variant={slots.beverage ? "fill" : "default"}
                interactive
                onClick={() => toggleSlot("beverage")}
              >
                Beverage
              </Chip>
            </div>
            {inferredDefaults &&
            (inferredDefaults.snack ||
              inferredDefaults.dessert ||
              inferredDefaults.beverage) ? (
              <Body size="xs" dim>
                Defaults set by your active programs — tweak as needed.
              </Body>
            ) : null}

            </>}
            <div className="border-t border-ink-l/40 pt-3 flex items-start gap-2">
              <input
                type="checkbox"
                id="regenerate"
                checked={regenerate}
                onChange={(e) => setRegenerate(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]"
              />
              <label htmlFor="regenerate" className="flex flex-col cursor-pointer">
                <span className="font-sans text-[13px] text-ink">
                  Offer replacements for scheduled meals
                </span>
                <Body size="xs" dim>
                  Replaces only meals you approve. Cooked, logged and skipped slots stay as they are.
                </Body>
              </label>
            </div>

            <Body size="sm" dim>Review suggestions before adding them to Plan and Shop.</Body>
          </div>
        ) : null}
      </div>

      {modalOpen && <StreamingPreviewModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        weekStart={weekStart}
        dinnersOnly={dinnersOnly}
        includeSnack={slots.snack}
        includeDessert={slots.dessert}
        includeBeverage={slots.beverage}
        regenerate={regenerate}
      />}
    </>
  );
}

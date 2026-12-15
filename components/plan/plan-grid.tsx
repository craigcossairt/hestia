"use client";

import { SkipMealButton } from "@/components/today/skip-meal-button";
import { quantity } from "@/lib/recipes/amount";
import { recipeHref } from "@/lib/plans/meal-link";
import Link from "next/link";
import { useState, useTransition } from "react";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  DragOverlay,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Plus, Ellipsis, GripVertical } from "lucide-react";
import { Card, Label, Mono, FoodImage, Dialog, H, Btn } from "@/components/ds";
import dynamic from "next/dynamic";
import { DialogLoading } from "@/components/ds/dialog-loading";

const RecipePicker = dynamic(() => import("./recipe-picker").then((m) => m.RecipePicker), {
  loading: DialogLoading,
});
import {
  clearPlanSlot,
  movePlanEntry,
  undoPlanChange,
  type PlanUndo,
  type PlanChangeResult,
} from "@/app/(app)/plan/actions";
import type { Slot } from "@/lib/types/database";
import { cn } from "@/lib/utils";

const DEFAULT_SLOTS: Slot[] = ["breakfast", "lunch", "dinner"];
const ALL_SLOTS: Slot[] = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"];
export interface PlanCellEntry {
  batch?: number;
  status?: string;
  prepared?: boolean;
  cook?: string | null;
  id: string;
  recipeId: string;
  recipeName: string;
  kcal: number | null;
  photoUrl: string | null;
  leftoverOfLabel?: string | null;
}
export interface PlanGridProps {
  nutrition?: boolean;
  today: string;
  days: Array<{ date: string; weekday: string; dayNum: string }>;
  entries: Record<string, Record<Slot, PlanCellEntry | undefined>>;
  slots?: Slot[];
}

export function PlanGrid({ today, days, entries, nutrition, slots = DEFAULT_SLOTS }: PlanGridProps) {
  const [picker, setPicker] = useState<{ date: string; slot: Slot } | null>(null);
  const [moving, setMoving] = useState<{ entry: PlanCellEntry; date: string; slot: Slot } | null>(null);
  const [dragging, setDragging] = useState<PlanCellEntry | null>(null);
  const [selectedDay, setSelectedDay] = useState(today);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [undo, setUndo] = useState<PlanUndo | null>(null);
  const currentDay = days.some((day) => day.date === selectedDay) ? selectedDay : days[0]?.date;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor),
  );

  function mutate(action: () => Promise<PlanChangeResult>, message: string, done?: () => void) {
    setError(null);
    start(async () => {
      try {
        const result = await action();
        if (result.error) {
          setError(result.error);
          return;
        }
        setNotice(message);
        setUndo(result.undo ?? null);
        done?.();
      } catch {
        setError("The plan could not be saved. Your last saved plan is unchanged; please try again.");
      }
    });
  }
  function onDragEnd(event: DragEndEvent) {
    setDragging(null);
    if (!event.over || pending) return;
    const [toDate, toSlot] = String(event.over.id).split("|") as [string, Slot];
    mutate(
      () => movePlanEntry({ fromEntryId: String(event.active.id), toDate, toSlot }),
      "Meal moved. Undo is available for 10 minutes.",
    );
  }
  return (
    <div className="@container/plan flex flex-col gap-4">
      <div
        className="@min-[840px]/plan:hidden grid grid-cols-[repeat(auto-fit,minmax(2.25rem,1fr))] gap-1 @min-[18rem]/plan:grid-cols-7"
        role="group"
        aria-label="Choose a day"
      >
        {days.map((day) => (
          <button
            key={day.date}
            type="button"
            aria-pressed={currentDay === day.date}
            onClick={() => setSelectedDay(day.date)}
            className={cn(
              "min-h-12 rounded-thumb border flex flex-col items-center justify-center text-xs",
              currentDay === day.date ? "bg-ink text-paper border-ink" : "bg-card border-ink-l text-ink",
            )}
          >
            <span>{day.weekday}</span>
            <strong>{day.dayNum}</strong>
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
      {notice ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 text-sm rounded-thumb border border-ink-l p-3"
        >
          <span>{notice}</span>
          {undo ? (
            <Btn
              size="sm"
              disabled={pending}
              onClick={() => mutate(() => undoPlanChange(undo), "Change undone.")}
            >
              Undo
            </Btn>
          ) : null}
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        onDragStart={(event) => {
          for (const day of Object.values(entries))
            for (const entry of Object.values(day))
              if (entry?.id === event.active.id) {
                setDragging(entry);
                return;
              }
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="grid grid-cols-1 @min-[840px]/plan:grid-cols-7 gap-3">
          {days.map((day) => (
            <section
              key={day.date}
              aria-label={`${day.weekday} ${day.dayNum}`}
              className={cn(
                "flex-col gap-3",
                day.date === currentDay ? "flex" : "hidden @min-[840px]/plan:flex",
              )}
            >
              <div className="text-center">
                <Label>{day.weekday}</Label>
                <Mono className="text-ink text-[20px] font-medium">{day.dayNum}</Mono>
              </div>
              {slots.map((slot) => (
                <PlanCell
                  key={`${day.date}|${slot}`}
                  date={day.date}
                  slot={slot}
                  entry={entries[day.date]?.[slot]}
                  pending={pending}
                  onAssign={() => setPicker({ date: day.date, slot })}
                  onMove={(entry) => setMoving({ entry, date: day.date, slot })}
                  onRemove={(entry) =>
                    mutate(() => clearPlanSlot(entry.id), "Meal removed. Undo is available for 10 minutes.")
                  }
                />
              ))}
            </section>
          ))}
        </div>
        <DragOverlay>
          {dragging ? <Card className="p-3 w-44 text-sm">{dragging.recipeName}</Card> : null}
        </DragOverlay>
      </DndContext>
      {picker ? (
        <RecipePicker
          open
          nutrition={nutrition}
          onClose={() => setPicker(null)}
          date={picker.date}
          slot={picker.slot}
        />
      ) : null}
      {moving ? (
        <Dialog
          open
          onClose={() => {
            if (!pending) setMoving(null);
          }}
          title="Move meal"
        >
          <div className="p-6 flex flex-col gap-4">
            <H as="h2" size="md">
              Move {moving.entry.recipeName}
            </H>
            <p className="text-sm text-ink-2">
              Choose a date and meal. An occupied destination swaps the two meals.
            </p>
            <label className="flex flex-col gap-1 text-sm">
              Date
              <input
                type="date"
                value={moving.date}
                onChange={(event) => setMoving({ ...moving, date: event.target.value })}
                className="p-3 bg-card border border-ink-l rounded-thumb"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Meal
              <select
                value={moving.slot}
                onChange={(event) => setMoving({ ...moving, slot: event.target.value as Slot })}
                className="p-3 bg-card border border-ink-l rounded-thumb"
              >
                {ALL_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </label>
            {error ? (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Btn
                variant="primary"
                disabled={pending || !moving.date}
                onClick={() =>
                  mutate(
                    () =>
                      movePlanEntry({
                        fromEntryId: moving.entry.id,
                        toDate: moving.date,
                        toSlot: moving.slot,
                      }),
                    "Meal moved. Undo is available for 10 minutes.",
                    () => setMoving(null),
                  )
                }
              >
                {pending ? "Moving..." : "Move meal"}
              </Btn>
              <Btn disabled={pending} onClick={() => setMoving(null)}>
                Cancel
              </Btn>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function fixedMeal(entry?: PlanCellEntry) {
  return (
    !!entry &&
    (entry.status === "logged" || entry.status === "skipped" || !!(entry.prepared && !entry.leftoverOfLabel))
  );
}
function PlanCell({
  date,
  slot,
  entry,
  pending,
  onAssign,
  onMove,
  onRemove,
}: {
  date: string;
  slot: Slot;
  entry?: PlanCellEntry;
  pending: boolean;
  onAssign: () => void;
  onMove: (entry: PlanCellEntry) => void;
  onRemove: (entry: PlanCellEntry) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${date}|${slot}`, disabled: fixedMeal(entry) });
  return (
    <div ref={setNodeRef} className={cn("rounded-card", isOver && "ring-2 ring-accent")}>
      {entry ? (
        <FilledCell
          date={date}
          entry={entry}
          slot={slot}
          pending={pending}
          onAssign={onAssign}
          onMove={() => onMove(entry)}
          onRemove={() => onRemove(entry)}
        />
      ) : (
        <button
          type="button"
          onClick={onAssign}
          disabled={pending}
          aria-label={`Add ${slot} on ${date}`}
          className="w-full rounded-card border border-dashed border-ink-l p-3 flex flex-col items-center justify-center text-ink-3 hover:text-ink min-h-16 @min-[840px]/plan:min-h-[180px] gap-2"
        >
          <Plus size={18} />
          <span className="text-xs capitalize">Add {slot}</span>
        </button>
      )}
    </div>
  );
}
function FilledCell({
  date,
  entry,
  slot,
  pending,
  onAssign,
  onMove,
  onRemove,
}: {
  date: string;
  entry: PlanCellEntry;
  slot: Slot;
  pending: boolean;
  onAssign: () => void;
  onMove: () => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const fixed = fixedMeal(entry);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: entry.id,
    disabled: pending || fixed,
  });
  return (
    <Card className={cn("overflow-hidden flex flex-col min-h-[180px]", isDragging && "opacity-30")}>
      <Link href={recipeHref(entry.recipeId, entry.id)} className="flex-1 flex flex-col">
        <FoodImage
          name={entry.recipeName}
          src={entry.photoUrl ?? undefined}
          height={70}
          rounded={false}
          showLabel={false}
        />
        <div className="px-2 py-2 flex flex-col gap-1">
          <Label>{slot}</Label>
          <div className="text-ink text-sm line-clamp-2 leading-tight min-h-9">{entry.recipeName}</div>
          {entry.leftoverOfLabel ? (
            <Mono className="text-ink-3 text-[11px]">Leftover from {entry.leftoverOfLabel}</Mono>
          ) : entry.kcal != null ? (
            <Mono className="text-ink-3 text-[11px]">{entry.kcal} kcal / serving</Mono>
          ) : null}
          <span className="text-xs text-ink-2 break-words">
            {entry.status !== "planned"
              ? entry.status
              : fixed
                ? "Cooked"
                : entry.batch && !entry.leftoverOfLabel
                  ? "Makes " + quantity(entry.batch)
                  : null}
            {entry.cook ? " · " + entry.cook : ""}
          </span>
        </div>
      </Link>
      {entry.status === "skipped" && (
        <SkipMealButton id={entry.id} recipeId={entry.recipeId} date={date} slot={slot} skipped />
      )}
      {!fixed && (
        <div className="flex border-t border-ink-l/50 justify-between px-1">
          <button
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            disabled={pending}
            aria-label={`Drag ${entry.recipeName} to reschedule`}
            className="hidden @min-[840px]/plan:flex min-h-11 min-w-11 items-center justify-center cursor-grab touch-none rounded-thumb focus-visible:outline-2"
          >
            <GripVertical size={16} />
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setOpen(true)}
            aria-label={`Options for ${entry.recipeName}, ${slot}`}
            aria-haspopup="dialog"
            className="flex flex-1 min-h-11 min-w-11 items-center justify-center gap-2 rounded-thumb hover:bg-paper-2"
          >
            <Ellipsis size={20} />
            <span className="@min-[840px]/plan:hidden">Meal options</span>
          </button>
        </div>
      )}
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Meal options">
          <div className="p-6 flex flex-col gap-3">
            <Label>{slot}</Label>
            <H size="md" as="h2">
              {entry.recipeName}
            </H>
            <Btn
              onClick={() => {
                setOpen(false);
                onAssign();
              }}
            >
              Swap recipe
            </Btn>
            <Btn
              onClick={() => {
                setOpen(false);
                onMove();
              }}
            >
              Move meal
            </Btn>
            <Btn
              className="text-danger"
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
            >
              Remove meal
            </Btn>
            <Btn variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Btn>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

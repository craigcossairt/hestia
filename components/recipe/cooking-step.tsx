"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Pause, Play, Timer, X } from "lucide-react";
import { clockLabel, dividedIngredient, stepChecks, type Session } from "@/lib/recipes/cooking-session";
import type { useCookTimer } from "@/lib/recipes/use-cook-timer";
import type { Action, Line } from "@/lib/recipes/flow";
import { Inputs, Reserve } from "./flow-chart";
import { IngredientList } from "./ingredient-list";

type Clock = ReturnType<typeof useCookTimer>;
export function TimerStrip({
  clock,
  actions,
  go,
}: {
  clock: Clock;
  actions: Action[];
  go: (a: Action) => void;
}) {
  return clock.timers.length ? (
    <aside className="timer-strip" aria-label="Your timers">
      {clock.timers.map((timer) => {
        const step = actions.find((a) => a.id === timer.stepId);
        if (!step) return null;
        return (
          <div key={timer.stepId} data-finished={timer.remaining === 0}>
            <button className="px-2 text-left" onClick={() => go(step)}>
              {timer.name} · <strong className="tabular-nums">{clockLabel(timer.remaining)}</strong>
            </button>
            {timer.remaining ? (
              <button
                className="tool-button"
                aria-label={(timer.running ? "Pause " : "Resume ") + timer.name}
                onClick={() => clock.toggle(step)}
              >
                {timer.running ? <Pause size={16} /> : <Play size={16} />}
              </button>
            ) : (
              <span role="status">Done</span>
            )}
            <button
              className="tool-button"
              aria-label={"Dismiss " + timer.name + " timer"}
              onClick={() => clock.reset(timer.stepId)}
            >
              <X size={17} />
            </button>
          </div>
        );
      })}
    </aside>
  ) : null;
}

export function CookingStep({
  attachment,
  actions,
  step,
  session,
  clock,
  go,
  items,
  onCheck,
  onUse,
  canFinish,
  finish,
  advance,
  immersive,
}: {
  attachment?: React.ReactNode;
  actions: Action[];
  step: Action;
  session: Session;
  clock: Clock;
  go: (a: Action) => void;
  items: Line[];
  onCheck: (id: string) => void;
  onUse: (id: string) => void;
  canFinish: boolean;
  finish: (when: number) => void;
  advance: (next: Action) => void;
  immersive: boolean;
}) {
  const [custom, setCustom] = useState("");
  const timer = clock.timers.find((t) => t.stepId === step.id);
  const before = actions[step.number - 2],
    after = actions[step.number];
  const lines = step.allocations.map((a) => ({ ...a.ingredient, qty: a.qty, shown: a.label }));
  const checks = stepChecks(session, actions, step);
  const divided = step.uses.some((use) => dividedIngredient(actions, step, use.ingredientId));
  return (
    <div className="step-body">
      <div className="step-heading">
        <label className="text-warm font-semibold inline-flex items-center gap-2">
          Step
          <select
            aria-label="Current step"
            className="step-select"
            value={step.id}
            onChange={(e) => go(actions.find((a) => a.id === e.target.value)!)}
          >
            {actions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.number}
              </option>
            ))}
          </select>{" "}
          of {actions.length}
        </label>
        {step.step.timer_sec && step.step.timer_sec > 0 ? (
          <button
            className="step-timer"
            onClick={() => {
              if (timer?.remaining === 0) {
                clock.reset(step.id);
                return;
              }
              clock.toggle(step);
            }}
          >
            <Timer size={18} />
            {timer?.remaining === 0 ? "Reset" : timer?.running ? "Pause" : timer ? "Resume" : "Start"}{" "}
            {clockLabel(timer?.remaining ?? step.step.timer_sec)}
          </button>
        ) : (
          !timer && (
            <details className="relative">
              <summary className="min-h-11 flex items-center gap-1 cursor-pointer">
                <Timer size={18} /> Timer
              </summary>
              <form
                className="absolute top-full right-0 flex gap-2 p-2 bg-card border border-ink-l rounded-thumb z-10"
                onSubmit={(e) => {
                  e.preventDefault();
                  clock.toggle(step, Math.round(Number(custom) * 60));
                }}
              >
                <input
                  className="kitchen-field w-24"
                  type="number"
                  step="any"
                  min=".02"
                  max="1440"
                  placeholder="Minutes"
                  required
                  aria-label="Timer minutes"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
                <button className="kitchen-action">Start</button>
              </form>
            </details>
          )
        )}
      </div>
      <div className="step-progress" aria-hidden="true">
        {actions.map((a) => (
          <span
            key={a.id}
            data-state={a.id === step.id ? "current" : session.done.includes(a.id) ? "done" : "later"}
          />
        ))}
      </div>
      {step.step.timer_note && <p className="text-sm text-ink-3 mb-2">{step.step.timer_note}</p>}
      <p aria-live="polite" aria-atomic="true" className="cookbook instruction">
        {step.text}
      </p>
      {attachment}
      {step.equipment && <p className="text-ink-3 text-sm my-2">{step.equipment}</p>}
      <div className="flex flex-wrap gap-x-4">
        <Inputs actions={actions} action={step} go={go} />
      </div>
      <Reserve action={step} />
      {divided && <p className="text-sm text-ink-3">Check off only what you add in this step.</p>}
      {lines.length > 0 && <IngredientList ingredients={lines} checked={checks} onCheck={onUse} />}
      {!lines.length && !step.inputs.length && (
        <p className="text-sm text-ink-3">Follow the original directions. All amounts are below.</p>
      )}
      {immersive && (
        <details className="mt-2">
          <summary className="py-3 cursor-pointer text-ink-2 font-medium">
            All ingredients · {items.length}
          </summary>
          <IngredientList ingredients={items} checked={session.checked} onCheck={onCheck} />
        </details>
      )}
      <div className="step-controls">
        <button className="kitchen-action" disabled={!before} onClick={() => go(before)}>
          <ArrowLeft size={18} /> Back
        </button>
        {after ? (
          <button className="kitchen-action kitchen-primary" onClick={() => advance(after)}>
            Next step <ArrowRight size={18} />
          </button>
        ) : (
          <button
            className="kitchen-action kitchen-primary"
            disabled={!canFinish}
            onClick={() => finish(Date.now())}
          >
            Finish cooking <Check size={18} />
          </button>
        )}
      </div>
      {after && (
        <p className="upcoming">
          <b>Up next</b> {after.title || after.text}
        </p>
      )}
    </div>
  );
}

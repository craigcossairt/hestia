"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, Check, Clock, CornerDownRight, GitMerge } from "lucide-react";
import { dependencies, type Action, type Allocation } from "@/lib/recipes/flow";
import { amount } from "@/lib/recipes/amount";
import { flowTable } from "@/lib/recipes/flow-table";

type ChartProps = {
  actions: Action[];
  active: string;
  done: string[];
  select: (action: Action, detail?: boolean) => void;
};
function inputName(action: Action) {
  const name = action.result || action.title;
  return "step " + action.number + (name ? " · " + name : "");
}
export function Inputs({
  action,
  actions,
  go,
}: {
  action: Action;
  actions: Action[];
  go?: (action: Action) => void;
}) {
  return (
    <>
      {dependencies(action).map((id) => {
        const previous = actions.find((a) => a.id === id);
        if (!previous) return null;
        return (
          <button key={id} className="flow-input" disabled={!go} onClick={() => go?.(previous)}>
            {action.inputs.includes(id) ? <GitMerge size={17} /> : <Clock size={17} />}
            {action.inputs.includes(id) ? "From " : "After "}
            {inputName(previous)}
          </button>
        );
      })}
    </>
  );
}
function Part({ item }: { item: Allocation }) {
  return (
    <span className="flow-part">
      <span>
        {item.ingredient.name}
        {item.ingredient.optional ? " (optional)" : ""}
      </span>
      <strong>{item.label}</strong>
    </span>
  );
}
export function Reserve({ action }: { action: Action }) {
  return (
    <>
      {action.allocations
        .filter((a) => a.remaining > 1e-7 && a.use.kind !== "phrase")
        .map((a) => (
          <p key={a.ingredient.id} className="text-warm font-medium text-sm my-1">
            Keep {amount({ ...a.ingredient, qty: a.remaining })} {a.ingredient.name} for later.
          </p>
        ))}
    </>
  );
}
function stepName(action: Action) {
  return action.title || action.text;
}
export function FlowChart({ actions, active, done, select }: ChartProps) {
  const [layout, setLayout] = useState<"auto" | "table" | "branches">("auto");
  const { rows, width } = useMemo(() => flowTable(actions), [actions]);
  function mark(action: Action) {
    return action.id === active ? "current" : done.includes(action.id) ? "done" : undefined;
  }
  function title(action: Action) {
    return (
      <>
        <span className="step-numeral">
          {done.includes(action.id) ? <Check size={16} aria-label="Completed" /> : action.number}
        </span>
        <span>{stepName(action)}</span>
        {action.minutes && (
          <small aria-label={"About " + action.minutes + " minutes"}>~{action.minutes} min</small>
        )}
      </>
    );
  }
  return (
    <div className="flow-view" data-layout={layout}>
      <div className="flow-controls">
        <p className="text-sm text-ink-3">
          Select a step for directions.
          <span className="flow-hint"> Times are estimates. Width shows order only.</span>
        </p>
        <label className="flex gap-2 items-center text-sm">
          <span className="layout-label">Layout</span>
          <select
            aria-label="Layout"
            className="kitchen-field"
            value={layout}
            onChange={(e) => setLayout(e.target.value as typeof layout)}
          >
            <option value="auto">Automatic</option>
            <option value="table">Across</option>
            <option value="branches">Down</option>
          </select>
        </label>
      </div>
      <div className="flow-across">
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Recipe flow, scroll to read across"
        >
          <table style={{ minWidth: Math.max(620, 245 + 115 * (width - 1)) }}>
            <caption className="text-left text-sm text-ink-2 pb-2">
              Ingredients <ArrowRight className="inline mx-2" size={16} /> Preparation{" "}
              <ArrowRight className="inline mx-2" size={16} /> Finished dish
            </caption>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => {
                    if (cell.kind === "method") {
                      const action = cell.action;
                      return (
                        <td
                          key={action.id}
                          colSpan={cell.columns}
                          rowSpan={cell.rows}
                          data-stage={mark(action)}
                        >
                          <button
                            aria-current={action.id === active ? "step" : undefined}
                            onClick={() => select(action, true)}
                            className="step-title"
                          >
                            {title(action)}
                          </button>
                        </td>
                      );
                    }
                    const label = cell.label;
                    return (
                      <td className="flow-base" key={"part-" + j} colSpan={cell.columns}>
                        {"allocation" in label ? (
                          <button
                            className="w-full"
                            onClick={() => {
                              const owner = actions.find((a) => a.allocations.includes(label.allocation));
                              if (owner) select(owner, true);
                            }}
                          >
                            <Part item={label.allocation} />
                          </button>
                        ) : "previous" in label ? (
                          <button onClick={() => select(label.previous, true)} className="flow-input">
                            <CornerDownRight size={16} /> {label.wait ? "After" : "From"}{" "}
                            {inputName(label.previous)}
                          </button>
                        ) : (
                          <span className="px-3 text-sm text-ink-3">Start</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ol className="flow-down">
        {actions.map((action) => (
          <li key={action.id} data-stage={mark(action)}>
            <div className="flex flex-wrap gap-x-3">
              <Inputs action={action} actions={actions} go={(a) => select(a, true)} />
            </div>
            {action.allocations.map((alloc) => (
              <Part key={alloc.ingredient.id} item={alloc} />
            ))}
            <button
              className="step-title"
              aria-current={action.id === active ? "step" : undefined}
              onClick={() => select(action, true)}
            >
              {title(action)}
              <ArrowDown className="ml-auto shrink-0" size={17} />
            </button>
            {action.result && <p className="text-ink-3 text-sm py-1">{action.result}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

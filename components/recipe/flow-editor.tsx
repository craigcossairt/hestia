"use client";
import { useState, useTransition } from "react";
import { Undo2, X, Plus, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ds";
import { saveFlow } from "@/app/(app)/recipes/[id]/kitchen-actions";
import { identify, resolveFlow, suggestFlow, type Flow, type FlowNode, type Use } from "@/lib/recipes/flow";
import { amount, measured, quantity } from "@/lib/recipes/amount";
import type { Recipe } from "@/lib/types/database";

export function FlowEditor({
  recipe,
  initialStep,
  onClose,
  onSaved,
}: {
  recipe: Recipe;
  initialStep: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const items = identify(recipe.ingredients_json, "i");
  const steps = identify(recipe.steps_json, "s");
  const [draft, setDraft] = useState<Flow>(() => {
    const suggested = suggestFlow(items, steps);
    const saved = recipe.flow_json;
    if (!saved) return suggested;
    return {
      ...suggested,
      nodes: suggested.nodes.map((n) => saved.nodes.find((s) => s.id === n.id) ?? { ...n, uses: [] }),
    };
  });
  const [stack, setStack] = useState<Flow[]>([]);
  const [selected, select] = useState(
    Math.max(
      0,
      steps.findIndex((s) => s.id === initialStep),
    ),
  );
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, start] = useTransition();
  const node = draft.nodes[selected],
    step = steps[selected];
  const { issues, totals, actions } = resolveFlow(draft, items, steps);
  function edit(next: Flow) {
    setStack([...stack.slice(-49), draft]);
    setDraft(next);
    setConfirmed(false);
    setError("");
  }
  function change(delta: Partial<FlowNode>) {
    edit({ ...draft, nodes: draft.nodes.map((n, i) => (i === selected ? { ...n, ...delta } : n)) });
  }
  function link(id: string, value: string) {
    change({
      inputs: [...node.inputs.filter((n) => n !== id), ...(value === "use" ? [id] : [])],
      after: [...node.after.filter((n) => n !== id), ...(value === "wait" ? [id] : [])],
    });
  }
  function editUse(id: string, delta?: Partial<Use>) {
    const current = node.uses.find((u) => u.ingredientId === id) ?? {
      ingredientId: id,
      kind: "all" as const,
    };
    change({
      uses: [...node.uses.filter((u) => u.ingredientId !== id), ...(delta ? [{ ...current, ...delta }] : [])],
    });
  }
  function save(reviewed: boolean) {
    setError("");
    start(async () => {
      try {
        const result = await saveFlow(recipe.id, recipe.revision, { ...draft, reviewed });
        if ("error" in result) setError(result.error);
        else onSaved();
      } catch {
        setError("Couldn’t save. Your changes are still here.");
      }
    });
  }
  const earlier = draft.nodes.slice(0, selected);
  const missing = [...node.inputs, ...node.after].filter((id) => !earlier.some((n) => n.id === id));
  return (
    <Dialog
      open
      title="Edit flow"
      size="lg"
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <div className="sticky top-0 bg-card px-5 py-2 z-10 border-b border-ink-l flex items-center gap-2">
        <h2 className="font-display text-xl grow">Edit flow</h2>
        <button
          className="kitchen-action"
          disabled={pending || !stack.length}
          onClick={() => {
            setDraft(stack[stack.length - 1]);
            setStack(stack.slice(0, -1));
            setConfirmed(false);
          }}
        >
          <Undo2 size={18} /> Undo
        </button>
        <button className="tool-button" disabled={pending} aria-label="Close editor" onClick={onClose}>
          <X />
        </button>
      </div>
      <fieldset disabled={pending} className="p-5 grid min-w-0 gap-4 text-sm">
        <p>
          Review every input and connection. Suggested links can be wrong. Drafts keep the original directions
          in Cook.
        </p>
        <label>
          Step
          <select
            aria-label="Step"
            className="kitchen-field w-full mt-1"
            value={selected}
            onChange={(e) => select(Number(e.target.value))}
          >
            {steps.map((s, i) => (
              <option value={i} key={s.id}>
                {i + 1} · {draft.nodes[i].title || s.text.slice(0, 65)}
              </option>
            ))}
          </select>
        </label>
        <p className="cookbook">{step.text}</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <label>
            Action label
            <input
              className="kitchen-field w-full"
              maxLength={100}
              value={node.title}
              placeholder="Sear chicken"
              onChange={(e) => change({ title: e.target.value })}
            />
          </label>
          <label>
            Result
            <input
              className="kitchen-field w-full"
              maxLength={140}
              value={node.result}
              placeholder="Seared chicken"
              onChange={(e) => change({ result: e.target.value })}
            />
          </label>
          <label>
            Equipment
            <input
              className="kitchen-field w-full"
              maxLength={100}
              value={node.equipment || ""}
              placeholder="Wok, Burner or None"
              onChange={(e) => change({ equipment: e.target.value })}
            />
          </label>
          <label>
            Minutes for planning
            <input
              className="kitchen-field w-full"
              type="number"
              min={0.25}
              step={0.25}
              max={10080}
              value={node.minutes ?? ""}
              onChange={(e) => change({ minutes: e.target.valueAsNumber || undefined })}
            />
          </label>
        </div>
        <p className="text-sm text-ink-3">
          For a serving schedule, list shared tools by name, separated by commas. Use None for steps without
          equipment. Leave uncertain times blank.
        </p>
        <label className="flex gap-2 items-center min-h-11 flex-wrap">
          Attention
          <select
            className="kitchen-field"
            value={node.unattended === undefined ? "" : node.unattended ? "free" : "active"}
            onChange={(e) => change({ unattended: !e.target.value ? undefined : e.target.value === "free" })}
          >
            <option value="">Unspecified</option>
            <option value="active">Hands on</option>
            <option value="free">Hands free after setup</option>
          </select>
        </label>
        {earlier.length > 0 && <h3 className="text-base font-semibold">Earlier steps</h3>}
        {earlier.map((n, i) => (
          <label className="flex gap-2 items-center justify-between" key={n.id}>
            <span>
              {i + 1}. {n.result || n.title || steps[i].text}
            </span>
            <select
              className="kitchen-field shrink-0"
              value={node.inputs.includes(n.id) ? "use" : node.after.includes(n.id) ? "wait" : "none"}
              onChange={(e) => link(n.id, e.target.value)}
            >
              <option value="none">Independent</option>
              <option value="use">Use result</option>
              <option value="wait">Wait for it</option>
            </select>
          </label>
        ))}
        {missing.map((id) => (
          <button className="kitchen-action" key={id} onClick={() => link(id, "")}>
            Remove invalid prerequisite
          </button>
        ))}
        <h3 className="text-base font-semibold">Ingredients for step {selected + 1}</h3>
        <p>
          Amounts use the original yield of {recipe.servings}. Choose “Remaining” in a later step to keep the
          split balanced.
        </p>
        <ul>
          {items.map((item) => {
            const use = node.uses.find((u) => u.ingredientId === item.id);
            const total = totals[item.id] ?? 0;
            const resolved = actions[selected].allocations.find((a) => a.ingredient.id === item.id);
            return (
              <li className="py-2 border-t border-ink-l" key={item.id}>
                <div className="flex justify-between items-center gap-2">
                  <span>
                    <b>{item.name}</b> · {amount(item)}
                    {measured(item) && (
                      <small className="text-sm block">
                        Allocated {quantity(total)} of {quantity(item.qty)} {item.unit}
                      </small>
                    )}
                  </span>
                  <button
                    className="kitchen-action shrink-0"
                    aria-label={(use ? "Remove " : "Link ") + item.name}
                    onClick={() =>
                      editUse(
                        item.id,
                        use
                          ? undefined
                          : {
                              kind: measured(item) ? "all" : "phrase",
                              phrase: measured(item) ? "" : amount(item),
                            },
                      )
                    }
                  >
                    {use ? (
                      <Trash2 size={17} />
                    ) : (
                      <>
                        <Plus size={16} /> Link
                      </>
                    )}
                  </button>
                </div>
                {use && (
                  <div className="grid sm:grid-cols-2 gap-2 mt-2">
                    <select
                      aria-label={"Amount for " + item.name}
                      className="kitchen-field"
                      value={use.kind}
                      onChange={(e) =>
                        editUse(item.id, {
                          kind: e.target.value as Use["kind"],
                          value: undefined,
                          phrase: undefined,
                        })
                      }
                    >
                      <option value="all">All</option>
                      <option value="quantity">Quantity in {item.unit}</option>
                      <option value="fraction">Fraction of total</option>
                      <option value="remaining">Remaining</option>
                      <option value="phrase">Use wording</option>
                    </select>
                    {(use.kind === "quantity" || use.kind === "fraction") && (
                      <input
                        className="kitchen-field"
                        aria-label={"Value for " + item.name}
                        type="number"
                        min={0}
                        max={use.kind === "fraction" ? 1 : 1000000}
                        step="any"
                        placeholder={use.kind === "fraction" ? "0.5 for half" : item.unit}
                        value={use.value ?? ""}
                        onChange={(e) =>
                          editUse(item.id, { value: e.target.value ? e.target.valueAsNumber : undefined })
                        }
                      />
                    )}
                    {use.kind === "phrase" && (
                      <input
                        className="kitchen-field"
                        aria-label={"Wording for " + item.name}
                        maxLength={200}
                        placeholder="To taste"
                        value={use.phrase ?? ""}
                        onChange={(e) => editUse(item.id, { phrase: e.target.value })}
                      />
                    )}
                    <label className="sm:col-span-2">
                      Exact amount in direction to scale (optional)
                      <input
                        className="kitchen-field w-full"
                        maxLength={160}
                        placeholder="e.g. 1 tbsp"
                        value={use.literal ?? ""}
                        onChange={(e) => editUse(item.id, { literal: e.target.value })}
                      />
                    </label>
                    <p className="text-accent sm:col-span-2">This step · {resolved?.label}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {node.uses
          .filter((u) => !items.some((i) => i.id === u.ingredientId))
          .map((u) => (
            <button className="kitchen-action" key={u.ingredientId} onClick={() => editUse(u.ingredientId)}>
              Remove missing ingredient
            </button>
          ))}
        <button className="kitchen-action" onClick={() => edit(suggestFlow(items, steps))}>
          Rebuild suggestions
        </button>
        {issues.length ? (
          <div className="text-warm">
            <b>{issues.length} to review</b>
            <ul className="list-disc ml-5">
              {issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : (
          <label className="flex items-center gap-2 min-h-11">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I
            checked every step against the recipe.
          </label>
        )}
      </fieldset>
      <div className="sticky bottom-0 px-5 py-3 border-t border-ink-l bg-card flex flex-wrap gap-2">
        {error && (
          <p role="alert" className="w-full text-danger">
            {error}
          </p>
        )}
        <button disabled={pending} className="kitchen-action grow" onClick={() => save(false)}>
          Save draft
        </button>
        <button
          disabled={pending || issues.length > 0 || !confirmed}
          className="kitchen-action kitchen-primary grow"
          onClick={() => save(true)}
        >
          Use reviewed flow
        </button>
      </div>
    </Dialog>
  );
}

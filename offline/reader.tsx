import { createRoot } from "react-dom/client";
import { useState, useMemo } from "react";
import { ArrowLeft, BookOpen, CookingPot, Monitor, Waypoints } from "lucide-react";
import { CookingStep, TimerStrip } from "@/components/recipe/cooking-step";
import { IngredientList } from "@/components/recipe/ingredient-list";
import { PinnedDishes } from "@/components/recipe/pinned-dishes";
import { FlowChart } from "@/components/recipe/flow-chart";
import { useSession, useSessions, saveSession } from "@/lib/recipes/use-session";
import { keyFor, toggle, toggleStepCheck, resumeLink, type Session } from "@/lib/recipes/cooking-session";
import { useCookTimer, useKeepAwake } from "@/lib/recipes/use-cook-timer";
import { cookView } from "@/lib/recipes/cook-view";
import type { Action } from "@/lib/recipes/flow";
import { quantity } from "@/lib/recipes/amount";

const modes = [
  ["recipe", "Recipe", BookOpen],
  ["flow", "Flow", Waypoints],
  ["cook", "Cook", CookingPot],
] as const;

function Read({
  entry,
  exit,
  saved,
  choose,
}: {
  entry: Session;
  exit: () => void;
  saved: Session[];
  choose: (key: string) => void;
}) {
  const { session, patch, volatile } = useSession(entry);
  const { recipe, batch, slot, done, checked } = session;
  const view = session.view === "print" ? "recipe" : session.view;
  const {
    items,
    warnings,
    chart: { actions, ready },
  } = useMemo(() => cookView(recipe, batch), [recipe, batch]);
  const step = actions.find((a) => session.active === a.id) ?? actions[0];
  const [awake, setAwake] = useState(false);
  const wake = useKeepAwake(awake && view === "cook");
  const clock = useCookTimer(session, patch);
  const review = session.awaitingReview || session.pending;
  function go(a: Action, cook = false) {
    patch({ active: a.id, view: cook ? "cook" : view });
    if (view === "cook" || cook) window.scrollTo(0, 0);
  }
  function onCheck(id: string) {
    patch({ checked: toggle(checked, id) });
  }
  function advance(a: Action) {
    patch({ active: a.id, done: [...new Set([...done, step.id])] });
    window.scrollTo(0, 0);
  }
  function finish(when: number) {
    patch({ awaitingReview: when, done: [...new Set([...done, step.id])] });
    window.scrollTo(0, 0);
  }
  return (
    <article className="kitchen" data-cook-mode={view === "cook" ? "active" : "off"} data-view={view}>
      <header className="kitchen-header">
        <div className="flex gap-2 items-center justify-between">
          <button className="kitchen-action" onClick={exit}>
            <ArrowLeft size={18} /> Saved recipes
          </button>
          {view === "cook" && (
            <button
              className="tool-button"
              aria-label="Keep screen awake"
              aria-pressed={awake}
              onClick={() => setAwake(!awake)}
            >
              <Monitor size={19} />
            </button>
          )}
        </div>
        <div className="recipe-lead">
          <div>
            <h1>{recipe.name}</h1>
            <p className="text-ink-2 text-sm">
              {slot ? slot.date + " · " + slot.slot + " · " : ""}Serves {quantity(batch)} · Saved{" "}
              {new Date(session.savedAt || session.updatedAt).toLocaleString()}
            </p>
          </div>
        </div>
      </header>
      {volatile && <p role="alert">This browser couldn’t store changes. Keep the page open.</p>}
      {wake === "unavailable" && <p role="status">Screen wake lock unavailable.</p>}
      {session.recorded && (
        <p className="kitchen-note">Already cooked. Open the recipe online to start a separate batch.</p>
      )}
      {review ? (
        <div className="kitchen-note" role="status">
          <b>{session.pending ? "Save pending" : "Ready to review"}</b>
          <p>Reconnect to confirm this batch. Meals and inventory won’t change until you save online.</p>
          <a className="kitchen-action kitchen-primary" href={resumeLink(session)}>
            Review online
          </a>
          {!session.pending && (
            <button
              className="kitchen-action ml-1"
              onClick={() => patch({ awaitingReview: undefined, done: done.filter((id) => id !== step?.id) })}
            >
              Keep cooking
            </button>
          )}
        </div>
      ) : (
        <p className="text-ink-3 text-sm my-2">
          Saved copy · Check ingredient labels and household restrictions.{" "}
          <a className="underline" href={resumeLink(session)}>
            Open online
          </a>
        </p>
      )}
      {!recipe.yield_confirmed && (
        <p className="kitchen-note">
          Check the original yield of {recipe.servings} before using scaled amounts.
        </p>
      )}
      {!!warnings.length && (
        <details className="kitchen-details amount-advice">
          <summary>Scaled from {recipe.servings} · Check amounts</summary>
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      <nav className="view-nav" aria-label="Recipe format">
        {modes.map(([key, label, Icon]) => (
          <button key={key} aria-pressed={view === key} onClick={() => patch({ view: key })}>
            <Icon size={18} />
            {label}
          </button>
        ))}
      </nav>
      <PinnedDishes current={session} sessions={saved} select={choose} />
      <TimerStrip clock={clock} actions={actions} go={(a) => go(a, true)} />
      {view === "flow" &&
        (ready && step ? (
          <FlowChart actions={actions} active={step.id} select={(a) => go(a, true)} done={done} />
        ) : (
          <p className="kitchen-note">No reviewed Flow. Follow the method below.</p>
        ))}
      {view === "recipe" || (view === "flow" && !ready) || !step ? (
        <section className="recipe-text">
          <div>
            <h2>Ingredients</h2>
            <IngredientList ingredients={items} checked={checked} onCheck={onCheck} />
          </div>
          <div>
            <h2>Method</h2>
            <ol>
              {actions.map((a) => (
                <li key={a.id}>
                  <button className="method-line" onClick={() => go(a, true)}>
                    <span className="step-numeral">{a.number}</span>
                    <span className="cookbook">{a.text}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : (
        <CookingStep
          actions={actions}
          step={step}
          session={session}
          clock={clock}
          items={items}
          go={(a) => go(a)}
          onCheck={onCheck}
          onUse={(id) => patch(toggleStepCheck(session, actions, step, id))}
          immersive={view === "cook"}
          canFinish={!review && !session.recorded}
          advance={advance}
          finish={finish}
        />
      )}
    </article>
  );
}
function Reader() {
  const saved = useSessions().filter((s) => s.keep);
  const [active, choose] = useState(() => {
    const recipe = location.pathname.split("/")[2];
    const plan = new URLSearchParams(location.search).get("plan");
    const entry = saved.find((s) => s.recipe.id === recipe && (s.slot?.id ?? null) === plan);
    return entry ? keyFor(entry) : "";
  });
  const current = saved.find((s) => keyFor(s) === active);
  if (current)
    return <Read key={active} entry={current} saved={saved} choose={choose} exit={() => choose("")} />;
  return (
    <section className="kitchen">
      <header className="kitchen-header">
        <div className="recipe-lead">
          <h1>Saved recipes</h1>
        </div>
      </header>
      <p className="text-ink-2">These copies stay on this device until you remove them or sign out.</p>
      {!saved.length && (
        <p className="kitchen-note">When connected, open a recipe and choose Keep offline.</p>
      )}
      <ul>
        {saved.map((s) => (
          <li key={keyFor(s)} className="border-b border-ink-l flex items-center justify-between gap-3 py-4">
            <button className="text-left grow" onClick={() => choose(keyFor(s))}>
              <b className="block font-display text-2xl font-medium">{s.recipe.name}</b>
              <span className="text-ink-3 text-sm">
                {s.slot ? s.slot.date + " · " + s.slot.slot + " · " : ""}Saved{" "}
                {new Date(s.savedAt || s.updatedAt).toLocaleString()}
              </span>
              {(s.pending || s.awaitingReview) && <span className="block text-warm">Review online</span>}
            </button>
            <button
              className="kitchen-action"
              onClick={() => {
                if (confirm("Remove this copy and its progress, pending saves and timers from this device?"))
                  saveSession(s.ownerId, keyFor(s), null);
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <nav className="flex gap-2 flex-wrap mt-4">
        <a className="kitchen-action" href="/offline-shopping.html">
          Saved shopping list
        </a>
        {/* The standalone offline shell has no Next.js router. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="kitchen-action" href="/recipes">
          Open online
        </a>
      </nav>
    </section>
  );
}
createRoot(document.getElementById("offline")!).render(<Reader />);

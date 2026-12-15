"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { openedRecipe, changingStep, note } from "@/lib/diagnostics";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  ArrowLeft,
  BookOpen,
  CalendarPlus,
  ChefHat,
  Clock,
  CookingPot,
  Download,
  Flame,
  Monitor,
  Pencil,
  Pin,
  Printer,
  RotateCcw,
  ShoppingBasket,
  SlidersHorizontal,
  Utensils,
  Waypoints,
  X,
} from "lucide-react";
import { DialogLoading } from "@/components/ds/dialog-loading";
import { FoodImage } from "@/components/ds/food-image";
import { StarRating } from "./star-rating";
import { FamilyNotes } from "./family-notes";
import { TipsList } from "./tips-list";
import { MealContext, mealDay } from "./meal-context";
import { IngredientList } from "./ingredient-list";
import { StepPhoto, StepPhotoControl } from "./step-photo-control";
import { TimerStrip, CookingStep } from "./cooking-step";
import { FlowChart } from "./flow-chart";
import { SourceVersions } from "./source-versions";
import { RecipeNotes } from "./recipe-notes";
import { PodArt } from "./pod-art";
import { adoptStarter } from "@/app/(app)/recipes/[id]/kitchen-actions";
import { availability, type PantryPolicy, type Stock } from "@/lib/grocery/availability";
import type { cookingContext } from "@/lib/plans/meal-link";
import { cookView } from "@/lib/recipes/cook-view";
import type { Action, Line } from "@/lib/recipes/flow";
import { portionsLabel, quantity } from "@/lib/recipes/amount";
import {
  begin,
  changedSlot,
  toggle,
  toggleStepCheck,
  type CookHistory,
  type View,
} from "@/lib/recipes/cooking-session";
import { readerReady, useSession, useSessions } from "@/lib/recipes/use-session";
import { useCookTimer, useKeepAwake } from "@/lib/recipes/use-cook-timer";
import type { Diner } from "@/lib/recipes/diners";
import type { Recipe } from "@/lib/types/database";

const PinnedDishes = dynamic(() => import("./pinned-dishes").then((m) => m.PinnedDishes));
const Completion = dynamic(
  () => import("./cooking-completion-dialog").then((m) => m.CookingCompletionDialog),
  { loading: DialogLoading },
);
const FinishOverlay = dynamic(() => import("./finish-overlay").then((m) => m.FinishOverlay), {
  loading: DialogLoading,
});
const Editor = dynamic(() => import("./flow-editor").then((m) => m.FlowEditor), { loading: DialogLoading });
const Swap = dynamic(() => import("./substitution-drawer").then((m) => m.SubstitutionDrawer), {
  loading: DialogLoading,
});
const BatchTools = dynamic(() => import("./batch-tools").then((m) => m.BatchTools), {
  loading: DialogLoading,
});
const PrintRecipe = dynamic(() => import("./print-recipe").then((m) => m.PrintRecipe), {
  loading: DialogLoading,
});
const tabs = [
  { label: "Recipe", value: "recipe", Icon: BookOpen },
  { label: "Flow", value: "flow", Icon: Waypoints },
  { label: "Cook", value: "cook", Icon: CookingPot },
] as const;

export type CookShellProps = {
  hasScan?: boolean;
  hasSource?: boolean;
  ownerId: string;
  latest: Recipe;
  context: ReturnType<typeof cookingContext>;
  initialView: View;
  explicitUnplanned: boolean;
  pantry: Stock[];
  policy: PantryPolicy;
  nutrition: boolean;
  history: CookHistory[];
  revisions: { revision: string; replaced_at: string }[];
  today: string;
  timezone: string;
  rating: number;
  alerts: string[];
  diners: Diner[];
  starterYield?: number;
};
export function CookShell({
  latest,
  hasScan,
  hasSource,
  ownerId,
  context,
  initialView,
  explicitUnplanned,
  pantry,
  policy,
  history,
  revisions,
  today,
  timezone,
  rating,
  alerts,
  nutrition,
  diners,
  starterYield,
}: CookShellProps) {
  const router = useRouter();
  const slot = context.target ?? null;
  const initial = useMemo(
    () => begin(ownerId, latest, slot, initialView),
    [ownerId, latest, slot, initialView],
  );
  const { session, patch, reset, volatile } = useSession(initial);
  const sessions = useSessions(ownerId);
  const [checking, setChecking] = useState(false);
  const [checkedReader, markReader] = useState<boolean | null>(null);
  const [requestedView, setView] = useState<View>(initialView);
  const prepared = context.state === "leftover" || context.state === "recorded";
  const view = prepared && requestedView === "cook" ? "flow" : requestedView;
  const [referenceStep, selectReference] = useState("");
  const [unplanned, setUnplanned] = useState(explicitUnplanned);
  const [modal, open] = useState<"finish" | "photo" | "flow" | "batch" | "plan" | null>(null);
  const [saved, setSaved] = useState(false);
  const [swap, setSwap] = useState<Line | null>(null);
  const [selected, selectDiners] = useState(() => diners.map((d) => d.id));
  const [awake, setAwake] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  const immersive = view === "cook";
  const wake = useKeepAwake(awake && immersive);
  const clock = useCookTimer(session, patch);
  const recipe = prepared || session.recipe.revision === latest.revision ? latest : session.recipe;
  const stale = latest.revision !== recipe.revision;
  const owned = latest.owner_id === ownerId;
  const slotChanged = !prepared && !!session.updatedAt && changedSlot(session.slot, slot);
  const needsChoice = context.state === "choose" && context.choices.length > 0 && !unplanned;
  const received = !!session.pending && history.some((b) => b.request_id === session.requestId);
  const canFinish =
    !session.recorded &&
    !received &&
    !slotChanged &&
    (context.state === "planned" || (context.state === "choose" && !needsChoice));
  const batch = prepared
    ? (slot?.prepared_portions ?? slot?.batch_servings ?? latest.servings)
    : session.batch;
  const { items, chart, warnings } = useMemo(() => cookView(recipe, batch), [recipe, batch]);
  const levels = useMemo(() => availability(items, pantry, policy), [items, pantry, policy]);
  const short = levels.filter((l) => l.state === "short").length;
  const uncertain = levels.filter((l) => l.state === "check").length;
  const stocked = levels.filter((l) => l.state === "enough").length;
  const { actions, ready } = chart;
  const step = actions.find((a) => a.id === (prepared ? referenceStep : session.active)) ?? actions[0];
  const last = history.find(
    (b) => b.cook_note && (!prepared || b.plan_entry_id === (slot?.is_leftover_of ?? slot?.id)),
  );
  const started = !!(
    session.done.length ||
    session.checked.length ||
    session.checkedUses?.length ||
    session.timers.length ||
    session.pending ||
    session.awaitingReview
  );
  useEffect(() => {
    // Delay by one frame to let the account-scoped browser store hydrate.
    const token = requestAnimationFrame(() => openedRecipe(!!session.timers.length));
    return () => cancelAnimationFrame(token);
  }, [session.timers.length]);
  const title = slot ? mealDay(slot) : unplanned ? "Unplanned batch" : "My recipes";
  const editHref = "/recipes/" + recipe.id + "/edit" + (slot ? "?plan=" + slot.id : "");
  function go(next: Action, detail = false) {
    changingStep();
    if (prepared) selectReference(next.id);
    else patch({ active: next.id, view });
    if (detail) document.getElementById("active-direction")?.scrollIntoView({ block: "start" });
    else if (immersive) window.scrollTo(0, 0);
  }
  function show(next: View, bare = unplanned) {
    setView(next);
    if (!prepared && !saved && (session.updatedAt || next === "cook")) patch({ view: next });
    const url = new URL(window.location.href);
    url.searchParams.set("view", next);
    if (bare) url.searchParams.set("unplanned", "1");
    window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  }
  async function checkReader() {
    setChecking(true);
    markReader(await readerReady());
    setChecking(false);
  }
  async function storeRecipe() {
    if (needsChoice && !session.keep) {
      setMessage("Choose a planned meal or an unplanned batch before saving offline.");
      return;
    }
    const keep = !session.keep;
    const result = patch({ keep, savedAt: keep ? Date.now() : undefined, view });
    markReader(null);
    if (!result.persisted) {
      note("storage-error");
      setMessage("No space for a saved copy. Keep this screen open.");
      return;
    }
    setMessage("");
    if (!keep) {
      if (!started && !session.pinned) reset();
      else setMessage("Removed from saved recipes. Reset cook to clear this device’s progress and timers.");
      return;
    }
    await checkReader();
  }
  function pin() {
    if (needsChoice) {
      setMessage("Choose a planned meal or an unplanned batch before pinning.");
      return;
    }
    if (!session.pinned && sessions.filter((s) => s.pinned).length >= 2) {
      setMessage("Two dishes are pinned. Open one to unpin it first.");
      return;
    }
    if (!patch({ pinned: !session.pinned, view }).persisted)
      setMessage("Couldn’t pin the dish on this device.");
    else setMessage("");
  }
  function clear() {
    if (
      (started || session.keep) &&
      !window.confirm("Discard this session, timers, offline copy and any pending save?")
    )
      return;
    reset();
    setMessage("");
    setSaved(false);
  }
  function finish() {
    if (canFinish) {
      patch({ view });
      open("finish");
    }
  }
  function close() {
    open(null);
    if (saved) {
      setSaved(false);
      show("recipe");
      router.refresh();
    }
  }
  function completed() {
    if (!session.keep) {
      reset();
      return;
    }
    const clean = begin(ownerId, session.recipe, session.slot, "recipe");
    const result = patch({
      ...clean,
      keep: true,
      savedAt: session.savedAt,
      recorded: !!session.slot,
      pending: undefined,
      awaitingReview: undefined,
      requestId: crypto.randomUUID(),
    });
    if (!result.persisted) setMessage("Saved online. Check the offline copy before using it again.");
  }
  function onCheck(id: string) {
    patch({ checked: toggle(session.checked, id), view });
  }
  function adopt() {
    if (started && !window.confirm("Use the new starter and discard this local cooking session?")) return;
    start(async () => {
      try {
        const result = await adoptStarter(latest.id, latest.revision);
        if ("error" in result) setMessage(result.error);
        else {
          reset();
          router.refresh();
        }
      } catch {
        setMessage("Couldn’t update this starter. Try again.");
      }
    });
  }
  const activeStep = step && (
    <CookingStep
      actions={actions}
      step={step}
      attachment={
        owned && !stale && !prepared && step.step.id ? (
          <StepPhotoControl
            key={step.id}
            recipeId={recipe.id}
            revision={recipe.revision}
            stepId={step.step.id}
            number={step.number}
            photoUrl={step.step.photo_url}
          />
        ) : (
          <StepPhoto number={step.number} url={step.step.photo_url} />
        )
      }
      session={session}
      clock={clock}
      go={go}
      items={items}
      onCheck={onCheck}
      onUse={(id) => patch({ ...toggleStepCheck(session, actions, step, id), view })}
      canFinish={canFinish}
      finish={finish}
      immersive={immersive}
      advance={(next) => {
        changingStep();
        patch({ active: next.id, done: Array.from(new Set([...session.done, step.id])), view });
        if (immersive) window.scrollTo(0, 0);
      }}
    />
  );
  const readable = (
    <section className="recipe-text">
      <div>
        <h2>Ingredients</h2>
        <IngredientList
          ingredients={items}
          checked={session.checked}
          onCheck={prepared ? undefined : onCheck}
          onSwap={prepared ? undefined : setSwap}
          levels={prepared ? undefined : levels}
        />
      </div>
      <div>
        <h2>Method</h2>
        <ol>
          {actions.map((a, i) => (
            <li key={a.id}>
              {a.step.section && actions[i - 1]?.step.section !== a.step.section && (
                <h3 className="font-semibold mb-3">{a.step.section}</h3>
              )}
              <StepPhoto number={a.number} url={a.step.photo_url} />
              {prepared ? (
                <div className="method-line">
                  <span className="step-numeral">{a.number}</span>
                  <span className="cookbook">{a.text}</span>
                </div>
              ) : (
                <button
                  className="method-line"
                  aria-current={a.id === step.id ? "step" : undefined}
                  onClick={() => {
                    patch({ active: a.id, view: "cook" });
                    show("cook");
                  }}
                >
                  <span className="step-numeral">{a.number}</span>
                  <span className="cookbook">{a.text}</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );

  return (
    <article className="kitchen" data-cook-mode={immersive ? "active" : "off"} data-view={view}>
      <header className="kitchen-header">
        <div className="flex gap-2 items-center justify-between">
          {immersive ? (
            <button className="tool-button" onClick={() => show("flow")} aria-label="Close cook mode">
              <X size={22} />
            </button>
          ) : (
            <Link
              href={slot ? "/plan?week=" + slot.date : "/recipes"}
              className="tool-button"
              aria-label={slot ? "Back to plan" : "Back to library"}
            >
              <ArrowLeft size={20} />
            </Link>
          )}
          <span className="kitchen-wordmark">
            <Flame size={25} strokeWidth={1.6} />
            Hestia
          </span>
          <span className="text-ink-3 text-sm ml-auto text-right">{title}</span>
          {immersive ? (
            <button
              className="tool-button"
              onClick={() => setAwake(!awake)}
              title="Keep screen awake"
              aria-label="Keep screen awake"
              aria-pressed={awake}
            >
              <Monitor size={19} />
            </button>
          ) : (
            <button
              className="tool-button"
              aria-label="Print recipe"
              title="Print recipe"
              onClick={() => show("print")}
            >
              <Printer size={19} />
            </button>
          )}
        </div>
        <div className="recipe-lead">
          <div className="grow min-w-0">
            <h1>{recipe.name}</h1>
            <div className="recipe-meta">
              {prepared ? (
                <span>
                  <Utensils size={17} />
                  {slot?.prepared_portions ? "Original batch" : "Recipe yield"} · {portionsLabel(batch)}
                </span>
              ) : (
                <>
                  {!!recipe.time_min && (
                    <span>
                      <Clock size={17} />
                      {recipe.time_min} min
                    </span>
                  )}
                  <button
                    onClick={() => open("batch")}
                    aria-label={"Change batch, serves " + quantity(batch)}
                  >
                    <Utensils size={17} /> Serves {quantity(batch)} <SlidersHorizontal size={15} />
                  </button>
                </>
              )}
            </div>
          </div>
          {recipe.photo_url && !immersive ? (
            <div className="recipe-photo">
              <FoodImage height={120} src={recipe.photo_url} name={recipe.name} showLabel={false} />
            </div>
          ) : (
            <PodArt />
          )}
        </div>
        {!prepared && !immersive && view !== "print" && (
          <div className="meal-tools">
            <details>
              <summary>
                {short || uncertain
                  ? [
                      short && "Need " + short + (short === 1 ? " item" : " items"),
                      uncertain && "Check " + uncertain,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : stocked === items.length && stocked
                    ? "In stock"
                    : "Check inventory"}
              </summary>
              <div>
                <p className="text-ink-3 text-sm">
                  For this batch · {stocked} of {items.length} ingredient lines covered by measured stock
                </p>
                <ul>
                  {levels.map((level, i) =>
                    level.state === "enough" ? null : (
                      <li className="flex gap-3 justify-between py-2 border-b border-ink-l" key={items[i].id}>
                        <span>{items[i].name}</span>
                        <span className="text-right text-ink-2">{level.label}</span>
                      </li>
                    ),
                  )}
                </ul>
                <Link className="min-h-11 inline-flex items-center underline" href="/inventory">
                  Update inventory
                </Link>
              </div>
            </details>
            {(!slot || context.state === "planned") && (
              <button onClick={() => open("plan")}>
                <CalendarPlus size={17} />
                {slot ? "Edit meal" : "Plan"}
              </button>
            )}
            <Link href={slot ? "/shop?week=" + slot.date : "/shop"}>
              <ShoppingBasket size={17} />
              Shop
            </Link>
          </div>
        )}
        <MealContext
          context={context}
          id={recipe.id}
          unplanned={unplanned}
          onUnplanned={() => {
            setUnplanned(true);
            show("cook", true);
          }}
        />
      </header>
      <nav className="view-nav" aria-label="Recipe format">
        {tabs
          .filter((t) => !prepared || t.value !== "cook")
          .map(({ Icon, label, value }) => (
            <button key={value} aria-pressed={view === value} onClick={() => show(value)}>
              <Icon size={19} />
              {label}
            </button>
          ))}
      </nav>
      {!prepared && view !== "print" && sessions.some((s) => s.pinned) && (
        <PinnedDishes current={session} sessions={sessions} />
      )}
      {!prepared && (
        <TimerStrip
          clock={clock}
          actions={actions}
          go={(a) => {
            go(a);
            show("cook");
          }}
        />
      )}
      {wake === "on" && <p className="text-sm text-success">Keeping screen awake while Cook is open.</p>}
      {wake === "unavailable" && <p role="status">This browser couldn’t keep the screen awake.</p>}
      {volatile && (
        <p role="alert" className="text-danger">
          Storage is unavailable. Keep this page open to retain progress.
        </p>
      )}
      {alerts.length > 0 && (
        <p className="kitchen-note">
          Check household exclusions · {alerts.join(", ")}. Review ingredients and labels before cooking.
        </p>
      )}
      {(slotChanged || stale) && (
        <div className="kitchen-note">
          {slotChanged
            ? "The planned day, meal or batch changed. Review before recording."
            : "You’re cooking an earlier version. Your amounts are unchanged."}
          <button className="underline block min-h-11" onClick={clear}>
            Start over with current recipe and meal
          </button>
        </div>
      )}
      {received && !saved && (
        <p className="kitchen-note">
          This batch was already received.{" "}
          <button className="min-h-11 underline" onClick={completed}>
            Clear pending save
          </button>
        </p>
      )}
      {(session.pending || session.awaitingReview) && !received && !saved && (
        <div role="status" className="kitchen-note">
          {session.pending
            ? "Cooking save pending on this device."
            : "You finished offline. Review portions before saving."}
          {canFinish && (
            <button className="underline min-h-11 ml-2" onClick={finish}>
              {session.pending ? "Review and retry" : "Review and save"}
            </button>
          )}
        </div>
      )}
      {!prepared && !recipe.yield_confirmed && (
        <div className="kitchen-note">
          Check the original yield of {recipe.servings} before scaling.
          {starterYield && owned && (
            <p>
              Reviewed starter · {starterYield} {starterYield === 1 ? "portion" : "portions"}. The previous
              version stays in your history.
              <button className="kitchen-action mt-2 block" disabled={busy} onClick={adopt}>
                Adopt starter yield and flow
              </button>
            </p>
          )}
        </div>
      )}
      {!prepared && warnings.length > 0 && (
        <details className="kitchen-details amount-advice">
          <summary>
            Scaled from {recipe.servings} {recipe.servings === 1 ? "portion" : "portions"} · Check amounts
          </summary>
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      {last && !immersive && view !== "print" && (
        <p className="kitchen-note">
          <strong>{prepared ? "Batch note" : "Last time"}</strong> · {last.cook_note}
        </p>
      )}
      {message && (
        <p role="status" className="py-2 text-warm">
          {message}
        </p>
      )}

      {view === "print" && <PrintRecipe recipe={recipe} items={items} actions={actions} batch={batch} />}
      {view === "recipe" && readable}
      {view === "flow" && (
        <>
          {ready && step ? (
            <FlowChart actions={actions} active={step?.id} done={prepared ? [] : session.done} select={go} />
          ) : (
            <div className="kitchen-note">
              <strong>{recipe.flow_json ? "Flow needs review" : "No reviewed flow yet"}</strong>
              <p>
                {prepared
                  ? "Read the original method below."
                  : "Read the original method below or open Cook to follow it step by step."}
              </p>
              {chart.issues.map((issue, i) => (
                <p key={i}>{issue}</p>
              ))}
            </div>
          )}
          {!prepared && owned && actions.length > 0 && !stale && (
            <button className="mt-2 kitchen-action" onClick={() => open("flow")}>
              <Waypoints size={18} />
              {recipe.flow_json ? "Edit flow" : "Link ingredients and steps"}
            </button>
          )}
          {ready && step ? (
            <section className="flow-selection" id="active-direction">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h2 className="font-display text-2xl">{step.title || "Directions"}</h2>
                {!prepared && (
                  <button className="kitchen-action" onClick={() => show("cook")}>
                    <ChefHat size={17} /> Cook from here
                  </button>
                )}
              </div>
              {prepared ? <p className="cookbook my-3">{step.text}</p> : activeStep}
              <details className="kitchen-details">
                <summary>All steps and ingredients in order</summary>
                {readable}
              </details>
            </section>
          ) : (
            readable
          )}
        </>
      )}
      {immersive && activeStep}
      {!step && (
        <p role="status" className="py-6">
          This recipe has no steps yet. Add directions to start cooking.
        </p>
      )}
      {!immersive && view !== "print" && (
        <>
          <div className="recipe-actions">
            {!prepared && view === "recipe" && !!step && (
              <button className="kitchen-action kitchen-primary" onClick={() => show("cook")}>
                <CookingPot size={18} /> {started ? "Resume" : "Start cooking"}
              </button>
            )}
            {prepared && (
              <Link className="kitchen-action" href={"/recipes/" + recipe.id}>
                <BookOpen size={16} /> Current recipe
              </Link>
            )}
            {!prepared && owned && (
              <Link className="kitchen-action" href={editHref}>
                <Pencil size={16} /> Edit
              </Link>
            )}
          </div>
          <StarRating recipeId={recipe.id} label={recipe.name} initialRating={rating} size={21} />
          {nutrition && (
            <section className="my-3 text-ink-2">
              <strong>Per portion · {recipe.nutrition_source || "unknown"}</strong>
              <p>
                {recipe.kcal ?? "—"} kcal · {recipe.protein ?? "—"} g protein · {recipe.carbs ?? "—"} g carbs
                · {recipe.fat ?? "—"} g fat
              </p>
            </section>
          )}
          {!!recipe.tips_json?.length && <TipsList tips={recipe.tips_json} />}
          {!!recipe.family_notes_json?.length && <FamilyNotes notes={recipe.family_notes_json} />}
          {!prepared && (
            <>
              <RecipeNotes
                key={latest.revision}
                recipe={latest}
                history={history}
                owned={owned}
                timezone={timezone}
              />
              <SourceVersions
                recipe={latest}
                hasSource={!!hasSource && owned}
                hasScan={!!hasScan && owned}
                timezone={timezone}
                revisions={revisions}
              />
            </>
          )}
        </>
      )}
      {view !== "print" && (!prepared || session.keep || session.pinned || session.pending) && (
        <div className="recipe-actions">
          {(!prepared || session.keep) && (
            <button
              className="kitchen-action"
              aria-pressed={session.keep}
              disabled={checking}
              onClick={storeRecipe}
            >
              <Download size={17} />
              {session.keep ? "Remove offline copy" : "Keep offline"}
            </button>
          )}
          {(!prepared || session.pinned) && (
            <button className="kitchen-action" aria-pressed={session.pinned} onClick={pin}>
              <Pin size={16} />
              {session.pinned ? "Unpin" : "Pin dish"}
            </button>
          )}
          {session.updatedAt > 0 && (
            <button className="kitchen-action" onClick={clear}>
              <RotateCcw size={17} /> Reset cook
            </button>
          )}
          {session.keep && !volatile && !checking && checkedReader !== true && (
            <button className="kitchen-action" onClick={checkReader}>
              Check offline access
            </button>
          )}
          {session.keep && session.savedAt && !volatile && (
            <p className="w-full text-sm text-ink-3">
              {checking
                ? "Checking the offline reader…"
                : checkedReader === false
                  ? "This browser hasn’t cached the reader. Keep this page open or reconnect and retry."
                  : checkedReader
                    ? "Ready offline"
                    : "Saved on this device"}{" "}
              · {new Date(session.savedAt).toLocaleString("en-US", { timeZone: timezone })}{" "}
              <a href="/offline-cook.html" className="underline">
                Open saved recipes
              </a>
            </p>
          )}
        </div>
      )}
      {modal === "flow" && (
        <Editor
          recipe={latest}
          initialStep={step.id}
          onClose={() => open(null)}
          onSaved={() => {
            if (!started) reset();
            open(null);
            router.refresh();
          }}
        />
      )}
      {(modal === "batch" || modal === "plan") && (
        <BatchTools
          id={recipe.id}
          today={today}
          yieldSize={recipe.servings}
          batch={batch}
          slot={context.state === "planned" ? slot : null}
          started={started}
          plan={modal === "plan"}
          household={diners.length}
          onClose={() => open(null)}
          onChoose={(size, updated) => {
            patch({ batch: size, slot: updated ? { ...updated, cook_label: null } : null, view });
            open(null);
          }}
        />
      )}
      {swap && (
        <Swap
          key={swap.id}
          open
          recipeName={recipe.name}
          ingredient={swap.name}
          diners={diners}
          selected={selected}
          onSelect={selectDiners}
          onClose={() => setSwap(null)}
        />
      )}
      {modal === "finish" && (
        <Completion
          recipeId={recipe.id}
          planEntryId={session.slot?.id ?? null}
          servings={batch}
          members={diners.slice(1)}
          profileName={diners[0].name}
          initialDate={session.slot?.date ?? today}
          initialSlot={session.slot?.slot ?? "dinner"}
          timezone={timezone}
          requestId={session.requestId}
          revision={recipe.revision}
          plannedBatch={session.slot?.batch_servings ?? null}
          cookLabel={slot?.cook_label ?? ""}
          optional={items.filter((i) => i.optional)}
          checked={session.checked}
          preparedAt={session.awaitingReview}
          retry={session.pending}
          onQueue={(pending) => patch({ pending }).persisted}
          onRecorded={() => {
            setSaved(true);
            completed();
          }}
          onClose={close}
          onContinue={() => open("photo")}
        />
      )}
      {modal === "photo" && (
        <FinishOverlay
          recipeId={recipe.id}
          onClose={() => {
            if (!saved) show("recipe");
            close();
          }}
        />
      )}
    </article>
  );
}

"use client";
import { mark, consume, note, painted } from "@/lib/diagnostics";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Clipboard, Link2, Pencil, Sparkles, Trash2, X } from "lucide-react";
import { Dialog } from "@/components/ds";
import {
  blank,
  captureIssues,
  originalText,
  parseMethod,
  pastedRecipe,
  type Capture,
} from "@/lib/recipes/capture";
import { preparePhoto } from "@/lib/recipes/photo";
import { parseIngredientPaste } from "@/lib/recipes/parse-ingredient-line";
import { writeCapture, readDraft, removeDraft, type DraftTitle } from "@/app/(app)/recipes/capture-actions";
import { CaptureReview } from "./capture-review";

const modes = [
  ["url", "Link", Link2],
  ["paste", "Paste", Clipboard],
  ["photo", "Photo", Camera],
  ["manual", "Type", Pencil],
  ["ai", "Suggest", Sparkles],
] as const;
type Mode = (typeof modes)[number][0] | "drafts" | "review";
const field = "kitchen-field w-full mt-1";
export function AddRecipeModal({
  open,
  onClose,
  drafts,
  inbox,
}: {
  open: boolean;
  onClose: () => void;
  drafts: DraftTitle[];
  inbox: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(inbox ? "drafts" : "url");
  const [id, setId] = useState(() => crypto.randomUUID() as string);
  const [data, setData] = useState<Capture>(() => blank("url"));
  const [choices, setChoices] = useState<Capture[]>([]);
  const [fallback, setFallback] = useState(false);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [lines, setLines] = useState("");
  const [method, setMethod] = useState("");
  const [dirty, setDirty] = useState(false);
  function change(patch: Partial<Capture>) {
    setDirty(true);
    setConfirm(false);
    setMessage("");
    setData((d) => ({ ...d, ...patch }));
  }
  function close() {
    if (pending) return;
    if (
      (dirty || lines || method) &&
      !window.confirm("Discard unsaved edits? Choose Cancel to keep editing or save a draft.")
    )
      return;
    onClose();
  }
  function run(job: () => Promise<void>) {
    setMessage("");
    setConfirm(false);
    start(async () => {
      try {
        await job();
      } catch (e) {
        consume("import");
        note("import-error");
        setMessage((e as Error).message || "Couldn’t complete that step. Your draft is still here.");
      }
    });
  }
  function review(capture: Capture) {
    const start = consume("import");
    if (start !== undefined) {
      if (capture.steps.some((s) => s.text.trim())) painted("read-import", start);
      else note("import-missing");
    }
    setData(capture);
    setMode("review");
    setChoices([]);
    setDirty(true);
  }
  async function from(route: string, body: unknown) {
    mark("import");
    const result = await fetch("/api/ai/" + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await result.json();
    if (!result.ok) throw new Error(json.error || "Couldn’t read this recipe. Try Paste.");
    return json;
  }
  function link(useAI = false) {
    run(async () => {
      const result = await from("recipe-parse", { url: data.source_url.trim(), useAI });
      const options = result.recipes as Capture[];
      if (!options.length) {
        consume("import");
        note("import-missing");
        setFallback(true);
        setData({ ...data, source_text: result.excerpt });
        setMessage(
          "No structured recipe found. Paste the recipe, enter it by hand, or ask AI to read this page.",
        );
      } else if (options.length === 1)
        review({ ...options[0], source_text: result.usedAI ? result.excerpt : options[0].source_text });
      else setChoices(options);
    });
  }
  function save(draft: boolean, ack = false) {
    run(async () => {
      const toWrite = {
        ...data,
        ingredients: [...data.ingredients, ...parseIngredientPaste(lines)],
        steps: [...data.steps, ...parseMethod(method)],
        tags: data.tags.map((t) => t.trim()).filter(Boolean),
      };
      if (!draft && !toWrite.source_text) toWrite.source_text = originalText(toWrite);
      if (!draft) {
        const { issues } = captureIssues(toWrite);
        if (issues.length) {
          setMessage(issues.join(" "));
          return;
        }
      }
      if (JSON.stringify(toWrite).length > 930000) {
        setMessage("This draft is too large to send. Try a smaller photo or a shorter source excerpt.");
        return;
      }
      const result = await writeCapture(id, toWrite, draft, ack);
      if ("error" in result) {
        setMessage(result.error);
        setConfirm(!!result.warning);
        return;
      }
      if (!draft) router.push("/recipes/" + id);
      else router.refresh();
      onClose();
    });
  }
  function modeButton(key: Mode) {
    setMessage("");
    setConfirm(false);
    setChoices([]);
    setFallback(false);
    setMode(key);
    if (key !== "drafts" && key !== "review") setData((d) => ({ ...d, origin: key }));
  }
  const source = !!(data.source_text || data.original_photo);
  const ready = mode === "manual" || mode === "review";
  return (
    <Dialog open={open} size="lg" title="Add recipe" onClose={close}>
      <div className="sticky top-0 z-10 bg-card border-b border-ink-l p-4 flex gap-2 justify-between items-center">
        <h2 className="font-display text-2xl">
          {mode === "drafts" ? "Drafts" : ready ? "Review recipe" : "Add recipe"}
        </h2>
        <button
          className="min-h-11 w-11 grid place-items-center"
          disabled={pending}
          aria-label="Close"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <fieldset disabled={pending} className="p-5 min-w-0 grid gap-4 text-sm">
        {(!ready ||
          (mode === "manual" && !lines && !method && !data.ingredients.length && !data.steps.length)) && (
          <div className="flex flex-wrap gap-1">
            {modes.map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => modeButton(key)}
                className="inline-flex gap-1 items-center px-2 min-h-11 rounded-thumb aria-pressed:bg-accent-tint aria-pressed:text-accent"
                aria-pressed={mode === key}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === "drafts" ? (
          drafts.map((d) => (
            <div key={d.id} className="flex gap-2 items-center border-b border-ink-l">
              <button
                className="grow min-h-12 text-left break-words"
                onClick={() =>
                  run(async () => {
                    const loaded = await readDraft(d.id);
                    if (!loaded) throw new Error("Couldn't read this draft. Refresh and try again.");
                    setId(d.id);
                    setData(loaded);
                    setDirty(false);
                    setMode(
                      loaded.ingredients.length || loaded.steps.length
                        ? "review"
                        : loaded.origin === "url"
                          ? "url"
                          : loaded.origin === "ai"
                            ? "ai"
                            : loaded.original_photo
                              ? "photo"
                              : loaded.origin === "paste"
                                ? "paste"
                                : "manual",
                    );
                  })
                }
              >
                {d.title}
              </button>
              <button
                aria-label={"Delete draft " + d.title}
                className="min-h-11 w-11 grid place-items-center"
                onClick={() => {
                  if (window.confirm("Delete this draft permanently?"))
                    run(async () => {
                      if (!(await removeDraft(d.id))) throw new Error("Couldn’t remove that draft.");
                      router.refresh();
                      if (drafts.length === 1) onClose();
                    });
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))
        ) : (
          <>
            <label>
              Recipe title
              <input
                className={field}
                value={data.name}
                maxLength={300}
                onChange={(e) => change({ name: e.target.value })}
                placeholder="A title is enough to save a draft"
              />
            </label>
            {mode === "url" && (
              <>
                <label>
                  Recipe link
                  <input
                    type="url"
                    className={field}
                    value={data.source_url}
                    onChange={(e) => {
                      change({ source_url: e.target.value });
                      setChoices([]);
                      setFallback(false);
                    }}
                    placeholder="https://…"
                  />
                </label>
                <button
                  disabled={!data.source_url.trim()}
                  className="kitchen-action kitchen-primary"
                  onClick={() => link()}
                >
                  Read recipe
                </button>
                {fallback && (
                  <>
                    <button className="kitchen-action" onClick={() => link(true)}>
                      Use AI to read this page
                    </button>
                    <button className="kitchen-action" onClick={() => modeButton("paste")}>
                      Edit pasted page text
                    </button>
                  </>
                )}
                {choices.length > 0 && (
                  <>
                    <strong>Choose a recipe</strong>
                    {choices.map((c, i) => (
                      <button className="kitchen-action justify-between" key={i} onClick={() => review(c)}>
                        {c.name || "Untitled"} · {c.ingredients.length} ingredients · {c.steps.length} steps
                      </button>
                    ))}
                  </>
                )}
              </>
            )}
            {mode === "paste" && (
              <>
                <label>
                  Paste the whole recipe. Separate ingredients and directions with headings.
                  <textarea
                    rows={10}
                    className={field}
                    maxLength={150000}
                    placeholder={
                      "Lemon dressing\nServes 4\nIngredients:\n1 lemon\nSalt to taste\nMethod:\nJuice the lemon.\nSeason."
                    }
                    value={data.source_text}
                    onChange={(e) => change({ source_text: e.target.value })}
                  />
                </label>
                <button
                  disabled={!data.source_text.trim()}
                  className="kitchen-action kitchen-primary"
                  onClick={() => {
                    mark("import");
                    const recipe = pastedRecipe(data.source_text);
                    review({ ...recipe, name: data.name || recipe.name, source_url: data.source_url });
                  }}
                >
                  Read pasted text
                </button>
              </>
            )}
            {mode === "photo" && (
              <>
                <p>
                  Save a private photo draft or send the scan to your configured AI provider for
                  transcription.
                </p>
                <input
                  className={field}
                  type="file"
                  accept="image/*"
                  aria-label="Recipe photo"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) run(async () => change({ original_photo: (await preparePhoto(file)).dataUrl }));
                  }}
                />
                {data.original_photo && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img alt="Recipe scan" src={data.original_photo} className="max-h-72 object-contain" />
                    <button
                      className="kitchen-action kitchen-primary"
                      onClick={() =>
                        run(async () => {
                          const parsed = await from("recipe-photo", { image_data_url: data.original_photo });
                          review({
                            ...parsed,
                            original_photo: data.original_photo,
                            name: data.name || parsed.name,
                          });
                        })
                      }
                    >
                      Transcribe with AI
                    </button>
                    <button className="kitchen-action" onClick={() => review(data)}>
                      Type from this photo
                    </button>
                  </>
                )}
              </>
            )}
            {mode === "ai" && (
              <>
                <label>
                  What would you like to make?
                  <textarea
                    className={field}
                    rows={4}
                    value={data.source_text}
                    onChange={(e) => change({ source_text: e.target.value })}
                    placeholder="A simple dinner using spinach and rice"
                  />
                </label>
                <button
                  className="kitchen-action kitchen-primary"
                  disabled={data.source_text.trim().length < 5}
                  onClick={() =>
                    run(async () => {
                      const result = await from("recipe-generate", { prompt: data.source_text });
                      review({ ...blank("ai"), ...result, image_url: null, source_text: data.source_text });
                    })
                  }
                >
                  Suggest a recipe
                </button>
              </>
            )}
            {ready && (
              <>
                {source && (
                  <details open className="p-3 bg-paper-2 rounded-thumb">
                    <summary className="cursor-pointer min-h-10 font-semibold">
                      Original · {data.origin}
                    </summary>
                    {data.original_photo && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img alt="Original recipe card" src={data.original_photo} className="w-full" />
                      </>
                    )}
                    {data.source_text && (
                      <p className="max-h-56 overflow-auto whitespace-pre-wrap break-words leading-6">
                        {data.source_text}
                      </p>
                    )}
                  </details>
                )}
                {data.origin !== "ai" && (
                  <label className="flex items-center gap-2 min-h-11">
                    <input
                      type="checkbox"
                      checked={data.origin === "family"}
                      onChange={(e) =>
                        change({
                          origin: e.target.checked
                            ? "family"
                            : data.original_photo
                              ? "photo"
                              : data.source_url
                                ? "url"
                                : data.source_text
                                  ? "paste"
                                  : "manual",
                        })
                      }
                    />{" "}
                    Family recipe
                  </label>
                )}
                {data.image_url && (
                  <button className="kitchen-action" onClick={() => change({ image_url: null })}>
                    Remove linked photo
                  </button>
                )}
                <CaptureReview
                  value={data}
                  change={change}
                  lines={lines}
                  setLines={setLines}
                  method={method}
                  setMethod={setMethod}
                />
              </>
            )}
          </>
        )}
      </fieldset>
      {mode !== "drafts" && (
        <div className="sticky bottom-0 bg-card border-t border-ink-l px-5 py-3 flex flex-wrap gap-2">
          {message && (
            <p className="w-full text-danger" role="alert">
              {message}
            </p>
          )}
          {pending && (
            <p role="status" className="w-full">
              Working…
            </p>
          )}
          <button className="kitchen-action grow" disabled={pending} onClick={() => save(true)}>
            Save draft
          </button>
          {ready && (
            <button
              className="kitchen-action kitchen-primary grow"
              disabled={pending}
              onClick={() => save(false, confirm)}
            >
              {confirm ? "Save after review" : "Save to library"}
            </button>
          )}
        </div>
      )}
      {mode === "drafts" && message && (
        <p className="p-4 text-danger" role="alert">
          {message}
        </p>
      )}
    </Dialog>
  );
}

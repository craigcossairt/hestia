"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { readOriginalPhoto, readOriginalText } from "@/app/(app)/recipes/capture-actions";
import { getRevision, restoreRevision } from "@/app/(app)/recipes/[id]/kitchen-actions";
import type { Recipe } from "@/lib/types/database";
import { downloadFile, shareRecipe } from "@/lib/recipes/share";

export function SourceVersions({
  recipe,
  hasScan,
  hasSource,
  timezone,
  revisions,
}: {
  recipe: Recipe;
  hasScan: boolean;
  hasSource: boolean;
  timezone: string;
  revisions: { revision: string; replaced_at: string }[];
}) {
  const [old, setOld] = useState<Recipe | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [scan, setScan] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [status, setStatus] = useState("");
  const router = useRouter();
  function run(job: () => Promise<void>) {
    setStatus("");
    start(async () => {
      try {
        await job();
      } catch {
        setStatus("Check your connection and try again.");
      }
    });
  }
  return (
    <details className="kitchen-details">
      <summary>Source and versions · {recipe.origin}</summary>
      {recipe.source_url && /^https?:\/\//i.test(recipe.source_url) && (
        <a href={recipe.source_url} target="_blank" rel="noopener noreferrer" className="underline break-all">
          {recipe.source_url}
        </a>
      )}
      {hasSource && (
        <div>
          <button
            className="kitchen-action my-2"
            disabled={pending}
            onClick={() =>
              run(async () => {
                if (source) {
                  setSource(null);
                  return;
                }
                const text = await readOriginalText(recipe.id);
                if (text) setSource(text);
                else setStatus("Couldn’t read the original. Try again.");
              })
            }
          >
            {source ? "Hide original text" : "View original text"}
          </button>
          {source && <p className="whitespace-pre-wrap my-3">{source}</p>}
        </div>
      )}
      {hasScan && (
        <button
          className="kitchen-action my-2"
          disabled={pending}
          onClick={() =>
            run(async () => {
              if (scan) {
                setScan(null);
                return;
              }
              const photo = await readOriginalPhoto(recipe.id);
              if (photo) setScan(photo);
              else setStatus("No original photo found.");
            })
          }
        >
          {scan ? "Hide original photo" : "View original photo"}
        </button>
      )}
      {scan && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Original recipe scan" src={scan} className="max-w-full" />
        </>
      )}
      {revisions.length > 0 && (
        <div className="grid gap-3 mb-4">
          <label>
            Review a previous version
            <select
              className="kitchen-field w-full"
              value={old?.revision ?? ""}
              disabled={pending}
              onChange={(event) => {
                const value = event.target.value;
                if (!value) {
                  setOld(null);
                  return;
                }
                run(async () => {
                  const snapshot = await getRevision(recipe.id, value);
                  if (!snapshot) setStatus("Version could not be opened.");
                  setOld(snapshot);
                });
              }}
            >
              <option value="">Current version</option>
              {revisions.map(({ revision, replaced_at }, i) => (
                <option value={revision} key={revision}>
                  {i + 1} · Replaced {new Date(replaced_at).toLocaleString("en-US", { timeZone: timezone })}
                </option>
              ))}
            </select>
          </label>
          {old && (
            <>
              <p className="whitespace-pre-line">{shareRecipe(old)}</p>
              {old.recipe_notes && <p>Recipe notes · {old.recipe_notes}</p>}
              <p>
                Restore the recipe, its Flow and recipe notes as a new version. The current version will
                remain in history. Active cooks keep their versions.
              </p>
              <button
                className="kitchen-action"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const result = await restoreRevision(recipe.id, recipe.revision, old.revision);
                    if ("error" in result) {
                      setStatus(result.error);
                      return;
                    }
                    setOld(null);
                    setStatus("Version restored.");
                    router.refresh();
                  })
                }
              >
                Restore this version
              </button>
            </>
          )}
        </div>
      )}
      <div className="grid gap-2 justify-items-start">
        <p>
          Download the current recipe at its original yield. Check the wording before sharing. Notes, family
          settings, scans, photos and past versions stay private.
        </p>
        <button
          className="kitchen-action"
          onClick={() =>
            downloadFile(
              new Blob([shareRecipe(recipe)], { type: "text/markdown;charset=utf-8" }),
              "recipe.md",
            )
          }
        >
          <Download size={16} /> Download recipe · Markdown
        </button>
      </div>
      <p role="status">{pending ? "Working…" : status}</p>
    </details>
  );
}

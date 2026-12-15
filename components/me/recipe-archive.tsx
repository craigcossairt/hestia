"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload } from "lucide-react";
import { Card } from "@/components/ds";
import { downloadFile } from "@/lib/recipes/share";
import type { inspectArchive, ArchiveRecord } from "@/lib/recipes/archive";

type IndexItem = { id: string; revision: string; name: string; has_notes: boolean };
type Details = Awaited<ReturnType<typeof inspectArchive>>;
async function request(query: string, options?: RequestInit) {
  const res = await fetch("/api/recipes/archive" + query, { cache: "no-store", ...options });
  const value = await res.json().catch(() => null);
  if (!res.ok || !value) throw new Error(value?.error || "Please check the connection and retry.");
  return value;
}
export function RecipeArchive({ owner }: { owner: string }) {
  const [items, setItems] = useState<IndexItem[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [linked, setLinked] = useState(false);
  const [result, setResult] = useState<{ file: File; details: Details } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try {
      await fn();
    } catch (error) {
      setStatus(error instanceof Error ? error.message.slice(0, 240) : "Couldn’t complete that operation.");
    } finally {
      setBusy(false);
    }
  }
  async function index() {
    setStatus("Reading library…");
    const all: IndexItem[] = [];
    while (true) {
      const page = await request(all.length ? "?after=" + all.at(-1)!.id : "");
      if (page.owner !== owner) throw new Error("Account changed. Reload the page.");
      all.push(...page.items);
      if (page.items.length < 150) break;
    }
    setItems(all);
    setSelected([]);
    setStatus(all.length ? "" : "No recipes to export.");
  }
  async function save() {
    if (!items?.length) return;
    const { archiveWriter, inspectArchive } = await import("@/lib/recipes/archive");
    const writer = archiveWriter();
    const missing: string[] = [];
    for (const [index, item] of items.entries()) {
      setStatus("Preparing " + (index + 1) + " of " + items.length + "…");
      const query = new URLSearchParams({
        owner,
        id: item.id,
        revision: item.revision,
        linked: linked ? "1" : "0",
        notes: selected.includes(item.id) ? "1" : "0",
      });
      const record: ArchiveRecord = await request("?" + query);
      if (!record.dish && record.image_url) missing.push(record.name);
      writer.append(record);
    }
    const output = writer.file();
    await inspectArchive(output);
    downloadFile(output, "hestia-" + new Date().toISOString().slice(0, 10) + ".jsonl");
    setStatus(
      "Checked " +
        items.length +
        " recipes. " +
        (missing.length
          ? missing.length +
            " photos saved as links only · " +
            missing.slice(0, 6).join(", ") +
            (missing.length > 6 ? "…" : "")
          : "All attached photos included."),
    );
  }
  async function preview(file: File) {
    setResult(null);
    setStatus("Checking your file on this device…");
    const { inspectArchive } = await import("@/lib/recipes/archive");
    try {
      const details = await inspectArchive(file);
      setResult({ file, details });
      setStatus("");
    } catch {
      setStatus("This isn’t a complete Hestia v1 archive. No recipes were written.");
    }
  }
  async function restore() {
    if (!result) return;
    const { inspectArchive } = await import("@/lib/recipes/archive");
    await inspectArchive(result.file, async (archive, record, i) => {
      setStatus("Restoring " + i + " of " + result.details.count + "…");
      await request("", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Hestia-Account": owner },
        body: JSON.stringify({ archive, record }),
      });
    });
    setStatus("Restored or already present · " + result.details.count + " recipes.");
    setResult(null);
    setItems(null);
    router.refresh();
  }
  const details = result?.details;
  return (
    <Card className="p-5">
      <details>
        <summary className="cursor-pointer text-2xl font-display py-2">Recipe archive</summary>
        <fieldset disabled={busy} className="grid gap-3 text-sm my-3 min-w-0">
          <p>
            Download your recipes, bookmarked starters, source text, scans, dish photos and Flow maps. Keep
            the file private. Earlier revisions, drafts, cook logs, ratings and household profiles stay here.
          </p>
          <button className="kitchen-action" onClick={() => run(index)}>
            {items ? "Refresh selection" : "Prepare archive"}
          </button>
          {items && items.length > 0 && (
            <>
              {items.some((item) => item.has_notes) && (
                <details>
                  <summary className="cursor-pointer py-2">
                    Include recipe notes · {selected.length} selected
                  </summary>
                  <div className="max-h-60 overflow-auto">
                    {items
                      .filter((item) => item.has_notes)
                      .map((item) => (
                        <label key={item.id} className="flex gap-2 min-h-11 items-center">
                          <input
                            type="checkbox"
                            checked={selected.includes(item.id)}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, item.id]
                                  : selected.filter((id) => id !== item.id),
                              )
                            }
                          />
                          {item.name}
                        </label>
                      ))}
                  </div>
                </details>
              )}
              <label className="flex gap-2 items-center">
                <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.target.checked)} /> Also
                request photos from linked websites
              </label>
              <p>
                Linked, unavailable and oversized photos may be stored as links. Hestia lists missing copies
                after export.
              </p>
              <button className="kitchen-action kitchen-primary" onClick={() => run(save)}>
                <Download size={17} /> Download {items.length} recipes
              </button>
            </>
          )}
          <hr className="border-ink-l" />
          <label>
            Check a Hestia archive before restoring
            <input
              type="file"
              className="kitchen-field w-full mt-2"
              accept=".jsonl,application/x-ndjson"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(() => preview(file));
              }}
            />
          </label>
          {details && (
            <>
              <p>
                {details.count} recipes · {details.scans} scans · {details.photos} photos · {details.links}{" "}
                linked images · {details.notes} notes
              </p>
              <p>
                Each recipe becomes a new copy. Existing recipes stay intact. If interrupted, retry the same
                file to finish. Linked images may contact their original sites when viewed.
              </p>
              <button className="kitchen-action kitchen-primary" onClick={() => run(restore)}>
                <Upload size={17} /> Restore copies
              </button>
            </>
          )}
          <p role="status" className="break-words text-ink-2">
            {status}
          </p>
        </fieldset>
      </details>
    </Card>
  );
}

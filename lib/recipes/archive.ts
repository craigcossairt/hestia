import { z } from "zod";
import { captureSchema, sourcePhoto, webUrl } from "./capture-schema";
import { flowSchema } from "./flow-schema";
import { identify, resolveFlow } from "./flow";
import type { Recipe } from "@/lib/types/database";

export const ARCHIVE_LIMIT = 3800000;
const id = z.string().uuid();
export const archiveHeader = z.object({ format: z.literal("hestia"), version: z.literal(1), archive: id });
export const archiveRecord = captureSchema.omit({ family_modifications: true }).extend({
  kind: z.literal("recipe"),
  step_photos: z
    .array(z.object({ step: z.string().min(1).max(90), photo: sourcePhoto }))
    .max(150)
    .optional(),
  source: id,
  revision: id,
  source_url: z.union([z.literal(""), webUrl]),
  source_image_url: webUrl.nullable().optional(),
  servings: z.number().int().min(1).max(100),
  yield_confirmed: z.boolean(),
  flow: flowSchema.nullable(),
  saved: z.boolean(),
  notes: z.string().max(10000).nullable(),
  dish: z
    .string()
    .max(2350000)
    .regex(/^data:image\/(?:jpeg|png|webp|gif);base64,[\w+/]+={0,2}$/)
    .nullable(),
});
export type ArchiveRecord = z.infer<typeof archiveRecord>;
export function packRecipe(
  recipe: Recipe,
  options: {
    stepPhotos?: { step: string; photo: string }[];
    scan?: string;
    photo?: string | null;
    notes?: boolean;
    saved: boolean;
  },
): ArchiveRecord {
  const { name, source_url, source_text, kcal, carbs, fat, protein, time_min, prep_min, cook_min, servings } =
    recipe;
  const parsed = archiveRecord.safeParse({
    kind: "recipe",
    source: recipe.id,
    revision: recipe.revision,
    name,
    origin: recipe.origin ?? "import",
    source_url: source_url ?? "",
    source_text: source_text ?? "",
    original_photo: options.scan,
    source_image_url: recipe.source_image_url ?? null,
    image_url: recipe.photo_url?.startsWith("/api/recipes/photos/") ? null : recipe.photo_url,
    dish: options.photo ?? null,
    ...(options.stepPhotos?.length ? { step_photos: options.stepPhotos } : {}),
    notes: options.notes ? recipe.recipe_notes : null,
    saved: options.saved,
    flow: recipe.flow_json ?? null,
    ingredients: recipe.ingredients_json,
    steps: recipe.steps_json,
    tags: recipe.tags ?? [],
    tips: recipe.tips_json ?? [],
    servings,
    yield_confirmed: recipe.yield_confirmed,
    kcal,
    carbs,
    fat,
    protein,
    time_min,
    prep_min,
    cook_min,
    nutrition_source: recipe.nutrition_source ?? "unknown",
  });
  if (!parsed.success)
    throw new Error("Check recipe " + recipe.name + " · " + parsed.error.issues[0].path.join(" "));
  return parsed.data;
}
export function checkedRecord(input: unknown): ArchiveRecord {
  const data = archiveRecord.parse(input);
  if (!data.name.trim()) throw new Error("Every recipe needs a name.");
  const ingredients = identify(data.ingredients, "i"),
    steps = identify(data.steps, "s");
  for (const group of [ingredients, steps]) {
    if (new Set(group.map((line) => line.id)).size !== group.length)
      throw new Error("Duplicate IDs in " + data.name);
  }
  const stepIds = new Set(steps.map((s) => s.id));
  const attached = new Set<string>();
  for (const p of data.step_photos ?? []) {
    if (!stepIds.has(p.step) || attached.has(p.step)) throw new Error("Check step photos in " + data.name);
    attached.add(p.step);
  }
  if (data.flow?.reviewed && !resolveFlow(data.flow, ingredients, steps).ready) data.flow.reviewed = false;
  if (new TextEncoder().encode(JSON.stringify(data)).length > ARCHIVE_LIMIT)
    throw new Error("Archive entry is too large · " + data.name);
  return data;
}
export function archiveWriter() {
  const parts: Blob[] = [];
  const add = (body: unknown) => parts.push(new Blob([JSON.stringify(body), "\n"]));
  add({ format: "hestia", version: 1, archive: crypto.randomUUID() });
  return {
    append: (record: ArchiveRecord) => {
      add(record);
    },
    file: () =>
      new Blob([...parts, JSON.stringify({ kind: "end", count: parts.length - 1 }) + "\n"], {
        type: "application/x-ndjson",
      }),
  };
}
export const restoreBody = z.object({ archive: id, record: archiveRecord });
// Two streaming passes over the file. Verify every record, the version and
// the footer before making the first write. Never hold a whole library in RAM.
export async function inspectArchive(
  file: Blob,
  restore?: (archive: string, record: ArchiveRecord, index: number) => Promise<void>,
) {
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream("utf8", { fatal: true }))
    .getReader();
  let archive = "",
    buffer = "",
    finished = false,
    notes = 0,
    photos = 0,
    links = 0,
    scans = 0;
  const seen = new Set<string>();
  async function handle(line: string) {
    if (!line.trim()) return;
    if (finished) throw new Error("Unexpected data after archive end.");
    const parsed = JSON.parse(line);
    if (!archive) {
      archive = archiveHeader.parse(parsed).archive;
      return;
    }
    if (parsed?.kind === "end") {
      if (parsed.count !== seen.size) throw new Error("The recipe count does not match the file.");
      finished = true;
      return;
    }
    const record = checkedRecord(parsed);
    if (seen.has(record.source)) throw new Error("Duplicate recipe in this file.");
    seen.add(record.source);
    if (record.notes) notes++;
    if (record.original_photo) scans++;
    if (record.dish) photos++;
    else if (record.image_url) links++;
    photos += record.step_photos?.length ?? 0;
    if (restore) await restore(archive, record, seen.size);
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      if (buffer.length > ARCHIVE_LIMIT) throw new Error("Entry too long.");
      for (const line of lines) await handle(line);
    }
    if (buffer) await handle(buffer);
    if (!finished || !archive || !seen.size) throw new Error("This archive is empty or incomplete.");
    return { count: seen.size, notes, photos, links, scans };
  } finally {
    await reader.cancel();
  }
}

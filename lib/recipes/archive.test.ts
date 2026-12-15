import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { packRecipe, inspectArchive, checkedRecord } from "./archive";
import { withStepPhotos } from "./step-photos";
import { shareRecipe } from "./share";
import { SEED_RECIPES } from "../seed/recipes";
import type { Recipe } from "../types/database";

const recipe: Recipe = {
  ...SEED_RECIPES[0],
  id: randomUUID(),
  owner_id: randomUUID(),
  revision: randomUUID(),
  created_at: "2026-12-12",
  source_url: "https://example.org/card?private=secret",
  photo_url: null,
  prep_min: null,
  cook_min: null,
  source_text: "Private wording",
  source_image_url: null,
  nutrition_source: "estimated",
  family_notes_json: [{ member_name: "Name", notes: "Private family" }],
  recipe_notes: "Private note",
};
const scan = "data:image/jpeg;base64,/9j/";
const record = packRecipe(recipe, { scan, photo: scan, saved: true });
const header = { format: "hestia", version: 1, archive: randomUUID() };
const footer = { kind: "end", count: 1 };
const file = (...rows: unknown[]) => new Blob(rows.map((r) => JSON.stringify(r) + "\n"));
test("private step photos follow the instruction ID and round-trip through an archive", async () => {
  const step = recipe.steps_json[0].id!;
  const restored = packRecipe(recipe, { saved: true, stepPhotos: [{ step, photo: scan }] });
  assert.deepEqual(checkedRecord(restored).step_photos, [{ step, photo: scan }]);
  assert.equal((await inspectArchive(file(header, restored, footer))).photos, 1);
  assert.throws(() => checkedRecord({ ...restored, step_photos: [{ step: "missing", photo: scan }] }));
  assert.throws(() =>
    checkedRecord({
      ...restored,
      step_photos: [
        { step, photo: scan },
        { step, photo: scan },
      ],
    }),
  );
  const id = randomUUID();
  const reordered = withStepPhotos([...recipe.steps_json].reverse(), [{ id, step_id: step }]);
  assert.equal(reordered.at(-1)?.photo_url, "/api/recipes/photos/" + id);
  assert.equal(reordered[0].photo_url, undefined);
});

test("portable recipe holds the source and checked chart without a household record", async () => {
  const blob = file(header, record, footer);
  assert.deepEqual(await inspectArchive(blob), { count: 1, notes: 0, photos: 1, links: 0, scans: 1 });
  assert.ok(!(await blob.text()).includes(recipe.owner_id!));
  assert.ok(!(await blob.text()).includes("Private family"));
  assert.equal(checkedRecord(record).notes, null);
  assert.ok(checkedRecord(record).flow?.reviewed);
  assert.equal(packRecipe(recipe, { notes: true, saved: false }).notes, "Private note");
  let seen = 0;
  await inspectArchive(blob, async (archive, copy) => {
    assert.equal(archive, header.archive);
    assert.deepEqual(copy, record);
    seen++;
  });
  assert.equal(seen, 1);
});
test("rejects a partial, duplicated, unsupported or damaged archive", async () => {
  for (const blob of [
    file(header, record),
    file(header, record, record, footer),
    file({ ...header, version: 2 }, record, footer),
    file(header, { ...record, image_url: "file:///temp" }, footer),
    file(header, { ...record, dish: "data:image/svg+xml,paint" }, footer),
    file(header, { ...record, servings: -1 }, footer),
    file(header, record, { ...footer, count: 2 }),
  ])
    await assert.rejects(inspectArchive(blob));
});
test("Markdown sharing omits scans, source text, query parameters, private notes and household IDs", () => {
  const md = shareRecipe(recipe);
  assert.ok(md.includes(recipe.name) && md.includes(recipe.steps_json[0].text));
  assert.ok(!/private|secret|data:image|Name/i.test(md));
  assert.ok(!md.includes(recipe.owner_id!));
  assert.equal(md.trimEnd().split("\n").at(-1), "Source · https://example.org/card");
});

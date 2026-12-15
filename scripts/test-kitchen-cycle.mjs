// Run the real migrations twice, with separate Postgres instances. Only
// synthetic data travels between them, through the same file format as Me.
// No project credentials, host volumes, exposed ports or database URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { archiveWriter, checkedRecord, inspectArchive, packRecipe } from "../lib/recipes/archive";
import { resolveFlow } from "../lib/recipes/flow";
import { begin, parseSession, sessionKey } from "../lib/recipes/cooking-session";
import { cookingContext, recipeHref } from "../lib/plans/meal-link";
import { shoppingList } from "../lib/grocery/trip";
import { SEED_RECIPES } from "../lib/seed/recipes";

const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const migrations = readdirSync("supabase/migrations")
  .filter((x) => x.endsWith(".sql"))
  .sort();
const fixtures = readdirSync("scripts")
  .filter((x) => x.startsWith("test-") && x.endsWith(".sql") && x !== "test-db-bootstrap.sql")
  .sort();
const docker = (args, input) =>
  execFileSync("docker", args, {
    input,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 90000,
    windowsHide: true,
    stdio: ["pipe", "pipe", "inherit"],
  }).trim();
const json = (value) =>
  "convert_from(decode('" + Buffer.from(JSON.stringify(value)).toString("hex") + "','hex'),'UTF8')::jsonb";
const seed = SEED_RECIPES.find((r) => r.name.includes("stir-fry"));
// From a pre-Flow library. The edited copy keeps its original title.
const old = {
  name: "Greek yogurt parfait with walnuts",
  ingredients_json: [
    { name: "plain greek yogurt", qty: 1, unit: "cup", aisle: "dairy" },
    { name: "blueberries", qty: 0.5, unit: "cup", aisle: "produce" },
    { name: "walnuts", qty: 2, unit: "tbsp", aisle: "pantry" },
    { name: "honey", qty: 1, unit: "tsp", aisle: "pantry" },
    { name: "rolled oats", qty: 2, unit: "tbsp", aisle: "pantry" },
  ],
  steps_json: [
    { text: "Spoon yogurt into a bowl or glass." },
    { text: "Top with blueberries, walnuts, oats, and a drizzle of honey." },
  ],
};
const scan = "data:image/jpeg;base64,/9j/";
// A real, small JPEG for the private dish.
const jpeg = await (
  await import("sharp")
)
  .default({ create: { width: 4, height: 5, channels: 3, background: "#ffcda2" } })
  .jpeg()
  .toBuffer();
const dish = "data:image/jpeg;base64," + jpeg.toString("base64");

async function database(upgrade, exercise) {
  const name = "hestia-check-" + randomUUID();
  const instance = docker([
    "run",
    "--pull=never",
    "-d",
    "--rm",
    "--name",
    name,
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:17-alpine",
  ]);
  const sql = (text) =>
    docker(
      [
        "exec",
        "-i",
        "-e",
        "PGOPTIONS=--client-min-messages=warning",
        instance,
        "psql",
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-qAt",
        "-U",
        "postgres",
      ],
      text,
    );
  const uid = randomUUID();
  const auth = "insert into auth.users(id,email) values('" + uid + "','cook@example.test');\n";
  const act = (text) =>
    sql(`begin;set local role authenticated;set local request.jwt.claim.sub='${uid}';\n${text};\ncommit;`);
  try {
    docker([
      "exec",
      instance,
      "sh",
      "-c",
      "until pg_isready -U postgres -h 127.0.0.1 >/dev/null; do sleep 0.2; done",
    ]);
    const statements = [read("scripts/test-db-bootstrap.sql")];
    for (const path of migrations) {
      if (upgrade && path === "20261215000100_kitchen.sql") {
        statements.push(
          auth,
          `
    insert into recipes(owner_id,name,servings,ingredients_json,steps_json)
      select '${uid}',v->>'name',4,v->'ingredients_json',v->'steps_json' from jsonb_array_elements(${json([old, { ...old, steps_json: [{ text: "My own directions." }] }])}) v;
    update profiles set dark_mode=true where id='${uid}';`,
        );
      }
      statements.push(read("supabase/migrations/" + path));
    }
    sql(statements.join("\n"));
    if (!upgrade) {
      for (const test of fixtures) sql(read("scripts/" + test));
      console.log(
        "Passed " + migrations.length + " migrations and " + fixtures.length + " SQL regression suites",
      );
      sql(auth);
    }
    return await exercise({ uid, act, query: (expr) => JSON.parse(act("select " + expr)) });
  } finally {
    docker(["stop", "--timeout", "1", instance]);
  }
}

const row = (id) => `(select to_jsonb(r)-'food_demand' from recipes r where id='${id}')`;
const archive = await database(true, async ({ uid, act, query }) => {
  assert.equal(query("to_jsonb(p.theme_mode) from profiles p"), "system");
  assert.equal(query("count(*) from recipes where origin='seed' and not yield_confirmed and servings=4"), 1);
  assert.equal(
    query("count(*) from recipes where origin='manual' and steps_json#>>'{0,text}'='My own directions.'"),
    1,
  );
  console.log("Passed upgrade with a legacy starter and a same-name household edit");
  const id = randomUUID();
  const data = {
    ...seed,
    origin: "family",
    ingredients: seed.ingredients_json,
    steps: seed.steps_json,
    original_photo: scan,
    source_text: "Family card · 2 tbsp soy sauce",
    source_url: "https://example.org/supper",
    image_url: "https://example.org/original.jpg",
  };
  act(`select save_recipe_capture('${id}',${json(data)});
 update recipes set recipe_notes='Less ginger next time',flow_json=${json(seed.flow_json)} where id='${id}';
 select attach_recipe_dish('${id}','${dish}')`);
  const recipe = query(row(id));
  const photo = query(`to_jsonb(dish) from recipe_dishes where recipe_id='${id}'`);
  const original = query(`to_jsonb(photo_data) from recipe_originals where recipe_id='${id}'`);
  const saved = query(`to_jsonb(exists(select 1 from saved_recipes where recipe_id='${id}'))`);
  const record = checkedRecord(packRecipe(recipe, { photo, scan: original, saved, notes: true }));
  assert.ok(record.flow.reviewed && record.saved);
  const writer = archiveWriter();
  writer.append(record);
  const file = writer.file();
  assert.ok(!(await file.text()).includes(uid));
  assert.deepEqual(await inspectArchive(file), { photos: 1, notes: 1, scans: 1, links: 0, count: 1 });
  return file;
});

await database(false, async ({ uid, act, query }) => {
  assert.equal(query("count(*) from recipes"), 0);
  let id;
  for (let attempt = 0; attempt < 2; attempt++) {
    await inspectArchive(archive, async (archiveId, record) => {
      const restored = act(`select restore_recipe_copy('${archiveId}',${json(record)})`);
      assert.notEqual(restored, record.source);
      if (id) assert.equal(id, restored);
      id = restored;
    });
  }
  const r = query(row(id));
  assert.equal(query("count(*) from recipes"), 1);
  assert.equal(r.owner_id, uid);
  assert.equal(r.recipe_notes, "Less ginger next time");
  assert.ok(r.has_source_text);
  assert.equal(r.source_image_url, "https://example.org/original.jpg");
  assert.equal(query("to_jsonb(dish) from recipe_dishes"), dish);
  assert.equal(query("to_jsonb(photo_data) from recipe_originals"), scan);
  assert.equal(query("count(*) from saved_recipes"), 1);
  assert.deepEqual(r.flow_json, seed.flow_json);
  assert.deepEqual(r.ingredients_json, seed.ingredients_json);
  assert.deepEqual(r.steps_json, seed.steps_json);
  console.log(
    "Passed fresh-account JSONL restore twice with one private recipe, original, private photo, bookmark, note and reviewed chart",
  );

  act(`update profiles set auto_decrement_pantry=true,timezone='UTC';
 insert into pantry_items(user_id,name,qty,unit) values(auth.uid(),'soy sauce',10,'tbsp');
 select set_plan_slot(current_date,'dinner','${id}')`);
  const meal = act("select id from meal_plan_entries");
  act(`select size_planned_batch('${meal}','${id}',current_date,'dinner',4,2,'Avery')`);
  const slots = () => query(`jsonb_agg(to_jsonb(s)) from recipe_cooking_slots('${id}','${meal}') s`);
  const shop = () =>
    shoppingList(
      query("to_jsonb(p) from profiles p"),
      query("coalesce(jsonb_agg(to_jsonb(s)),'[]') from shopping_meals(current_date) s"),
      query("jsonb_agg(to_jsonb(p)) from pantry_items p"),
      [],
      [],
    );
  const before = shop();
  const cards = () =>
    query(
      "jsonb_agg(to_jsonb(c) order by date) from scheduled_meal_cards c where date between current_date and current_date+1",
    );
  assert.deepEqual(cards()[0].ingredients_json, r.ingredients_json);
  assert.equal(cards()[0].prepared, false);
  assert.ok(before.total > 0);
  assert.ok(!before.sections.flatMap((s) => s.items).some((i) => i.name === "soy sauce"));
  const request = new URL(recipeHref(id, meal, true), "https://local.invalid").searchParams.get("plan");
  const context = cookingContext(id, request, slots());
  assert.equal(context.state, "planned");
  const session = begin(uid, r, context.target, "flow");
  session.active = session.recipe.steps_json[1].id;
  session.requestId = randomUUID();
  const resume = parseSession(JSON.stringify(session), uid, sessionKey(uid, id, meal));
  assert.equal(resume.batch, 4);
  const flow = resolveFlow(
    resume.recipe.flow_json,
    resume.recipe.ingredients_json,
    resume.recipe.steps_json,
    resume.batch / r.servings,
  );
  assert.ok(flow.ready);
  assert.deepEqual(
    flow.actions
      .flatMap((a) => a.allocations)
      .filter((a) => a.ingredient.name === "soy sauce")
      .map((a) => a.label),
    ["4 tbsp", "4 tbsp"],
  );
  const payload = {
    recipeId: id,
    recipeRevision: resume.recipe.revision,
    planEntryId: resume.slot.id,
    planDate: resume.slot.date,
    slot: resume.slot.slot,
    requestId: resume.requestId,
    plannedBatch: resume.slot.batch_servings,
    ingredientPortions: resume.batch,
    servings: 4,
    eaters: [{ familyMemberId: null, portions: 2 }],
    leftover: { date: act("select current_date+1"), slot: "lunch", portions: 1 },
  };
  for (let i = 0; i < 2; i++) act(`select complete_household_cooking(${json(payload)})`);
  assert.equal(cookingContext(id, request, slots()).state, "recorded");
  assert.equal(shop().total, 0);
  const lunch = act(`select id from meal_plan_entries where is_leftover_of='${meal}'`);
  act(
    `update recipes set name = 'A later rewrite', servings = 6, kcal = 7, photo_url = null where id = '${id}'`,
  );
  const leftover = cookingContext(id, lunch, slots());
  assert.equal(leftover.state, "leftover");
  assert.equal(leftover.target.prepared_portions, 4);
  assert.equal(leftover.target.recipe_revision, r.revision);
  const previous = query(
    `snapshot from recipe_versions where recipe_id = '${id}' and revision = '${r.revision}'`,
  );
  assert.equal(previous.name, r.name);
  assert.equal(previous.servings, r.servings);
  const calendar = cards();
  assert.equal(calendar.length, 2);
  for (const card of calendar) {
    assert.equal(card.prepared, true);
    assert.equal(card.ingredients_json, null);
    assert.equal(card.recipes.name, r.name);
    assert.equal(card.recipes.servings, r.servings);
    assert.equal(card.recipes.photo_url, r.photo_url);
    assert.equal(card.recipes.kcal, r.kcal);
    assert.ok(!Object.hasOwn(card.recipes, "recipe_notes"));
  }
  act(
    `select log_household_meal(jsonb_build_object('plan_entry_id','${lunch}','portions',1,'logged_at',now()+interval '1 day'))`,
  );
  assert.equal(query("count(*) from cooking_batches"), 1);
  assert.equal(query("remaining_portions from cooking_batches"), 1);
  assert.equal(query("count(*) from meal_logs"), 2);
  assert.deepEqual(query("jsonb_agg(name) from logged_meal_cards"), [r.name, r.name]);
  assert.equal(query("sum(kcal) from logged_meal_cards"), 3 * r.kcal);
  assert.equal(
    act(
      `set local request.jwt.claim.sub='${randomUUID()}'; select (select count(*) from logged_meal_cards)+(select count(*) from scheduled_meal_cards)`,
    ),
    "0",
  );
  assert.equal(query("qty from pantry_items where name='soy sauce'"), 2);
  assert.equal(shop().total, 0);
  console.log(
    "Passed Plan → Shop → resumed Flow → save and retry → lunch. Four cooked, three eaten, one left, eight tbsp used once.",
  );
});

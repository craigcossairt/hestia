// Build the actual views with in-memory adapters for navigation and remote
// actions. This runner binds no ports and never reads .env or a user's data.
import "./build-offline.mjs";
import { build } from "esbuild";
import { resolve } from "node:path";
import { existsSync, readFileSync, readdirSync, mkdirSync } from "node:fs";
import { chromium, firefox, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const entry = `
import {createRoot} from "react-dom/client";
import {useState} from "react";
import {PlanGrid} from "@/components/plan/plan-grid";
import {DinnerQueue} from "@/components/plan/dinner-queue";
import {GenerateWeekButton} from "@/components/plan/generate-week-button";
import {RefinePlanForm} from "@/components/plan/refine-plan-form";
import {DateNavigator} from "@/components/today/date-navigator";
import {PlannedMealCard,LogAnythingButton,EmptyMealCard} from "@/components/today/meal-card";
import {GroceryPriceProvider,GroceryPriceSummary} from "@/components/grocery/price-provider";
import {SendToCart} from "@/components/grocery/send-to-cart";
import RecipesPage from "@/app/(app)/recipes/page";
import OnboardPage from "@/app/(onboarding)/onboard/page";
import {AppShell} from "@/components/shell/app-shell";
import {TimingPanel} from "@/components/me/timing-panel";
import {AddRecipeFab} from "@/components/recipe/add-recipe-fab";
import {CookShell} from "@/components/recipe/cook-shell";
import {SEED_RECIPES} from "@/lib/seed/recipes";
import {cookingContext} from "@/lib/plans/meal-link";
import {preparePhoto} from "@/lib/recipes/photo";
import {setOfflineIdentity,purgeOfflineHouseholdData} from "@/public/offline-shopping-store.js";
import {registerTheme} from "test-adapters";
const ownerId="10000000-0000-4000-8000-000000000001", id="10000000-0000-4000-8000-000000000002";
const params=new URLSearchParams(location.search);
const plan=params.get("plan")??null;
const dish=params.get("dish");
const fixtureId=dish||id;
const slot={id:"10000000-0000-4000-8000-000000000003",recipe_id:id,date:"2026-12-15",slot:"dinner",status:"planned",batch_servings:2,portions_today:1,remaining:null,cook_label:"Pat"};
const recipe={...SEED_RECIPES.find(r=>r.name.includes(dish?"yogurt":"stir-fry")),id:fixtureId,owner_id:ownerId,revision:"10000000-0000-4000-8000-000000000004",recipe_notes:"PRIVATE FIXTURE",source_text:null,family_notes_json:[{member_name:"Ollie",notes:"FAMILY FIXTURE"}]};
setOfflineIdentity(ownerId);
window.purge=purgeOfflineHouseholdData;
window.photo=preparePhoto;
window.calls=[];
window.slot=slot;
const week="2026-12-14";
const days=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((weekday,i)=>({weekday,date:"2026-12-"+(14+i),dayNum:String(14+i)}));
const lines=[
  {name:"rice",key:"rice",qty:3,unit:"lb",checked:false},
  {name:"beans",key:"beans",qty:2,unit:"lb",checked:true},
  {name:"milk",key:"milk",qty:1,unit:"gallon",checked:false},
  {name:"pasta",key:"pasta",qty:1,unit:"lb",checked:false},
];
window.recipe=recipe;
window.streams=[];
window.cancelled=[];
function Workflow(){
  return <div className="p-4 flex flex-col gap-5 min-w-0" data-test="workflow">
    {params.has("planpage")&&<>
      <GenerateWeekButton weekStart={week}/>
      <RefinePlanForm weekStart={week} entryLabels={{}} hasEntries initialRefineText={params.get("refine")||undefined}/>
      <PlanGrid days={days} today={slot.date} entries={{[slot.date]:{dinner:{id:slot.id,recipeId:id,recipeName:recipe.name,status:params.has("skipped")?"skipped":"planned",prepared:params.has("prepared"),batch:2,cook:"Pat"}}}}/>
      <DinnerQueue dinners={[]} week={week} today={slot.date} occupied={[slot.date]} nutrition={false}/>
    </>}
    {params.has("log")&&<>
      <DateNavigator today={slot.date} date={params.get("date")||slot.date} timeZone="America/Denver"/>
      <PlannedMealCard date={slot.date} recipeId={id} name={recipe.name} planEntryId={slot.id} status="planned" slot="dinner"
        leftover={params.has("lunch")} prepared={params.has("ready")} reservedPortions={1.5}/>
      <EmptyMealCard slot="breakfast" date={slot.date} />
      <LogAnythingButton date={slot.date}/>
    </>}
    {params.has("trip")&&<GroceryPriceProvider lines={lines} enabled bypassCache={false}>
      <GroceryPriceSummary/>
      <SendToCart lines={lines} isConnected chain="Kroger" from={week} store="fixture"/>
    </GroceryPriceProvider>}
  </div>;
}
function Harness({library}){
  const [theme,setTheme]=useState("system");
  const [data,setData]=useState(recipe);
  const [planned,setSlot]=useState(params.has("served") ?
    {...slot,slot:"lunch",batch_servings:null,is_leftover_of:"original",servings_used:1,remaining:2,reserved_elsewhere:1,prepared_portions:3} : slot);
  window.editRecipe=()=>setData({...data,revision:"other",steps_json:[{text:"Changed in editor"}],flow_json:null});
  window.move=()=>setSlot({...slot,date:"2026-12-16"});
  registerTheme(setTheme);
  return <AppShell theme={theme} user={{name:"Cook", email:"test@example.test"}} pinInventory={false}>
    {library || (params.has("planpage")||params.has("log")||params.has("trip")?<Workflow/>:<>
    {params.has("diagnose")&&<TimingPanel/>}
    {params.has("add")&&<AddRecipeFab/>}
    <CookShell hasSource ownerId={ownerId} latest={data} context={cookingContext(fixtureId,plan,[planned,{...planned,id:"next",date:"2026-12-18"}])}
      initialView={params.get("view")||"flow"} explicitUnplanned={params.get("unplanned")==="1"}
      pantry={[{name:"soy sauce",qty:1,unit:"tbsp"}]} policy={{}} history={[]} revisions={[]}
      today={slot.date} timezone="America/Denver" rating={0} alerts={[]} nutrition={false}
      diners={[{id:"self",name:"Cook"},{id:"two",name:"Ollie"}]}/>
    </>)}
  </AppShell>;
}
async function render(){
  if(params.has("setup")) {
    createRoot(document.getElementById("root")).render(<OnboardPage />);
    return;
  }
  const library=params.has("library")?await RecipesPage({searchParams:Promise.resolve(Object.fromEntries(params))}):null;
  createRoot(document.getElementById("root")).render(<Harness library={library}/>);
}
render();
`;
const adapters = `
import {lazy, Suspense} from "react";
export const submitOnboarding=async()=>({error:"Unexpected setup submission"});
export const createClient=()=>({
  auth:{getUser:async()=>({data:{user:{id:window.recipe.owner_id}}})},
  eq(){return this;},maybeSingle:async()=>({data:{name:"Saved cook",nutrition_tracking:false}}),
  data:[window.recipe],from(){return this;},select(){return this;},order(){return this;},limit(){return this;},ilike(){return this;}
});
export const getViewer=async()=>({user:{id:window.recipe.owner_id},supabase:{
  rpc:async()=>({data:{items:[window.recipe],total:1,pageSize:24,page:1}}),
  from:()=>({data:[],select(){return this;},eq(){return this;},order(){return this;}})
}});
export const redirect=()=>{throw Error("Unexpected redirect");};
export const setSavedRecipe=async (id,saved)=>{window.bookmark=id;window.saved=saved;return {ok:true};};
export const loadStarterRecipes=async()=>({});
export const experimental_useObject=({api,onFinish})=>({
  object:undefined,isLoading:true,
  submit:input=>{window.streams.push({api,input});window.finishPreview=meals=>onFinish({object:{meals}});},
  stop:()=>window.cancelled.push(api)
});
export const removeMealLog=async()=>({});
export const skipPlannedMeal=async(meal,skipped)=>{window.skipChange={meal,skipped};return {};};
export const logCustomMeal=async()=>({});
export const setPlanSlot=async input=>{window.planAction=input;return {};};
export const clearPlanSlot=async()=>({});
export const movePlanEntry=async()=>({});
export const undoPlanChange=async()=>({});
export const changeDinner=async input=>{window.dinner=input;return {};};
export const rescaleUpcomingPlan=async()=>({summary:"Resized."});
export const getGroceryPrices=async()=>({prices:{
  rice:{description:"Long grain rice",upc:"12345678",priceCents:345,sizeText:"2 lb"},
  beans:{description:"Pinto beans",upc:"12345679",priceCents:150,sizeText:"1 lb"},
  milk:{description:"Milk",upc:"12345670",priceCents:398,sizeText:"Family pack"}
}});
export const sendToKrogerCart=async (selected,from,store)=>{window.cart={selected,from,store};return {ok:true,total:selected.length};};
export const usePathname=()=>location.pathname;
export const useSearchParams=()=>new URLSearchParams(location.search);
export const useRouter=()=>({refresh:()=>{},push:url=>location.assign(url),replace:url=>location.replace(url),prefetch:()=>{}});
export const Link=({href,children,...rest})=><a href={href} {...rest}>{children}</a>;
export const Image=()=>null;
export function dynamic(load){
 const Component=lazy(()=>load().then(mod=>({default:mod.default||mod})));
 return props=><Suspense fallback={null}><Component {...props}/></Suspense>;
}
let themeHook;
export const registerTheme=fn=>{themeHook=fn;};
export const updateAppearance=async input=>{themeHook(input.theme_mode);return {};};
export const completeCooking=async input=>{
  window.calls.push(input);
  if(window.unreachable)throw new Error("Disconnected");
  return {ok:true,batchId:"batch",remainingPortions:1};
};
export const writeCapture=async(id,capture,draft)=>{window.capture={id,capture,draft};return {ok:true,id};};
export const readOriginalPhoto=async()=>null;
export const readOriginalText=async()=>{window.sourceRequested=true;return "Original method for testing";};
export const getRevision=async()=>null;
export const restoreRevision=async()=>({ok:true});
export const readDraft=async()=>null;
export const removeDraft=async()=>true;
export const saveFlow=async(id,revision,flow)=>{window.flow=flow;return {ok:true};};
export const signOut=async()=>{};
export const logPlannedMeal=async(meal,portion)=>{window.eaten={meal,portion};return {};};
export const uploadRecipePhoto=async()=>({});
export const setStepPhoto=async input=>{
  window.stepChange=input;
  return {url:input.base64?"/api/recipes/photos/10000000-0000-4000-8000-000000000005":null};
};
export const rateRecipe=async()=>window.refuseRating?{error:"Try rating again"}:{ok:true};
export const adoptStarter=async()=>({});
export const sizeBatch=async()=>({ok:true});
export const addToPlan=async()=>({});
export const saveRecipeNotes=async()=>({});
`;
const { outputFiles } = await build({
  stdin: { contents: entry, loader: "jsx", resolveDir: process.cwd() },
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "fixtures",
      setup(b) {
        b.onResolve({ filter: /^\.\/actions$/ }, (args) =>
          args.importer.replaceAll("\\", "/").endsWith("/onboard/page.tsx")
            ? { path: "test-adapters", namespace: "test" }
            : undefined,
        );
        b.onResolve(
          { filter: /^(@ai-sdk\/react|@\/lib\/supabase\/(client|viewer)|.*\/seed-action)$/ },
          () => ({ path: "test-adapters", namespace: "test" }),
        );
        b.onResolve(
          {
            filter:
              /^(next\/(dynamic|link|image|navigation)|test-adapters|@\/app\/.*actions|@\/app\/actions\/.*)$/,
          },
          ({ path }) => ({ path: path.startsWith("@/app/") ? "test-adapters" : path, namespace: "test" }),
        );
        b.onLoad({ filter: /.*/, namespace: "test" }, ({ path }) => {
          const component = { "next/link": "Link", "next/image": "Image", "next/dynamic": "dynamic" }[path];
          return {
            loader: "jsx",
            resolveDir: process.cwd(),
            contents: component
              ? "export {" + component + " as default} from 'test-adapters'"
              : path === "next/navigation"
                ? "export * from 'test-adapters'"
                : adapters,
          };
        });
      },
    },
  ],
});
const file = resolve("app/globals.css");
const { css } = await postcss([tailwind()]).process(readFileSync(file, "utf8"), { from: file });
const kitchen = readFileSync("app/(app)/recipes/[id]/kitchen.css", "utf8");
const chunks = ".next/static/chunks";
let fonts = "";
if (existsSync(chunks))
  for (const path of readdirSync(chunks).filter((p) => p.endsWith(".css"))) {
    const content = readFileSync(resolve(chunks, path), "utf8");
    for (const face of content.match(/@font-face\{[^}]+\.p\.[^}]+\}/g) ?? []) {
      fonts += face.replace(
        /\.\.\/media\/([\w.-]+\.woff2)/g,
        (_, filename) =>
          "data:font/woff2;base64," +
          readFileSync(resolve(".next/static/media", filename)).toString("base64"),
      );
    }
  }
const html = `<!doctype html><html lang="en" data-theme="system" data-accent="dusk"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${fonts} :root{--font-inter:Inter,Arial;--font-fraunces:Fraunces,Georgia;--font-jetbrains-mono:monospace} ${css} ${kitchen}</style></head><body><div id="root"></div><script src="/test.js"></script></body></html>`;
const engine = process.env.HESTIA_UI_BROWSER || "chromium";
if (!["chromium", "firefox", "webkit"].includes(engine))
  throw new Error("Use chromium, firefox or webkit for HESTIA_UI_BROWSER");
const browser = await { chromium, firefox, webkit }[engine].launch({ headless: true });
console.log("Testing in " + engine + " " + browser.version());
const origin = "https://hestia.invalid";
const url =
  origin + "/recipes/10000000-0000-4000-8000-000000000002?plan=10000000-0000-4000-8000-000000000003";
const errors = [];
const shots = process.env.HESTIA_UI_OUTPUT;
if (shots) mkdirSync(shots, { recursive: true });
async function capture(page, name) {
  if (shots) await page.screenshot({ path: resolve(shots, name + ".png"), fullPage: true });
}
async function open(width, height, colorScheme = "dark", href = url) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 800, colorScheme });
  page.setDefaultTimeout(9500);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.context().route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) throw new Error("Unexpected external request");
    // WebKit also routes object URLs created by the in-browser photo editor.
    if (target.protocol === "blob:") return route.continue();
    if (target.pathname === "/api/recipes/photos/10000000-0000-4000-8000-000000000005")
      return route.fulfill({ path: resolve("app/icon.png") });
    if (target.pathname === "/api/ai/plan-week/save") {
      page.saved = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true, created: ["meal"], skipped: 0 } });
    }
    if (target.pathname.startsWith("/api/")) throw new Error("Unexpected API request " + target.pathname);
    if (page.disconnected) return route.abort("internetdisconnected");
    if (/^\/(offline-[\w-]+\.(?:js|html|css)|sw\.js)$/.test(target.pathname)) {
      return route.fulfill({ path: resolve("public" + target.pathname) });
    }
    if (target.pathname === "/kitchen-art.svg")
      return route.fulfill({ path: resolve("public/kitchen-art.svg") });
    if (["/icon.png", "/apple-icon.png"].includes(target.pathname))
      return route.fulfill({ path: resolve("app" + target.pathname) });
    return route.fulfill(
      target.pathname === "/test.js"
        ? { contentType: "text/javascript", body: outputFiles[0].text }
        : { contentType: "text/html", body: html },
    );
  });
  await page.goto(href);
  await page
    .locator(".recipe-lead, [data-test=workflow], [aria-controls=recipe-filters], #onboard-step-title")
    .first()
    .waitFor({ state: "attached" });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page;
}
function button(page, name) {
  return page.getByRole("button", { name, exact: true });
}
async function fits(page) {
  const delta = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(delta <= 1, "Page has " + delta + "px horizontal overflow");
}
async function palette(page) {
  return page.evaluate(() => [
    getComputedStyle(document.body).backgroundColor,
    getComputedStyle(document.documentElement).getPropertyValue("--color-action").trim(),
    getComputedStyle(document.documentElement).getPropertyValue("--color-coral").trim(),
  ]);
}

async function readability() {
  const phone = await open(390, 844, "dark");
  const checks = await phone.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const probe = document.body.appendChild(document.createElement("span"));
    function rgb(token) {
      probe.style.color = "var(--color-" + token + ")";
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(probe).color;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
    }
    function luminance(name) {
      return rgb(name)
        .map((n) => n / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((value, c, i) => value + c * [0.2126, 0.7152, 0.0722][i], 0.05);
    }
    const low = [];
    let count = 0;
    function pair(a, b) {
      const x = luminance(a),
        y = luminance(b);
      const ratio = Math.max(x, y) / Math.min(x, y);
      count++;
      if (ratio < 4.5)
        low.push([
          document.documentElement.dataset.accent,
          document.documentElement.dataset.theme,
          a,
          b,
          ratio.toFixed(2),
        ]);
    }
    const changed = [];
    for (const preset of ["dusk", "forest", "ink", "terracotta", "charcoal"]) {
      document.documentElement.dataset.accent = preset;
      const fills = new Set();
      for (const mode of ["dark", "light"]) {
        document.documentElement.dataset.theme = mode;
        fills.add(String([rgb("action"), rgb("coral")]));
        pair("action-ink", "action");
        pair("plum", "coral");
        for (const bg of ["paper", "paper-2", "card"])
          for (const ink of ["ink", "ink-2", "ink-3", "accent", "warm", "danger", "success", "warn"])
            pair(ink, bg);
      }
      if (fills.size !== 1) changed.push(preset);
    }
    probe.remove();
    document.documentElement.dataset.accent = "dusk";
    document.documentElement.dataset.theme = "system";
    return { count, low, changed };
  });
  assert.deepEqual(checks.changed, []);
  assert.deepEqual(checks.low, []);
  await phone.close();
  const issues = [];
  for (const path of [
    url,
    origin + "/recipes?library=1",
    origin + "/plan?planpage=1",
    origin + "/shop?trip=1",
  ]) {
    const page = await open(360, 800, "dark", path);
    await page.addStyleTag({ content: "html{font-size:200%!important}" });
    async function layout(view) {
      const out = await page.evaluate(() => {
        const root = document.documentElement;
        if (root.scrollWidth <= innerWidth + 1) return null;
        return {
          width: root.scrollWidth,
          offenders: [...document.querySelectorAll("main *,nav *")]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return !el.closest(".table-scroll,.timer-strip") && r.right > innerWidth + 1;
            })
            .slice(-4)
            .map((el) => [el.tagName, String(el.className).slice(0, 55), el.textContent.slice(0, 30)]),
        };
      });
      if (out) issues.push([view, out]);
    }
    if (path === url) {
      for (const name of ["Flow", "Recipe", "Cook"]) {
        await button(page, name).click();
        await layout(name);
      }
      await capture(page, "large-cook");
      assert.equal(
        await page.locator(".step-controls").evaluate((el) => getComputedStyle(el).position),
        "static",
      );
      await button(page, "Next step").click();
      assert.equal(await page.locator(".step-select").inputValue(), "step-2");
    } else {
      if (path.includes("trip")) await button(page, "Review Kroger cart").tap();
      await layout(path);
      if (path.includes("planpage")) await capture(page, "large-plan");
      if (path.includes("trip")) await capture(page, "large-trip");
      if (path.includes("library")) {
        await capture(page, "large-library");
        const s = await button(page, "Search").boundingBox();
        const input = await page.getByLabel("Search your entire recipe library").boundingBox();
        assert.ok(
          input.y + input.height <= s.y || input.x + input.width <= s.x,
          "Search field covers its button",
        );
        await page.getByRole("button", { name: /Filters/ }).click();
        await layout("filters");
      }
    }
    await page.close();
  }
  assert.ok(issues.length === 0, "Overflow at 200% " + JSON.stringify(issues));
  console.log("Passed " + checks.count + " theme and contrast pairs and 200% font layouts");
}
try {
  await readability();
  for (const width of [320, 360, 390, 768, 1024]) {
    const page = await open(width, 844, "light", origin + "/recipes?library=1");
    await fits(page);
    const search = button(page, "Search");
    const area = await search.boundingBox();
    assert.ok(area.x >= 0 && area.x + area.width <= width, "Search button escaped " + width + "px");
    const title = page.getByRole("heading", { name: /stir-fry/ });
    const first = await title.boundingBox();
    assert.ok(first.y + first.height < 780, "First recipe title below tabs at " + width + "px");
    if (width === 390) {
      await capture(page, "library");
      const filters = page.getByRole("button", { name: /^Filters/ });
      await filters.tap();
      await page.getByRole("button", { name: "Enough measured stock" }).waitFor();
      await filters.tap();
      const star = page.getByRole("button", { name: /4 stars for Chicken/ });
      await star.tap();
      assert.equal(await star.getAttribute("aria-pressed"), "true");
      assert.equal(page.url(), origin + "/recipes?library=1");
      await page.getByRole("button", { name: /Bookmark Chicken/ }).tap();
      await page.waitForFunction(() => window.bookmark);
      assert.equal(await page.evaluate(() => window.saved), true);
      await page.evaluate(() => {
        window.refuseRating = true;
      });
      await page.getByRole("button", { name: /3 stars for Chicken/ }).tap();
      await page.getByText("Try rating again").waitFor();
      assert.equal(
        await star.getAttribute("aria-pressed"),
        "true",
        "A rejected rating restores the last selection",
      );
      await page.getByRole("button", { name: /^More/ }).tap();
      const more = page.getByRole("dialog");
      await more.getByLabel("Theme").selectOption("dark");
      await page.keyboard.press("Escape");
      await more.waitFor({ state: "hidden" });
      const modes = await palette(page);
      await page.emulateMedia({ colorScheme: "light" });
      assert.deepEqual(await palette(page), modes);
      await page.getByLabel("Search your entire recipe library").fill("chicken");
      await search.tap();
      await page.waitForURL("**/recipes?library=1&q=chicken");
    }
    await page.close();
  }
  console.log("Passed first visible recipe, bookmark, search, filters, rating and mobile theme switch");
  const planner = await open(390, 844, "light", origin + "/plan?planpage=1&refine=More+vegetables");
  const modal = planner.getByRole("dialog");
  await planner.waitForFunction(() => window.streams.length > 0);
  assert.equal(await planner.evaluate(() => window.streams[0].input.user_request), "More vegetables");
  await planner.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await fits(planner);
  const refineInput = planner.getByLabel("Adjust this plan");
  assert.equal(await refineInput.inputValue(), "More vegetables");
  await button(planner, "Refine").click();
  await planner.waitForFunction(() => window.streams.length === 2);
  await modal.getByRole("button", { name: "Cancel" }).first().click();
  await modal.waitFor({ state: "hidden" });
  assert.equal(await planner.evaluate(() => window.cancelled.length), 2);
  await capture(planner, "plan");
  const plannedHref = await planner.getByRole("link", { name: /stir-fry/ }).getAttribute("href");
  assert.equal(origin + plannedHref, url);
  const opts = planner.getByRole("button", { name: /Options for Chicken/ });
  await opts.focus();
  await planner.keyboard.press("Enter");
  await button(modal, "Move meal").click();
  await modal.getByRole("button", { name: "Cancel" }).click();
  await modal.waitFor({ state: "hidden" });
  const addLunch = button(planner, "Add lunch on 2026-12-15");
  await addLunch.focus();
  await planner.keyboard.press("Enter");
  await modal.getByLabel("Search recipes").fill("rice");
  await planner.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert.equal(
    await addLunch.evaluate((el) => el === document.activeElement),
    true,
    "Focus must return to the opener",
  );
  await addLunch.click();
  assert.equal(await modal.getByLabel("Search recipes").inputValue(), "");
  await modal.getByRole("button", { name: /stir-fry/ }).click();
  await modal.waitFor({ state: "hidden" });
  assert.equal(await planner.evaluate(() => window.planAction.slot), "lunch");
  await button(planner, "Choose dinner").click();
  await modal.getByRole("button", { name: /stir-fry/ }).click();
  await modal.waitFor({ state: "hidden" });
  assert.equal(await planner.evaluate(() => window.dinner.action), "choose");
  await button(planner, "Options").click();
  await planner.getByLabel("Dinners only").check();
  const generate = button(planner, "Fill gaps only · Dinners");
  await generate.click();
  await modal.waitFor();
  await planner.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await generate.click();
  await planner.waitForFunction(() => window.streams.length === 4);
  assert.equal(await planner.evaluate(() => window.streams[3].input.dinners_only), true);
  assert.equal(await planner.evaluate(() => window.streams[3].input.regenerate), false);
  assert.equal(await planner.evaluate(() => window.cancelled.length), 3);
  await planner.evaluate(() => {
    const recipe = {
      name: "Sample rice",
      kcal: 220,
      carbs: 35,
      protein: 9,
      fat: 5,
      servings: 3,
      time_min: 20,
      tags: ["dinner"],
      ingredients: [
        { name: "rice", qty: 1, unit: "cup" },
        { name: "water", qty: 2, unit: "cup" },
      ],
      steps: [{ text: "Measure." }, { text: "Cook." }],
    };
    window.finishPreview([
      { date: "2026-12-15", slot: "breakfast", recipe },
      { date: "2026-12-16", slot: "dinner", recipe },
      { date: "2026-12-17", slot: "dinner", is_leftover_of_index: 1 },
      { date: "2026-12-18", slot: "dinner", recipe: { ...recipe, name: "Another rice" } },
    ]);
  });
  await modal.getByText("Review meals", { exact: true }).waitFor();
  const suggestions = modal.getByRole("checkbox");
  assert.equal(await suggestions.count(), 3);
  await suggestions.first().uncheck();
  assert.equal(await suggestions.nth(1).isChecked(), false);
  await capture(planner, "meal-review");
  await button(modal, "Save 1 selected meal").click();
  await modal
    .getByText(/View plan|View my plan|Your plan is ready|meals? added|saved|created/i)
    .first()
    .waitFor();
  assert.deepEqual(
    planner.saved?.result.meals.map((m) => m.date),
    ["2026-12-18"],
  );
  await planner.close();
  console.log(
    "Passed planned entry, picker, schedule options, refinements, generation and selected meal review",
  );
  for (const status of ["prepared", "skipped"]) {
    const page = await open(375, 812, "light", origin + "/plan?planpage=1&" + status + "=1");
    await page.getByRole("link", { name: /stir-fry/ }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Options for Chicken/ }).count(), 0);
    if (status === "skipped") {
      await button(page, "Undo skip").tap();
      await page.waitForFunction(() => window.skipChange?.skipped === false);
      assert.equal(await page.evaluate(() => window.skipChange.meal.date), "2026-12-15");
    } else await page.getByText(/Cooked · Pat/).waitFor();
    await page.close();
  }
  const today = await open(375, 812, "light", origin + "/today?log=1");
  const cardLinks = await today
    .getByRole("link", { name: /stir-fry/ })
    .evaluateAll((elements) => elements.map((a) => a.href));
  assert.deepEqual(cardLinks, [url, url]);
  await button(today, "Skip").tap();
  await today.waitForFunction(() => window.skipChange?.skipped);
  await button(today, "Mark eaten").tap();
  await today.waitForFunction(() => window.eaten);
  assert.deepEqual(await today.evaluate(() => window.eaten.meal), {
    id: "10000000-0000-4000-8000-000000000003",
    recipeId: "10000000-0000-4000-8000-000000000002",
    slot: "dinner",
    date: "2026-12-15",
  });
  for (let i = 0; i < 2; i++) {
    await button(today, "+ Log a meal").tap();
    const log = today.getByRole("dialog");
    await log.getByLabel("Search all recipes").waitFor();
    await button(log, "Quick entry").tap();
    await log.getByLabel("Meal description").fill("Rice");
    await button(log, "Close").tap();
    await log.waitFor({ state: "hidden" });
  }
  await button(today, "Next day").tap();
  await today.waitForURL(/date=2026-12-16/);
  await button(today, "Pick a date").tap();
  await today.getByLabel("Date to view").fill("2027-01-12");
  await today.waitForURL(/date=2027-01-12/);
  await today.getByText("Tue, Jan 12, 2027").waitFor();
  await button(today, "Pick a date").tap();
  await button(today, "Jump to today").tap();
  await today.waitForURL(origin + "/today?log=1");
  await today.close();
  const lunch = await open(320, 640, "dark", origin + "/today?log=1&lunch");
  await lunch.getByText(/1½ portions planned/).waitFor();
  assert.equal(await button(lunch, "Mark eaten").count(), 0);
  await lunch.goto(origin + "/today?log=1&lunch&ready");
  await lunch.getByText(/1½ portions reserved/).waitFor();
  await button(lunch, "Mark eaten").waitFor();
  const breakfast = button(lunch, "Log a meal for breakfast");
  await breakfast.waitFor();
  assert.ok((await breakfast.boundingBox()).height >= 44);
  await fits(lunch);
  await lunch.close();
  const shop = await open(375, 800, "dark", origin + "/shop?trip=1");
  await button(shop, "Review Kroger cart").tap();
  await fits(shop);
  await shop.getByText(/No confirmed match/).waitFor();
  assert.equal(await shop.getByLabel("beans packages").count(), 0);
  assert.equal(await shop.getByLabel("rice packages").inputValue(), "2");
  await shop.getByText(/2 packages · \$6.90 estimated/).waitFor();
  await capture(shop, "cart");
  await shop.getByLabel("Include checked items").check();
  await button(shop, "Send 4 packages to cart").waitFor();
  await shop.getByLabel("Include checked items").uncheck();
  await shop.getByLabel("rice packages").fill("0");
  await shop.getByText(/Enter 1–99/).waitFor();
  await shop.getByLabel("rice packages").fill("3");
  await button(shop, "Send 3 packages to cart").tap();
  await shop.getByText(/Sent 1/).waitFor();
  assert.deepEqual(await shop.evaluate(() => window.cart.selected.map((item) => [item.key, item.quantity])), [
    ["rice", 3],
  ]);
  await shop.close();
  console.log("Passed meal entry, shopping preview, unmatched and checked items with fixture products");
  const setup = await open(390, 844, "light", origin + "/onboard?setup=1");
  const firstName = setup.getByLabel("Your first name");
  await firstName.fill("Temporary cook");
  await button(setup, "next →").click();
  await setup.getByPlaceholder("Peanuts, shellfish").fill("Temporary sample");
  await button(setup, "← back").click();
  assert.equal(await firstName.inputValue(), "Temporary cook");
  assert.equal(
    await setup.evaluate(() =>
      Object.keys(sessionStorage).some((key) => key.startsWith("hestia:onboarding:")),
    ),
    false,
  );
  await setup.reload();
  await firstName.waitFor();
  assert.equal(await firstName.inputValue(), "Saved cook");
  await setup.close();
  console.log("Passed private setup navigation and reloading saved preferences");

  const phone = await open(390, 844);
  await fits(phone);
  assert.equal(await phone.locator(".flow-down").isVisible(), true);
  await capture(phone, "mobile-flow");
  const before = await palette(phone);
  await phone.emulateMedia({ colorScheme: "light" });
  const after = await palette(phone);
  assert.notEqual(before[0], after[0]);
  assert.deepEqual(before.slice(1), after.slice(1));
  await capture(phone, "mobile-light");
  await phone.emulateMedia({ colorScheme: "dark" });
  await button(phone, "Cook").tap();
  await capture(phone, "mobile-cook");
  await phone.getByLabel("Choose photo for step 1", { exact: true }).setInputFiles(resolve("app/icon.png"));
  await phone.getByAltText("Step 1", { exact: true }).waitFor();
  await phone.waitForFunction(
    () =>
      window.stepChange?.base64?.startsWith("/9j/") &&
      window.stepChange.stepId === window.recipe.steps_json[0].id &&
      window.stepChange.revision === window.recipe.revision,
  );
  await button(phone, "Remove photo for step 1").tap();
  await phone.waitForFunction(() => window.stepChange.base64 === null);
  await phone.getByAltText("Step 1", { exact: true }).waitFor({ state: "hidden" });
  console.log("Passed attaching and removing a private photo by saved step ID");
  await phone.emulateMedia({ colorScheme: "light" });
  await capture(phone, "mobile-cook-light");
  await phone.emulateMedia({ colorScheme: "dark" });
  await phone.locator(".step-timer").tap();
  const ticking = phone.locator(".timer-strip strong").first();
  await ticking.waitFor();
  await phone.evaluate(() => {
    const key = Storage.prototype.key;
    window.keyReads = 0;
    Storage.prototype.key = function (index) {
      window.keyReads++;
      return key.call(this, index);
    };
  });
  await phone.waitForFunction(
    (initial) => document.querySelector(".timer-strip strong").textContent !== initial,
    await ticking.textContent(),
  );
  assert.equal(
    await phone.evaluate(() => window.keyReads),
    0,
    "A timer tick should not enumerate the saved library",
  );
  const next = button(phone, "Next step");
  const rect = await next.boundingBox();
  assert.ok(rect && rect.height >= 44 && rect.y + rect.height <= 844, "Next on first step must be in reach");
  assert.equal(
    await next.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }),
    true,
  );
  await next.tap();
  await phone
    .getByText(/2 tbsp soy sauce/)
    .first()
    .waitFor();
  await phone.locator(".step-body>.ingredient-lines .ingredient-line").first().tap();
  await capture(phone, "mobile-split");
  await button(phone, "Recipe").tap();
  assert.equal(await phone.locator(".recipe-text .ingredient-line[aria-pressed=true]").count(), 1);
  await button(phone, "Flow").tap();
  await phone.reload();
  await button(phone, "Cook").tap();
  assert.equal(await phone.locator(".step-select").inputValue(), "step-2");
  assert.equal(await phone.locator(".timer-strip").isVisible(), true);
  const soyLine = phone
    .locator(".step-body>.ingredient-lines .ingredient-line")
    .filter({ hasText: "soy sauce" });
  await soyLine.tap();
  assert.equal(await soyLine.getAttribute("aria-pressed"), "true");
  await phone.reload();
  assert.equal(await soyLine.getAttribute("aria-pressed"), "true");
  await phone.locator(".step-select").selectOption("step-6");
  assert.equal(await soyLine.getAttribute("aria-pressed"), "false");
  await phone.locator(".step-select").selectOption("step-2");
  await phone.evaluate(() => window.editRecipe());
  await phone.getByText(/cooking an earlier version/).waitFor();
  assert.match(await phone.locator(".instruction").innerText(), /2 tbsp soy sauce/);
  await phone.evaluate(() => window.move());
  await phone.getByText(/planned day, meal or batch changed/).waitFor();
  await phone.locator(".step-select").selectOption("step-7");
  assert.equal(await button(phone, "Finish cooking").isDisabled(), true);
  await phone.reload();
  await button(phone, "Finish cooking").tap();
  const dialog = phone.getByRole("dialog");
  await dialog.getByLabel("Note for next time").fill("Less ginger next time");
  await dialog.getByLabel("Plan a leftover meal").check();
  await phone.evaluate(() => (window.unreachable = true));
  await dialog.getByRole("button", { name: "Save cooking" }).tap();
  await dialog.getByRole("alert").waitFor();
  const request = await phone.evaluate(() => window.calls[0]);
  assert.equal(request.slot, "dinner");
  assert.equal(request.planEntryId, "10000000-0000-4000-8000-000000000003");
  assert.equal(request.leftover.date, "2026-12-16");
  assert.equal(request.ingredientPortions, 2);
  await phone.reload();
  await button(phone, "Review and retry").tap();
  await dialog.getByRole("button", { name: "Save cooking" }).tap();
  await dialog.getByText(/Cooking saved/).waitFor();
  assert.equal(await phone.evaluate(() => window.calls[0].requestId), request.requestId);
  await button(phone, "Done").tap();
  await phone.close();
  console.log("Passed system palette, taps, session restore, moved meal and offline retry");

  // Route interception for the service worker and the PDF printer are
  // Chromium checks. All engines exercise session restore and offline retry.
  if (engine === "chromium") {
    // A real worker with public responses served by the test fixture. Refuse
    // every network request after installation and restart from the plan URL.
    const cook = await open(375, 800);
    await cook.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise((resolve) =>
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }),
        );
    });
    await button(cook, "Cook").tap();
    await cook.locator(".step-timer").tap();
    await button(cook, "Next step").tap();
    await button(cook, "Keep offline").tap();
    await cook.getByText(/Ready offline/).waitFor();
    const publicOnly = await cook.evaluate(async () =>
      Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((r) => new URL(r.url).pathname),
        ),
      ),
    );
    assert.ok(publicOnly.flat().every((path) => path.startsWith("/offline-") || path.endsWith(".png")));
    cook.disconnected = true;
    await cook.reload();
    await cook.getByText(/Saved copy/).waitFor();
    await fits(cook);
    assert.equal(await cook.locator(".step-select").inputValue(), "step-2");
    assert.equal(await cook.locator(".timer-strip").isVisible(), true);
    await button(cook, "Next step").tap();
    await cook.reload();
    assert.equal(await cook.locator(".step-select").inputValue(), "step-3");
    await button(cook, "Flow").tap();
    assert.equal(await cook.locator(".flow-down").isVisible(), true);
    await button(cook, "Cook").tap();
    await capture(cook, "offline-cook");
    await cook.locator(".step-select").selectOption("step-7");
    // The dinner belongs to Dec 15, even when offline cooking finishes after midnight in Denver.
    await cook.clock.setFixedTime(new Date("2026-12-16T07:17:00.000Z"));
    await button(cook, "Finish cooking").tap();
    await cook.getByText("Ready to review").waitFor();
    await cook.goto(origin + "/shop");
    await cook.getByText("Delete saved list").click();
    await cook.getByRole("link", { name: "Saved recipes" }).click();
    await cook.getByRole("button", { name: /stir-fry/ }).click();
    await cook.getByText("Ready to review").waitFor();
    cook.disconnected = false;
    await cook.getByRole("link", { name: "Review online" }).click();
    await button(cook, "Review and save").tap();
    assert.equal(await cook.evaluate(() => window.calls.length), 0);
    const plannedDay = cook.getByRole("dialog").getByLabel("Date", { exact: true });
    assert.equal(await plannedDay.isDisabled(), true);
    assert.equal(await plannedDay.inputValue(), "2026-12-15");
    await cook.getByRole("dialog").getByRole("button", { name: "Save cooking" }).tap();
    await cook.getByText(/Cooking saved/).waitFor();
    assert.equal(await cook.evaluate(() => window.calls[0].loggedAt), "2026-12-15T07:17:00.000Z");
    assert.equal(
      await cook.evaluate(() => window.calls[0].planEntryId),
      "10000000-0000-4000-8000-000000000003",
    );
    await button(cook, "Done").tap();
    await cook.goto(origin + "/offline-cook.html");
    await cook.getByRole("button", { name: /stir-fry/ }).click();
    await cook.getByText(/Already cooked/).waitFor();
    await cook.close();
    console.log("Passed worker installation, offline restart, saved list deletion, timer and batch review");
  }

  const served = await open(375, 800, "light", url + "&served=1&view=cook");
  await served.getByText("Original batch · 3 portions").waitFor();
  await button(served, "Mark eaten").waitFor();
  await served.getByText(/1 portion available · 1 reserved elsewhere/).waitFor();
  assert.equal(await served.getByLabel("Portions", { exact: true }).getAttribute("max"), "1");
  assert.equal(await button(served, "Next step").count(), 0);
  assert.equal(await served.locator(".meal-tools").count(), 0);
  assert.equal(await button(served, "Keep offline").count(), 0);
  await button(served, "Recipe").click();
  assert.equal(await served.locator(".ingredient-lines button").count(), 0);
  await served.getByText("6 cloves", { exact: true }).first().waitFor();
  await served.getByRole("link", { name: "Start a separate batch" }).waitFor();
  await served.close();
  console.log("Passed leftover reference, original ingredient amounts and separate cooking action");

  const sample = await open(375, 800, "dark", url + "&diagnose=1");
  await sample.getByText(/Performance on this device/).click();
  await sample.getByLabel("Measure performance").check();
  await button(sample, "Cook").click();
  await button(sample, "Next step").click();
  await sample.getByText("Change step", { exact: true }).waitFor();
  const readings = await sample.evaluate(() => JSON.parse(localStorage.getItem("hestia:measurements")));
  assert.ok(readings.every((r) => r.length === 2 && r[0] === "change-step" && typeof r[1] === "number"));
  await sample.evaluate(() => window.purge());
  assert.equal(await sample.evaluate(() => localStorage.getItem("hestia:measurements")), null);
  await sample.close();

  const pair = await open(390, 840);
  await button(pair, "Pin dish").click();
  await button(pair, "Cook").tap();
  await pair.locator(".step-timer").tap();
  await pair.goto(origin + "/recipes/side?dish=side&unplanned=1");
  await button(pair, "Pin dish").click();
  await pair.getByText(/Cook together/).click();
  await pair.getByLabel("Serve at", { exact: true }).fill("00:02");
  await pair
    .getByText(/previous day/)
    .first()
    .waitFor();
  await pair
    .getByText(/Hands free after setup/)
    .first()
    .waitFor();
  await fits(pair);
  await pair.getByRole("link", { name: /stir-fry.*Cook rice/ }).click();
  assert.ok(pair.url().includes("plan=10000000-0000-4000-8000-000000000003"));
  await pair.getByText(/Cook together · Serve at 00:02/).waitFor();
  assert.equal(await pair.locator(".timer-strip").isVisible(), true);
  await button(pair, "Unpin").click();
  assert.equal(await pair.getByText(/Cook together/).count(), 0);
  await pair.close();
  console.log("Passed pinned dishes, timer visibility and previous-day serving schedule");

  const desk = await open(1440, 1000, "light");
  await fits(desk);
  assert.equal(await desk.locator("table").isVisible(), true);
  await capture(desk, "desktop-flow");
  const theme = desk.getByLabel("Theme", { exact: true }).first();
  await theme.selectOption("dark");
  assert.deepEqual(await palette(desk), before);
  await capture(desk, "desktop-dark");
  await theme.selectOption("system");
  assert.deepEqual(await palette(desk), after);
  assert.equal(await desk.evaluate(() => !!window.sourceRequested), false);
  await desk.getByText(/Source and versions/).click();
  await button(desk, "View original text").click();
  await desk.getByText("Original method for testing").waitFor();
  await button(desk, "Hide original text").click();
  await desk.getByText(/Source and versions/).click();
  await button(desk, "Edit flow").click();
  await capture(desk, "flow-editor");
  await desk.getByLabel("Step", { exact: true }).selectOption("1");
  const allocation = desk.getByLabel("Value for soy sauce");
  await allocation.fill("3");
  await desk.getByText(/over allocated/).waitFor();
  assert.equal(await button(desk, "Use reviewed flow").isDisabled(), true);
  await button(desk, "Undo").click();
  await desk.getByLabel(/I checked every step/).check();
  await button(desk, "Use reviewed flow").click();
  await desk.waitForFunction(() => window.flow?.reviewed);
  await button(desk, "Print recipe").click();
  await desk.getByLabel("Format", { exact: true }).selectOption("card");
  assert.ok(!(await desk.locator(".print-sheet").innerText()).includes("PRIVATE FIXTURE"));
  if (engine === "chromium") {
    const pdf = await desk.pdf({ preferCSSPageSize: true });
    const pages = pdf.toString("binary").match(/\/Type\s*\/Page\b/g)?.length;
    assert.ok(pages > 1, "Long card needs another page");
    console.log("Passed " + pages + " printed cards");
  }
  await desk.close();
  console.log("Passed manual mode switch, chart review, undo and print preview");

  for (const [width, height] of [
    [320, 620],
    [390, 844],
    [768, 1024],
    [1024, 768],
  ]) {
    const page = await open(width, height, "dark", url.split("?")[0]);
    await page.getByText("Which meal are you cooking?").waitFor();
    assert.equal(await page.locator(".kitchen-note a").count(), 2);
    await button(page, "Unplanned batch").click();
    await fits(page);
    await button(page, "Next step").click();
    await fits(page);
    await button(page, "Flow").click();
    await fits(page);
    await page.getByLabel("Layout").selectOption("table");
    await fits(page);
    await button(page, "Keep offline").click();
    const stored = await page.evaluate(() => JSON.stringify(localStorage));
    assert.ok(
      !stored.includes("PRIVATE FIXTURE") &&
        !stored.includes("FAMILY FIXTURE") &&
        !stored.includes("ORIGINAL FIXTURE"),
    );
    await page.evaluate(() => window.purge());
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes("stir-fry"));
    await page.close();
  }
  const add = await open(360, 760, "light", url + "&add=1");
  const large = await add.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2200;
    const context = canvas.getContext("2d");
    const pixels = context.createImageData(3000, 2200);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i] = Math.random() * 256;
      pixels.data[i + 1] = Math.random() * 256;
      pixels.data[i + 2] = Math.random() * 256;
      pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    const file = new File([await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.95))], "phone.jpg", {
      type: "image/jpeg",
    });
    const photo = await window.photo(file);
    return [file.size, photo.base64.length];
  });
  assert.ok(large[0] > 1000000 && large[1] <= 760000);
  await button(add, "Add recipe").click();
  await add.getByLabel("Recipe title").fill("Grandpa’s cake");
  await button(add, "Save draft").click();
  await add.waitForFunction(() => window.capture?.draft);
  assert.equal(await add.evaluate(() => window.capture.capture.kcal), null);
  await button(add, "Add recipe").click();
  await button(add, "Paste").click();
  await add
    .getByLabel(/Paste the whole recipe/)
    .fill(
      "Apple coﬀee cake\nServes 4\nIngredients\n1 ½ cups flour\n1 apple\nSalt to taste\nMethod\nSlice the apple.\nRest for 1 hour 30 minutes.",
    );
  await button(add, "Read pasted text").click();
  assert.equal(await add.getByLabel("Quantity 1").inputValue(), "1.5");
  assert.equal(
    await add
      .getByLabel(/Timer \(sec\)/)
      .last()
      .inputValue(),
    "5400",
  );
  await add.getByLabel("Ingredient 2", { exact: true }).fill("green apple");
  await add.getByLabel("Family recipe").check();
  await add.getByLabel(/Paste or type steps/).fill("Let cool.");
  await capture(add, "review");
  await button(add, "Save draft").click();
  await add.waitForFunction(() => window.capture?.capture.origin === "family");
  const edited = await add.evaluate(() => window.capture.capture);
  assert.equal(edited.ingredients[1].name, "green apple");
  assert.equal(edited.steps[2].text, "Let cool.");
  assert.equal(edited.ingredients[2].amount_kind, "to taste");
  assert.equal(edited.servings, 4);
  assert.ok(edited.source_text.includes("1 apple"));
  await add.close();
  console.log(
    "Passed capture review, title-only draft, raw text, timer and " +
      large.join(" bytes to ") +
      " encoded bytes photo check",
  );
  assert.deepEqual(errors, []);
  console.log("Passed layout, plan choice and privacy checks from 320 to 1440 px");
} finally {
  await browser.close();
}

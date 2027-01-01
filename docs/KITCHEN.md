# Cooking, recovery and upgrades

## Try one dinner

Start with an empty test household. Set your timezone under **Profile** and load the starter collection from **Recipes**.

1. Open **Chicken stir-fry with brown rice**. Compare Recipe with Flow. In the original single portion, the sauce is split across two steps. Change the batch to two portions. The total should be 4 tbsp soy sauce, with 2 tbsp in each of the two steps. The original source remains available.
2. Use **Plan** on the recipe to schedule dinner for today. Prepare two portions, eat one and save one. Give the cook a name if useful. Reopen it from the calendar. The date and meal should match, and the amount on Shop should reflect the full batch.
3. Pick an action in **Flow** and select **Cook from here**. Try a named timer. Go back to the overview, then resume. Check the amount in the step against the full ingredient list.
4. Complete the meal once. Set the actual yield to two, record one portion, and plan tomorrow's leftover lunch. Add a short note. If your household has automatic pantry deductions enabled, check the matches and any quantities Hestia could not reconcile.
5. Open the lunch. It should refer back to that batch. **Mark eaten** uses the prepared food. It adds no demand to Shop and makes no second ingredient deduction. A separate batch starts a new cooking session.

For another pair of examples, try the baked salmon to review parallel preparation and the chili to compare a multi-portion recipe with a single portion. Review package sizes, timing and quantities before cooking. Ingredient matching and household warnings depend on the information entered and can miss conflicts. Check labels and original sources yourself.

## How a recipe becomes a Flow

The editable method is the reference for the chart. Each ingredient and step has an ID. Connections use these IDs so that editing a label keeps the step connected. A change to the ingredients, yield or method may put the chart back into review. Earlier versions remain available in **Source and versions**.

- **Add recipe** takes a link, pasted text, a photo, manual entries or an optional AI suggestion. Supply just a title or source and save a draft to return later. Link import reads Recipe JSON-LD first, offers a choice on pages with several recipes, and allows an explicit fallback. Keep the original text or a compressed image separately from your edits.
- **Link ingredients and steps** opens a draft. Check suggested links against the source. For each input, choose the whole amount, an explicit quantity, a fraction, the remaining amount, or wording such as “to taste”. Mark optional inputs appropriately. Only link a quantity in the method to the literal food measure it represents. The app keeps unlinked wording as written.
- Distinguish **Use result** from **Wait for it** and **Independent**. A bowl of dressing is an input to the salad. A vacant pan is a reason to wait. Give each result a short name. Save an unfinished draft or confirm the map after reviewing it. Unresolved quantities, missing required links and broken dependencies keep the original method available.
- **Automatic** chooses the table or the vertical layout based on space. **Across** forces the ingredient-to-result table inspired by Cooking for Engineers. **Down** lists each step with its inputs, dependencies and output. Column width expresses order. Use the times printed on the actions for estimates.
- **Pin dish** can keep two dishes available as you move between them. For **Cook together**, enter durations, attention and equipment under Edit flow, then choose a serving time. Use the same tool name on both recipes and type `None` for steps that do not use equipment. The estimate reserves one cook, a minute of setup at the start of a hands-free step (or the full step if shorter), and each named tool. Missing details keep the schedule in review. Adjust for your actual kitchen.

New starters use reviewed maps and explicit yields. The chili makes four portions. The other eleven starters make one each. A familiar title alone never replaces an existing household recipe. Older, unchanged starter copies can offer **Adopt starter yield and flow**. Review changes before using that action.

## Planning and shopping

Use **Choose dinner** when you want a few choices for the week without committing to dates. Each choice has a batch size and an option to include it in the list. Scheduling moves that choice onto the calendar. In the optional generation preview, review the dates, meal slots and individual choices. Filling gaps keeps existing plans.

Set **Usually stocked** for things you assume you have. List exceptions under **Never add to shopping list**. For measured stock, use units compatible with the recipe, expiry dates where useful, and package sizes when applicable. If Hestia cannot confidently compare the units or the recipe just says “to taste”, review the item. Actual purchases and the manual inventory editor let you correct counts.

Shop can show a rolling seven days or a plan week. Batch ingredients count once. To change your mind about a skipped meal, choose **Undo skip**. For leftovers, Hestia checks that the portions are still available. A cooked meal and its leftover lunches add no further demand. When a list changes after it was saved, review skipped offline changes against the current items. Starting a new trip resets shopping progress. Check the selected Kroger store, matched product, package count and missing matches before sending anything. Checkout remains with the retailer.

## Offline use

1. Visit the app online over HTTPS or localhost. Choose **Keep offline** on a recipe and wait for **Ready offline**. In Shop, choose **Save for offline**. Open the saved copy once while connected.
2. Open the saved reader at `/offline-cook.html` or the saved list at `/offline-shopping.html`. Reopen the same browser or installed app that made the copy. A cold launch of an app page can fall back to the saved-reader picker.
3. Recipe, Flow, Cook, checks, step selection and timer state work locally. Timers calculate remaining time from their saved end times. The operating system may suspend alerts or remove data. Keep a separate kitchen timer when timing matters.
4. Finishing offline queues a review. Once connected, use **Review online**, verify portions and save. Retry an interrupted save without creating a new batch. Shopping checkoffs sync when the list reconnects.

Progress lives in this browser, scoped to the account. Saved dishes have a compact ingredient and method snapshot. Source scans, dish photos, profile settings, recipe notes and nutrition history stay out of the reader snapshot. Pending saves can contain meal details and a note. On a shared device, wait for pending changes to sync and then sign out. Clearing site data or signing out discards local progress. Browser storage is unsuitable as the only copy of a recipe.

## Exports and recovery

Choose **Source and versions** on a recipe for a readable Markdown copy. It omits saved notes and household data. Check the actual wording and source link before sharing. For a portable library, open **Profile → Recipe archive**.

1. Select **Prepare archive**. By default, include the current versions of owned recipes and saved starter recipes, ingredients and method, reviewed or draft maps, yields, recipe nutrition with provenance, sources, original scans and available dish images. Choose recipe notes individually. Notes on a cooking event are separate.
2. External images remain links unless you explicitly request them. This option contacts the linked websites. A linked or older hosted image that is inaccessible, unsupported or larger than 1,740,000 bytes may remain a link. Check the export notices. A link can break if the host disappears. Keep a separate copy of important originals.
3. Save the version 1 JSON Lines file somewhere you trust. It is readable text and may contain photos, personal annotations or private source links. Each recipe entry can be at most 3,800,000 UTF-8 bytes. On large collections, ensure there is sufficient memory for the download.
4. In a fresh test account on a migrated instance, select the file. The reader checks its version, recipe IDs, record structure, ingredient and step references, and final count before restoring. These checks detect many malformed or incomplete files. They do not authenticate the file. Check the reported recipe, photo, scan, link and note counts.
5. Select **Restore copies**. Each recipe is restored as a private copy in its own transaction. Retry an interrupted import with the **same file and account**. The receipt for each completed entry prevents duplicates. A newly generated archive has a different ID and creates another set of copies.
6. Compare one edited recipe, one starter, one scan and one photo with the source account. Verify that only the requested notes arrived. Open Flow and double the portion count. Test an interruption and a retry before relying on a backup.

Photos added to saved steps are private. They save immediately, stay attached when you reorder steps, and travel with the recipe in the archive. Deleting a step removes its photo.

The archive excludes prior revisions, drafts, ratings, family settings, private coaching, cooking logs, meal plans, shopping and inventory. For a full recovery, keep backups of Postgres, Supabase Storage objects, configuration and service settings. Rehearse restoring those separately.

## Upgrading

Use an isolated project with sample data for the first pass. Take a database and Storage backup, record the running code version and check that recovery works. Confirm the last applied migration. If the project is older than `20261106215115_restrict_legacy_plan_rpc.sql`, apply the intervening migrations first. Avoid mixed application versions writing meals during the upgrade.

Apply the following files from [supabase/migrations](../supabase/migrations) exactly once, in order, using your normal migration runner.

| File | What to verify |
| --- | --- |
| `20261215000100_kitchen.sql` | IDs and version history, original yields preserved, batch amounts and portions |
| `20261215000200_appearance.sql` | System appearance, Dusk default and optional Inventory shortcut |
| `20261215000300_capture.sql` | Private drafts and original scans |
| `20261215000400_archive.sql` | Private dish and step photos, export index, restore receipts |
| `20261215000500_library.sql` | Search, pantry filters and household library |
| `20261215000600_shopping.sql` | Flexible dinners, dated demand, checkoffs and extras |
| `20261215000700_portions.sql` | Prepared food, frozen portions, reservations and historical quantities |
| `20261215000800_dinner.sql` | Candidate selection for dinner suggestions |
| `20261215000900_plan_identity.sql` | Meal identity, historical plan and log cards, portion checks when moving or replacing meals |
| `20261231000100_checkoff_order.sql` | Offline checkoffs from two phones, where the newest one wins even if its phone syncs first |

Build and run the matching code. Verify two accounts separately. Existing households start on System even if the old dark-mode boolean had a value. Charcoal becomes Dusk. Other selected accents are retained. Check the yield of older recipes before resizing their portions. Unconfirmed yields and handwritten sources deserve a side-by-side check. Batches without a recorded recipe version cannot recreate an earlier recipe that was already overwritten.

If a migration or smoke test fails, stop writes, record the failing migration and inspect what committed. Recover with the paired app version and corresponding data backup or test a forward fix in isolation. Reverting the code alone leaves the schema and data changes in place.

## Release checks

Run the commands under [Development and checks](../README.md#development-and-checks). For the signed-in pass, use an isolated instance with its own email sink. Use two synthetic accounts and skip paid providers unless testing them deliberately.

- Follow the dinner above from Plan and from Today. Look for a single batch, one inventory deduction and a lunch from the same batch. Try a repeated save, an edit on another tab, an interrupted request and undo. Change the current recipe after dinner and recheck lunch.
- Use a household in a different timezone from the device around midnight. Cross a week boundary. Navigate back and forward and check Friday dinner is still Friday dinner.
- Test Recipe, Flow and Cook with a small phone, landscape, large system text, a keyboard and a screen reader. Reach the final controls with a thumb. Test System with both OS settings, then Light and Dark after reload. Verify accent fills match. Print one full recipe and a long 4 × 6 card set on a real printer.
- Start and pause two named timers, close and reopen the app, disconnect, finish offline and reconnect to review. Check sign-out on a shared device. Reopen an old list after a trip changes.
- Test a page with multiple recipes, pasted fractions, a low-quality scan, and a text-only recipe that says “reserve half”. Check the original, the draft, the edited version and the portable copy. Confirm missing data stays visible.
- Check an excluded ingredient, a quantity shortfall, an unknown unit, an expired item and a package-size conversion. Review a cart preview with an unmatched product and a price change. Sending a cart and placing an order are separate decisions.
- For device measurements enable **Profile → Performance on this device**, try the core paths, then inspect event counts and median timings. Up to 150 numeric samples stay in the browser. Disabling the option or signing out clears them. Compare repeated cold and warm visits on the same device and network. `npm run measure:entry` reports compressed build files, which measure code weight separately from loading time.

### Kitchen trial

Ask both an occasional and an experienced cook to try the stir-fry, a simple breakfast and a dish with a reserved component at original and double yield. Alternate the starting view. Pause halfway, resume later, then hand one dish to a second cook. Record any wrong amounts, time to find the next step, backtracking, timer confusion and which view they choose on the next attempt. Test a divided ingredient and a preparation that uses the same pan twice. Treat an incorrect quantity, duplicate deduction or lost meal as a release blocker. Leave ambiguous mappings in review until the original wording has been checked.

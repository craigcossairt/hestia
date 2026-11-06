# Household workflow upgrade

Apply the new database migrations before deploying this application version:

1. supabase/migrations/0025_recipe_library_search.sql
2. supabase/migrations/20261106000000_household_integrity.sql
3. supabase/migrations/20261106215115_restrict_legacy_plan_rpc.sql

Both assume the previous migrations have already been applied. For a fresh installation, apply every migration in filename order. The final migration deliberately repairs the quota function after the historical completion migrations.

## Existing households

Open **Me > Household preferences** and choose your timezone (or use the device timezone). Existing accounts default to UTC; new onboarding records the browser timezone. Calendar dates remain dates, while meal timestamps use household-local day boundaries, including daylight saving changes.

Nutrition tracking is optional. Planning-only onboarding saves no invented measurements or targets. Completing body setup and recomputing targets enables nutrition tracking. Unknown nutrition is stored as null, displayed as unknown, and excluded from complete-day averages.

**Mark eaten** records nutrition and consumes an available cooked portion; it never consumes raw ingredients. **Finish cooking > Save cooking** records the batch and optionally who ate. When the existing inventory-tracking preference in Me is enabled, raw ingredients are consumed once per batch. Unmatched ingredients are reported for manual review. Undoing an eaten log restores cooked portions, not raw ingredients.

Old logged meals are not converted into cooked batches automatically. New leftover logging requires a recorded source batch, so legacy leftovers may require reviewing the original cooking entry first.

## Offline shopping

From Shop, explicitly save a shopping list before going offline. The public offline page displays only that saved shopping snapshot, never private server-rendered pages. Checkoffs queue locally; reconnect and sync to write them to the same signed-in household.

Signing out, changing accounts, or clearing the offline list removes the snapshot. Old service-worker page caches are removed on activation. An account epoch prevents late responses from repopulating data after logout. Do not save an offline list on a shared browser unless you intend to keep it there until logout/clear.

## Private deployments and AI

SIGNUP_ALLOWLIST now applies to application authentication and API access, including alternate OTP/callback paths and cron recipients. To prevent outsiders from creating Auth accounts at all, also disable public Supabase signup and invite allowed users, or configure a Supabase signup hook. The application cannot enforce a server environment allowlist inside Supabase Auth itself.

AI quota failures return a retryable failure instead of unlimited access. Image generation also consumes quota. The cron route validates CRON_SECRET without requiring a browser cookie.

Recipe imports accept public HTTP(S) destinations with bounded responses and revalidated redirects. Private/local network imports are intentionally rejected.

## Saves and performance

Plan replacement/refinement is one transaction. Retries reuse request IDs, and database failures leave the previous plan intact. Recipe photos are optional work after the saved response; failures retain placeholders and do not invalidate the plan. A provider timeout can still prevent photos from finishing.

Shopping content renders before optional prices. Price lookups are bounded and preserve partial successes. Recipe search filters the full library before pagination; the pantry filter is named Mostly in stock because it matches ingredient presence, not exact quantities.

## Local verification

- npm run check: TypeScript, ESLint, and Node regression tests (Node 24+).
- npm run build: production build; configured Google fonts require network access.
- scripts/test-migrations.sh: **disposable PostgreSQL only**. Creates minimal Auth/Storage stubs, applies all migrations, and runs transaction/RLS/search/spend assertions. Never run its bootstrap against a live Supabase database.
- .github/workflows/check.yml: runs application checks/build and disposable PostgreSQL checks on pushes and pull requests.

The database tests validate SQL behavior and RLS in PostgreSQL, not the hosted Supabase Auth/Storage services. Interactive device/browser checks, real OTP, AI providers, Kroger OAuth, and the deployed service-worker upgrade remain deployment smoke checks.

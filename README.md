# Hestia

Hestia is a personal, self-hosted meal planner and cookbook. It takes its name from the Greek goddess of the hearth. The idea is simple. Save a recipe in your own words, decide how much to make, buy what you need, then cook from the same plan.

The hosted instance is private to the author's family. You can run your own under the [MIT license](./LICENSE). Hestia treats one signed-in account as one household. Family profiles describe the people eating. Separate accounts have their own recipes, plans and lists.

## At the kitchen counter

- **Today** shows the household's local date, dinner ideas, planned meals and logging. You can use Hestia without entering body measurements or enabling nutrition targets.
- **Recipes** supports drafts, typed and pasted recipes, links, private photos, bookmarks, ratings, search and 12 starters. Pages with structured recipe data can import without a model. Review ingredients, quantities, yield and the full method before saving.
- **Flow** opens first. It puts ingredients beside the steps that use them. Read across on a wide display or follow the branches on a phone. Unreviewed recipes show their original method with a link to the editor. Recipe, Cook and print use the same quantities.
- **Plan** lets you choose up to four dinners before assigning days, schedule full weeks, and specify portions for now and later. Optional generation has a preview.
- **Shop** combines demand from the plan and included flexible dinners with inventory, staples and your shopping preferences. Check off items by aisle, add extras, save a trip offline or review matched Kroger packages.
- **Inventory** keeps pantry, fridge and freezer stock plus prepared portions. After cooking, log portions, freeze some, or reserve lunch from the same batch.
- **Profile** controls appearance, timezone, nutrition, shopping preferences, integrations, recipe archives and optional local timing measurements. The mobile navigation puts Profile under **More**.

### Reading and appearance

Dusk pairs Fraunces recipe headings and method text with Inter controls and tabular numbers. Regular is the default text size. Use your device's larger text or browser zoom if useful. The **System** setting follows the device, including changes while Hestia is open. **Light** and **Dark** override it for this account. Switch from the sidebar, **More**, or **Profile → Appearance**. Peach and coral stay the same in both modes. Backgrounds, borders and foreground text adjust for contrast. You can also pin Inventory on the mobile bar.

See the [kitchen guide](./docs/KITCHEN.md) for a two-portion walkthrough, Flow grammar, offline use, restore checks, testing and upgrade notes.

## Run your own copy

Use Node.js 24 or later, npm, and a Supabase project with Auth, Postgres and Storage. The app uses the Next.js 16 App Router, React 19, TypeScript and Tailwind CSS 4. See [package.json](./package.json) and [package-lock.json](./package-lock.json) for the current versions. No model or store account is required to start.

1. Clone and install the locked dependencies.

   ```sh
   git clone https://github.com/craigcossairt/hestia.git
   cd hestia
   npm ci
   ```

2. On an empty Supabase project apply every file under [supabase/migrations](./supabase/migrations) in filename order. For a local project initialized with the Supabase CLI, `supabase start` applies migrations on first setup. On an existing installation, read [Upgrading](./docs/KITCHEN.md#upgrading) first.
3. Enable Supabase email sign-in. Use the app origin as the Site URL. Configure **both** the confirmation email for new users and the magic link or OTP email for returning users to contain the sign-in code. A link-only template will leave a user waiting at the code form. See [Supabase passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless).

   ```html
   <p>Your Hestia sign-in code is <strong>{{ .Token }}</strong>.</p>
   ```

4. Copy [.env.local.example](./.env.local.example) to `.env.local`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the project API URL and its publishable or legacy anon key. Only use public configuration in `NEXT_PUBLIC_` variables. Set `NEXT_PUBLIC_APP_URL` to the external origin when using a reverse proxy. Restart after changing environment variables. Rebuild production assets after public configuration changes.
5. Run `npm run dev`, open [localhost](http://localhost:3000), and enter the code from your email. On the first screen, **Plan meals for my household** skips body and target setup. Check the timezone. Go to **Recipes → Load 12 starter recipes**. For a quick trial, open **Chicken stir-fry with brown rice**.
6. To run a production build use `npm run build` and `npm start`. Configure the same environment on the deployment host before building. Use HTTPS outside localhost so that the service worker can install. A browser needs one successful online visit before it can open saved content offline.

### Private households

Set `SIGNUP_ALLOWLIST` to a comma-separated list of email addresses. Blank or unset allows open sign-up. For an invite-only project, also configure sign-ups in Supabase Auth and invite the intended accounts. The application allowlist and Auth settings operate separately.

For demonstrations, use a separate project and fictional household. The starter button works in the signed-in app without an administrative key. Keep real household and test data separate.

## Optional services

Enable a service only if you're comfortable sending the corresponding inputs to it. URL import contacts the source website. Photo transcription sends the prepared scan to the model provider when you select **Transcribe with AI**. Generated plans, suggestions and coaching may use household preferences and food history. You can read pasted text, edit a recipe, use Flow, shop and record meals with the model keys unset.

| Feature | Server configuration |
| --- | --- |
| AI via xAI, the default | `AI_PROVIDER=xai` and `XAI_API_KEY` |
| AI via OpenAI | `AI_PROVIDER=openai` and `OPENAI_API_KEY` |
| AI via Anthropic | `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` |
| AI via Google | `AI_PROVIDER=google` and `GOOGLE_GENERATIVE_AI_API_KEY` |
| AI via Vercel AI Gateway | `AI_PROVIDER=gateway` and `AI_GATEWAY_API_KEY`. Leave `XAI_API_KEY` unset to use the gateway. |
| Food photos | Optional `PEXELS_API_KEY`. Wikimedia Commons search works without a key. AI images require an image-capable provider. |
| USDA lookup | `USDA_API_KEY` |
| Kroger prices and cart | `KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET`. Register `/api/kroger/oauth/callback` under the exact app origin. Users select a store and connect their own account for cart access. |
| Scheduled daily insights | A model provider, `CRON_SECRET` and a server-only `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY`. [vercel.json](./vercel.json) declares a daily call at 14:00 UTC. Omit that schedule from deployments that will never run it. |

[Provider defaults](./lib/ai/provider.ts) are configurable with `AI_MODEL_FAST`, `AI_MODEL_BULK`, `AI_MODEL_VISION` and `AI_MODEL_IMAGE`. Check current provider availability and pricing for your account. Set `AI_DISABLE_SEARCH=true` to turn off automatic xAI search. `AI_DAILY_LIMIT_PER_USER` accepts a positive integer. The default is 100 counted requests per database day. A request can lead to multiple provider calls, and scheduled insights are separate. Use provider-side billing controls for spending limits.

### Storage and backup

New user-uploaded dish photos and original scans are private to the account. Older public Storage objects, generated photos in the public recipe photo bucket and third-party image links keep their existing visibility. See [exports and recovery](./docs/KITCHEN.md#exports-and-recovery) before moving data. Keep a database and storage backup for the whole installation.

## Development and checks

- `npm run check` runs TypeScript, ESLint and the Node tests.
- `npx playwright install chromium` installs the test browser. `npm run test:ui` exercises the actual components, print layout and offline reader in Chromium with fixtures. It uses simulated server actions and store products. Set `HESTIA_UI_OUTPUT` to a directory to keep screenshots. For extra browser coverage install `npx playwright install webkit firefox` and set `HESTIA_UI_BROWSER` to `webkit` or `firefox` for another run. The service worker network test and PDF page count run in Chromium.
- `npm run test:tear` runs the real offline shopping sync through 200 random orders of checkoffs, dropouts and reconnects on two phones. It needs [Bun](https://bun.sh). It reports one known bug: a phone that syncs late can overwrite a newer checkoff from another phone.
- `docker pull postgres:17-alpine` prepares the local image for `npm run test:db`. The runner uses two temporary containers, synthetic accounts, minimal Auth and Storage fixtures, the actual migrations and SQL tests. It checks a restore across instances and follows a dinner through lunch. It never connects to a configured Supabase project.
- `npm run build` also builds the offline reader. Run `npm run measure:entry` after a successful production build to compare initial route JavaScript. In development, `npm run offline` refreshes the standalone reader after changes to its dependencies.
- `/dev/ds` shows the design primitives. The [release checklist](./docs/KITCHEN.md#release-checks) covers the signed-in paths that the fixture suites cannot verify.

The app router and server actions live in [app](./app), interactive controls in [components](./components), and shared rules in [lib](./lib). [offline/reader.tsx](./offline/reader.tsx) reuses the cooking rules. Database changes live in ordered [migrations](./supabase/migrations). Read the relevant installed Next.js guide under `node_modules/next/dist/docs/` before changing framework code.

## Contributing and license

This is a personal project. Please open an issue before starting a contribution. See [CONTRIBUTING.md](./CONTRIBUTING.md), [SECURITY.md](./SECURITY.md) and the [MIT license](./LICENSE). You're welcome to use the name Hestia for a fork, though a distinct name can help people recognize your project.

## Support Hestia

<a href="https://ko-fi.com/craigcossairt"><img src="./docs/ko-fi.avif" width="180" alt="Support Hestia on Ko-fi"></a>

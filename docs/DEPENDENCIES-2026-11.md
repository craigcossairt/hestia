# Dependency review - 2026-11-06

This review applies to the application source and dependency update prepared on 2026-11-06. The checks below were completed before committing and deploying this release. GitHub publication is a separate step from the direct Vercel deployment.

## Updates

- Next.js and eslint-config-next: 16.2.11 to 16.4.5.
- React and React DOM: 19.2.4 to 19.3.1.
- PDF.js: 5.7.284 to 6.5.438. Receipt extraction keeps the supported text API and now destroys its loading task on success or failure.
- AI SDK: 6.0.174 to 6.0.324, with compatible provider and React adapters updated together.
- Supabase JS: 2.105.1 to 2.119.0; SSR: 0.10.2 to 0.10.3. Both remain exactly pinned.
- Updated Zod, Tailwind, icons, barcode packages, Zustand, type definitions, and transitive dependencies within compatible version lines.
- Removed unused next-pwa, sortable, and React Query packages and the orphan Query provider. The application uses its own service worker.
- Removed the old override collection; the refreshed graph no longer needs those forced resolutions. Declared provider-utils and Sharp directly because application/tooling source imports them.
- Standardized on Node 24 in package engines, .nvmrc, type definitions, and CI, matching the existing Vercel runtime. The resolved barcode library requires Node 24.

## Security and deferred migrations

The initial npm audit reported 38 findings: 1 critical, 13 high, 8 moderate, and 16 low. After the update, 8 moderate findings remain, all propagated from one development-only minimatch advisory through typescript-eslint and eslint-config-next. No high or critical findings remain. Audit totals are vulnerable dependency records, not distinct advisories.

The current typescript-eslint release requests minimatch ^10.2.2; the advisory is fixed in 11.0.1. Do not force npm audit fix --force: its suggested resolution downgrades eslint-config-next to 15.x. Revisit when upstream supports the patched major. This development-only issue affects processing untrusted glob patterns and is not included in the production dependency audit.

- Retain ESLint 9 because the import, accessibility, and React plugins do not yet support ESLint 10. ESLint 9 is deprecated upstream; migrate when the complete lint stack supports 10.
- Retain TypeScript 5, AI SDK 6, and Supabase SSR 0.10; their next major/minor API migrations need separate review and integration checks.
- PDF.js 6 raises browser support requirements. Receipt imports now use the compatibility build and matching worker, providing missing typed-array helpers. Test receipt import on the household's actual browsers before a new deployment.

References: [Next.js release](https://github.com/vercel/next.js/releases/tag/v16.4.5), [PDF.js advisory](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j), [minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249).

## Update management

.github/dependabot.yml schedules weekly npm and GitHub Actions updates, groups related framework/SDK updates, and groups security updates separately. Major npm upgrades remain separate review items. CI now runs npm run audit, failing on high or critical findings, alongside application and database checks.

GitHub main at a3288d93d94dbbd3c18222147f472cd5dd07098a differs from this working tree. Its existing Dependabot PR [#52](https://github.com/craigcossairt/hestia/pull/52) updates ws only to 8.21.0 and has checks from May. It was reviewed and left open: merging it would not apply this update set, and closing it before publishing a replacement would leave the remote fix unaddressed. GitHub security alerts will continue reflecting remote manifests until the updated source is published. No alerts were dismissed.

## Verification

Passed under Node 24.22.2:

- Clean npm ci installation.
- TypeScript and ESLint with zero lint warnings; full-document OAuth redirects have narrowly documented exceptions to the new navigation rule.
- All 43 existing regression tests.
- Next.js 16.4.5 production build, including the PDF compatibility bundle.
- Repeated PDF receipt text extraction, malformed PDF rejection, and loading-task cleanup using PDF.js 6.5.438's compatibility build in Node.
- Sharp native PNG encoding and decoding.
- npm audit --omit=dev: zero vulnerabilities.
- Dependabot/CI YAML parsing and git diff --check.

Browser PDF import, barcode scanning, live AI providers, and authenticated integrations were not exercised. The Node PDF check does not verify browser worker delivery from the CDN.

# Maidstone Pizza — working notes for Claude

Ordering platform for a pizza takeaway in Maidstone, Kent: customer web, admin, kitchen display, API, iOS/Android. Full design in `docs/ARCHITECTURE.md`. Read it before making structural changes.

**Current state (2026-11-15):** Phases 1 to 6 and 8 code complete (the owner chose to build the app before Phase 7). Phase 8 adds the Expo SDK 58 app in `apps/mobile` (menu, items with allergens, basket, server-priced checkout with offers, Stripe payment sheet or the simulator, tracking, push notifications, saved orders, email sign-in) plus the API side: orders record their channel (`web` or `app`), and the app's Expo push token is kept per order (`order_push_tokens`) and used for status messages through Expo's push service (`apps/api/src/push.ts`). All migrations through `20261119090000_push_tokens.sql` are applied to the dev database (2026-11-15); all 196 database tests pass against it. The app bundle compiles for iOS and Android (`expo export`, 2026-11-15) but has never run on a device: there is no Expo account, Apple or Google developer account, Firebase project or Stripe account yet (all listed in `docs/MOBILE.md`). The repo's OneDrive folder blocks Metro locally (see Environment notes), so the app must be run from a copy outside OneDrive. Not built: social sign-in, saved cards, address lookup, phone order entry, staff email invites, per-channel prices, loyalty, ticket printer, aggregator adapters (Phase 7), checkout rate limiting, E2E tests. Shop hours, zones and fees are still placeholders until the owner enters them in Shop settings. Dev Supabase project is in Ireland (`eu-west-1`); staging and production must be London. Still open from Phase 1: Git remote, Vercel preview deploy. Menu owner decisions: `docs/MENU_IMPORT_NOTES.md` (allergens block launch). Next: Phase 7 (delivery platform adapters), then Phase 9. Update this line at the end of every phase.

## Fixed decisions (ask before changing)

Supabase (London, `eu-west-2`) · Vercel (`lhr1`) · Stripe · Expo · pnpm + Turborepo · TypeScript strict · Hono API in `apps/api`.

## Rules

- **Money is integer pence.** Never floats. Format only at the UI edge.
- **The server is the price authority.** All pricing goes through `packages/pricing`; `apps/api` recomputes at checkout and never trusts client totals.
- **Orders leave `PENDING_PAYMENT` only in the verified Stripe webhook.**
- **Order status changes go through the state machine** (`packages/types` transition table + Postgres guard trigger). Keep the two in sync; a test enforces it.
- **RLS on every table**, with a pgTAP test for each policy. A migration adding a table without RLS and tests is incomplete.
- **Service-role key, Stripe secret key, webhook and channel secrets exist only in `apps/api`.** Never import them into `web`, `admin`, `kitchen`, `mobile` or any `packages/*` used by clients.
- **No secrets in the repo.** Add every new variable to the app's `.env.example` and its zod env schema.
- **Never write third-party API details from memory.** Read current official docs first (Supabase, Stripe, Vercel, Expo, delivery platforms). Where credentials are missing, code against an interface and a mock, and leave `TODO(credentials)`.
- **Never guess business data** (prices, allergens, hours, fees). Ask, or record the gap in `docs/MENU_IMPORT_NOTES.md`.
- **Logo:** use `assets/brand/maidstone-pizza-logo.png` exactly as supplied. Generate derivatives with the script; never redraw or recolour.
- Allergen data must flow through to menu, checkout, order snapshot and kitchen ticket.
- Schema changes are new migration files; never edit an applied migration.
- User-facing strings go through the i18n helper (English only for now).
- Accessibility: WCAG 2.2 AA, visible focus, respect `prefers-reduced-motion`.

## Conventions

- Files `kebab-case`, React components `PascalCase`, DB identifiers `snake_case`.
- zod schemas live in `packages/validation` and are the source for API contracts and form validation.
- Shared code goes in `packages/*`; apps never import from other apps.
- Tests sit next to the code as `*.test.ts`; DB tests in `supabase/tests`; E2E in `apps/web/e2e`.
- Conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`), one logical change each. Commit at the end of each working step; never commit a broken build.

## Commands

All exist in the root `package.json` unless marked planned.

```
pnpm install              install everything
pnpm dev                  run web, admin, kitchen and api together
pnpm lint | typecheck | test | build
pnpm check:secrets        fail if server secrets are referenced by client code or committed
pnpm db:start             supabase start (needs Docker; not available on this machine)
pnpm db:push              apply migrations to the linked Supabase project
pnpm db:test              pgTAP RLS and state-machine tests (needs Docker; used in CI)
pnpm db:test:remote       same tests against the linked dev project, no Docker; always rolled back
pnpm db:types             regenerate packages/types from the database
pnpm db:test:remote --pending   dry-run unpushed migrations plus all tests, rolled back
pnpm brand:assets         generate icons, splash, OG image from the logo
pnpm menu:import          capture the source menu into data/menu.source.json
pnpm menu:build           build data/menu.seed.json from the capture and data/menu.overrides.json
pnpm menu:seed            load the seed into the database (adds missing rows only; --overwrite, --dry-run)
```

Planned: `pnpm test:e2e` (Phase 3), `pnpm simulate:order` (Phase 7).

App: `pnpm --filter @mp/mobile dev | typecheck | lint | test`; builds with `npx eas-cli@latest build` from `apps/mobile` (docs/MOBILE.md).

Builds and `next dev` need the four `NEXT_PUBLIC_*` variables set (placeholders are fine for a build; see `.github/workflows/ci.yml`).

## Client decisions (2026-11-10)

- Repo stays in its current OneDrive folder (client choice). Expect slow installs and turbo runs (2 to 4 minutes for a full check).
- No Docker: develop against a cloud dev Supabase project.
- Defaults accepted, all placeholders to be confirmed before launch: delivery to ME14/ME15/ME16, £2.50 fee, £12 minimum, own drivers; no alcohol; cards + Apple Pay + Google Pay, cash built but off; hours 4pm to 11pm daily; one tablet/monitor in the kitchen, no printer; free tiers while building; add a Pastas page.
- No domain yet; placeholder `maidstonepizza.co.uk`.

## End-of-phase checklist

Lint, typecheck and tests green → docs updated → commit → short summary to the client: done, next, blocked.

## Environment notes

- Windows 11, PowerShell primary; Git Bash available. Node 25, pnpm 12, Supabase CLI 3.1.
- No Docker or WSL on this machine as of 2026-11-10, so the local Supabase stack cannot run here. Supabase CLI 3 targets the local stack by default: pass `--remote` for the linked project (the `db:*` scripts already do). The CLI labels the dev project "production"; that is just its wording for any hosted project.
- Pushing migrations to the hosted database is blocked for Claude by the permission system; the owner runs `pnpm db:push` (add `--yes`).
- pnpm enforces a minimum release age on dependencies. If install rejects a just-published package, pin an older version; do not relax the policy.
- typescript is pinned to 6.0.x because typescript-eslint does not support 7 yet.
- Supabase keys use the current names: publishable key (clients) and secret key (API only). Next.js 16 uses `proxy.ts`, not `middleware.ts`.
- Roles live in `public.user_roles`; the custom access token hook copies them into the `user_role` JWT claim. `packages/web-auth` holds the shared Next.js session and role-gate code.
- Menu: allergens are never guessed. Items carry `allergens_confirmed`; while false, the site says so and points the customer to the shop. Staff menu writes go through the API acting as the signed-in user (their token, not the secret key), so RLS and the audit log apply.
- Supabase grants anon and authenticated full table rights by default: every new table must `revoke all` first, then grant back what is needed.
- Database tests must not assume an empty database; count only fixture rows.
- Large multi-file bash heredocs fail on this machine; use the Write tool per file.
- Orders: customers have no write access to order tables. The API creates and moves orders only through the SQL functions in the orders migration (`create_order`, `transition_order`, `record_payment_event`), using the secret key. Guest order links carry a token derived from the order id (`orderToken` in `apps/api/src/checkout.ts`); it is not stored.
- Payments go through the `PaymentProvider` interface (`apps/api/src/payments.ts`). Never mark an order paid anywhere except `record_payment_event`, reached from a verified webhook.
- Kitchen: the board must never depend on Realtime alone. `kitchen:orders` is a private broadcast channel carrying only an order id and status; the screen refetches the whole board from `GET /v1/kitchen/orders` on every ping, on a timer, and on reconnect. Kitchen actions go through the API (`apps/api/src/kitchen.ts`) to SQL functions; staff have no direct write access. Rejecting a paid order refunds it automatically and falls back to a `payment_review` job.
- Promotions: the engine is pure and shared. The website's own pricing is a preview only; checkout and the basket summary take totals from `POST /v1/basket/price`, because offers can depend on facts only the server knows (usage limits, codes, first order). Usage limits are re-checked under a row lock inside `create_order` (SQLSTATE `MP001` = offer ran out). First-order and returning-customer offers need a signed-in customer. Promotion rules are stored as JSON and validated by `promotionRulesSchema` on every save and every read; a row that no longer validates is skipped and logged.
- Refunds: always through `refundOrder` (`apps/api/src/refunds.ts`), which reserves the amount with `request_refund` before calling the provider, so concurrent refunds can never exceed what was paid. `payments.refunded_pence` is still only set from the provider's webhook event (the simulator returns it straight away, carrying the running total like Stripe). A failed refund frees its amount and queues a `payment_review` job. A RECEIVED order cannot be refunded (the state machine has no RECEIVED to REFUNDED): cancel it instead.
- Admin data: `apps/api/src/admin-store.ts`. Settings and customer flags are written with the manager's token (RLS and audit apply); refunds and role changes go through SQL functions that set `app.actor_id` so the audit log names the staff member.
- App: `apps/mobile` must not import `@mp/ui` (it brings React for the web and gives the app two Reacts); design tokens come from `@mp/tokens`. Basket and item-choice rules are shared in `packages/pricing/src/choices.ts`, customer order wording in `packages/types/src/order-display.ts`. Install native packages with `expo install` from `apps/mobile`, then run `npx expo-doctor@latest`. App orders send `channel: 'app'`; the channel is declared by the client, so never use it to grant anything valuable.
- The basket lives in the browser (localStorage) and holds choices only, never prices.
- Never stop servers with a blanket `taskkill node.exe`; run them as background tasks and stop that task.
- OneDrive and Metro: on Windows, `fs.readdir` reports OneDrive-synced files as symbolic links, so Metro (the app bundler) cannot see them and `expo start`/`expo export` fail with "Unable to resolve module". Run app tooling from a `git worktree` outside OneDrive (for example in the scratchpad), after `pnpm install` there. Next.js, Node and the tests are unaffected.
- Phones cannot reach this laptop: the firewall is managed by group policy, and on Public networks (including the iPhone hotspot) local allow rules are ignored (`AllowLocalFirewallRules False`, checked 2026-11-18). Do not try to change firewall or network settings; for device testing, point the app at a deployed or tunnelled API (docs/MOBILE.md).
- PowerShell 5's `Set-Content -Encoding utf8` writes a byte-order mark, which breaks `package.json` for Metro and others. Write files with the Write tool or Node.
- Postgres regex repetition counts cannot exceed 255 (`{1,256}` is an error).

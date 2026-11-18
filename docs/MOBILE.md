# The iOS and Android app

`apps/mobile` is one Expo (React Native) app for both iPhone and Android. It uses the same API, prices, offers and accounts as the website. Everything the app does with money or orders goes through the API, which re-prices every basket and only marks an order paid from Stripe's verified webhook.

Built on Expo SDK 58 (React Native 0.88), read against Expo's docs on 2026-11-15. Expo changes a lot between versions: check the docs for the installed version before changing native code or config (`apps/mobile/AGENTS.md`).

## What it does

- **Menu:** categories, photos, prices, dietary tags, sold-out items, and pull to refresh.
- **Items:** sizes, bases, toppings with their limits, notes, and allergens. Items whose allergens are not confirmed say so and point to the shop.
- **Basket:** saved on the phone, holding choices only. It uses the same rules as the website (`packages/pricing/src/choices.ts`).
- **Checkout:** delivery or collection, postcode check, time slots, details, tip, promo code and the allergen confirmation. The total comes from the server (`POST /v1/basket/price`), so offers are exact.
- **Payment:** Stripe's payment sheet takes cards, Apple Pay and Google Pay. In test mode it uses the same payment simulator as the website.
- **Order tracking:** progress and the expected time. It refreshes every 15 seconds while open, on pull to refresh, and when a notification is tapped.
- **Notifications:** order received, accepted, ready, out for delivery, cancelled and refunded. The app asks for permission at checkout, when the reason is obvious. Saying no changes nothing else.
- **Orders:** orders placed on this phone, including as a guest, plus the account's orders from any device.
- **Account:** email and password sign-in, account creation and password reset, with the same accounts as the website. The session is kept in the phone's secure storage (iOS Keychain, Android Keystore).

Orders from the app are recorded as **App** orders, so they show separately in the admin portal and reports. App-only offers are possible, but the app declares itself, so do not use them for anything valuable.

## Running it during development

You need:

- a phone with the app's **development build** installed (see below). Expo Go cannot be used: Stripe's Apple and Google Pay and push notifications need a development build.
- `apps/mobile/.env.local`, copied from `.env.example`. On a phone, `localhost` means the phone, so set `EXPO_PUBLIC_API_URL` to your computer's network address, for example `http://192.168.1.20:8787`. The API must be running (`pnpm dev`).

Then run `pnpm --filter @mp/mobile dev`, and open the development build on the phone.

The API prints the addresses a phone can use when it starts. To check the phone can reach it, open `<EXPO_PUBLIC_API_URL>/docs` in the phone's browser. If sign-in works but the menu does not load, the phone cannot reach the API: sign-in goes straight to Supabase, but everything else goes through the API. In a development build, the menu's error message names the address it tried. API requests give up after 20 seconds.

On the client's NHS laptop the firewall is managed by IT policy. On "Public" networks, which include a phone hotspot, it ignores local allow rules, so phones cannot connect to the laptop at all. `expo start --tunnel` covers Metro only. Point `EXPO_PUBLIC_API_URL` at a deployed API (a Vercel preview) or an https tunnel instead, then restart Metro with `--clear`.

### The OneDrive folder blocks local app development

The repo sits in a OneDrive folder (a client decision; see `CLAUDE.md`). On Windows, Node lists files that OneDrive has synced as if they were links. The app's bundler (Metro) then skips them, so `expo start` and `expo export` fail with "Unable to resolve module" for files that are plainly there. The website, admin, kitchen and API are not affected.

- **Store builds are not affected:** Expo's build service works from a fresh copy of the code.
- **To run the app locally,** use a copy of the repo outside OneDrive, for example `git clone` or `git worktree add C:\dev\maidstone-pizza`, then `pnpm install` there. This is how the app's bundle was checked on 2026-11-15: it compiled for both iOS and Android.

## Accounts and settings needed before a store release

Everything marked `TODO(credentials)` in `apps/mobile` is listed here.

| What                                                                              | Why                                                       | Where it goes                                                                                    |
| --------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Expo account, then `npx eas-cli@latest init` in `apps/mobile`                     | Builds, store submission, push notifications              | `EAS_PROJECT_ID`                                                                                 |
| Apple Developer Program (yearly fee; a business enrolment needs a D-U-N-S number) | iOS builds, the App Store, Apple Pay, iOS push            | Expo asks for it during `eas build`                                                              |
| Google Play developer account (one-off fee)                                       | The Play Store                                            | Expo asks for it during `eas submit`                                                             |
| App id, for example `uk.co.maidstonepizza.app`                                    | Store identity. **Cannot change after the first release** | `APP_BUNDLE_ID`                                                                                  |
| Apple Pay merchant id, plus Stripe's Apple Pay certificate                        | Apple Pay in the payment sheet                            | `APPLE_MERCHANT_ID`; Stripe Dashboard > Settings > Apple Pay                                     |
| Google Pay production access                                                      | Google Pay outside test mode                              | Google Pay & Wallet Console; then set `testEnv` to false (`src/app/order/[id].tsx`)              |
| Firebase project: `google-services.json` and a service account key                | Push notifications on Android                             | `GOOGLE_SERVICES_FILE`; the private key is uploaded to Expo (`eas credentials`), never committed |
| Stripe account                                                                    | Real card payments                                        | API settings (`docs/DEPLOYMENT.md`); the app gets the publishable key from the API               |
| Privacy policy and support web pages                                              | Both stores require them                                  | Phase 9 legal pages                                                                              |
| Sign in with Apple and Google client ids                                          | Social sign-in (not built yet; email works)               | `docs/AUTH_SETUP.md`                                                                             |

## Building and releasing

From `apps/mobile`, using Expo's build service, so no Mac is needed:

1. `npx eas-cli@latest build --profile development --platform all` builds the development app, to install on test phones.
2. `npx eas-cli@latest build --profile preview --platform all` builds a test version of the real app, shared by link.
3. `npx eas-cli@latest build --profile production --platform all` builds the store version. Build numbers go up automatically (`eas.json`).
4. `npx eas-cli@latest submit --profile production --platform all` sends it to the App Store and Google Play.

Set each environment's `EXPO_PUBLIC_*` values (API address, Supabase project) as Expo environment variables, or in `.env` files uploaded with the build. They are public values; no secret ever goes in the app.

Store listings need screenshots, a description, an age rating, the privacy policy address, and Apple's privacy questionnaire. The app collects name, email, phone, address, order history and a push token, all to provide the service; card details go to Stripe only.

## How notifications work

1. At checkout the app asks for permission and gets an Expo push token. The token is sent with the order.
2. The API keeps the token against that order only (`order_push_tokens`, written by the API and readable by no one else).
3. When the order is paid, and when the kitchen or a manager moves it on, the API queues a short message. It is sent through Expo's push service (`apps/api/src/push.ts`), with retries from the job queue.
4. The messages carry the order number and status only, because lock screens are public. Tapping one opens the order.
5. If Expo says the phone no longer has the app, the token is deleted.

`EXPO_ACCESS_TOKEN` in the API is needed only if "enhanced push security" is switched on for the Expo project.

## Not built yet

- Sign in with Apple and Google, and magic links (email and password work).
- Saved cards (Stripe customer records).
- Address lookup (as on the website).
- A dark theme.
- Automated UI tests on real devices. The shared logic is unit tested, and the bundle is checked by `expo export`.

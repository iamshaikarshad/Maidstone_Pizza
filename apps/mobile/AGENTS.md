# apps/mobile: notes for coding agents

The Maidstone Pizza customer app (Expo SDK 58, Expo Router). Project rules live in the root `CLAUDE.md`; app details in `docs/MOBILE.md`.

## Expo changes every version: read the docs, not memory

Before writing code that touches an Expo, EAS or React Native API, check the `expo` version in `package.json` and read the matching docs (`https://docs.expo.dev/versions/v<major>.0.0/`). The index at https://docs.expo.dev/llms.txt lists every page.

## Rules for this app

- Install native packages with `pnpm exec expo install <package>` from `apps/mobile`, so versions match the SDK. Run `npx expo-doctor@latest` afterwards.
- Never create or edit `ios/` or `android/` by hand: configure native behaviour in `app.config.ts` and config plugins.
- Shared logic belongs in `packages/*` (pricing, choices, validation, order wording, tokens). The app must not import `@mp/ui`: it pulls in React for the web.
- No secrets: everything in `app.config.ts` and `EXPO_PUBLIC_*` ships inside the app.
- Money and orders always go through the API. The app never decides a price or that an order is paid.
- Routes live in `src/app/`; everything else lives outside it.
- Checks: `pnpm --filter @mp/mobile typecheck`, `lint` and `test`. To check the bundle compiles, run `expo export` from a copy of the repo outside OneDrive (docs/MOBILE.md explains why).

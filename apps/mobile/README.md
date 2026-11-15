# Maidstone Pizza app (iOS and Android)

The customer app, built with Expo. See [docs/MOBILE.md](../../docs/MOBILE.md) for what it does, how to run it, the accounts it needs and how to release it.

Quick start (from a copy of the repo **outside OneDrive**; see docs/MOBILE.md for why):

```
cp .env.example .env.local      # then fill in the values
pnpm --filter @mp/mobile dev    # open the development build on your phone
```

Checks: `pnpm --filter @mp/mobile typecheck`, `lint` and `test`.

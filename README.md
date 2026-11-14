# Maidstone Pizza

Ordering platform for a pizza takeaway in Maidstone, Kent: customer website, admin portal, kitchen display and API, with iOS and Android apps to follow.

**Status:** Phases 1 to 5 are built: sign-in, the menu and its admin screens, ordering (basket, checkout, payment, tracking), the kitchen display, and offers (promotions, promo codes, the Special Offers page). Admin completion comes next (Phase 6).

## Run it locally

### What you need

- Node.js 22 or newer
- pnpm 12 (`npm install -g pnpm` if you don't have it)
- A Supabase project with the migrations applied. The dev project `maidstone-pizza-dev` is already set up.

### First time only

1. Install the dependencies from the project folder. This takes a few minutes because the folder is inside OneDrive.

   ```
   pnpm install
   ```

2. Make sure each app has a `.env.local` file. On the original machine these already exist. On a new machine, copy each app's `.env.example` to `.env.local` and fill in the values from the Supabase dashboard (Connect):

   | File                      | Values to fill in                                                  |
   | ------------------------- | ------------------------------------------------------------------ |
   | `apps/web/.env.local`     | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
   | `apps/admin/.env.local`   | the same two values                                                |
   | `apps/kitchen/.env.local` | the same two values                                                |
   | `apps/api/.env.local`     | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`  |

   The secret key goes in `apps/api/.env.local` only, never in the other three. These files are ignored by git; never commit them.

### Every time

Start everything with one command:

```
pnpm dev
```

Leave that window open, then visit:

| What                                     | Address                          |
| ---------------------------------------- | -------------------------------- |
| Customer website                         | http://localhost:3000            |
| Menu                                     | http://localhost:3000/menu       |
| Basket                                   | http://localhost:3000/basket     |
| Special offers                           | http://localhost:3000/offers     |
| Offers (admin)                           | http://localhost:3001/promotions |
| Design preview (colours, fonts, buttons) | http://localhost:3000/design     |
| Sign in or create an account             | http://localhost:3000/login      |
| Admin portal                             | http://localhost:3001            |
| Kitchen display                          | http://localhost:3002            |
| API documentation                        | http://localhost:8787/docs       |
| API health check                         | http://localhost:8787/v1/health  |

The first load of each page is slow while it compiles. Press `Ctrl+C` in the window to stop everything.

To run one app on its own:

```
pnpm --filter @mp/web dev        # or @mp/admin, @mp/kitchen, @mp/api
```

## Loading the menu

The menu lives in the database. To set it up on a new or empty project:

```
pnpm db:push --yes     # create the menu tables (once per new migration)
pnpm menu:seed         # load the menu from data/menu.seed.json
```

`pnpm menu:seed` is safe to run again: it only adds what is missing and keeps any prices or names changed in the admin portal. See `docs/MENU_IMPORT_NOTES.md` for where the menu came from and what still needs the owner to confirm (allergens above all).

Manage the menu at http://localhost:3001/menu once you have an admin account.

## Placing a test order

No Stripe account is needed to try ordering. `apps/api/.env.local` has `PAYMENTS_SIMULATOR=true`, which replaces the card form with "Simulate paying" and "Simulate a declined card" buttons. No money moves.

1. Open http://localhost:3000/menu, choose an item and press **Add to basket**.
2. Go to the basket, then **Go to checkout**.
3. Choose collection or delivery (delivery works for ME14, ME15 and ME16 postcodes), fill in your details and tick the allergen box.
4. Press **Continue to payment**, then **Simulate paying**. The page moves to "We have your order".

The shop's placeholder hours are 4pm to 11pm. Outside those hours you can still order by choosing a later time. No confirmation email is sent until an email provider is connected; the API window logs a line instead. Connecting real Stripe is covered in `docs/DEPLOYMENT.md`, section 6.

## Setting up offers

Open http://localhost:3001/promotions and press **Create an offer**. You can set up:

- a percentage or amount off the whole order, some categories or some items
- buy some, get some free or cheaper (for example 2 for 1 on pizzas)
- a meal deal at a fixed price (for example 2 medium pizzas and 2 sides for £24.99)
- a free item or free delivery above a minimum spend
- days, times and dates it runs, delivery or collection only, first order only, usage limits
- promo codes instead of applying automatically, single use or many uses

Save it as **Draft** to check it, then **Switch on**. Live offers apply automatically in the basket and appear on the Special Offers page (http://localhost:3000/offers); tick "Show a banner" to put one on the home page. Only one offer per combining group applies to an order, so offers do not stack by accident.

## Using the kitchen display

Open http://localhost:3002 and sign in with a kitchen, manager or admin account.

1. Press **Enable sound** once after the page loads. Browsers only allow sound after a tap, so this is needed each time the screen is opened.
2. Place a test order from the website (see above). It appears under **New** within a few seconds and the alarm repeats until it is accepted.
3. Tap a time under "Accept, ready in" to accept, or **Reject** and a reason. Rejecting refunds the customer automatically.
4. Tap items to tick them off, then **Ready**, then **Collected** or **Out for delivery** and **Delivered**.

The badge at the top shows **LIVE** when instant updates are connected. If it shows **CHECKING EVERY 5s** the screen is still working, just a few seconds slower. A red **OFFLINE** bar means it cannot reach the server and new orders are not showing; check the internet connection. **History** shows tickets finished in the last three hours.

## Signing in to admin and kitchen

Admin and kitchen refuse anyone without a staff role. To give yourself one:

1. In the Supabase dashboard, go to Authentication > Hooks > Custom Access Token and choose `public.custom_access_token_hook`. This is needed once per project.
2. Create an account at http://localhost:3000/login.
3. In the Supabase SQL editor, run this with your own email:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'you@example.com';
   ```

4. Sign out and sign in again. Admin and kitchen will now let you in.

## If something goes wrong

- **"Invalid environment" error on start:** a `.env.local` file is missing or has an empty value. Check the table above.
- **"Port already in use":** another copy is still running. Close the other window, or find and stop that one process. Don't stop every Node process at once; other tools on the machine use Node too.
- **Health check shows a database error:** the Supabase URL or keys in `apps/api/.env.local` are wrong, or the project is paused (free projects pause after a week unused; restore it from the dashboard).
- **Admin says "forbidden" after you added the role:** the hook in step 1 isn't enabled, or you haven't signed out and back in.

## Useful commands

```
pnpm lint | typecheck | test | build     checks
pnpm check:secrets                       fail if a secret is in the repo or client code
pnpm db:push                             apply new migrations to the linked Supabase project
pnpm db:test:remote                      run the access-policy tests against the dev project
pnpm db:test:remote --pending            check a new migration before pushing it (nothing is kept)
pnpm db:types                            regenerate database types
pnpm menu:seed                           load the menu into the database
pnpm brand:assets                        regenerate icons and images from the logo
```

## More detail

- `docs/ARCHITECTURE.md`: how the system is designed and the build phases
- `docs/MENU_IMPORT_NOTES.md`: menu source, changes made, and decisions needed from the owner
- `docs/DEPLOYMENT.md`: Supabase, Vercel and environment setup
- `docs/AUTH_SETUP.md`: sign-in providers (Google, Apple, Facebook, email)
- `CLAUDE.md`: project rules and current state


You have two ways to do this. Route A is free and works today but only shows part of the app. Route B runs the whole app, including Apple Pay and notifications, but needs a paid Apple Developer account. I checked both against Expo's current docs.

One thing to know first: the repo is missing expo-dev-client, which Route B needs. eas.json asks for a development build, but the package isn't installed. It's a one-line fix (step B3), and I can do it for you.

---

Before either route: set up the computer (once)

1. Make a copy of the repo outside OneDrive. The app's bundler (Metro) can't read files in the OneDrive folder. In PowerShell, from the repo:
git worktree add --detach C:\dev\maidstone-pizza
cd C:\dev\maidstone-pizza
pnpm install

2. Turn on the payment simulator in the API. In your existing apps/api/.env.local, set PAYMENTS_SIMULATOR=true. You can keep running the API from the OneDrive folder, because only Metro has the problem.

3. Find your computer's network address. Run ipconfig and note the IPv4 address, for example 192.168.1.20.

4. Create C:\dev\maidstone-pizza\apps\mobile\.env.local by copying .env.example, then fill in:
EXPO_PUBLIC_SUPABASE_URL=        (same as the website's)
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=   (same as the website's)
EXPO_PUBLIC_API_URL=http://192.168.1.20:8787   (your address from step 3)
EXPO_PUBLIC_SITE_URL=http://localhost:3000

5. Get the network right. The iPhone and the computer must be on the same network, and the phone must be able to reach the computer.
- NHS or corporate Wi-Fi usually stops devices from seeing each other. If it does, turn on the iPhone's Personal Hotspot, connect the laptop to it, and rerun ipconfig (the address will look like 172.20.10.x). Update EXPO_PUBLIC_API_URL to match.
- When Windows Firewall asks about Node, choose Allow. Ports 8787 (API) and 8081 (Metro) must be reachable.
- To check, open Safari on the iPhone and go to http://<your-address>:8787/docs. If the API docs page loads, the network is fine.

If the app opens and sign-in works but the menu does not load, and the /docs check fails, the phone cannot reach the API. Sign-in still works because it goes straight to Supabase over the internet. The menu, checkout and orders all come from the API on your computer.

On this NHS laptop (checked 2026-11-18), the firewall is managed by IT policy. On networks Windows labels "Public", and the iPhone hotspot is one, the policy ignores local "Allow" rules. So clicking Allow does nothing, and no phone can connect to ports 8787 or 8081. `npx expo start --tunnel` gets round this for Metro only, because the tunnel connects outwards. Ways forward:
- Put the API on the internet: deploy it to Vercel (a preview deployment, already planned), then set EXPO_PUBLIC_API_URL to that address. This is the cleanest option.
- Tunnel the API too, as Expo does for Metro, for example with Cloudflare's `cloudflared tunnel --url http://localhost:8787`, and use the https address it prints as EXPO_PUBLIC_API_URL. Anyone with that address can reach your dev API while it runs, and it may be against NHS IT policy, so check first.
- Use a computer that IT does not manage, or ask IT to allow inbound connections on ports 8787 and 8081.

After changing EXPO_PUBLIC_API_URL, restart Metro with `npx expo start --tunnel --clear`, because the value is built into the app when Metro bundles it.

---

Route A: quick look with Expo Go (free, today, partial)

docs/MOBILE.md says Expo Go isn't supported for this app. Use this only to look at the screens.

1. Install Expo Go from the App Store.
2. Start the API from the OneDrive repo: pnpm --filter @mp/api dev
3. Start Metro from the copy: cd C:\dev\maidstone-pizza\apps\mobile then npx expo start. If the phone can't connect, try npx expo start --tunnel.
4. Scan the QR code with the iPhone camera. It opens in Expo Go.

Should work: menu, items and allergens, basket, sign-in, checkout and the simulator payment buttons, order tracking.
Won't work: Apple Pay, push notifications (no Expo project yet), and maybe the Stripe sheet. If the app doesn't start at all, go to Route B.

---

Route B: full development build (the supported way)

What it needs: a free Expo account, and a paid Apple Developer account (about £79 / US$99 a year). Expo's docs say every build that runs on a real iPhone needs one. You don't need a Mac, because Expo builds it in the cloud.

1. Create accounts. Sign up at expo.dev. Enrol at developer.apple.com, either as an individual (quick) or as the business (needs a D-U-N-S number and takes longer).
2. Log in and link the project. From C:\dev\maidstone-pizza\apps\mobile:
npx eas-cli@latest login
npx eas-cli@latest init
   Put the project id it prints into .env.local as EAS_PROJECT_ID=.... Push notifications need it.
3. Install the missing dev client:
npx expo install expo-dev-client
npx expo-doctor@latest
   Commit this in the main repo too, so later builds include it.
4. Register your iPhone: npx eas-cli@latest device:create. Open the link or QR code it gives you on the iPhone and install the profile it offers.
5. Build: npx eas-cli@latest build --profile development --platform ios. Sign in with your Apple ID when asked, and let Expo create the certificates. The build takes about 15 to 30 minutes.
   - Apple can take 24 to 72 hours to process a newly registered device on a brand-new membership. If the first build won't install, wait and build again.
6. Install on the phone. Scan the QR code from the finished build, or open the build on expo.dev in Safari.
7. Turn on Developer Mode: iPhone Settings → Privacy & Security → Developer Mode → On. The phone restarts.
8. Run it. Start the API (pnpm --filter @mp/api dev), then start Metro from the copy (npx expo start). Open the Maidstone Pizza app on the phone and choose your computer's server in the launcher.

After this, code changes appear on the phone straight away. You only rebuild when you add a native package or change app.config.ts.

---
// Local dev server. Production runs src/index.ts on Vercel Functions.
import { networkInterfaces } from 'node:os';
import { serve } from '@hono/node-server';
import app from './index';
import { loadEnv } from './deps';

loadEnv(); // fail fast locally with a readable list of missing variables

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => {
  console.log(`API listening on http://localhost:${port}  (docs: /docs)`);
  // Addresses a phone on the same network can use (EXPO_PUBLIC_API_URL).
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => `http://${a!.address}:${port}`);
  if (lan.length) console.log(`From a phone on this network: ${lan.join('  ')}`);
});

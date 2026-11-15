// Push notifications to the app, through Expo's push service. The rest of the
// API talks to this interface, so tests use a fake and nothing else knows Expo.
//
// Contract (read 2026-11-15, https://docs.expo.dev/push-notifications/sending-notifications/):
// POST https://exp.host/--/api/v2/push/send with a JSON array of up to 100
// messages; the response `data` holds one ticket per message in the same order,
// `status` "ok" or "error" (with `details.error`, for example
// "DeviceNotRegistered", meaning stop sending to that token). An "Authorization:
// Bearer <token>" header is needed only when "enhanced security" is switched on
// for the Expo project.

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Small JSON delivered to the app, for example which order to open. */
  data?: Record<string, string>;
}

export type PushTicket =
  { status: 'ok'; id: string } | { status: 'error'; message: string; error: string | null };

export interface PushSender {
  readonly name: string;
  /** One ticket per message, in order. Throws if the service could not be reached. */
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

export function createExpoPushSender(
  config: { accessToken?: string | null; fetch?: typeof fetch } = {},
): PushSender {
  const doFetch = config.fetch ?? fetch;
  return {
    name: 'expo',
    async send(messages) {
      if (messages.length === 0) return [];
      if (messages.length > 100) throw new Error('Expo accepts up to 100 messages per request');
      const res = await doFetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(config.accessToken ? { authorization: `Bearer ${config.accessToken}` } : {}),
        },
        body: JSON.stringify(
          messages.map((m) => ({
            ...m,
            sound: 'default',
            // The Android channel the app creates for order updates.
            channelId: 'orders',
            priority: 'high',
          })),
        ),
      });
      if (!res.ok) throw new Error(`Expo push service answered ${res.status}`);
      const body = (await res.json()) as {
        data?: Array<{
          status: string;
          id?: string;
          message?: string;
          details?: { error?: string };
        }>;
      };
      const tickets = body.data ?? [];
      if (tickets.length !== messages.length) {
        throw new Error('Expo push service returned an unexpected response');
      }
      return tickets.map((t): PushTicket =>
        t.status === 'ok'
          ? { status: 'ok', id: String(t.id ?? '') }
          : { status: 'error', message: t.message ?? 'unknown', error: t.details?.error ?? null },
      );
    },
  };
}

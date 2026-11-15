-- Phase 8: order updates as push notifications in the app.
--
-- The app sends its Expo push token with the order at checkout, so guests get
-- updates as well as signed-in customers. One token per order, used only for
-- that order's status messages. Kept apart from orders so nothing about
-- placing or showing an order depends on it.

create table public.order_push_tokens (
  order_id uuid primary key references public.orders (id) on delete cascade,
  token text not null check (token ~ '^(Exponent|Expo)PushToken\[[^]\s]{1,200}\]$'),
  created_at timestamptz not null default now()
);

-- Service role only: no grants and no policies for anon or signed-in users.
alter table public.order_push_tokens enable row level security;
revoke all on table public.order_push_tokens from anon, authenticated, public;

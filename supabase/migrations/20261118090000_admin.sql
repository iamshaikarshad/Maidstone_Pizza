-- Phase 6: admin completion.
--
-- Refunds (full and part), staff management, customer flags, reports and the
-- audit trail for actions the API takes with the secret key on a staff
-- member's behalf. Settings tables already exist (orders migration) and
-- managers already write them under RLS.

-- ---- audit: name the staff member behind secret-key actions ------------------
--
-- Writes made with a staff member's own token carry their id in the JWT. Writes
-- made by the API with the secret key (refunds, role changes) set app.actor_id,
-- app.actor_role and app.reason for the transaction, as transition_order does.
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, before, after, reason)
  values (
    coalesce(
      nullif(claims ->> 'sub', '')::uuid,
      nullif(current_setting('app.actor_id', true), '')::uuid
    ),
    coalesce(
      claims ->> 'user_role',
      nullif(current_setting('app.actor_role', true), ''),
      claims ->> 'role',
      current_user
    ),
    lower(tg_op),
    tg_table_name,
    coalesce(new_row ->> 'id', new_row ->> 'user_id', old_row ->> 'id', old_row ->> 'user_id'),
    old_row,
    new_row,
    nullif(current_setting('app.reason', true), '')
  );
  return coalesce(new, old);
end;
$$;

-- ---- promotions: an order the shop turned away gives its offer back -----------
--
-- A rejected or cancelled paid order moves on to REFUNDED, so checking only the
-- current status kept the use. Count an order as undone if it ever reached
-- REJECTED or CANCELLED.
create function public.order_was_undone(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.order_status_events e
    where e.order_id = p_order_id and e.to_status in ('REJECTED', 'CANCELLED')
  );
$$;

create or replace function public.promotion_usage(p_promotion_ids uuid[], p_user_id uuid, p_email text)
returns table (promotion_id uuid, total bigint, mine bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.promotion_id,
    count(*),
    count(*) filter (
      where (p_user_id is not null and r.user_id = p_user_id)
         or (p_email is not null and r.customer_email = lower(p_email))
    )
  from public.promotion_redemptions r
  join public.orders o on o.id = r.order_id
  where r.promotion_id = any (p_promotion_ids)
    and o.status not in ('CANCELLED', 'REJECTED')
    and not public.order_was_undone(o.id)
  group by r.promotion_id;
$$;

create or replace function public.promo_code_usage(p_code text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.promotion_redemptions r
  join public.orders o on o.id = r.order_id
  where r.code = upper(p_code)
    and o.status not in ('CANCELLED', 'REJECTED')
    and not public.order_was_undone(o.id);
$$;

-- ---- refunds ---------------------------------------------------------------------

-- One row per refund the shop asked the payment provider for. The payment's
-- refunded_pence is still set only from the provider's verified webhook event.
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  payment_id uuid not null references public.payments (id) on delete cascade,
  amount_pence integer not null check (amount_pence > 0),
  reason text not null check (length(trim(reason)) between 1 and 300),
  -- requested: sent to the provider; succeeded: provider accepted it;
  -- failed: provider refused it (a manager is asked to review).
  status text not null default 'requested' check (status in ('requested', 'succeeded', 'failed')),
  error text,
  requested_by uuid references auth.users (id) on delete set null,
  requested_role text not null default 'system',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index refunds_order_idx on public.refunds (order_id, created_at);

create trigger refunds_touch before update on public.refunds
  for each row execute function public.touch_updated_at();
create trigger refunds_audit after insert or update on public.refunds
  for each row execute function public.audit_row_change();

-- Reserves a refund against an order's payment and returns what the API needs
-- to send it. p_amount null means everything not yet refunded. Returns null
-- when nothing is left to refund.
-- Errors: P0002 order has no refundable payment; MP002 more than is left.
create function public.request_refund(
  p_order_id uuid,
  p_amount integer,
  p_reason text,
  p_actor_id uuid,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_committed integer;
  v_left integer;
  v_amount integer;
  v_refund_id uuid;
begin
  select * into v_payment from public.payments
  where order_id = p_order_id and status in ('succeeded', 'partially_refunded', 'refunded')
  order by created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'This order has no card payment to refund' using errcode = 'P0002';
  end if;

  -- Money already refunded, or asked for and not yet confirmed by the provider.
  select greatest(
    v_payment.refunded_pence,
    coalesce(sum(r.amount_pence) filter (where r.status in ('requested', 'succeeded')), 0)
  )::integer
  into v_committed
  from public.refunds r
  where r.payment_id = v_payment.id;

  v_left := v_payment.amount_pence - v_committed;
  v_amount := coalesce(p_amount, v_left);
  if v_amount <= 0 and p_amount is null then
    return null;
  end if;
  if v_amount <= 0 or v_amount > v_left then
    raise exception 'Only % pence is left to refund', v_left using errcode = 'MP002';
  end if;

  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);
  perform set_config('app.actor_role', coalesce(p_actor_role, 'system'), true);
  perform set_config('app.reason', coalesce(p_reason, ''), true);

  insert into public.refunds (order_id, payment_id, amount_pence, reason, requested_by, requested_role)
  values (p_order_id, v_payment.id, v_amount, left(trim(p_reason), 300), p_actor_id, coalesce(p_actor_role, 'system'))
  returning id into v_refund_id;

  return jsonb_build_object(
    'refund_id', v_refund_id,
    'provider', v_payment.provider,
    'provider_ref', v_payment.provider_ref,
    'amount_pence', v_amount,
    'refunded_after_pence', v_committed + v_amount
  );
end;
$$;

-- Records what the provider said. A refused refund frees the amount again.
create function public.finish_refund(p_refund_id uuid, p_ok boolean, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.refunds
  set status = case when p_ok then 'succeeded' else 'failed' end,
      error = case when p_ok then null else left(p_error, 500) end
  where id = p_refund_id and status = 'requested';
$$;

-- ---- staff --------------------------------------------------------------------------

-- Everyone with a staff role, with their sign-in email.
create function public.staff_members()
returns table (user_id uuid, email text, role public.app_role, granted_at timestamptz, last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id, u.email::text, r.role, r.granted_at, u.last_sign_in_at
  from public.user_roles r
  join auth.users u on u.id = r.user_id
  order by r.role desc, u.email;
$$;

-- Gives an existing account a staff role, changes it, or removes it (p_role
-- null or 'customer'). Called by the API after it has checked the caller is an
-- admin. The account must already exist: the person signs up on the website
-- first. Errors: P0002 no account with that email; MP003 would leave the shop
-- with no admin.
create function public.set_staff_role(p_email text, p_role public.app_role, p_actor_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  select id into v_user_id from auth.users where lower(email) = lower(trim(p_email));
  if not found then
    raise exception 'No account uses that email address' using errcode = 'P0002';
  end if;

  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);
  perform set_config('app.actor_role', 'admin', true);
  perform set_config('app.reason', 'staff role change', true);

  -- Serialise role changes so two admins cannot remove each other at once.
  lock table public.user_roles in share row exclusive mode;

  if (p_role is null or p_role <> 'admin')
     and exists (select 1 from public.user_roles where user_id = v_user_id and role = 'admin')
     and (select count(*) from public.user_roles where role = 'admin') <= 1 then
    raise exception 'The shop must keep at least one admin' using errcode = 'MP003';
  end if;

  if p_role is null or p_role = 'customer' then
    delete from public.user_roles where user_id = v_user_id;
  else
    insert into public.user_roles (user_id, role, granted_by)
    values (v_user_id, p_role, p_actor_id)
    on conflict (user_id) do update
      set role = excluded.role, granted_by = excluded.granted_by, granted_at = now();
  end if;
  return v_user_id;
end;
$$;

-- Emails for a set of user ids: who did what, in order history and the audit log.
create function public.user_emails(p_ids uuid[])
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text from auth.users u where u.id = any (p_ids);
$$;

-- ---- customers ------------------------------------------------------------------------

-- Managers set and clear a block and notes on a customer account (as
-- themselves, so the audit log names them).
grant insert, update on table public.customer_flags to authenticated;

create policy "managers add customer flags"
  on public.customer_flags for insert to authenticated
  with check (public.has_role('manager'));
create policy "managers change customer flags"
  on public.customer_flags for update to authenticated
  using (public.has_role('manager')) with check (public.has_role('manager'));

-- Customers, one row per email address: accounts and guests together. Staff
-- accounts are left out.
create function public.customer_directory(p_search text, p_limit integer, p_offset integer)
returns table (
  email text,
  user_id uuid,
  name text,
  phone text,
  orders bigint,
  spent_pence bigint,
  last_order_at timestamptz,
  blocked boolean,
  marketing_opt_in boolean,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with ord as (
    select
      lower(o.customer_email) as email,
      (array_agg(o.customer_name order by o.created_at desc))[1] as name,
      (array_agg(o.customer_phone order by o.created_at desc))[1] as phone,
      count(*) filter (where o.paid_at is not null) as orders,
      coalesce(sum(o.total_pence) filter (
        where o.paid_at is not null and o.status not in ('REJECTED', 'CANCELLED', 'REFUNDED')
      ), 0) as spent_pence,
      max(o.created_at) filter (where o.paid_at is not null) as last_order_at
    from public.orders o
    where o.status <> 'PENDING_PAYMENT' or o.paid_at is not null
    group by lower(o.customer_email)
  ),
  acct as (
    select u.id as user_id, lower(u.email) as email, p.full_name, p.phone, p.marketing_opt_in
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.email is not null
      and not exists (select 1 from public.user_roles r where r.user_id = u.id)
  ),
  joined as (
    select
      coalesce(a.email, ord.email) as email,
      a.user_id,
      coalesce(nullif(a.full_name, ''), ord.name, '') as name,
      coalesce(nullif(a.phone, ''), ord.phone, '') as phone,
      coalesce(ord.orders, 0) as orders,
      coalesce(ord.spent_pence, 0) as spent_pence,
      ord.last_order_at,
      coalesce(f.is_blocked, false) as blocked,
      coalesce(a.marketing_opt_in, false) as marketing_opt_in
    from ord
    full join acct a on a.email = ord.email
    left join public.customer_flags f on f.user_id = a.user_id
    -- Staff who ordered as customers are still listed by their order email,
    -- but never matched to their staff account.
  ),
  term as (
    select '%' || replace(replace(replace(coalesce(trim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  )
  select j.*, count(*) over () as total_count
  from joined j, term
  where coalesce(trim(p_search), '') = ''
     or j.email ilike term.pattern
     or j.name ilike term.pattern
     or replace(j.phone, ' ', '') ilike replace(term.pattern, ' ', '')
  order by j.last_order_at desc nulls last, j.email
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---- reports ----------------------------------------------------------------------------

-- Sales between two shop-local dates (inclusive). Counts paid orders by the day
-- they were placed. Refunds are what has been refunded on those orders so far.
create function public.sales_report(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with tz as (select timezone from public.shop_settings limit 1),
  paid as (
    select
      o.*,
      (o.created_at at time zone (select timezone from tz))::date as day,
      coalesce((
        select sum(pay.refunded_pence) from public.payments pay where pay.order_id = o.id
      ), 0)::integer as refunded_pence
    from public.orders o
    where o.paid_at is not null
      and (o.created_at at time zone (select timezone from tz))::date between p_from and p_to
  ),
  days as (
    select
      day,
      count(*) as orders,
      count(*) filter (where refunded_pence >= total_pence) as refunded_orders,
      sum(total_pence) as gross_pence,
      sum(subtotal_pence) as food_pence,
      sum(discount_pence) as discount_pence,
      sum(delivery_fee_pence) as delivery_pence,
      sum(tip_pence) as tip_pence,
      sum(vat_pence) as vat_pence,
      sum(refunded_pence) as refunded_pence,
      -- VAT on refunds, estimated in proportion to the amount refunded.
      sum(round(vat_pence::numeric * refunded_pence / total_pence)) as vat_refunded_pence
    from paid
    group by day
  ),
  items as (
    select
      i.name,
      sum(i.quantity) as quantity,
      sum(i.line_total_pence - i.discount_pence) as revenue_pence
    from public.order_items i
    join paid on paid.id = i.order_id
    where paid.refunded_pence < paid.total_pence
    group by i.name
    order by sum(i.quantity) desc, i.name
    limit 20
  ),
  by_kind as (
    select fulfilment, channel, count(*) as orders, sum(total_pence - refunded_pence) as net_pence
    from paid
    group by fulfilment, channel
  ),
  by_hour as (
    select extract(hour from created_at at time zone (select timezone from tz))::int as hour, count(*) as orders
    from paid
    group by 1
  ),
  promos as (
    select
      r.promotion_name as name,
      count(*) as uses,
      sum(r.discount_pence + r.delivery_waived_pence) as discount_pence
    from public.promotion_redemptions r
    join paid on paid.id = r.order_id
    where paid.refunded_pence < paid.total_pence
    group by r.promotion_name
    order by count(*) desc, r.promotion_name
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'days', coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from days d), '[]'::jsonb),
    'topItems', coalesce((select jsonb_agg(to_jsonb(i)) from items i), '[]'::jsonb),
    'byKind', coalesce((select jsonb_agg(to_jsonb(k)) from by_kind k), '[]'::jsonb),
    'byHour', coalesce((select jsonb_agg(to_jsonb(h) order by h.hour) from by_hour h), '[]'::jsonb),
    'promotions', coalesce((select jsonb_agg(to_jsonb(p)) from promos p), '[]'::jsonb)
  );
$$;

-- ---- permissions ----------------------------------------------------------------------

alter table public.refunds enable row level security;
revoke all on table public.refunds from anon, authenticated, public;
grant select on table public.refunds to authenticated;
create policy "managers read refunds" on public.refunds
  for select to authenticated using (public.has_role('manager'));

revoke execute on function
  public.order_was_undone(uuid),
  public.request_refund(uuid, integer, text, uuid, text),
  public.finish_refund(uuid, boolean, text),
  public.staff_members(),
  public.set_staff_role(text, public.app_role, uuid),
  public.user_emails(uuid[]),
  public.customer_directory(text, integer, integer),
  public.sales_report(date, date)
from public, anon, authenticated;

grant execute on function
  public.order_was_undone(uuid),
  public.request_refund(uuid, integer, text, uuid, text),
  public.finish_refund(uuid, boolean, text),
  public.staff_members(),
  public.set_staff_role(text, public.app_role, uuid),
  public.user_emails(uuid[]),
  public.customer_directory(text, integer, integer),
  public.sales_report(date, date)
to service_role;

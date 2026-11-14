-- Phase 5: promotions.
--
-- The rules live in a JSON column validated by the shared zod schema
-- (packages/validation/src/promotion.ts) before every save. The pricing
-- package evaluates them; this migration stores them, records each use, and
-- enforces usage limits atomically when an order is created.

create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  -- Shown to customers.
  description text not null default '',
  status text not null default 'draft' check (status in ('draft', 'active', 'paused')),
  -- Higher runs first.
  priority integer not null default 0 check (priority between 0 and 1000),
  -- At most one promotion per group applies to an order.
  stacking_group text not null default 'default' check (stacking_group ~ '^[a-z0-9-]{1,30}$'),
  -- If this applies, nothing else does.
  exclusive boolean not null default false,
  -- False means a code is needed.
  auto_apply boolean not null default true,
  rules jsonb not null check (jsonb_typeof(rules) = 'object'),
  banner_show boolean not null default false,
  banner_headline text not null default '',
  banner_body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.promo_codes (
  -- Stored upper case; customers can type it in any case.
  code text primary key check (code ~ '^[A-Z0-9]{3,20}$'),
  promotion_id uuid not null references public.promotions (id) on delete cascade,
  -- Total uses allowed for this code. 1 = single use. Null = unlimited.
  max_redemptions integer check (max_redemptions is null or max_redemptions >= 1),
  created_at timestamptz not null default now()
);
create index promo_codes_promotion_idx on public.promo_codes (promotion_id);

-- One row per promotion used on an order. Kept when a promotion is deleted,
-- so reports and refunds still know what was given.
create table public.promotion_redemptions (
  id bigint generated always as identity primary key,
  promotion_id uuid references public.promotions (id) on delete set null,
  promotion_name text not null,
  order_id uuid not null references public.orders (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  -- Lower case, for per-customer limits on guest orders.
  customer_email text not null,
  code text,
  discount_pence integer not null default 0 check (discount_pence >= 0),
  -- Delivery fee waived by a free-delivery offer.
  delivery_waived_pence integer not null default 0 check (delivery_waived_pence >= 0),
  created_at timestamptz not null default now(),
  unique (promotion_id, order_id)
);
create index promotion_redemptions_promotion_idx on public.promotion_redemptions (promotion_id);
create index promotion_redemptions_customer_idx on public.promotion_redemptions (user_id, customer_email);

-- What each line was discounted, so VAT and later refunds are exact.
alter table public.order_items
  add column discount_pence integer not null default 0 check (discount_pence >= 0),
  add constraint order_items_discount_within_line check (discount_pence <= line_total_pence);

-- ---- usage --------------------------------------------------------------------

-- Uses that count against limits: every order except cancelled and rejected
-- ones (an abandoned unpaid order frees its use when it expires).
create function public.promotion_usage(p_promotion_ids uuid[], p_user_id uuid, p_email text)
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
  group by r.promotion_id;
$$;

create function public.promo_code_usage(p_code text)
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
    and o.status not in ('CANCELLED', 'REJECTED');
$$;

-- Whether this customer has a previous order that was paid and not undone.
create function public.has_previous_order(p_user_id uuid, p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    where o.paid_at is not null
      and o.status not in ('CANCELLED', 'REJECTED', 'REFUNDED')
      and (
        (p_user_id is not null and o.user_id = p_user_id)
        or (p_email is not null and lower(o.customer_email) = lower(p_email))
      )
  );
$$;

-- Results per promotion: paid orders that kept the offer.
create function public.promotion_stats()
returns table (promotion_id uuid, redemptions bigint, discount_pence bigint, revenue_pence bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.promotion_id,
    count(*),
    coalesce(sum(r.discount_pence + r.delivery_waived_pence), 0),
    coalesce(sum(o.total_pence), 0)
  from public.promotion_redemptions r
  join public.orders o on o.id = r.order_id
  where o.paid_at is not null
    and o.status not in ('CANCELLED', 'REJECTED', 'REFUNDED')
    and r.promotion_id is not null
  group by r.promotion_id;
$$;

-- ---- order creation, now with promotions -------------------------------------
--
-- p.promotions = [{promotion_id, code, discount_pence, delivery_waived_pence}]
-- p.items[].discount_pence = what each line was discounted.
--
-- Each promotion row is locked while its limits are checked and its use is
-- recorded, so two customers cannot both take the last use of an offer.
-- Errors with SQLSTATE MP001 mean "that offer is no longer available".
create or replace function public.create_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item jsonb;
  v_item_id uuid;
  v_sort integer := 0;
  v_promo jsonb;
  v_promotion public.promotions;
  v_code public.promo_codes;
  v_total bigint;
  v_mine bigint;
  v_limit integer;
  v_per_customer integer;
begin
  if p ->> 'idempotency_key' is not null then
    select * into v_order from public.orders where idempotency_key = p ->> 'idempotency_key';
    if found then
      return jsonb_build_object('id', v_order.id, 'order_number', v_order.order_number, 'created', false);
    end if;
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'An order needs at least one item' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(p ->> 'user_id', ''), true);
  perform set_config('app.actor_role', 'customer', true);
  perform set_config('app.reason', 'order placed', true);

  insert into public.orders (
    user_id, channel, fulfilment, scheduled_for, estimated_ready_at,
    customer_name, customer_email, customer_phone, address, delivery_zone_id, notes,
    subtotal_pence, discount_pence, delivery_fee_pence, tip_pence, vat_pence, total_pence,
    payment_method, guest_token_hash, allergen_acknowledged, idempotency_key
  ) values (
    nullif(p ->> 'user_id', '')::uuid,
    coalesce(p ->> 'channel', 'web'),
    p ->> 'fulfilment',
    nullif(p ->> 'scheduled_for', '')::timestamptz,
    (p ->> 'estimated_ready_at')::timestamptz,
    p ->> 'customer_name',
    p ->> 'customer_email',
    p ->> 'customer_phone',
    case when jsonb_typeof(p -> 'address') = 'object' then p -> 'address' end,
    nullif(p ->> 'delivery_zone_id', '')::uuid,
    coalesce(p ->> 'notes', ''),
    (p ->> 'subtotal_pence')::integer,
    coalesce((p ->> 'discount_pence')::integer, 0),
    (p ->> 'delivery_fee_pence')::integer,
    (p ->> 'tip_pence')::integer,
    (p ->> 'vat_pence')::integer,
    (p ->> 'total_pence')::integer,
    coalesce(p ->> 'payment_method', 'card'),
    nullif(p ->> 'guest_token_hash', ''),
    (p ->> 'allergen_acknowledged')::boolean,
    nullif(p ->> 'idempotency_key', '')
  )
  returning * into v_order;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_sort := v_sort + 1;
    insert into public.order_items (
      order_id, item_id, name, variant_name, quantity, unit_price_pence, options_pence,
      line_total_pence, discount_pence, vat_rate_bp, notes, allergens, allergens_confirmed, sort_order
    ) values (
      v_order.id,
      nullif(v_item ->> 'item_id', '')::uuid,
      v_item ->> 'name',
      v_item ->> 'variant_name',
      (v_item ->> 'quantity')::integer,
      (v_item ->> 'unit_price_pence')::integer,
      (v_item ->> 'options_pence')::integer,
      (v_item ->> 'line_total_pence')::integer,
      coalesce((v_item ->> 'discount_pence')::integer, 0),
      (v_item ->> 'vat_rate_bp')::integer,
      coalesce(v_item ->> 'notes', ''),
      coalesce(v_item -> 'allergens', '[]'::jsonb),
      coalesce((v_item ->> 'allergens_confirmed')::boolean, false),
      v_sort
    )
    returning id into v_item_id;

    insert into public.order_item_options (order_item_id, option_id, group_name, name, price_pence, sort_order)
    select
      v_item_id,
      nullif(o ->> 'option_id', '')::uuid,
      o ->> 'group_name',
      o ->> 'name',
      (o ->> 'price_pence')::integer,
      ord::integer
    from jsonb_array_elements(coalesce(v_item -> 'options', '[]'::jsonb)) with ordinality as t (o, ord);
  end loop;

  -- The lines must add up to the subtotal, and their discounts to the discount.
  if (select coalesce(sum(line_total_pence), 0) from public.order_items where order_id = v_order.id)
     <> v_order.subtotal_pence then
    raise exception 'Order lines do not add up to the subtotal' using errcode = '23514';
  end if;
  if (select coalesce(sum(discount_pence), 0) from public.order_items where order_id = v_order.id)
     <> v_order.discount_pence then
    raise exception 'Line discounts do not add up to the order discount' using errcode = '23514';
  end if;

  for v_promo in select * from jsonb_array_elements(coalesce(p -> 'promotions', '[]'::jsonb)) loop
    select * into v_promotion from public.promotions
    where id = (v_promo ->> 'promotion_id')::uuid
    for update;
    if not found or v_promotion.status <> 'active' then
      raise exception 'promotion_unavailable' using errcode = 'MP001';
    end if;

    v_limit := nullif(v_promotion.rules #>> '{usage,maxRedemptions}', '')::integer;
    v_per_customer := nullif(v_promotion.rules #>> '{usage,maxPerCustomer}', '')::integer;
    select coalesce(u.total, 0), coalesce(u.mine, 0) into v_total, v_mine
    from (select 1) as one
    left join public.promotion_usage(array[v_promotion.id], v_order.user_id, v_order.customer_email) u
      on true;
    if (v_limit is not null and v_total >= v_limit)
       or (v_per_customer is not null and v_mine >= v_per_customer) then
      raise exception 'promotion_unavailable' using errcode = 'MP001';
    end if;

    if nullif(v_promo ->> 'code', '') is not null then
      select * into v_code from public.promo_codes where code = upper(v_promo ->> 'code') for update;
      if not found or v_code.promotion_id <> v_promotion.id then
        raise exception 'promotion_unavailable' using errcode = 'MP001';
      end if;
      if v_code.max_redemptions is not null
         and public.promo_code_usage(v_code.code) >= v_code.max_redemptions then
        raise exception 'promotion_unavailable' using errcode = 'MP001';
      end if;
    elsif not v_promotion.auto_apply then
      raise exception 'promotion_unavailable' using errcode = 'MP001';
    end if;

    insert into public.promotion_redemptions (
      promotion_id, promotion_name, order_id, user_id, customer_email, code,
      discount_pence, delivery_waived_pence
    ) values (
      v_promotion.id,
      v_promotion.name,
      v_order.id,
      v_order.user_id,
      lower(v_order.customer_email),
      upper(nullif(v_promo ->> 'code', '')),
      coalesce((v_promo ->> 'discount_pence')::integer, 0),
      coalesce((v_promo ->> 'delivery_waived_pence')::integer, 0)
    );
  end loop;

  if (select coalesce(sum(discount_pence), 0) from public.promotion_redemptions where order_id = v_order.id)
     <> v_order.discount_pence then
    raise exception 'Promotion discounts do not add up to the order discount' using errcode = '23514';
  end if;

  return jsonb_build_object('id', v_order.id, 'order_number', v_order.order_number, 'created', true);
end;
$$;

-- ---- saving a promotion and its codes together (as the signed-in manager) -----

-- p = {id?, name, description, status, priority, stacking_group, exclusive,
--      auto_apply, rules, banner_show, banner_headline, banner_body,
--      codes: [{code, max_redemptions}]}
create function public.save_promotion(p jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if not public.has_role('manager') then
    raise exception 'Only managers can change promotions' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.promotions (
      name, description, status, priority, stacking_group, exclusive, auto_apply, rules,
      banner_show, banner_headline, banner_body
    ) values (
      p ->> 'name', coalesce(p ->> 'description', ''), p ->> 'status',
      (p ->> 'priority')::integer, p ->> 'stacking_group', (p ->> 'exclusive')::boolean,
      (p ->> 'auto_apply')::boolean, p -> 'rules', (p ->> 'banner_show')::boolean,
      coalesce(p ->> 'banner_headline', ''), coalesce(p ->> 'banner_body', '')
    )
    returning id into v_id;
  else
    update public.promotions set
      name = p ->> 'name',
      description = coalesce(p ->> 'description', ''),
      status = p ->> 'status',
      priority = (p ->> 'priority')::integer,
      stacking_group = p ->> 'stacking_group',
      exclusive = (p ->> 'exclusive')::boolean,
      auto_apply = (p ->> 'auto_apply')::boolean,
      rules = p -> 'rules',
      banner_show = (p ->> 'banner_show')::boolean,
      banner_headline = coalesce(p ->> 'banner_headline', ''),
      banner_body = coalesce(p ->> 'banner_body', '')
    where id = v_id;
    if not found then
      raise exception 'Promotion not found' using errcode = 'P0002';
    end if;
  end if;

  delete from public.promo_codes
  where promotion_id = v_id
    and code not in (
      select upper(c ->> 'code') from jsonb_array_elements(coalesce(p -> 'codes', '[]'::jsonb)) c
    );
  insert into public.promo_codes (code, promotion_id, max_redemptions)
  select upper(c ->> 'code'), v_id, nullif(c ->> 'max_redemptions', '')::integer
  from jsonb_array_elements(coalesce(p -> 'codes', '[]'::jsonb)) c
  on conflict (code) do update
    set max_redemptions = excluded.max_redemptions
    -- A code already used by a different promotion is refused, not stolen.
    where public.promo_codes.promotion_id = excluded.promotion_id;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p -> 'codes', '[]'::jsonb)) c
    join public.promo_codes pc on pc.code = upper(c ->> 'code')
    where pc.promotion_id <> v_id
  ) then
    raise exception 'That code is already used by another promotion' using errcode = '23505';
  end if;

  return v_id;
end;
$$;

-- ---- access --------------------------------------------------------------------

alter table public.promotions enable row level security;
alter table public.promo_codes enable row level security;
alter table public.promotion_redemptions enable row level security;

revoke all on table public.promotions, public.promo_codes, public.promotion_redemptions
from anon, authenticated, public;

grant select on table public.promotions to anon, authenticated;
grant insert, update, delete on table public.promotions to authenticated;
grant select, insert, update, delete on table public.promo_codes to authenticated;
grant select on table public.promotion_redemptions to authenticated;

-- Customers may see live offers that apply on their own. Code-only offers stay
-- hidden until someone has the code; drafts and paused ones are staff-only.
create policy "live automatic offers are public, managers read all" on public.promotions
  for select to anon, authenticated
  using ((status = 'active' and auto_apply) or public.has_role('manager'));
create policy "managers insert promotions" on public.promotions
  for insert to authenticated with check (public.has_role('manager'));
create policy "managers update promotions" on public.promotions
  for update to authenticated using (public.has_role('manager')) with check (public.has_role('manager'));
create policy "managers delete promotions" on public.promotions
  for delete to authenticated using (public.has_role('manager'));

create policy "managers read codes" on public.promo_codes
  for select to authenticated using (public.has_role('manager'));
create policy "managers insert codes" on public.promo_codes
  for insert to authenticated with check (public.has_role('manager'));
create policy "managers update codes" on public.promo_codes
  for update to authenticated using (public.has_role('manager')) with check (public.has_role('manager'));
create policy "managers delete codes" on public.promo_codes
  for delete to authenticated using (public.has_role('manager'));

create policy "managers read redemptions" on public.promotion_redemptions
  for select to authenticated using (public.has_role('manager'));

revoke execute on function
  public.promotion_usage(uuid[], uuid, text),
  public.promo_code_usage(text),
  public.has_previous_order(uuid, text),
  public.promotion_stats()
from public, anon, authenticated;
grant execute on function
  public.promotion_usage(uuid[], uuid, text),
  public.promo_code_usage(text),
  public.has_previous_order(uuid, text),
  public.promotion_stats()
to service_role;

revoke execute on function public.save_promotion(jsonb) from public, anon;
grant execute on function public.save_promotion(jsonb) to authenticated;

create trigger promotions_touch before update on public.promotions
  for each row execute function public.touch_updated_at();
create trigger promotions_audit after insert or update or delete on public.promotions
  for each row execute function public.audit_row_change();
create trigger promo_codes_audit after insert or update or delete on public.promo_codes
  for each row execute function public.audit_row_change();

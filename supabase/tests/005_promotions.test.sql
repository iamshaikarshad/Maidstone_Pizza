-- Promotions: who can see and change them, and usage limits at order time.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'customer5@example.test'),
  ('00000000-0000-0000-0000-0000000005d1', 'manager5@example.test');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000005d1', 'manager');

-- Fixtures: a live automatic offer limited to 2 uses and 1 per customer, a
-- live code-only offer, and a draft.
insert into public.promotions (id, name, status, auto_apply, rules) values
  ('50000000-0000-0000-0000-000000000001', 'T5 auto', 'active', true,
   '{"conditions":{},"reward":{"type":"free_delivery"},"usage":{"maxRedemptions":2,"maxPerCustomer":1}}'),
  ('50000000-0000-0000-0000-000000000002', 'T5 coded', 'active', false,
   '{"conditions":{},"reward":{"type":"free_delivery"},"usage":{}}'),
  ('50000000-0000-0000-0000-000000000003', 'T5 draft', 'draft', true,
   '{"conditions":{},"reward":{"type":"free_delivery"},"usage":{}}');
insert into public.promo_codes (code, promotion_id, max_redemptions) values
  ('T5ONCE', '50000000-0000-0000-0000-000000000002', 1);

-- An order with £2.00 off line one, using the given promotion and code.
create function pg_temp.order_with(p_email text, p_key text, p_promotion uuid, p_code text, p_discount integer default 200)
returns jsonb language sql as $$
  select public.create_order(jsonb_build_object(
    'fulfilment', 'collection',
    'estimated_ready_at', '2030-01-01T18:20:00Z',
    'customer_name', 'T5', 'customer_email', p_email, 'customer_phone', '07000000005',
    'subtotal_pence', 1000, 'discount_pence', p_discount, 'delivery_fee_pence', 0, 'tip_pence', 0,
    'vat_pence', 133, 'total_pence', 1000 - p_discount,
    'allergen_acknowledged', true, 'idempotency_key', p_key,
    'items', jsonb_build_array(jsonb_build_object(
      'name', 'Pizza', 'variant_name', 'Small', 'quantity', 1, 'unit_price_pence', 1000,
      'options_pence', 0, 'line_total_pence', 1000, 'discount_pence', p_discount, 'vat_rate_bp', 2000)),
    'promotions', jsonb_build_array(jsonb_build_object(
      'promotion_id', p_promotion, 'code', p_code, 'discount_pence', p_discount))
  ));
$$;

-- ---- structure ------------------------------------------------------------
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every public table has RLS enabled'
);

-- ---- visibility -----------------------------------------------------------
set local role anon;
select results_eq(
  $$select name from public.promotions where name like 'T5%' order by name$$,
  $$values ('T5 auto'::text)$$,
  'anon sees only live automatic offers'
);
select throws_ok('select * from public.promo_codes', '42501', null, 'anon cannot read codes');
select throws_ok(
  $$select * from public.promotion_redemptions$$, '42501', null, 'anon cannot read redemptions'
);
select throws_ok(
  $$select public.save_promotion('{}'::jsonb)$$, '42501', null, 'anon cannot save a promotion'
);
select throws_ok(
  $$select public.promotion_stats()$$, '42501', null, 'anon cannot read promotion results'
);
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated","user_role":"customer"}';
set local role authenticated;
select is(
  (select count(*)::int from public.promotions where name like 'T5%'), 1,
  'a customer sees only live automatic offers'
);
select is((select count(*)::int from public.promo_codes), 0, 'a customer cannot list codes');
select throws_ok(
  $$select public.save_promotion('{"name":"x"}'::jsonb)$$, '42501', null,
  'a customer cannot save a promotion'
);
select is_empty(
  $$update public.promotions set status = 'active' where name = 'T5 draft' returning id$$,
  'a customer cannot switch on a draft'
);
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000005d1","role":"authenticated","user_role":"manager"}';
set local role authenticated;
select is(
  (select count(*)::int from public.promotions where name like 'T5%'), 3,
  'a manager sees every promotion'
);
select lives_ok(
  $$select public.save_promotion('{
      "name":"T5 saved","description":"","status":"draft","priority":1,"stacking_group":"default",
      "exclusive":false,"auto_apply":false,"banner_show":false,
      "rules":{"conditions":{},"reward":{"type":"free_delivery"},"usage":{}},
      "codes":[{"code":"t5new","max_redemptions":null}]}'::jsonb)$$,
  'a manager can save a promotion with codes'
);
select is(
  (select p.name from public.promo_codes c join public.promotions p on p.id = c.promotion_id
   where c.code = 'T5NEW'),
  'T5 saved', 'codes are stored upper case against their promotion'
);
select throws_ok(
  $$select public.save_promotion('{
      "name":"T5 thief","description":"","status":"draft","priority":1,"stacking_group":"default",
      "exclusive":false,"auto_apply":false,"banner_show":false,
      "rules":{"conditions":{},"reward":{"type":"free_delivery"},"usage":{}},
      "codes":[{"code":"T5ONCE","max_redemptions":null}]}'::jsonb)$$,
  '23505', null, 'a code already used by another promotion is refused'
);
reset role;

-- ---- limits at order time (as the API's service role) -------------------------
set local role service_role;
select lives_ok(
  $$select pg_temp.order_with('a5@example.test', 't5-1', '50000000-0000-0000-0000-000000000001', null)$$,
  'an order can use a live offer'
);
select is(
  (select discount_pence from public.promotion_redemptions where code is null and customer_email = 'a5@example.test'),
  200, 'the use is recorded with its discount'
);
select throws_ok(
  $$select pg_temp.order_with('A5@Example.test', 't5-2', '50000000-0000-0000-0000-000000000001', null)$$,
  'MP001', null, 'the per-customer limit holds, whatever case the email is in'
);
select lives_ok(
  $$select pg_temp.order_with('b5@example.test', 't5-3', '50000000-0000-0000-0000-000000000001', null)$$,
  'a second customer can use it'
);
select throws_ok(
  $$select pg_temp.order_with('c5@example.test', 't5-4', '50000000-0000-0000-0000-000000000001', null)$$,
  'MP001', null, 'the overall limit holds'
);
select throws_ok(
  $$select pg_temp.order_with('d5@example.test', 't5-5', '50000000-0000-0000-0000-000000000002', null)$$,
  'MP001', null, 'a code-only offer cannot be used without its code'
);
select lives_ok(
  $$select pg_temp.order_with('d5@example.test', 't5-6', '50000000-0000-0000-0000-000000000002', 't5once')$$,
  'a single-use code works once'
);
select throws_ok(
  $$select pg_temp.order_with('e5@example.test', 't5-7', '50000000-0000-0000-0000-000000000002', 'T5ONCE')$$,
  'MP001', null, 'a single-use code cannot be used twice'
);
select throws_ok(
  $$select pg_temp.order_with('f5@example.test', 't5-8', '50000000-0000-0000-0000-000000000003', null)$$,
  'MP001', null, 'a draft promotion cannot be used'
);

-- A cancelled order gives its use back.
update public.orders set created_at = now() - interval '3 hours'
where idempotency_key = 't5-1';
select public.expire_pending_orders();
select lives_ok(
  $$select pg_temp.order_with('a5@example.test', 't5-9', '50000000-0000-0000-0000-000000000001', null)$$,
  'a use comes back when its order is cancelled'
);
reset role;

select * from finish();
rollback;

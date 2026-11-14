-- Admin completion: refunds, staff roles, customer flags, directory, reports.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a1', 'customer6@example.test'),
  ('00000000-0000-0000-0000-0000000006b1', 'kitchen6@example.test'),
  ('00000000-0000-0000-0000-0000000006d1', 'manager6@example.test'),
  ('00000000-0000-0000-0000-0000000006e1', 'admin6@example.test'),
  ('00000000-0000-0000-0000-0000000006f1', 'newstaff6@example.test');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000006b1', 'kitchen'),
  ('00000000-0000-0000-0000-0000000006d1', 'manager'),
  ('00000000-0000-0000-0000-0000000006e1', 'admin');

-- A paid £10 collection order placed on 5 January 2031 by a guest, with its payment.
insert into public.orders (
  id, fulfilment, status, estimated_ready_at, customer_name, customer_email, customer_phone,
  subtotal_pence, discount_pence, delivery_fee_pence, tip_pence, vat_pence, total_pence,
  allergen_acknowledged, paid_at, created_at
) values (
  '60000000-0000-0000-0000-000000000001', 'collection', 'RECEIVED', '2031-01-05T18:30:00Z',
  'T6 Guest', 'T6.Guest@Example.test', '07000 000006',
  1000, 0, 0, 0, 167, 1000, true, '2031-01-05T18:01:00Z', '2031-01-05T18:00:00Z'
);
insert into public.order_items (
  order_id, name, variant_name, quantity, unit_price_pence, options_pence, line_total_pence, vat_rate_bp
) values ('60000000-0000-0000-0000-000000000001', 'T6 Pizza', 'Large', 2, 500, 0, 1000, 2000);
insert into public.payments (id, order_id, provider, provider_ref, amount_pence, status) values
  ('60000000-0000-0000-0000-0000000000a1', '60000000-0000-0000-0000-000000000001',
   'simulator', 'sim_t6_one', 1000, 'succeeded');

-- ---- structure ------------------------------------------------------------
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every public table has RLS enabled'
);

-- ---- who can call what ------------------------------------------------------
set local role anon;
select throws_ok('select * from public.refunds', '42501', null, 'anon cannot read refunds');
select throws_ok(
  $$select public.sales_report('2031-01-01', '2031-01-31')$$, '42501', null,
  'anon cannot read sales'
);
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000006d1","role":"authenticated","user_role":"manager"}';
set local role authenticated;
select throws_ok(
  $$select public.request_refund('60000000-0000-0000-0000-000000000001', 100, 'x', null, 'manager')$$,
  '42501', null, 'a manager cannot refund directly (only through the API)'
);
select throws_ok(
  $$select * from public.staff_members()$$, '42501', null, 'staff list is API only'
);
select throws_ok(
  $$select public.set_staff_role('customer6@example.test', 'admin', null)$$, '42501', null,
  'a manager cannot change roles directly'
);
select throws_ok(
  $$select * from public.customer_directory(null, 10, 0)$$, '42501', null,
  'customer directory is API only'
);
select throws_ok(
  $$select * from public.user_emails(array['00000000-0000-0000-0000-0000000006a1'::uuid])$$,
  '42501', null, 'email lookup is API only'
);
reset role;

-- ---- customer flags ---------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000006a1","role":"authenticated","user_role":"customer"}';
set local role authenticated;
select throws_ok(
  $$insert into public.customer_flags (user_id, is_blocked) values ('00000000-0000-0000-0000-0000000006a1', false)$$,
  '42501', null, 'a customer cannot write flags'
);
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000006b1","role":"authenticated","user_role":"kitchen"}';
set local role authenticated;
select throws_ok(
  $$insert into public.customer_flags (user_id, is_blocked) values ('00000000-0000-0000-0000-0000000006a1', true)$$,
  '42501', null, 'kitchen staff cannot block a customer'
);
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000006d1","role":"authenticated","user_role":"manager"}';
set local role authenticated;
select lives_ok(
  $$insert into public.customer_flags (user_id, is_blocked, internal_notes, updated_by)
    values ('00000000-0000-0000-0000-0000000006a1', true, 'test', '00000000-0000-0000-0000-0000000006d1')$$,
  'a manager can block a customer'
);
select lives_ok(
  $$update public.customer_flags set is_blocked = false where user_id = '00000000-0000-0000-0000-0000000006a1'$$,
  'a manager can unblock a customer'
);
select is(
  (select count(*)::int from public.refunds where order_id = '60000000-0000-0000-0000-000000000001'),
  0, 'a manager can read refunds'
);
reset role;
select is(
  (select actor_id from public.audit_log
   where entity = 'customer_flags' and entity_id = '00000000-0000-0000-0000-0000000006a1'
   order by id desc limit 1),
  '00000000-0000-0000-0000-0000000006d1'::uuid,
  'the audit log names the manager who changed the flag'
);

-- ---- refunds ------------------------------------------------------------------------
-- From here on, act as the API does: secret key, no person in the token.
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  (public.request_refund('60000000-0000-0000-0000-000000000001', 300, 'cold pizza',
     '00000000-0000-0000-0000-0000000006d1', 'manager') ->> 'refunded_after_pence')::int,
  300, 'a part refund is reserved'
);
select is(
  (select actor_id from public.audit_log where entity = 'refunds' order by id desc limit 1),
  '00000000-0000-0000-0000-0000000006d1'::uuid,
  'the audit log names who asked for the refund'
);
select is(
  (select reason from public.audit_log where entity = 'refunds' order by id desc limit 1),
  'cold pizza', 'the audit log keeps the reason'
);
select throws_ok(
  $$select public.request_refund('60000000-0000-0000-0000-000000000001', 800, 'too much', null, 'manager')$$,
  'MP002', null, 'cannot refund more than is left'
);
select throws_ok(
  $$select public.request_refund('60000000-0000-0000-0000-000000000001', 0, 'zero', null, 'manager')$$,
  'MP002', null, 'cannot refund nothing'
);
select is(
  (public.request_refund('60000000-0000-0000-0000-000000000001', null, 'the rest', null, 'manager')
     ->> 'amount_pence')::int,
  700, 'a full refund takes what is left'
);
select is(
  public.request_refund('60000000-0000-0000-0000-000000000001', null, 'again', null, 'manager'),
  null, 'nothing is left after that'
);
select lives_ok(
  $$select public.finish_refund(
      (select id from public.refunds where reason = 'the rest'), false, 'card expired')$$,
  'a refused refund is recorded'
);
select is(
  (public.request_refund('60000000-0000-0000-0000-000000000001', null, 'retry', null, 'manager')
     ->> 'amount_pence')::int,
  700, 'a refused refund frees its amount'
);
select throws_ok(
  $$select public.request_refund('60000000-0000-0000-0000-0000000000ff', null, 'x', null, 'manager')$$,
  'P0002', null, 'an order with no payment cannot be refunded'
);

-- ---- promotions: a rejected order gives its code back --------------------------------
insert into public.promotions (id, name, status, auto_apply, rules) values
  ('60000000-0000-0000-0000-0000000000b1', 'T6 coded', 'active', false,
   '{"conditions":{},"reward":{"type":"free_delivery"},"usage":{}}');
insert into public.promo_codes (code, promotion_id, max_redemptions) values
  ('T6ONCE', '60000000-0000-0000-0000-0000000000b1', 1);
insert into public.promotion_redemptions (promotion_id, promotion_name, order_id, customer_email, code)
values ('60000000-0000-0000-0000-0000000000b1', 'T6 coded', '60000000-0000-0000-0000-000000000001',
        't6.guest@example.test', 'T6ONCE');
select is(public.promo_code_usage('T6ONCE'), 1::bigint, 'a live order uses the code');
select public.transition_order('60000000-0000-0000-0000-000000000001', 'REJECTED', null, 'kitchen', 'test');
select public.transition_order('60000000-0000-0000-0000-000000000001', 'REFUNDED', null, 'system', 'test');
select is(
  public.promo_code_usage('T6ONCE'), 0::bigint,
  'a rejected then refunded order gives the code back'
);

-- ---- staff roles ------------------------------------------------------------------------
select throws_ok(
  $$select public.set_staff_role('nobody6@example.test', 'kitchen', null)$$,
  'P0002', null, 'a role needs an existing account'
);
select lives_ok(
  $$select public.set_staff_role(' NewStaff6@Example.test ', 'kitchen', '00000000-0000-0000-0000-0000000006e1')$$,
  'an admin can make someone kitchen staff (email in any case)'
);
select is(
  (select role from public.user_roles where user_id = '00000000-0000-0000-0000-0000000006f1'),
  'kitchen'::public.app_role, 'the role is saved'
);
select is(
  (select actor_id from public.audit_log
   where entity = 'user_roles' and entity_id = '00000000-0000-0000-0000-0000000006f1'
   order by id desc limit 1),
  '00000000-0000-0000-0000-0000000006e1'::uuid,
  'the audit log names the admin who changed the role'
);
select lives_ok(
  $$select public.set_staff_role('newstaff6@example.test', null, null)$$,
  'a staff role can be removed'
);
-- Leave the fixture admin as the only admin (rolled back at the end).
delete from public.user_roles where role = 'admin' and user_id <> '00000000-0000-0000-0000-0000000006e1';
select throws_ok(
  $$select public.set_staff_role('admin6@example.test', 'manager', null)$$,
  'MP003', null, 'the last admin cannot be removed'
);

-- ---- customers and reports ------------------------------------------------------------------
select is(
  (select name from public.customer_directory('t6.guest', 10, 0)),
  'T6 Guest', 'guests are found by email, in any case'
);
select is(
  (select count(*)::int from public.customer_directory('manager6@', 10, 0)),
  0, 'staff accounts are not listed as customers'
);
select is(
  (select (public.sales_report('2031-01-05', '2031-01-05') -> 'days' -> 0 ->> 'refunded_orders')::int),
  0, 'the report counts the order (refunds are confirmed by the provider, not yet here)'
);

select * from finish();
rollback;

-- Push tokens: only the API can read or write them, and only real Expo tokens are kept.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'customer7@example.test');
insert into public.orders (
  id, user_id, fulfilment, estimated_ready_at, customer_name, customer_email, customer_phone,
  subtotal_pence, vat_pence, total_pence, allergen_acknowledged
) values (
  '70000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000007a1', 'collection',
  '2031-01-05T18:30:00Z', 'T7', 'customer7@example.test', '07000 000007', 1000, 167, 1000, true
);

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every public table has RLS enabled'
);

select lives_ok(
  $$insert into public.order_push_tokens (order_id, token)
    values ('70000000-0000-0000-0000-000000000001', 'ExponentPushToken[abcDEF123_-xyz]')$$,
  'the API can store an Expo push token'
);
select throws_ok(
  $$insert into public.order_push_tokens (order_id, token)
    values ('70000000-0000-0000-0000-000000000001', 'https://evil.example/hook')$$,
  '23514', null, 'anything that is not an Expo token is refused'
);

set local role anon;
select throws_ok('select * from public.order_push_tokens', '42501', null, 'anon cannot read tokens');
reset role;

-- Even the customer who placed the order cannot read or change it directly.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000007a1","role":"authenticated","user_role":"customer"}';
set local role authenticated;
select throws_ok(
  'select * from public.order_push_tokens', '42501', null, 'a customer cannot read tokens'
);
select throws_ok(
  $$delete from public.order_push_tokens where order_id = '70000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'a customer cannot delete tokens'
);
reset role;

select * from finish();
rollback;

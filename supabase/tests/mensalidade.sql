-- Confere bloqueio e permissões da mensalidade num Postgres vazio (nunca no banco de verdade):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/mensalidade.sql
begin;
do $$ begin
  create role anon; create role authenticated; create role service_role bypassrls;
exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role; -- como no Supabase
-- o que as migrações das contas e do catálogo já criaram
create table accounts (user_id uuid primary key references auth.users (id) on delete cascade, app text not null default 'venda');
create table admins (user_id uuid primary key references auth.users (id) on delete cascade);

\ir ../migrations/20261226180000_mensalidade.sql
\ir ../migrations/20261226180000_mensalidade.sql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
insert into auth.users values ('00000000-0000-0000-0000-00000000000d'), ('00000000-0000-0000-0000-00000000000e');
insert into admins values ('00000000-0000-0000-0000-00000000000d');
insert into accounts values ('00000000-0000-0000-0000-00000000000a', 'venda'), ('00000000-0000-0000-0000-00000000000e', 'copia');
insert into billing_exempt values ('00000000-0000-0000-0000-00000000000c');
create function pg_temp.up(c text) returns boolean language sql as $$ select has_active_subscription(('00000000-0000-0000-0000-00000000000' || c)::uuid) $$;
create function pg_temp.sub(st text, ends interval, canceled boolean default false, refund boolean default false) returns void language sql as $$
  delete from subscriptions where user_id = '00000000-0000-0000-0000-00000000000a';
  insert into subscriptions (user_id, environment, method, price_cents, status, current_period_end, canceled_at, refund_requested_at, first_paid_at)
  values ('00000000-0000-0000-0000-00000000000a', 'on', 'PIX', 2490, st, now() + ends, case when canceled then now() end, case when refund then now() end, now()) $$;

do $$ begin
  assert pg_temp.up('a'), 'desligada: libera todos';
  update billing_settings set mode = 'test';
  assert pg_temp.up('a'), 'teste: libera todos';
  update billing_settings set mode = 'on';
  assert not pg_temp.up('a'), 'ligada: sem assinatura bloqueia';
  assert pg_temp.up('c'), 'conta liberada passa';
  assert pg_temp.up('d'), 'administrador passa';
  assert pg_temp.up('e'), 'cópia pessoal passa';
  assert not has_active_subscription(null), 'sem usuário bloqueia';
  perform pg_temp.sub('active', '5 days');               assert pg_temp.up('a'), 'em dia';
  perform pg_temp.sub('past_due', '-6 days');            assert pg_temp.up('a'), 'dentro da tolerância';
  perform pg_temp.sub('past_due', '-8 days');            assert not pg_temp.up('a'), 'passou da tolerância';
  perform pg_temp.sub('canceled', '5 days', true);       assert pg_temp.up('a'), 'cancelada usa o mês pago';
  perform pg_temp.sub('canceled', '-1 day', true);       assert not pg_temp.up('a'), 'cancelada não tem tolerância';
  perform pg_temp.sub('canceled', '5 days', true, true); assert not pg_temp.up('a'), 'reembolso encerra na hora';
  perform pg_temp.sub('pending', null);                  assert not pg_temp.up('a'), 'sem pagar não libera';
  perform pg_temp.sub('active', '5 days');
  update subscriptions set environment = 'test';         assert not pg_temp.up('a'), 'assinatura de teste não vale na cobrança real';
  perform pg_temp.sub('active', '5 days');
  begin
    insert into subscriptions (user_id, environment, method, price_cents) values ('00000000-0000-0000-0000-00000000000a', 'on', 'PIX', 1);
    assert false, 'deveria recusar a segunda assinatura';
  exception when unique_violation then null; end;
end $$;

-- o navegador só enxerga a própria situação, e só por my_billing()
set local role authenticated;
do $$ declare b jsonb; t text; begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000a', true);
  b := my_billing();
  assert b->>'visible' = 'true' and b#>>'{subscription,status}' = 'active' and b->>'can_upload' = 'true', b::text;
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000b', true);
  b := my_billing();
  assert b->'subscription' = 'null' and b->>'can_upload' = 'false', b::text;
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000c', true);
  assert my_billing()->>'exempt' = 'true';
  foreach t in array array['billing_settings', 'billing_exempt', 'subscriptions', 'billing_payments', 'billing_events'] loop
    begin execute 'select 1 from public.' || t; assert false, t || ' aberta para leitura'; exception when insufficient_privilege then null; end;
    begin execute 'delete from public.' || t; assert false, t || ' aberta para escrita'; exception when insufficient_privilege then null; end;
  end loop;
  begin perform has_active_subscription(null); assert false, 'função interna exposta'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform my_billing(); assert false, 'visitante chama my_billing'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- apagar a conta mantém o registro da cobrança, sem ligação com a pessoa
-- cobrança desligada: a assinatura real continua visível, para poder ser cancelada
update billing_settings set mode = 'off';
do $$ declare b jsonb; begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000a', true);
  b := my_billing();
  assert b->>'visible' = 'true' and b#>>'{subscription,status}' = 'active' and b->>'can_subscribe' = 'false', b::text;
  update subscriptions set status = 'canceled', canceled_at = now(), refund_requested_at = now();
  b := my_billing();
  assert b->>'visible' = 'true' and b#>>'{subscription,refund_until}' is not null, 'reembolso pendente não some: ' || b::text;
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000b', true);
  assert my_billing()->>'visible' = 'false';
end $$;

insert into billing_payments (provider_payment_id, subscription_id, amount_cents, status, due_date) select 'pay_1', id, 2490, 'RECEIVED', current_date from subscriptions;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from billing_payments) = 1 and (select user_id is null from subscriptions);
end $$;
\echo tudo certo
rollback;

-- Confere bloqueio, vitrine e permissões do pagamento único num Postgres vazio (nunca no banco de verdade):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/pagamento_unico.sql
begin;
do $$ begin
  create role anon; create role authenticated; create role service_role bypassrls;
exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, storage, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role; -- como no Supabase
create table storage.objects (bucket_id text, name text);
alter table storage.objects enable row level security;
grant select on storage.objects to anon, authenticated;
create table accounts (user_id uuid primary key references auth.users (id) on delete cascade, app text not null default 'venda');
create table admins (user_id uuid primary key references auth.users (id) on delete cascade);
create function is_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;
create function admin_guard(p_fresh boolean) returns void language plpgsql security definer as $$ begin if not public.is_admin() then raise exception 'negado' using errcode = '42501'; end if; end $$;
create table comics (id uuid primary key default gen_random_uuid(), user_id uuid, title text, series text, issue text, year int, collection text, arc text,
  arc_order numeric, reading_order int, page_count int, format text, file_size bigint, file_path text, cover_path text, created_at timestamptz default now(),
  in_catalog boolean default false, license text default 'sem_licenca');
alter table comics enable row level security;
create policy "comics: catalogo le" on comics for select to authenticated using (in_catalog);
create policy "comics bucket: catalogo le" on storage.objects for select to authenticated using (bucket_id = 'comics');

\ir ../migrations/20261226181000_mensalidade.sql
\ir ../migrations/20261230035531_pagamento_unico.sql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000d'), ('00000000-0000-0000-0000-00000000000e');
insert into admins values ('00000000-0000-0000-0000-00000000000d');
insert into accounts values ('00000000-0000-0000-0000-00000000000e', 'copia');
insert into comics (title, in_catalog, license, cover_path, file_path) values
  ('Livre', true, 'dominio_publico', 'capa-livre', 'f1'), ('Sem licença', true, 'sem_licenca', 'capa-sem', 'f2'), ('De alguém', false, 'sem_licenca', 'capa-alguem', 'f3');
insert into storage.objects values ('comics', 'capa-livre'), ('comics', 'capa-sem'), ('comics', 'capa-alguem');
create function pg_temp.up(c text) returns boolean language sql as $$ select has_active_subscription(('00000000-0000-0000-0000-00000000000' || c)::uuid) $$;
create function pg_temp.locked(c text) returns boolean language sql as $$
  select set_config('test.uid', case when c = '' then '' else '00000000-0000-0000-0000-00000000000' || c end, true); select (my_pass() ->> 'locked')::boolean $$;

do $$ begin
  assert pg_temp.up('a') and not pg_temp.locked('a') and not pg_temp.locked(''), 'desligada: ninguém é barrado';
  assert (select count(*) from vitrine()) = 0, 'desligada: sem vitrine';
  update billing_settings set mode = 'test';
  assert pg_temp.locked('d') and not pg_temp.locked('a') and not pg_temp.locked(''), 'teste: só o administrador vê a janela';
  assert (select count(*) from vitrine()) = 0, 'teste: sem vitrine';
  insert into pass_purchases (user_id, environment, method, price_cents, status, paid_at) values ('00000000-0000-0000-0000-00000000000d', 'test', 'PIX', 2490, 'paid', now());
  assert not pg_temp.locked('d'), 'teste pago';
  update billing_settings set mode = 'on';
  assert not pg_temp.up('a') and pg_temp.locked('a') and pg_temp.locked(''), 'ligada: sem pagar bloqueia';
  assert pg_temp.up('d') and pg_temp.up('e') and not pg_temp.locked('d') and not pg_temp.locked('e'), 'administrador e cópia passam';
  insert into pass_purchases (user_id, environment, method, price_cents, payment_id) values ('00000000-0000-0000-0000-00000000000a', 'on', 'PIX', 2490, 'pay_1');
  assert not pg_temp.up('a') and pg_temp.locked('a') and my_pass() ->> 'pending' = 'PIX', 'esperando não libera';
  begin
    insert into pass_purchases (user_id, environment, method, price_cents) values ('00000000-0000-0000-0000-00000000000a', 'on', 'PIX', 2490);
    assert false, 'deveria recusar a segunda cobrança em aberto';
  exception when unique_violation then null; end;
  update pass_purchases set status = 'paid', paid_at = now() where payment_id = 'pay_1';
  assert pg_temp.up('a') and not pg_temp.locked('a') and my_pass() -> 'purchase' ->> 'status' = 'paid', 'pago libera';
  assert pg_temp.locked('b'), 'o pagamento de um não libera outro';
  update pass_purchases set environment = 'test' where payment_id = 'pay_1';
  assert not pg_temp.up('a'), 'pagamento de teste não vale na venda';
  update pass_purchases set environment = 'on', refund_requested_at = now() where payment_id = 'pay_1';
  assert not pg_temp.up('a'), 'devolução tira o acesso';
end $$;

set local role anon;
do $$ begin
  assert (select array_agg(title) from vitrine()) = array['Livre'], 'vitrine só com HQ licenciada';
  assert (select array_agg(name) from storage.objects) = array['capa-livre'], 'visitante só vê capa licenciada';
  begin perform * from pass_purchases; assert false, 'visitante não lê pagamentos'; exception when insufficient_privilege then null; end;
  begin perform admin_pass_summary(); assert false, 'visitante não chama a administração'; exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
do $$ begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000b', true);
  assert (select array_agg(title) from comics) = array['Livre'], 'cliente não vê HQ sem licença';
  assert (select count(*) from storage.objects) = 1;
  assert (select count(*) from pass_purchases) = 0, 'não lê o pagamento dos outros';
  begin insert into pass_purchases (user_id, environment, method, price_cents, status) values (auth.uid(), 'on', 'PIX', 1, 'paid'); assert false, 'não se libera sozinho'; exception when insufficient_privilege then null; end;
  begin perform pass_paid(auth.uid(), 'on'); assert false; exception when insufficient_privilege then null; end;
  begin perform admin_pass_summary(); assert false, 'cliente não é administrador'; exception when insufficient_privilege then null; end;
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000a', true);
  assert (select count(*) from pass_purchases) = 1, 'lê o próprio';
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000d', true);
  assert (select count(*) from comics) = 2, 'administrador vê as sem licença';
  assert (admin_pass_summary() ->> 'paid')::int = 0 and jsonb_array_length(admin_passes('00000000-0000-0000-0000-00000000000a')) = 1;
end $$;
rollback;
\echo ok

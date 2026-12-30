-- LGPD e Marco Civil: aceite dos termos, registros de acesso e pedidos sobre dados.
-- Só acrescenta objetos. As três tabelas NÃO têm chave estrangeira para auth.users de propósito:
-- a lei pede guarda depois da exclusão da conta. O app não grava direto nelas, só pelas funções.

-- 1) Aceite dos termos e da política ----------------------------------------
create table if not exists public.legal_acceptances (
  id           bigint generated always as identity primary key,
  user_id      uuid not null,
  email        text,                                -- e-mail da conta no momento do aceite
  versao       text not null check (versao ~ '^\d{4}-\d{2}-\d{2}$'),
  maior_de_18  boolean not null check (maior_de_18),
  origem       text not null check (origem in ('cadastro', 'app')),
  aceito_em    timestamptz not null default now(),
  encerrado_em timestamptz,                         -- quando a conta foi excluída (inicia os 5 anos)
  unique (user_id, versao)
);
comment on table public.legal_acceptances is 'Prova do aceite. Guardar até 5 anos depois de encerrado_em.';

-- 2) Registros de acesso (Marco Civil, art. 15): 6 meses ----------------------
create table if not exists public.access_logs (
  id        bigint generated always as identity primary key,
  user_id   uuid not null,
  ip        inet,
  acesso_em timestamptz not null default now()
);
create index if not exists access_logs_user_idx on public.access_logs (user_id, acesso_em desc);
create index if not exists access_logs_data_idx on public.access_logs (acesso_em);
comment on table public.access_logs is 'Sigiloso. Data, hora e IP por 6 meses. Entregar a terceiros só com ordem judicial.';

-- 3) Pedidos sobre dados pessoais (LGPD, art. 18) -----------------------------
create table if not exists public.data_requests (
  id            bigint generated always as identity primary key,
  protocolo     text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  user_id       uuid not null,
  email         text not null,
  tipo          text not null check (tipo in ('acesso', 'correcao', 'copia', 'exclusao', 'oposicao', 'compartilhamento', 'outro')),
  mensagem      text not null default '' check (char_length(mensagem) <= 2000),
  criado_em     timestamptz not null default now(),
  prazo         date not null default ((now() at time zone 'America/Sao_Paulo')::date + 15),
  respondido_em timestamptz,
  resposta      text
);
create index if not exists data_requests_user_idx on public.data_requests (user_id, criado_em desc);
comment on table public.data_requests is 'Responder até "prazo". Guardar 5 anos depois de respondido_em.';

-- Cada pessoa lê só as próprias linhas; ninguém grava, altera ou apaga pelo app ----
alter table public.legal_acceptances enable row level security;
alter table public.access_logs enable row level security;
alter table public.data_requests enable row level security;
revoke all on public.legal_acceptances, public.access_logs, public.data_requests from public, anon, authenticated;
grant select on public.legal_acceptances, public.access_logs, public.data_requests to authenticated;
do $$ begin
  create policy "aceite: dono le"  on public.legal_acceptances for select to authenticated using ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "acesso: dono le"  on public.access_logs       for select to authenticated using ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "pedidos: dono le" on public.data_requests     for select to authenticated using ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;

-- 4) Funções que o app chama ---------------------------------------------------
create or replace function public.aceitar_termos(p_versao text, p_maior_de_18 boolean)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_em timestamptz;
begin
  if v_uid is null then raise exception 'Entre na sua conta.'; end if;
  if p_maior_de_18 is not true then raise exception 'O HQverso é para maiores de 18 anos.'; end if;
  if not exists (select 1 from auth.users u where u.id = v_uid) then raise exception 'Conta não encontrada.'; end if;
  -- não dá para aceitar de antemão uma versão que ainda não existe
  if p_versao is null or p_versao !~ '^\d{4}-\d{2}-\d{2}$' or p_versao < '2026-12-26'
     or p_versao > to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') then
    raise exception 'Versão dos termos inválida.';
  end if;
  insert into public.legal_acceptances (user_id, email, versao, maior_de_18, origem)
  values (v_uid, (select u.email from auth.users u where u.id = v_uid), p_versao, true, 'app')
  on conflict (user_id, versao) do nothing;
  select a.aceito_em into v_em from public.legal_acceptances a where a.user_id = v_uid and a.versao = p_versao;
  return v_em;
end $$;

create or replace function public.registrar_acesso()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); h json; v_ip inet;
begin
  if v_uid is null then return; end if;
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
    v_ip := trim(coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1)))::inet;
  exception when others then v_ip := null;
  end;
  -- uma linha por hora para a mesma conta e o mesmo IP
  if not exists (select 1 from public.access_logs a where a.user_id = v_uid and a.ip is not distinct from v_ip
                 and a.acesso_em > now() - interval '1 hour') then
    insert into public.access_logs (user_id, ip) values (v_uid, v_ip);
    -- descarte dos prazos vencidos, em lotes pequenos; falha aqui não desfaz o registro
    begin
      delete from public.access_logs where id in (
        select id from public.access_logs where acesso_em < now() - interval '6 months' order by acesso_em limit 500);
      delete from public.legal_acceptances where encerrado_em < now() - interval '5 years';
      delete from public.data_requests where respondido_em < now() - interval '5 years';
    exception when others then raise warning 'descarte não feito: %', sqlerrm;
    end;
  end if;
end $$;

create or replace function public.criar_pedido_dados(p_tipo text, p_mensagem text default '')
returns json language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); r public.data_requests;
begin
  if v_uid is null then raise exception 'Entre na sua conta.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pedido:' || v_uid::text, 0));
  if (select count(*) from public.data_requests d where d.user_id = v_uid and d.criado_em > now() - interval '1 day') >= 5 then
    raise exception 'Você já enviou 5 pedidos hoje. Tente de novo amanhã.';
  end if;
  insert into public.data_requests (user_id, email, tipo, mensagem)
  values (v_uid, (select u.email from auth.users u where u.id = v_uid), p_tipo, coalesce(p_mensagem, ''))
  returning * into r;
  return json_build_object('protocolo', r.protocolo, 'prazo', r.prazo);
end $$;

revoke all on function public.aceitar_termos(text, boolean), public.registrar_acesso(), public.criar_pedido_dados(text, text) from public, anon;
grant execute on function public.aceitar_termos(text, boolean), public.registrar_acesso(), public.criar_pedido_dados(text, text) to authenticated;

-- 5) Aceite marcado no cadastro e fim da conta ----------------------------------
-- O cadastro manda { aceite: { versao, maior_de_18 } } nos dados do usuário. Uma falha aqui nunca
-- impede o cadastro nem a exclusão: sem registro, o app pede o aceite na primeira entrada.
create or replace function public.lgpd_aceite_no_cadastro()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a jsonb := new.raw_user_meta_data->'aceite';
begin
  if a->>'versao' is not null then
    insert into public.legal_acceptances (user_id, email, versao, maior_de_18, origem)
    values (new.id, new.email, a->>'versao', (a->>'maior_de_18')::boolean, 'cadastro')
    on conflict (user_id, versao) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'aceite no cadastro não gravado: %', sqlerrm;
  return new;
end $$;

create or replace function public.lgpd_conta_excluida()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.legal_acceptances set encerrado_em = now() where user_id = old.id and encerrado_em is null;
  return old;
exception when others then
  raise warning 'fim da conta não anotado: %', sqlerrm;
  return old;
end $$;
revoke all on function public.lgpd_aceite_no_cadastro(), public.lgpd_conta_excluida() from public, anon, authenticated;

create or replace trigger lgpd_aceite_no_cadastro after insert on auth.users
  for each row execute function public.lgpd_aceite_no_cadastro();
create or replace trigger lgpd_conta_excluida after delete on auth.users
  for each row execute function public.lgpd_conta_excluida();

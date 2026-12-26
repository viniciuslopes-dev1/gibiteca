-- Contas de clientes: cadastro com chave de abertura, limite de espaço conferido no
-- servidor e isolamento entre estantes. Só acrescenta: nenhuma tabela, linha ou política
-- existente é apagada. As travas novas são políticas RESTRITIVAS, somadas às atuais.

-- 1) Configuração geral (uma linha só; muda pelo painel ou pelo servidor) ----
create table public.app_config (
  id                  boolean primary key default true check (id),
  signup_open         boolean not null default false,                -- cadastro aberto ao público?
  default_quota_bytes bigint  not null default 20 * 1024::bigint ^ 3, -- espaço de cada cliente novo: 20 GB
  max_file_bytes      bigint  not null default 2 * 1024::bigint ^ 3,  -- maior arquivo aceito: 2 GB
  max_files           int     not null default 10000
);
insert into public.app_config default values;
alter table public.app_config enable row level security;
revoke all on public.app_config from public, anon, authenticated;
grant select on public.app_config to anon, authenticated;
grant all on public.app_config to service_role;
create policy "config: todos leem" on public.app_config for select to anon, authenticated using (true);

-- 2) Cadastro: aberto por app_config.signup_open ou para e-mails convidados --
create table public.signup_allowlist (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.signup_allowlist enable row level security;
revoke all on public.signup_allowlist from public, anon, authenticated;
grant all on public.signup_allowlist to service_role;
insert into public.signup_allowlist (email)
  select lower(email) from auth.users where email is not null
  union select lower(member_email) from public.library_members
on conflict do nothing;

-- mesmo gatilho de antes (gibiteca_only_owner em auth.users); muda só a regra
create or replace function public.gibiteca_only_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.app_config where signup_open)
     or exists (select 1 from public.signup_allowlist a where a.email = lower(new.email)) then
    return new;
  end if;
  raise exception 'Cadastro fechado';
end $$;
revoke execute on function public.gibiteca_only_owner() from public, anon, authenticated;

-- 3) Conta de cada cliente ---------------------------------------------------
create table public.accounts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  quota_bytes bigint check (quota_bytes >= 0), -- nulo = sem limite
  created_at  timestamptz not null default now(),
  deleting_at timestamptz                      -- exclusão em andamento: bloqueia envios
);
alter table public.accounts enable row level security;
revoke all on public.accounts from public, anon, authenticated;
grant select on public.accounts to authenticated;
grant all on public.accounts to service_role;
create policy "accounts: dono le" on public.accounts for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.create_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (user_id, quota_bytes)
  select new.id, c.default_quota_bytes from public.app_config c
  on conflict do nothing;
  return new;
end $$;
revoke execute on function public.create_account() from public, anon, authenticated;
create or replace trigger create_account after insert on auth.users
  for each row execute function public.create_account();

-- quem já tem estante continua sem limite; os demais recebem o padrão
insert into public.accounts (user_id, quota_bytes, created_at)
select u.id,
       case when exists (select 1 from public.comics c where c.user_id = u.id) then null else k.default_quota_bytes end,
       u.created_at
from auth.users u cross join public.app_config k
on conflict do nothing;

-- 4) Arquivos enviados: é daqui que sai o espaço usado -----------------------
-- O tamanho é o que o servidor assinou e conferiu no R2, não o que o app declara.
-- Cada linha é um arquivo no R2 e a linha só some depois que o link de envio venceu:
--   reserved = link entregue; stored = conferido; released = apagado, esperando a faxina.
create table public.uploads (
  user_id    uuid not null references auth.users (id) on delete cascade,
  comic_id   uuid not null,
  object_key text not null unique,
  size_bytes bigint not null check (size_bytes >= 0),
  status     text not null default 'reserved' check (status in ('reserved', 'stored', 'released')),
  created_at timestamptz not null default now(),
  primary key (user_id, comic_id)
);
create index uploads_pending_idx on public.uploads (created_at) where status <> 'stored';
alter table public.uploads enable row level security;
revoke all on public.uploads from public, anon, authenticated;
grant select on public.uploads to authenticated;
grant all on public.uploads to service_role;
create policy "uploads: dono le" on public.uploads for select to authenticated
  using (user_id = (select auth.uid()));

insert into public.uploads (user_id, comic_id, object_key, size_bytes, status, created_at)
select user_id, id, file_path, coalesce(file_size, 0), 'stored', created_at
from public.comics where storage = 'r2'
on conflict do nothing;

-- Um arquivo apagado ainda ocupa espaço até uma hora depois do envio: antes disso, um link de
-- envio usado de novo poderia gravar um arquivo que ninguém conta.
create or replace function public.upload_counts(u public.uploads)
returns boolean language sql stable set search_path = '' as $$
  select u.status <> 'released' or u.created_at > now() - interval '1 hour'
$$;
revoke execute on function public.upload_counts(public.uploads) from public, anon;
grant execute on function public.upload_counts(public.uploads) to authenticated, service_role;

-- Reserva espaço antes de assinar o link de envio. Devolve 'ok' ou o motivo da recusa.
create or replace function public.reserve_upload(p_user uuid, p_comic uuid, p_key text, p_size bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  acc public.accounts; cfg public.app_config; old public.uploads;
  used bigint; n int; active boolean;
begin
  -- a trava na linha da conta faz os envios simultâneos esperarem a vez
  select * into acc from public.accounts where user_id = p_user for update;
  if not found or acc.deleting_at is not null then return 'conta_encerrada'; end if;
  if to_regprocedure('public.has_active_subscription(uuid)') is not null then
    execute 'select public.has_active_subscription($1)' into active using p_user;
    if active is not true then return 'sem_assinatura'; end if;
  end if;
  select * into cfg from public.app_config;
  if p_size is null or p_size <= 0 then return 'tamanho_invalido'; end if;
  if p_size > cfg.max_file_bytes then return 'arquivo_grande'; end if;
  select * into old from public.uploads where user_id = p_user and comic_id = p_comic;
  if found then
    -- repetir o mesmo pedido é permitido; trocar tamanho ou formato pede outra HQ,
    -- senão o link anterior gravaria um arquivo fora da conta
    if old.status = 'reserved' and old.object_key = p_key and old.size_bytes = p_size then
      update public.uploads set created_at = now() where user_id = p_user and comic_id = p_comic;
      return 'ok';
    end if;
    return 'ja_enviado';
  end if;
  select coalesce(sum(size_bytes), 0), count(*) into used, n
    from public.uploads u where u.user_id = p_user and public.upload_counts(u);
  if acc.quota_bytes is not null and used + p_size > acc.quota_bytes then return 'sem_espaco'; end if;
  if acc.quota_bytes is not null and n >= cfg.max_files then return 'muitos_arquivos'; end if;
  insert into public.uploads (user_id, comic_id, object_key, size_bytes)
  values (p_user, p_comic, p_key, p_size);
  return 'ok';
end $$;
revoke execute on function public.reserve_upload(uuid, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.reserve_upload(uuid, uuid, text, bigint) to service_role;

-- Espaço usado pela conta de quem pergunta
create or replace function public.account_usage()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'quota', (select quota_bytes from public.accounts where user_id = (select auth.uid())),
    'used',  coalesce(sum(u.size_bytes), 0),
    'files', count(*) filter (where u.status = 'stored'),
    'max_file', (select max_file_bytes from public.app_config))
  from public.uploads u where u.user_id = (select auth.uid()) and public.upload_counts(u)
$$;
revoke execute on function public.account_usage() from public, anon;
grant execute on function public.account_usage() to authenticated;

-- 5) Exclusão de conta -------------------------------------------------------
-- Sem e-mail e sem ligação com auth.users: serve para terminar uma exclusão
-- interrompida e para varrer de novo o R2 depois que os links de envio vencem.
create table public.account_deletions (
  user_id      uuid primary key,
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  swept_at     timestamptz
);
create index account_deletions_open_idx on public.account_deletions (requested_at) where swept_at is null;
alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;
grant all on public.account_deletions to service_role;

create or replace function public.start_account_deletion(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.accounts where user_id = p_user for update;
  if not found then return 'conta_inexistente'; end if;
  -- outra pessoa lê esta estante: desfazer o compartilhamento vem antes
  if exists (select 1 from public.library_members where owner_id = p_user) then return 'estante_compartilhada'; end if;
  update public.accounts set deleting_at = coalesce(deleting_at, now()) where user_id = p_user;
  insert into public.account_deletions (user_id) values (p_user) on conflict do nothing;
  return 'ok';
end $$;
revoke execute on function public.start_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.start_account_deletion(uuid) to service_role;

-- 6) Isolamento entre clientes -----------------------------------------------
-- comics: só entra HQ com arquivo já conferido no R2, e os caminhos ficam na própria pasta
create policy "comics: so com arquivo enviado" on public.comics as restrictive for insert to authenticated
  with check (
    storage = 'r2'
    and (cover_path is null or cover_path = (select auth.uid())::text || '/' || id::text || '/cover.jpg')
    and exists (select 1 from public.uploads u
                where u.user_id = (select auth.uid()) and u.comic_id = comics.id
                  and u.object_key = comics.file_path and u.status = 'stored'));
create policy "comics: caminhos do dono" on public.comics as restrictive for update to authenticated
  using (true)
  with check (
    user_id = (select auth.uid())
    and split_part(file_path, '/', 1) = (select auth.uid())::text
    and (cover_path is null or split_part(cover_path, '/', 1) = (select auth.uid())::text));

-- balões: só o dono da HQ grava (antes, dava para ocupar a página de uma HQ alheia)
create policy "bubbles: so na propria HQ (cria)" on public.comic_bubbles as restrictive for insert to authenticated
  with check (exists (select 1 from public.comics c where c.id = comic_id and c.user_id = (select auth.uid())));
create policy "bubbles: so na propria HQ (altera)" on public.comic_bubbles as restrictive for update to authenticated
  using (true)
  with check (exists (select 1 from public.comics c where c.id = comic_id and c.user_id = (select auth.uid())));

-- progresso: só de HQ que a pessoa enxerga
create policy "progress: so de HQ visivel (cria)" on public.comic_progress as restrictive for insert to authenticated
  with check (exists (select 1 from public.comics c where c.id = comic_id));
create policy "progress: so de HQ visivel (altera)" on public.comic_progress as restrictive for update to authenticated
  using (true)
  with check (exists (select 1 from public.comics c where c.id = comic_id));

-- compartilhamento de estante: só o servidor cria. Antes, qualquer conta podia se declarar
-- dona da estante mostrada a outro e-mail.
create policy "members: app nao cria" on public.library_members as restrictive for insert to anon, authenticated
  with check (false);
create policy "members: app nao altera" on public.library_members as restrictive for update to anon, authenticated
  using (false) with check (false);
revoke insert, update on public.library_members from anon, authenticated;

-- bucket comics: só capas em JPEG de HQs que a pessoa enviou
update storage.buckets set file_size_limit = 2 * 1024 * 1024, allowed_mime_types = array['image/jpeg'] where id = 'comics';
create policy "comics bucket: so capas (cria)" on storage.objects as restrictive for insert to anon, authenticated
  with check (bucket_id <> 'comics' or exists (
    select 1 from public.uploads u
    where u.user_id = (select auth.uid()) and u.status <> 'released' and storage.objects.name = u.user_id::text || '/' || u.comic_id::text || '/cover.jpg'));
create policy "comics bucket: so capas (altera)" on storage.objects as restrictive for update to anon, authenticated
  using (true)
  with check (bucket_id <> 'comics' or exists (
    select 1 from public.uploads u
    where u.user_id = (select auth.uid()) and u.status <> 'released' and storage.objects.name = u.user_id::text || '/' || u.comic_id::text || '/cover.jpg'));

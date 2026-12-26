-- Catálogo compartilhado: HQs que todas as contas leem e só administradores alteram.
-- A estante própria de cada cliente continua separada. Só acrescenta; nada é apagado.
-- A licença de cada HQ é só um registro para o administrador; não bloqueia nada.

-- 1) Administradores: só o servidor escreve ----------------------------------
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from public, anon, authenticated;
grant all on public.admins to service_role;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- 2) O catálogo e o direito de distribuir cada HQ -----------------------------
alter table public.comics
  add column in_catalog   boolean not null default false,
  add column license      text not null default 'sem_licenca'
    check (license in ('sem_licenca', 'contrato', 'dominio_publico', 'propria')),
  add column license_note text;
comment on column public.comics.license is 'Direito de distribuir a HQ aos clientes. Só vale para HQ do catálogo.';

-- quem tem estante hoje vira administrador, e as HQs de hoje viram catálogo, sem licença
insert into public.admins (user_id) select distinct user_id from public.comics;
update public.comics set in_catalog = true;

create index comics_catalog_cover_idx on public.comics (cover_path) where in_catalog;
create index comics_catalog_file_idx on public.comics (file_path) where in_catalog;
create index comics_unlicensed_idx on public.comics (id) where in_catalog and license = 'sem_licenca';

-- 3) Leitura para todas as contas ---------------------------------------------
create policy "comics: catalogo le" on public.comics for select to authenticated using (in_catalog);
create policy "bubbles: catalogo le" on public.comic_bubbles for select to authenticated
  using (exists (select 1 from public.comics c where c.id = comic_id and c.in_catalog));
create policy "comics bucket: catalogo le" on storage.objects for select to authenticated
  using (bucket_id = 'comics' and exists (select 1 from public.comics c where c.in_catalog and c.cover_path = storage.objects.name));

-- 4) Escrita no catálogo: só administradores -----------------------------------
create policy "comics: admin altera catalogo" on public.comics for update to authenticated
  using (in_catalog and (select public.is_admin()));
create policy "comics: admin apaga catalogo" on public.comics for delete to authenticated
  using (in_catalog and (select public.is_admin()));
create policy "bubbles: admin no catalogo" on public.comic_bubbles for all to authenticated
  using ((select public.is_admin()) and exists (select 1 from public.comics c where c.id = comic_id and c.in_catalog))
  with check ((select public.is_admin()) and exists (select 1 from public.comics c where c.id = comic_id and c.in_catalog));

-- cliente não põe HQ no catálogo, não declara licença e não mexe em HQ do catálogo
create policy "comics: catalogo so admin (cria)" on public.comics as restrictive for insert to authenticated
  with check ((select public.is_admin()) or (not in_catalog and license = 'sem_licenca' and license_note is null));
create policy "comics: catalogo so admin (altera)" on public.comics as restrictive for update to authenticated
  using ((select public.is_admin()) or not in_catalog)
  with check ((select public.is_admin()) or (not in_catalog and license = 'sem_licenca' and license_note is null));
create policy "comics: catalogo so admin (apaga)" on public.comics as restrictive for delete to authenticated
  using ((select public.is_admin()) or not in_catalog);

alter policy "comics: caminhos do dono" on public.comics
  with check (
    (user_id = (select auth.uid()) or (in_catalog and (select public.is_admin())))
    and split_part(file_path, '/', 1) = user_id::text
    and (cover_path is null or split_part(cover_path, '/', 1) = user_id::text));
alter policy "bubbles: so na propria HQ (cria)" on public.comic_bubbles
  with check (exists (select 1 from public.comics c where c.id = comic_id
    and case when c.in_catalog then (select public.is_admin()) else c.user_id = (select auth.uid()) end));
alter policy "bubbles: so na propria HQ (altera)" on public.comic_bubbles
  with check (exists (select 1 from public.comics c where c.id = comic_id
    and case when c.in_catalog then (select public.is_admin()) else c.user_id = (select auth.uid()) end));

-- 5) Quantas HQs do catálogo estão sem licença (aviso na tela do administrador) --------------------------------------------------------
create or replace function public.catalog_unlicensed()
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Só administradores' using errcode = '42501'; end if;
  return (select count(*) from public.comics where in_catalog and license = 'sem_licenca');
end $$;
revoke execute on function public.catalog_unlicensed() from public, anon;
grant execute on function public.catalog_unlicensed() to authenticated, service_role;

-- 6) Apagar a própria conta não pode levar o catálogo junto ---------------------
create or replace function public.start_account_deletion(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.accounts where user_id = p_user for update;
  if not found then return 'conta_inexistente'; end if;
  if exists (select 1 from public.admins where user_id = p_user)
     or exists (select 1 from public.comics where user_id = p_user and in_catalog) then return 'conta_do_catalogo'; end if;
  if exists (select 1 from public.library_members where owner_id = p_user) then return 'estante_compartilhada'; end if;
  update public.accounts set deleting_at = coalesce(deleting_at, now()) where user_id = p_user;
  insert into public.account_deletions (user_id) values (p_user) on conflict do nothing;
  return 'ok';
end $$;

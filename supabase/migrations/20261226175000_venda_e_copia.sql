-- Dois apps no mesmo Supabase: "venda" (HQverso, para clientes) e "copia" (uso pessoal do dono).
-- Mesma interface; cada HQ, arquivo e conta pertence a um dos dois. Administradores entram nos dois.
-- Só acrescenta: nenhuma HQ é apagada nem muda de lugar.

-- 1) De quem é cada coisa. O que existe até aqui é da cópia; o que vier depois, da venda ------
alter table public.comics  add column app text not null default 'copia' check (app in ('venda', 'copia'));
alter table public.comics  alter column app set default 'venda';
alter table public.uploads add column app text not null default 'copia' check (app in ('venda', 'copia'));
alter table public.uploads alter column app set default 'venda';
alter table public.accounts         add column app text not null default 'venda' check (app in ('venda', 'copia'));
alter table public.signup_allowlist add column app text not null default 'venda' check (app in ('venda', 'copia'));
comment on column public.uploads.app is 'Também diz em qual conta do R2 o arquivo está: copia = segredos R2_*, venda = R2_APP_*.';

-- as HQs pessoais saem do catálogo de venda
update public.comics set in_catalog = false where app = 'copia' and in_catalog;

-- quem já lia a estante do dono é da cópia
update public.accounts a set app = 'copia' from auth.users u, public.library_members m
  where u.id = a.user_id and lower(u.email) = lower(m.member_email);
update public.signup_allowlist s set app = 'copia' from public.library_members m where s.email = lower(m.member_email);

-- 2) A conta nasce no app do convite ------------------------------------------------------------
create or replace function public.create_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (user_id, quota_bytes, app)
  select new.id, c.default_quota_bytes,
         coalesce((select s.app from public.signup_allowlist s where s.email = lower(new.email)), 'venda')
  from public.app_config c
  on conflict do nothing;
  return new;
end $$;

create function public.my_app()
returns text language sql stable security definer set search_path = '' as $$
  select app from public.accounts where user_id = (select auth.uid())
$$;
revoke execute on function public.my_app() from public, anon;
grant execute on function public.my_app() to authenticated, service_role;

-- Cadastra um e-mail só na cópia: libera a conta e dá leitura da estante do dono.
create function public.convidar_para_copia(p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email)); v_owner uuid; v_user uuid;
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return 'email_invalido'; end if;
  select user_id into v_owner from public.admins order by created_at, user_id limit 1;
  if v_owner is null then return 'sem_administrador'; end if;
  select id into v_user from auth.users where lower(email) = v_email;
  if exists (select 1 from public.admins where user_id = v_user) then return 'ja_entra_nos_dois'; end if;
  if exists (select 1 from public.accounts where user_id = v_user and app = 'venda') then return 'ja_e_cliente'; end if;
  insert into public.signup_allowlist (email, app) values (v_email, 'copia') on conflict (email) do update set app = 'copia';
  insert into public.library_members (owner_id, member_email) values (v_owner, v_email) on conflict do nothing;
  return 'ok';
end $$;
revoke execute on function public.convidar_para_copia(text) from public, anon, authenticated;
grant execute on function public.convidar_para_copia(text) to service_role;

-- 3) A HQ é do app em que o arquivo foi enviado; ninguém muda isso pelo navegador ----------------
create function public.comic_app()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.app := coalesce((select u.app from public.uploads u where u.user_id = new.user_id and u.comic_id = new.id), new.app);
  elsif auth.uid() is not null then
    new.app := old.app;
  end if;
  return new;
end $$;
revoke execute on function public.comic_app() from public, anon, authenticated;
create trigger comic_app before insert or update on public.comics for each row execute function public.comic_app();
-- o catálogo é só do app à venda
alter table public.comics add constraint comics_catalogo_so_venda check (not in_catalog or app = 'venda');

-- cada conta vê a própria estante e só o que é do app dela (balões e capas do catálogo seguem esta regra)
create policy "comics: cada app ve o seu" on public.comics as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or app = (select public.my_app()) or (select public.is_admin()));

-- 4) Envio: cliente envia para a venda; na cópia, só o administrador ------------------------------
-- Repetir um pedido devolve o app da primeira vez: o link anterior ainda pode gravar lá.
create function public.reserve_upload_in(p_user uuid, p_comic uuid, p_key text, p_size bigint, p_app text)
returns table (result text, app text) language plpgsql security definer set search_path = '' as $$
declare v_result text; v_known boolean; v_app text;
begin
  select a.app into v_app from public.accounts a where a.user_id = p_user for update;
  if not exists (select 1 from public.admins where user_id = p_user) and (p_app <> 'venda' or v_app <> 'venda') then
    return query select 'so_leitura', null::text; return;
  end if;
  v_known := exists (select 1 from public.uploads u where u.user_id = p_user and u.comic_id = p_comic);
  v_result := public.reserve_upload(p_user, p_comic, p_key, p_size);
  if v_result = 'ok' and not v_known then
    update public.uploads u set app = p_app where u.user_id = p_user and u.comic_id = p_comic;
  end if;
  return query select v_result, (select u.app from public.uploads u where u.user_id = p_user and u.comic_id = p_comic);
end $$;
revoke execute on function public.reserve_upload_in(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.reserve_upload_in(uuid, uuid, text, bigint, text) to service_role;

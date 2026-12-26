-- Estrutura do banco como estava antes de 26/12/2026, só para montar o ambiente de teste.
-- Inclui as falhas daquela versão de propósito: os testes provam que as migrações as fecham.
create table public.comics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null, series text, issue text, year int,
  format text not null check (format in ('cbz','cbr','cb7','cbt','pdf')),
  file_path text not null, cover_path text, file_size bigint,
  file_parts int not null default 1,
  storage text not null default 'supabase' check (storage in ('supabase','r2')),
  page_count int, current_page int not null default 0,
  finished boolean not null default false, favorite boolean not null default false,
  reading_dir text check (reading_dir in ('ltr','rtl')),
  last_read_at timestamptz, created_at timestamptz not null default now(),
  collection text, arc text, arc_order numeric, reading_order int
);
alter table public.comics enable row level security;
create table public.comic_bubbles (
  comic_id uuid not null references public.comics (id) on delete cascade,
  page int not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  boxes jsonb not null default '[]'::jsonb, edited boolean not null default false,
  updated_at timestamptz not null default now(), primary key (comic_id, page)
);
alter table public.comic_bubbles enable row level security;
create table public.library_members (
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_email text not null, primary key (owner_id, member_email)
);
alter table public.library_members enable row level security;
create table public.comic_progress (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  comic_id uuid not null references public.comics (id) on delete cascade,
  current_page int not null default 0, finished boolean not null default false,
  favorite boolean not null default false, last_read_at timestamptz,
  primary key (user_id, comic_id)
);
alter table public.comic_progress enable row level security;
grant all on public.comics, public.comic_bubbles, public.library_members, public.comic_progress to anon, authenticated, service_role;

create function public.library_owner() returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select m.owner_id from public.library_members m
    where lower(m.member_email) = lower(auth.jwt() ->> 'email') limit 1), auth.uid()) $$;
grant execute on function public.library_owner() to anon, authenticated;

create policy "comics: dono le" on public.comics for select using ((select auth.uid()) = user_id);
create policy "comics: dono cria" on public.comics for insert with check ((select auth.uid()) = user_id);
create policy "comics: dono altera" on public.comics for update using ((select auth.uid()) = user_id);
create policy "comics: dono apaga" on public.comics for delete using ((select auth.uid()) = user_id);
create policy "comics: membro le" on public.comics for select using (user_id = (select public.library_owner()));
create policy "bubbles: dono tudo" on public.comic_bubbles for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "bubbles: membro le" on public.comic_bubbles for select using (user_id = (select public.library_owner()));
create policy "members: dono gerencia" on public.library_members for all using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "progress: dono tudo" on public.comic_progress for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public) values ('comics', 'comics', false);
create policy "comics bucket: dono le" on storage.objects for select using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono envia" on storage.objects for insert with check (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono altera" on storage.objects for update using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono apaga" on storage.objects for delete using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: membro le" on storage.objects for select using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select public.library_owner())::text);

create function public.gibiteca_only_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.email) not in ('dono@teste.local', 'leitora@teste.local') then raise exception 'Cadastro fechado'; end if;
  return new;
end $$;
revoke execute on function public.gibiteca_only_owner() from public, anon, authenticated;
create trigger gibiteca_only_owner before insert on auth.users for each row execute function public.gibiteca_only_owner();

create table public.waitlist (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 6 and 254 and email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);
create unique index waitlist_email_key on public.waitlist (email);
alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon, authenticated;
grant insert (email) on public.waitlist to anon, authenticated;
create policy "qualquer pessoa entra na lista" on public.waitlist for insert to anon, authenticated with check (true);

-- estante que já existia, com uma leitora convidada
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
select '00000000-0000-0000-0000-000000000000', i::uuid, 'authenticated', 'authenticated', e, extensions.crypt('senha-de-teste-1', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from (values ('aaaaaaaa-0000-4000-8000-000000000001', 'dono@teste.local'), ('aaaaaaaa-0000-4000-8000-000000000002', 'leitora@teste.local')) v(i, e);
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
select id::text, id, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now() from auth.users;
insert into public.library_members values ('aaaaaaaa-0000-4000-8000-000000000001', 'leitora@teste.local');
insert into public.comics (id, user_id, title, format, file_path, cover_path, file_size, storage) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'HQ do dono', 'pdf',
   'aaaaaaaa-0000-4000-8000-000000000001/bbbbbbbb-0000-4000-8000-000000000001/comic.pdf',
   'aaaaaaaa-0000-4000-8000-000000000001/bbbbbbbb-0000-4000-8000-000000000001/cover.jpg', 1000, 'r2');

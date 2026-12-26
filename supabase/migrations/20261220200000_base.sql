-- Base do HQverso num banco vazio: a estrutura de antes de 26/12/2026, sem nenhum dado.
-- Rode as migrações desta pasta na ordem do nome. Esta sozinha NÃO basta para abrir a clientes:
-- as seguintes separam as contas e fecham o que ainda sobra aqui.
-- Não rode no banco que já está em uso: ele já tem estas tabelas. Serve para testes e para recomeçar do zero.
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
create index comics_user_idx on public.comics (user_id, created_at desc);
create index comics_series_idx on public.comics (user_id, series);
create index comics_collection_idx on public.comics (user_id, collection, arc_order, reading_order);
create index comic_bubbles_user_idx on public.comic_bubbles (user_id);
create index comic_progress_comic_idx on public.comic_progress (comic_id);
revoke all on public.comics, public.comic_bubbles, public.library_members, public.comic_progress from anon, authenticated;
grant select, insert, update, delete on public.comics, public.comic_bubbles, public.library_members, public.comic_progress to authenticated;
grant all on public.comics, public.comic_bubbles, public.library_members, public.comic_progress to service_role;

create function public.library_owner() returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select m.owner_id from public.library_members m
    where lower(m.member_email) = lower(auth.jwt() ->> 'email') limit 1), auth.uid()) $$;
revoke execute on function public.library_owner() from public, anon;
grant execute on function public.library_owner() to authenticated, service_role;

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
  raise exception 'Cadastro fechado';
end $$;
revoke execute on function public.gibiteca_only_owner() from public, anon, authenticated;
create trigger gibiteca_only_owner before insert on auth.users for each row execute function public.gibiteca_only_owner();

-- lista de espera do site: o público só inclui; ler, só pelo painel
create table public.waitlist (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 6 and 254 and email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);
create unique index waitlist_email_key on public.waitlist (email);
alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon, authenticated;
grant insert (email) on public.waitlist to anon, authenticated;
grant all on public.waitlist to service_role;
create policy "qualquer pessoa entra na lista" on public.waitlist for insert to anon, authenticated with check (true);

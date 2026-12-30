-- Gibiteca: banco e storage no Supabase
-- Rode este arquivo inteiro no SQL Editor do seu projeto Supabase (uma vez só).

-- 1) Tabela das HQs ---------------------------------------------------------
create table if not exists public.comics (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title         text not null,
  series        text,
  issue         text,
  year          int,
  format        text not null check (format in ('cbz', 'cbr', 'cb7', 'cbt', 'pdf')),
  file_path     text not null,
  cover_path    text,
  file_size     bigint,
  file_parts    int not null default 1,
  storage       text not null default 'supabase' check (storage in ('supabase', 'r2')), -- onde está o arquivo         -- arquivos grandes são guardados em partes de 45 MB (limite do plano grátis: 50 MB por arquivo)
  page_count    int,
  current_page  int not null default 0,
  finished      boolean not null default false,
  favorite      boolean not null default false,
  reading_dir   text check (reading_dir in ('ltr', 'rtl')),
  last_read_at  timestamptz,
  created_at    timestamptz not null default now()
);

create index if not exists comics_user_idx on public.comics (user_id, created_at desc);
create index if not exists comics_series_idx on public.comics (user_id, series);

alter table public.comics enable row level security;

drop policy if exists "comics: dono le" on public.comics;
drop policy if exists "comics: dono cria" on public.comics;
drop policy if exists "comics: dono altera" on public.comics;
drop policy if exists "comics: dono apaga" on public.comics;
create policy "comics: dono le"     on public.comics for select using ((select auth.uid()) = user_id);
create policy "comics: dono cria"   on public.comics for insert with check ((select auth.uid()) = user_id);
create policy "comics: dono altera" on public.comics for update using ((select auth.uid()) = user_id);
create policy "comics: dono apaga"  on public.comics for delete using ((select auth.uid()) = user_id);

-- 2) Balões detectados / editados por página --------------------------------
create table if not exists public.comic_bubbles (
  comic_id   uuid not null references public.comics (id) on delete cascade,
  page       int  not null,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  boxes      jsonb not null default '[]'::jsonb,   -- [{x,y,w,h}] normalizado 0..1, já na ordem de leitura
  edited     boolean not null default false,       -- true = ajustado à mão (não redetectar)
  updated_at timestamptz not null default now(),
  primary key (comic_id, page)
);

create index if not exists comic_bubbles_user_idx on public.comic_bubbles (user_id);
alter table public.comic_bubbles enable row level security;

drop policy if exists "bubbles: dono tudo" on public.comic_bubbles;
create policy "bubbles: dono tudo" on public.comic_bubbles
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 3) Bucket privado para os arquivos e as capas -----------------------------
-- Cada usuário só enxerga a própria pasta: <user_id>/...
insert into storage.buckets (id, name, public)
values ('comics', 'comics', false)
on conflict (id) do nothing;

drop policy if exists "comics bucket: dono le" on storage.objects;
drop policy if exists "comics bucket: dono envia" on storage.objects;
drop policy if exists "comics bucket: dono altera" on storage.objects;
drop policy if exists "comics bucket: dono apaga" on storage.objects;

create policy "comics bucket: dono le" on storage.objects for select
  using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono envia" on storage.objects for insert
  with check (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono altera" on storage.objects for update
  using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "comics bucket: dono apaga" on storage.objects for delete
  using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 4) Estante compartilhada (somente leitura) e progresso por usuário ---------
-- Veja a migração "shared_library_progress": tabelas library_members e comic_progress,
-- função library_owner() e políticas de leitura para membros.

-- 5) Contas de clientes, limite de espaço e isolamento: supabase/migrations/20261226170000_contas_clientes.sql

-- Lista de espera da landing page (site/). O site só insere; ler, só pelo painel.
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

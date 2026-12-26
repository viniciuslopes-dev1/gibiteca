-- Dados de teste. O up.sh carrega este arquivo logo depois da migração base, para as migrações
-- seguintes encontrarem uma estante com dono e leitora, como a que já existia.
-- A função abaixo é trocada pela migração contas_clientes.
create or replace function public.gibiteca_only_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.email) not in ('dono@teste.local', 'leitora@teste.local') then raise exception 'Cadastro fechado'; end if;
  return new;
end $$;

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

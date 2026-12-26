-- Primeiro administrador de um banco novo. Rode uma vez no SQL Editor do Supabase, depois de
-- todas as migrações. Troque o e-mail e rode: na primeira vez, libera o cadastro dele; depois
-- que a conta existir e o e-mail estiver confirmado, rode de novo para virar administrador.
do $$
declare
  v_email text := lower(trim('troque@este.email'));
  v_id uuid;
begin
  if v_email = 'troque@este.email' then raise exception 'Troque o e-mail antes de rodar.'; end if;
  insert into public.signup_allowlist (email) values (v_email) on conflict do nothing;
  select id into v_id from auth.users where lower(email) = v_email and email_confirmed_at is not null;
  if v_id is null then
    raise notice 'E-mail liberado. Crie a conta, confirme o e-mail e rode de novo.';
    return;
  end if;
  insert into public.admins (user_id) values (v_id) on conflict do nothing;
  update public.accounts set quota_bytes = null where user_id = v_id; -- sem limite de espaço
  raise notice 'Pronto: a conta é administradora.';
end $$;

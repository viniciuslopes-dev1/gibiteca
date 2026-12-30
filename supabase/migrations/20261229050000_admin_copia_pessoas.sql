-- Área de administrador da cópia pessoal: criar e apagar conta, dar senha nova, desconectar os aparelhos,
-- cancelar um convite e ver quanto cada pessoa lê.
-- Só funções novas. Nenhuma tabela, política, gatilho ou função existente muda, e o compartilhamento
-- automático da biblioteca continua como está.
-- Publique antes a função "admin": o app só mostra estas opções quando admin_reading existe.

-- Quanto cada conta leu, sem dizer quais HQs.
create function public.admin_reading(p_app text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(false);
  if p_app is null or p_app not in ('venda', 'copia') then raise exception 'App inválido.'; end if;
  return (select coalesce(jsonb_object_agg(x.user_id, jsonb_build_object('lidas', x.lidas, 'lendo', x.lendo, 'ultima', x.ultima)), '{}')
    from (select p.user_id, count(*) filter (where p.finished) as lidas,
                 count(*) filter (where not p.finished and p.current_page > 0) as lendo, max(p.last_read_at) as ultima
          from public.comic_progress p join public.comics c on c.id = p.comic_id
          where c.app = p_app group by p.user_id) x);
end $$;

-- Libera o e-mail para a cópia. Quem cria a conta em seguida é a função "admin".
create function public.admin_allow_copy(p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  perform public.admin_guard(true);
  if exists (select 1 from auth.users where lower(email) = lower(trim(p_email))) then
    raise exception 'Já existe uma conta com este e-mail.';
  end if;
  v := public.convidar_para_copia(p_email);
  if v <> 'ok' then raise exception 'Não deu para liberar este e-mail. Confira se foi digitado certo.'; end if;
end $$;

-- Convite que ainda não virou conta: a pessoa deixa de poder se cadastrar.
create function public.admin_cancel_invite(p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email));
begin
  perform public.admin_guard(true);
  if exists (select 1 from auth.users where lower(email) = v_email) then raise exception 'Este e-mail já tem conta.'; end if;
  delete from public.signup_allowlist where email = v_email and app = 'copia';
  if not found then raise exception 'Convite não encontrado.'; end if;
  delete from public.library_members where lower(member_email) = v_email;
  perform public.admin_note('cancelar_convite', null);
end $$;

-- Senha nova, desconectar e apagar só valem para conta comum da cópia, nunca para a de um administrador.
create function public.admin_check_copy_account(p_user uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(true);
  if not exists (select 1 from public.accounts where user_id = p_user and app = 'copia') then
    raise exception 'Conta não encontrada.';
  end if;
  if exists (select 1 from public.admins where user_id = p_user) then
    raise exception 'Conta de administrador não muda por aqui.';
  end if;
end $$;

-- Tira a conta de todos os aparelhos. Quem está com o app aberto ainda lê até o acesso atual vencer.
create function public.admin_end_sessions(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_check_copy_account(p_user);
  delete from auth.sessions where user_id = p_user;
  perform public.admin_note('desconectar', p_user);
end $$;

-- Marca a conta para exclusão e tira o convite, para o mesmo e-mail não se cadastrar de novo sozinho.
-- Quem apaga o login e o resto em seguida é a função "admin".
create function public.admin_start_deletion(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; v text;
begin
  perform public.admin_check_copy_account(p_user);
  select lower(email) into v_email from auth.users where id = p_user;
  v := public.start_account_deletion(p_user);
  if v <> 'ok' then raise exception 'Não deu para apagar esta conta.'; end if;
  delete from public.signup_allowlist where email = v_email and app = 'copia';
  delete from public.library_members where lower(member_email) = v_email;
end $$;

revoke all on function public.admin_reading(text), public.admin_allow_copy(text), public.admin_cancel_invite(text), public.admin_check_copy_account(uuid),
  public.admin_end_sessions(uuid), public.admin_start_deletion(uuid) from public, anon, authenticated;
grant execute on function public.admin_reading(text), public.admin_allow_copy(text), public.admin_cancel_invite(text), public.admin_check_copy_account(uuid),
  public.admin_end_sessions(uuid), public.admin_start_deletion(uuid) to authenticated;

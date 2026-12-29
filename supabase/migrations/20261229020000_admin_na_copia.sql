-- A área de administrador também na cópia pessoal: as mesmas funções, agora dizendo de qual app são as contas.
-- Na cópia entram as contas dela e as de administrador, que abrem os dois apps.
-- As versões sem "p_app" continuam para quem ainda tem o app antigo aberto e devolvem o app à venda.
-- Bloquear e desbloquear (admin_set_block) já valia para qualquer conta.

create function public.admin_summary(p_app text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(false);
  if p_app is null or p_app not in ('venda', 'copia') then raise exception 'App inválido.'; end if;
  return jsonb_build_object(
    'clients',   (select count(*) from public.accounts a where (a.app = p_app or (p_app = 'copia' and exists (select 1 from public.admins d where d.user_id = a.user_id)))),
    'blocked',   (select count(*) from public.accounts a where (a.app = p_app or (p_app = 'copia' and exists (select 1 from public.admins d where d.user_id = a.user_id))) and a.blocked_at is not null),
    'used',      (select coalesce(sum(u.size_bytes), 0) from public.uploads u where u.app = p_app and public.upload_counts(u)),
    -- convidadas que ainda não criaram a conta
    'pending',   (select coalesce(jsonb_agg(l.email order by l.email), '[]') from public.signup_allowlist l
                    where l.app = p_app and not exists (select 1 from auth.users u where lower(u.email) = l.email)),
    'billing',   (select mode from public.billing_settings),
    'paying',    (select count(*) from public.subscriptions where environment = 'on' and status = 'active'),
    'past_due',  (select count(*) from public.subscriptions where environment = 'on' and status = 'past_due'),
    'attention', (select count(*) from public.subscriptions where environment = 'on' and attention is not null),
    'requests',  (select count(*) from public.data_requests where respondido_em is null),
    'late',      (select count(*) from public.data_requests where respondido_em is null
                    and prazo < (now() at time zone 'America/Sao_Paulo')::date));
end $$;

create function public.admin_clients(p_app text, p_search text, p_filter text, p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_search text := lower(trim(coalesce(p_search, ''))); r jsonb;
begin
  perform public.admin_guard(false);
  if p_app is null or p_app not in ('venda', 'copia') then raise exception 'App inválido.'; end if;
  if p_filter not in ('todos', 'bloqueados', 'em_dia', 'atrasados', 'atencao', 'admins') then raise exception 'Filtro inválido.'; end if;
  with base as (
    select a.user_id, u.email, u.last_sign_in_at, a.created_at, a.quota_bytes, a.blocked_at, a.deleting_at,
           exists (select 1 from public.admins ad where ad.user_id = a.user_id) as is_admin,
           public.billing_is_exempt(a.user_id) as exempt,
           public.admin_subscription(a.user_id) as sub
    from public.accounts a join auth.users u on u.id = a.user_id
    where (a.app = p_app or (p_app = 'copia' and exists (select 1 from public.admins d where d.user_id = a.user_id))) and (v_search = '' or strpos(lower(u.email), v_search) > 0)
  ), hit as (
    select * from base where case p_filter
      when 'bloqueados' then blocked_at is not null
      when 'em_dia'     then sub->>'status' = 'active'
      when 'atrasados'  then sub->>'status' = 'past_due'
      when 'atencao'    then sub->>'attention' is not null
      when 'admins'     then is_admin
      else true end
  ), pg as (
    select * from hit order by created_at desc, user_id limit 50 offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object('total', (select count(*) from hit), 'rows', coalesce(jsonb_agg(
    to_jsonb(pg) || jsonb_build_object('used',
      (select coalesce(sum(f.size_bytes), 0) from public.uploads f where f.user_id = pg.user_id and public.upload_counts(f)))
    order by pg.created_at desc, pg.user_id), '[]')) into r from pg;
  return r;
end $$;

create or replace function public.admin_summary()
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.admin_summary('venda')
$$;

create or replace function public.admin_clients(p_search text default '', p_filter text default 'todos', p_offset int default 0)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.admin_clients('venda', p_search, p_filter, p_offset)
$$;

revoke all on function public.admin_summary(text), public.admin_clients(text, text, text, int) from public, anon, authenticated;
grant execute on function public.admin_summary(text), public.admin_clients(text, text, text, int) to authenticated;

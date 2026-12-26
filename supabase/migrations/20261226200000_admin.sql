-- Área de administrador. Roda DEPOIS de contas, catálogo (que cria public.admins e is_admin()),
-- venda e cópia, mensalidade e LGPD. Só acrescenta: nenhuma tabela, linha ou política existente é apagada.
-- O administrador cuida do catálogo e vê conta, espaço, assinatura e pedidos. As HQs que cada cliente
-- enviou para a própria estante ele não vê: nenhuma função daqui devolve título, capa ou arquivo.
-- Clientes, bloqueios e espaço contam só o app à venda; as contas da cópia pessoal ficam de fora.

-- 1) Bloqueio de conta ---------------------------------------------------------
-- Conta bloqueada entra, vê o motivo, baixa os dados, faz pedidos, cancela a assinatura e apaga a
-- conta. Não abre a estante, não baixa arquivos e não envia nem altera nada.
alter table public.accounts
  add column blocked_at     timestamptz,
  add column blocked_reason text check (length(blocked_reason) between 1 and 500); -- o cliente lê

create function public.account_blocked()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.accounts where user_id = (select auth.uid()) and blocked_at is not null)
$$;
revoke all on function public.account_blocked() from public, anon;
grant execute on function public.account_blocked() to authenticated, service_role;

create policy "comics: bloqueado nao cria" on public.comics as restrictive for insert to authenticated
  with check (not (select public.account_blocked()));
create policy "comics: bloqueado nao altera" on public.comics as restrictive for update to authenticated
  using (not (select public.account_blocked()));
create policy "bubbles: bloqueado nao cria" on public.comic_bubbles as restrictive for insert to authenticated
  with check (not (select public.account_blocked()));
create policy "bubbles: bloqueado nao altera" on public.comic_bubbles as restrictive for update to authenticated
  using (not (select public.account_blocked()));
create policy "progress: bloqueado nao cria" on public.comic_progress as restrictive for insert to authenticated
  with check (not (select public.account_blocked()));
create policy "progress: bloqueado nao altera" on public.comic_progress as restrictive for update to authenticated
  using (not (select public.account_blocked()));
-- os próprios dados continuam legíveis (cópia da LGPD); a estante de outra pessoa, não
create policy "comics: bloqueado so le o que e seu" on public.comics as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or not (select public.account_blocked()));
create policy "bubbles: bloqueado so le o que e seu" on public.comic_bubbles as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or not (select public.account_blocked()));
create policy "comics bucket: bloqueado so le o que e seu" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'comics' or (storage.foldername(name))[1] = (select auth.uid())::text or not (select public.account_blocked()));
create policy "comics bucket: bloqueado nao cria" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'comics' or not (select public.account_blocked()));
create policy "comics bucket: bloqueado nao altera" on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'comics' or not (select public.account_blocked()));

-- 2) Registro do que cada administrador faz --------------------------------------
-- Sem chave estrangeira e sem e-mail: continua depois que a conta é apagada, só com o código dela.
create table public.admin_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  admin_id   uuid not null,
  action     text not null,
  target_id  uuid,
  detail     jsonb not null default '{}',
  ip         text
);
create index admin_log_target_idx on public.admin_log (target_id, id desc);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from public, anon, authenticated, service_role;
grant select on public.admin_log to service_role;

-- 3) Porteiro: toda função de administrador começa por aqui ------------------------
-- Para mudar algo, a senha precisa ter sido digitada há pouco: um celular esquecido aberto não basta.
create function public.admin_guard(p_change boolean)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_last numeric;
begin
  if not public.is_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if p_change then
    select max((a->>'timestamp')::numeric) into v_last
      from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]')) a where a->>'method' = 'password';
    if v_last is null or v_last < extract(epoch from now() - interval '15 minutes') then
      raise exception 'login_antigo' using errcode = 'PT403';
    end if;
  end if;
  return auth.uid();
end $$;

create function public.admin_note(p_action text, p_target uuid, p_detail jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare h json; v_ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
    v_ip := left(trim(coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1))), 64);
  exception when others then v_ip := null;
  end;
  insert into public.admin_log (admin_id, action, target_id, detail, ip) values (auth.uid(), p_action, p_target, p_detail, v_ip);
  delete from public.admin_log where created_at < now() - interval '5 years';
end $$;

-- 4) Leitura ---------------------------------------------------------------------
-- A assinatura que vale para o painel: a que está em aberto ou, sem ela, a mais recente
create function public.admin_subscription(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('environment', s.environment, 'status', s.status, 'method', s.method, 'price_cents', s.price_cents,
    'first_paid_at', s.first_paid_at, 'current_period_end', s.current_period_end, 'canceled_at', s.canceled_at,
    'refund_requested_at', s.refund_requested_at, 'attention', s.attention, 'created_at', s.created_at)
  from public.subscriptions s where s.user_id = p_user
  order by (s.environment = 'on') desc, (s.status in ('pending', 'active', 'past_due')) desc, s.created_at desc limit 1
$$;

create function public.admin_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(false);
  return jsonb_build_object(
    'clients',   (select count(*) from public.accounts where app = 'venda'),
    'blocked',   (select count(*) from public.accounts where app = 'venda' and blocked_at is not null),
    'used',      (select coalesce(sum(u.size_bytes), 0) from public.uploads u where u.app = 'venda' and public.upload_counts(u)),
    'billing',   (select mode from public.billing_settings),
    'paying',    (select count(*) from public.subscriptions where environment = 'on' and status = 'active'),
    'past_due',  (select count(*) from public.subscriptions where environment = 'on' and status = 'past_due'),
    'attention', (select count(*) from public.subscriptions where environment = 'on' and attention is not null),
    'requests',  (select count(*) from public.data_requests where respondido_em is null),
    'late',      (select count(*) from public.data_requests where respondido_em is null
                    and prazo < (now() at time zone 'America/Sao_Paulo')::date));
end $$;

create function public.admin_clients(p_search text default '', p_filter text default 'todos', p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_search text := lower(trim(coalesce(p_search, ''))); r jsonb;
begin
  perform public.admin_guard(false);
  if p_filter not in ('todos', 'bloqueados', 'em_dia', 'atrasados', 'atencao', 'admins') then raise exception 'Filtro inválido.'; end if;
  with base as (
    select a.user_id, u.email, u.last_sign_in_at, a.created_at, a.quota_bytes, a.blocked_at, a.deleting_at,
           exists (select 1 from public.admins ad where ad.user_id = a.user_id) as is_admin,
           public.billing_is_exempt(a.user_id) as exempt,
           public.admin_subscription(a.user_id) as sub
    from public.accounts a join auth.users u on u.id = a.user_id
    where a.app = 'venda' and (v_search = '' or strpos(lower(u.email), v_search) > 0)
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

-- Abrir a ficha de alguém fica no registro (uma vez por hora para a mesma pessoa)
create function public.admin_client(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public.admin_guard(false); r jsonb;
begin
  select jsonb_build_object(
    'user_id', a.user_id, 'email', u.email, 'created_at', a.created_at, 'confirmed_at', u.email_confirmed_at,
    'last_sign_in_at', u.last_sign_in_at, 'quota_bytes', a.quota_bytes, 'blocked_at', a.blocked_at,
    'blocked_reason', a.blocked_reason, 'deleting_at', a.deleting_at,
    'is_me', a.user_id = v_me,
    'is_admin', exists (select 1 from public.admins ad where ad.user_id = a.user_id),
    'exempt', public.billing_is_exempt(a.user_id),
    'used', (select coalesce(sum(f.size_bytes), 0) from public.uploads f where f.user_id = a.user_id and public.upload_counts(f)),
    'files', (select count(*) from public.uploads f where f.user_id = a.user_id and f.status = 'stored'),
    'billing', (select mode from public.billing_settings),
    'sub', public.admin_subscription(a.user_id),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.due_date desc) from (
        select b.amount_cents, b.status, b.due_date, b.paid_on from public.billing_payments b
        join public.subscriptions s on s.id = b.subscription_id
        where s.user_id = a.user_id and s.environment = 'on' order by b.due_date desc limit 12) p), '[]'),
    'terms', (select jsonb_build_object('versao', l.versao, 'aceito_em', l.aceito_em) from public.legal_acceptances l
        where l.user_id = a.user_id order by l.versao desc limit 1),
    'requests', (select count(*) from public.data_requests d where d.user_id = a.user_id))
  into r from public.accounts a join auth.users u on u.id = a.user_id where a.user_id = p_user;
  if r is null then raise exception 'Conta não encontrada.'; end if;
  if not exists (select 1 from public.admin_log g where g.admin_id = v_me and g.target_id = p_user
                 and g.action = 'ver_conta' and g.created_at > now() - interval '1 hour') then
    perform public.admin_note('ver_conta', p_user);
  end if;
  return r;
end $$;

create function public.admin_requests(p_answered boolean default false, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.admin_guard(false);
  with hit as (select * from public.data_requests d where (d.respondido_em is not null) = p_answered),
  pg as (select * from hit
         order by case when p_answered then null else prazo end, coalesce(respondido_em, criado_em) desc, id
         limit 50 offset greatest(coalesce(p_offset, 0), 0))
  select jsonb_build_object('total', (select count(*) from hit), 'rows', coalesce(jsonb_agg(jsonb_build_object(
    'id', pg.id, 'protocolo', pg.protocolo, 'user_id', pg.user_id, 'email', pg.email, 'tipo', pg.tipo, 'mensagem', pg.mensagem,
    'criado_em', pg.criado_em, 'prazo', pg.prazo, 'respondido_em', pg.respondido_em, 'resposta', pg.resposta,
    'atrasado', pg.respondido_em is null and pg.prazo < (now() at time zone 'America/Sao_Paulo')::date,
    'conta_existe', exists (select 1 from public.accounts a where a.user_id = pg.user_id))
    order by case when p_answered then null else pg.prazo end, coalesce(pg.respondido_em, pg.criado_em) desc, pg.id), '[]')) into r from pg;
  return r;
end $$;

create function public.admin_log_page(p_before bigint default null, p_target uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.admin_guard(false);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]') into r from (
    select g.id, g.created_at, g.action, g.target_id, g.detail, g.ip, a.email as admin_email, t.email as target_email
    from public.admin_log g left join auth.users a on a.id = g.admin_id left join auth.users t on t.id = g.target_id
    where (p_before is null or g.id < p_before) and (p_target is null or g.target_id = p_target)
    order by g.id desc limit 50) x;
  return r;
end $$;

-- 5) Mudanças: cada uma grava no registro na mesma transação ---------------------------
create function public.admin_set_block(p_user uuid, p_blocked boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(trim(coalesce(p_reason, '')), ''); acc public.accounts;
begin
  perform public.admin_guard(true);
  lock table public.admins in share row exclusive mode;
  perform public.admin_guard(true); -- de novo: pode ter deixado de ser administrador enquanto esperava
  if p_blocked is null then raise exception 'Pedido inválido.'; end if;
  if p_blocked and v_reason is null then raise exception 'Escreva o motivo do bloqueio.'; end if;
  if length(v_reason) > 500 then raise exception 'O motivo passa de 500 letras.'; end if;
  if p_blocked and exists (select 1 from public.admins where user_id = p_user) then
    raise exception 'Esta conta é de administrador. Tire o acesso de administrador antes de bloquear.';
  end if;
  select * into acc from public.accounts where user_id = p_user for update;
  if not found then raise exception 'Conta não encontrada.'; end if;
  if (acc.blocked_at is not null) = p_blocked then return; end if;
  update public.accounts set blocked_at = case when p_blocked then now() end,
    blocked_reason = case when p_blocked then v_reason end where user_id = p_user;
  perform public.admin_note(case when p_blocked then 'bloquear' else 'desbloquear' end, p_user,
    case when p_blocked then jsonb_build_object('motivo', v_reason) else '{}' end);
end $$;

-- nulo = sem limite
create function public.admin_set_quota(p_user uuid, p_quota bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old bigint;
begin
  perform public.admin_guard(true);
  if p_quota < 0 or p_quota > 1024::bigint ^ 4 then raise exception 'O limite vai de 0 a 1.024 GB.'; end if;
  select quota_bytes into v_old from public.accounts where user_id = p_user for update;
  if not found then raise exception 'Conta não encontrada.'; end if;
  if v_old is not distinct from p_quota then return; end if;
  update public.accounts set quota_bytes = p_quota where user_id = p_user;
  perform public.admin_note('mudar_espaco', p_user, jsonb_build_object('de', v_old, 'para', p_quota));
end $$;

create function public.admin_set_admin(p_user uuid, p_admin boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_guard(true);
  -- uma mudança por vez: dois administradores não se removem ao mesmo tempo
  lock table public.admins in share row exclusive mode;
  perform public.admin_guard(true);
  if p_admin is null then raise exception 'Pedido inválido.'; end if;
  if p_admin then
    if not exists (select 1 from public.accounts a join auth.users u on u.id = a.user_id
                   where a.user_id = p_user and u.email_confirmed_at is not null and a.deleting_at is null) then
      raise exception 'A conta precisa existir e ter o e-mail confirmado.';
    end if;
    if exists (select 1 from public.accounts where user_id = p_user and blocked_at is not null) then
      raise exception 'Esta conta está bloqueada. Desbloqueie antes.';
    end if;
    insert into public.admins (user_id) values (p_user) on conflict do nothing;
  else
    if not exists (select 1 from public.admins where user_id <> p_user) then
      raise exception 'Este é o único administrador. Defina outro antes.';
    end if;
    delete from public.admins where user_id = p_user;
  end if;
  if found then
    perform public.admin_note(case when p_admin then 'dar_admin' else 'tirar_admin' end, p_user);
  end if;
end $$;

create function public.admin_answer_request(p_id bigint, p_answer text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_answer text := trim(coalesce(p_answer, '')); d public.data_requests;
begin
  perform public.admin_guard(true);
  if length(v_answer) not between 1 and 5000 then raise exception 'Escreva a resposta, com até 5.000 letras.'; end if;
  select * into d from public.data_requests where id = p_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if d.respondido_em is not null then raise exception 'Este pedido já foi respondido.'; end if;
  update public.data_requests set resposta = v_answer, respondido_em = now() where id = p_id;
  perform public.admin_note('responder_pedido', d.user_id, jsonb_build_object('protocolo', d.protocolo));
end $$;

-- 6) Catálogo e contas de teste ---------------------------------------------------------
-- O administrador edita o catálogo direto na tabela comics; o gatilho anota o que mudou.
create function public.admin_catalog_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n int; v_titles jsonb;
begin
  if not public.is_admin() then return null; end if;
  if tg_op = 'INSERT' then
    select count(*), jsonb_agg(title) filter (where i <= 3) into v_n, v_titles
      from (select title, row_number() over (order by title) i from novas where in_catalog) x;
  else
    select count(*), jsonb_agg(title) filter (where i <= 3) into v_n, v_titles
      from (select n.title, row_number() over (order by n.title) i from novas n join antigas o on o.id = n.id
            where (n.in_catalog or o.in_catalog)
              and (n.title, n.series, n.issue, n.year, n.collection, n.arc, n.arc_order, n.reading_order, n.in_catalog, n.license, n.license_note)
                is distinct from
                  (o.title, o.series, o.issue, o.year, o.collection, o.arc, o.arc_order, o.reading_order, o.in_catalog, o.license, o.license_note)) x;
  end if;
  if v_n > 0 then
    perform public.admin_note(case tg_op when 'INSERT' then 'catalogo_adicionar' else 'catalogo_editar' end, null,
      jsonb_build_object('quantas', v_n, 'titulos', v_titles));
  end if;
  return null;
end $$;
create trigger admin_catalog_insert after insert on public.comics
  referencing new table as novas for each statement execute function public.admin_catalog_note();
create trigger admin_catalog_update after update on public.comics
  referencing old table as antigas new table as novas for each statement execute function public.admin_catalog_note();

-- Para as Edge Functions, que agem com a chave do servidor em nome de um administrador
create function public.admin_note_by(p_admin uuid, p_action text, p_target uuid, p_detail jsonb, p_ip text)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin_id, action, target_id, detail, ip) values (p_admin, p_action, p_target, p_detail, left(p_ip, 64))
$$;

-- Conta de teste: libera o e-mail no cadastro fechado. Quem cria a conta é a função "admin".
create function public.admin_allow_email(p_email text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_guard(true);
  if exists (select 1 from public.signup_allowlist where email = lower(trim(p_email)) and app = 'copia') then
    raise exception 'Este e-mail já está convidado para a cópia pessoal. Use outro.';
  end if;
  insert into public.signup_allowlist (email) values (lower(trim(p_email))) on conflict do nothing;
end $$;

-- 7) Permissões: as internas ninguém chama; as outras exigem login e passam pelo porteiro ---
revoke all on function public.admin_guard(boolean), public.admin_note(text, uuid, jsonb), public.admin_subscription(uuid),
  public.admin_summary(), public.admin_clients(text, text, int), public.admin_client(uuid), public.admin_requests(boolean, int),
  public.admin_log_page(bigint, uuid), public.admin_set_block(uuid, boolean, text), public.admin_set_quota(uuid, bigint),
  public.admin_set_admin(uuid, boolean), public.admin_answer_request(bigint, text), public.admin_catalog_note(),
  public.admin_note_by(uuid, text, uuid, jsonb, text), public.admin_allow_email(text) from public, anon, authenticated;
grant execute on function public.admin_summary(), public.admin_clients(text, text, int), public.admin_client(uuid),
  public.admin_requests(boolean, int), public.admin_log_page(bigint, uuid), public.admin_set_block(uuid, boolean, text),
  public.admin_set_quota(uuid, bigint), public.admin_set_admin(uuid, boolean), public.admin_answer_request(bigint, text),
  public.admin_allow_email(text) to authenticated;
grant execute on function public.admin_note_by(uuid, text, uuid, jsonb, text) to service_role;

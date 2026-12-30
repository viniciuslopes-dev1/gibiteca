-- Pagamento único do app à venda (Asaas): a pessoa paga uma vez e libera o catálogo e o envio de HQs.
-- Preço, prazo de devolução e a chave geral são os de billing_settings (off | test | on), a mesma da mensalidade,
-- que deixa de ser oferecida. Quem já tivesse assinatura em dia continuaria liberado.
-- A cópia pessoal não muda: as contas dela são isentas (billing_is_exempt).

-- 1) Pagamentos. Nome e CPF não ficam aqui: vão direto para o Asaas ---------------
create table public.pass_purchases (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete set null, -- o registro da venda fica quando a conta some
  environment text not null check (environment in ('test', 'on')),
  method      text not null check (method in ('PIX', 'CREDIT_CARD')),
  price_cents int  not null check (price_cents > 0),
  status      text not null default 'pending' check (status in ('pending', 'paid', 'canceled', 'refunded')),
  customer_id text,
  payment_id  text unique,
  pay_url     text,
  created_at  timestamptz not null default now(), -- também é a data do aceite do resumo
  paid_at     timestamptz,
  refund_requested_at timestamptz,
  attention   text                                -- algo que precisa de uma pessoa
);
create index pass_purchases_user_idx on public.pass_purchases (user_id, created_at desc);
-- dois toques em "Pagar" não viram duas cobranças
create unique index pass_purchases_one_pending_idx on public.pass_purchases (user_id, environment) where status = 'pending';
alter table public.pass_purchases enable row level security;
-- a pessoa só lê o que é dela (usado em "Baixar meus dados"); quem grava é o servidor
create policy "pass_purchases: dono le" on public.pass_purchases for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.pass_purchases from public, anon, authenticated;
grant select on public.pass_purchases to authenticated;
grant all on public.pass_purchases to service_role;

-- 2) Quem está liberado -----------------------------------------------------------
create function public.pass_paid(p_user uuid, p_env text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pass_purchases p where p.user_id = p_user and p.environment = p_env
    and p.status = 'paid' and p.refund_requested_at is null)
$$;

-- Já era chamada antes de aceitar uma HQ nova (reserve_upload); agora o pagamento único também vale.
create or replace function public.has_active_subscription(uid uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select b.mode from public.billing_settings b), 'off') <> 'on'
    or public.billing_is_exempt(uid)
    or public.pass_paid(uid, 'on')
    or public.subscription_is_current(uid, 'on')
$$;

-- O que a janela de pagamento precisa saber. Sem conta (visitante), só preço e situação da venda.
create function public.my_pass()
returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as uid), cfg as (select * from public.billing_settings),
  last as (
    select p.* from public.pass_purchases p, me, cfg
    where p.user_id = me.uid and p.environment = case when cfg.mode = 'test' then 'test' else 'on' end
      and (p.status <> 'canceled')
    order by (p.status = 'paid') desc, p.created_at desc limit 1)
  select jsonb_build_object(
    'mode', cfg.mode,
    'price_cents', cfg.price_cents,
    'refund_days', cfg.refund_days,
    -- em teste, só as contas isentas (o administrador) veem a janela, para experimentar sem dinheiro
    'locked', case cfg.mode
      when 'on' then me.uid is null or not public.has_active_subscription(me.uid)
      when 'test' then me.uid is not null and public.billing_is_exempt(me.uid) and not public.pass_paid(me.uid, 'test')
      else false end,
    'pending', (select last.method from last where last.status = 'pending' and last.payment_id is not null),
    'purchase', (select jsonb_build_object('status', last.status, 'method', last.method, 'price_cents', last.price_cents,
        'paid_at', last.paid_at, 'refund_requested_at', last.refund_requested_at,
        'refund_until', last.paid_at + make_interval(days => cfg.refund_days))
      from last where last.status in ('paid', 'refunded')))
  from me, cfg
$$;

-- 3) Catálogo: só sai para clientes a HQ com direito de distribuição registrado ------
-- Antes a licença era só uma anotação. Administradores continuam vendo tudo, para regularizar.
alter policy "comics: catalogo le" on public.comics
  using (in_catalog and (license <> 'sem_licenca' or (select public.is_admin())));
alter policy "comics bucket: catalogo le" on storage.objects
  using (bucket_id = 'comics' and exists (select 1 from public.comics c
    where c.in_catalog and c.cover_path = storage.objects.name and (c.license <> 'sem_licenca' or (select public.is_admin()))));

-- 4) Vitrine: o visitante sem conta vê as capas do catálogo, nunca o endereço do arquivo ----
create function public.vitrine()
returns table (id uuid, title text, series text, issue text, year int, collection text, arc text, arc_order numeric,
  reading_order int, page_count int, format text, file_size bigint, cover_path text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.title, c.series, c.issue, c.year, c.collection, c.arc, c.arc_order,
         c.reading_order, c.page_count, c.format, c.file_size, c.cover_path, c.created_at
  from public.comics c
  where c.in_catalog and c.license <> 'sem_licenca' and (select b.mode from public.billing_settings b) = 'on'
  order by c.created_at desc, c.id
$$;
create function public.vitrine_capa(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vitrine() v where v.cover_path = p_name)
$$;
create policy "comics bucket: vitrine" on storage.objects for select to anon
  using (bucket_id = 'comics' and public.vitrine_capa(name));

-- 5) Administração ----------------------------------------------------------------
create function public.admin_pass_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(false);
  return (select jsonb_build_object(
    'paid', count(*) filter (where p.status = 'paid' and p.refund_requested_at is null),
    'paid_users', coalesce(jsonb_agg(p.user_id) filter (where p.status = 'paid' and p.refund_requested_at is null and p.user_id is not null), '[]'),
    'cents', coalesce(sum(p.price_cents) filter (where p.status = 'paid' and p.refund_requested_at is null), 0),
    'pending', count(*) filter (where p.status = 'pending'),
    'refunded', count(*) filter (where p.status = 'refunded'),
    'attention', coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'text', p.attention)) filter (where p.attention is not null), '[]'))
    from public.pass_purchases p where p.environment = 'on');
end $$;

create function public.admin_passes(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(false);
  return (select coalesce(jsonb_agg(jsonb_build_object('environment', p.environment, 'status', p.status, 'method', p.method,
      'price_cents', p.price_cents, 'created_at', p.created_at, 'paid_at', p.paid_at,
      'refund_requested_at', p.refund_requested_at, 'attention', p.attention) order by p.created_at desc), '[]')
    from (select * from public.pass_purchases where user_id = p_user order by created_at desc limit 10) p);
end $$;

revoke all on function public.pass_paid(uuid, text), public.my_pass(), public.vitrine(), public.vitrine_capa(text),
  public.admin_pass_summary(), public.admin_passes(uuid) from public, anon, authenticated;
grant execute on function public.pass_paid(uuid, text) to service_role;
grant execute on function public.my_pass() to anon, authenticated, service_role;
grant execute on function public.vitrine(), public.vitrine_capa(text) to anon, authenticated;
grant execute on function public.admin_pass_summary(), public.admin_passes(uuid) to authenticated;

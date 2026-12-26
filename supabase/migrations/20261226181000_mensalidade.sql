-- Mensalidade do HQverso (Asaas). Só acrescenta tabelas e funções; não altera nada que já existe.
-- Quem escreve aqui é o servidor (Edge Functions "assinatura" e "asaas-webhook"); o cliente só lê o que é dele.

-- 1) Ajustes: preço, prazos e a chave geral ----------------------------------
create table if not exists public.billing_settings (
  id           boolean primary key default true check (id),            -- uma linha só
  mode         text not null default 'off' check (mode in ('off', 'test', 'on')),
  -- off:  ninguém vê a mensalidade e ninguém é bloqueado
  -- test: só as contas liberadas veem e testam (dinheiro de mentira); ninguém é bloqueado
  -- on:   cobrança real, e quem não paga perde o envio de HQs
  price_cents  int  not null default 2490 check (price_cents between 500 and 100000),
  grace_days   int  not null default 7 check (grace_days between 0 and 60),   -- tolerância depois do vencimento
  refund_days  int  not null default 7 check (refund_days between 7 and 90),  -- arrependimento (CDC art. 49: mínimo 7)
  updated_at   timestamptz not null default now()
);
insert into public.billing_settings (id) values (true) on conflict (id) do nothing;
alter table public.billing_settings enable row level security;

-- 2) Contas liberadas: usam sem pagar e testam a cobrança no modo test --------
create table if not exists public.billing_exempt (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  note       text,
  created_at timestamptz not null default now()
);
alter table public.billing_exempt enable row level security;

-- Quem não paga: administradores, a cópia de uso pessoal (accounts.app = 'copia') e quem está na lista.
-- to_jsonb: a coluna app chega em outra migração, e sem ela ninguém é da cópia.
create or replace function public.billing_is_exempt(uid uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.billing_exempt e where e.user_id = uid)
    or exists (select 1 from public.admins a where a.user_id = uid)
    or exists (select 1 from public.accounts a where a.user_id = uid and to_jsonb(a) ->> 'app' = 'copia')
$$;
revoke all on function public.billing_is_exempt(uuid) from public, anon, authenticated;
grant execute on function public.billing_is_exempt(uuid) to service_role;

-- 3) Assinaturas --------------------------------------------------------------
-- Ao apagar a conta, user_id vira nulo e o registro da cobrança fica. Aqui não há nome nem CPF,
-- mas provider_customer_id ainda aponta para o cadastro da pessoa no Asaas.
create table if not exists public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid references auth.users (id) on delete set null,
  environment              text not null check (environment in ('test', 'on')),
  provider                 text not null default 'asaas',
  provider_customer_id     text,
  provider_subscription_id text unique,
  method                   text not null check (method in ('PIX', 'CREDIT_CARD')),
  price_cents              int  not null check (price_cents > 0),              -- preço combinado com este cliente
  status                   text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'canceled', 'refunded', 'expired')),
  accepted_at              timestamptz not null default now(),                 -- aceite do resumo do contrato
  first_paid_at            timestamptz,
  current_period_end       timestamptz,
  canceled_at              timestamptz,
  refund_requested_at      timestamptz,
  pay_url                  text,                                               -- página do Asaas da cobrança em aberto
  attention                text,                                               -- algo que precisa de uma pessoa
  synced_at                timestamptz,
  version                  int  not null default 0,                            -- evita que duas gravações se atropelem
  created_at               timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id, created_at desc);
-- no máximo uma assinatura em aberto por pessoa: dois toques em "Assinar" não viram duas cobranças
create unique index if not exists subscriptions_one_open_idx on public.subscriptions (user_id, environment)
  where status in ('pending', 'active', 'past_due');
alter table public.subscriptions enable row level security;

-- 4) Cobranças ----------------------------------------------------------------
create table if not exists public.billing_payments (
  provider_payment_id text primary key,
  subscription_id     uuid not null references public.subscriptions (id) on delete restrict,
  amount_cents        int  not null,
  status              text not null,   -- situação no Asaas (PENDING, CONFIRMED, OVERDUE, REFUNDED…)
  due_date            date not null,
  paid_on             date,
  paid_at             timestamptz,     -- quando soubemos do pagamento
  invoice_url         text,
  updated_at          timestamptz not null default now()
);
create index if not exists billing_payments_sub_idx on public.billing_payments (subscription_id, due_date desc);
alter table public.billing_payments enable row level security;

-- 5) Avisos recebidos do Asaas (o mesmo aviso pode chegar mais de uma vez) -----
create table if not exists public.billing_events (
  id           text primary key,
  type         text not null,
  object_id    text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text
);
alter table public.billing_events enable row level security;

-- Nenhuma política: o navegador não lê nem escreve nas tabelas, só chama my_billing().
revoke all on public.billing_settings, public.billing_exempt, public.subscriptions,
  public.billing_payments, public.billing_events from anon, authenticated;
grant all on public.billing_settings, public.billing_exempt, public.subscriptions,
  public.billing_payments, public.billing_events to service_role;

-- 6) Está em dia? -------------------------------------------------------------
create or replace function public.subscription_is_current(uid uuid, env text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.subscriptions s, public.billing_settings b
    where s.user_id = uid and s.environment = env
      and s.refund_requested_at is null
      and s.status in ('active', 'past_due', 'canceled')
      and now() < s.current_period_end
        + case when s.canceled_at is null then make_interval(days => b.grace_days) else interval '0' end
  )
$$;

-- Chamada antes de aceitar uma HQ nova. Com a cobrança desligada ou em teste, libera todo mundo.
create or replace function public.has_active_subscription(uid uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select b.mode from public.billing_settings b), 'off') <> 'on'
    or public.billing_is_exempt(uid)
    or public.subscription_is_current(uid, 'on')
$$;

-- 7) O que o app mostra para quem está logado ----------------------------------
create or replace function public.my_billing()
returns jsonb language sql stable security definer set search_path to '' as $$
  with me as (select auth.uid() as uid),
  cfg as (select * from public.billing_settings),
  ex as (select public.billing_is_exempt(me.uid) as v from me),
  -- quem tem assinatura real em aberto ou reembolso pendente sempre vê a tela, mesmo com a cobrança desligada
  live as (select exists (select 1 from public.subscriptions s, me where s.user_id = me.uid and s.environment = 'on'
    and (s.status in ('pending', 'active', 'past_due') or (s.refund_requested_at is not null and s.status <> 'refunded'))) as v),
  env as (select case when cfg.mode = 'on' or live.v then 'on' else 'test' end as v from cfg, live),
  sub as (
    select s.* from public.subscriptions s, me, env
    where s.user_id = me.uid and s.environment = env.v and s.status <> 'expired'
    order by (s.status in ('pending', 'active', 'past_due')) desc, s.created_at desc limit 1
  ),
  -- o reembolso vale para a última contratação paga, que pode não ser a que está na tela
  paid as (
    select s.first_paid_at from public.subscriptions s, me, env
    where s.user_id = me.uid and s.environment = env.v and s.first_paid_at is not null
      and (s.refund_requested_at is null or s.status <> 'refunded')
    order by (s.refund_requested_at is not null) desc, s.created_at desc limit 1
  )
  select jsonb_build_object(
    'visible', me.uid is not null and (cfg.mode = 'on' or live.v or (cfg.mode = 'test' and ex.v)),
    'can_subscribe', (cfg.mode = 'on' and not ex.v) or (cfg.mode = 'test' and ex.v),
    'mode', cfg.mode,
    'price_cents', cfg.price_cents,
    'grace_days', cfg.grace_days,
    'refund_days', cfg.refund_days,
    'exempt', ex.v and cfg.mode = 'on' and not live.v,
    'can_upload', public.has_active_subscription(me.uid),
    'current', public.subscription_is_current(me.uid, env.v),
    'subscription', (select jsonb_build_object(
        'status', sub.status, 'method', sub.method, 'price_cents', sub.price_cents,
        'current_period_end', sub.current_period_end, 'canceled_at', sub.canceled_at,
        'refund_requested_at', sub.refund_requested_at, 'pay_url', sub.pay_url,
        'refund_until', (select paid.first_paid_at from paid) + make_interval(days => cfg.refund_days)) from sub),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'amount_cents', p.amount_cents, 'status', p.status, 'due_date', p.due_date, 'paid_on', p.paid_on)
        order by p.due_date desc)
      from (select p.* from public.billing_payments p join sub on sub.id = p.subscription_id
            order by p.due_date desc limit 12) p), '[]'::jsonb)
  ) from me, cfg, ex, live, env
$$;

-- Trocar o preço: vale para quem assinar daqui para a frente; quem já assina fica no preço combinado.
--   update public.billing_settings set price_cents = 1990, updated_at = now();

revoke all on function public.subscription_is_current(uuid, text) from public, anon, authenticated;
revoke all on function public.has_active_subscription(uuid) from public, anon, authenticated;
revoke all on function public.my_billing() from public, anon;
grant execute on function public.subscription_is_current(uuid, text) to service_role;
grant execute on function public.has_active_subscription(uuid) to service_role;
grant execute on function public.my_billing() to authenticated, service_role;

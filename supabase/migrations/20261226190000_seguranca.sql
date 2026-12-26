-- Reforço de segurança para abrir o app a clientes.
-- Roda DEPOIS de 20261226170000_contas_clientes.sql. Não apaga dados nem políticas.

-- 1) Permissões: quem não entrou na conta não toca nas tabelas do app.
--    (Antes só a RLS segurava; agora são duas barreiras.)
revoke all on public.comics, public.comic_bubbles, public.comic_progress, public.library_members from anon;
revoke truncate, references, trigger, maintain
  on public.comics, public.comic_bubbles, public.comic_progress, public.library_members from authenticated;

-- Tabelas, sequências e funções criadas daqui para a frente nascem fechadas:
-- cada migração libera só o que o app usa.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

-- library_owner() é usada pelas políticas de quem já entrou; visitante não precisa dela.
revoke execute on function public.library_owner() from public, anon;
grant execute on function public.library_owner() to authenticated, service_role;

-- 2) Tamanho dos textos e dos balões: ninguém enche o banco com um campo gigante.
alter table public.comics add constraint comics_textos_curtos check (
  length(title) <= 500 and length(series) <= 300 and length(issue) <= 60
  and length(collection) <= 300 and length(arc) <= 300
  and length(file_path) <= 300 and length(cover_path) <= 300
  and file_parts between 1 and 200 and abs(arc_order) <= 1000000
);
alter table public.comics add constraint comics_arquivo_na_pasta_do_dono check (
  starts_with(file_path, user_id::text || '/')
  and position('..' in file_path) = 0
  and (cover_path is null or (starts_with(cover_path, user_id::text || '/') and position('..' in cover_path) = 0))
);
alter table public.comic_bubbles add constraint comic_bubbles_tamanho check (
  page between 0 and 20000 and octet_length(boxes::text) <= 131072
);

-- 3) Quantidade de linhas por usuário. Um gatilho por comando, não por linha.
create function public.limit_rows_per_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max bigint := tg_argv[0]::bigint;
  v_over boolean;
begin
  -- um de cada vez por usuário: sem isto, envios ao mesmo tempo passariam do teto
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || u.user_id::text, 0))
    from (select distinct user_id from novas order by user_id) u;
  execute format(
    'select exists (select 1 from (select distinct user_id from novas) n
       where (select count(*) from public.%I t where t.user_id = n.user_id) > $1)', tg_table_name)
    into v_over using v_max;
  if v_over then
    raise exception 'Limite de itens da conta atingido.' using errcode = 'check_violation';
  end if;
  return null;
end $$;
revoke execute on function public.limit_rows_per_user() from public, anon, authenticated;

create trigger comics_limite after insert on public.comics
  referencing new table as novas for each statement execute function public.limit_rows_per_user('20000');
create trigger comic_bubbles_limite after insert on public.comic_bubbles
  referencing new table as novas for each statement execute function public.limit_rows_per_user('300000');

-- 4) Lista de espera: aberta ao público. Um e-mail por vez e um teto de emergência por hora.
--    Contra robôs de verdade, o caminho é captcha numa Edge Function (está na lista).
create index if not exists waitlist_created_idx on public.waitlist (created_at);
revoke all on sequence public.waitlist_id_seq from anon, authenticated;
create function public.waitlist_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from novas) > 1 then
    raise exception 'Envie um e-mail por vez.' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.waitlist where created_at > now() - interval '1 hour') > 5000 then
    raise exception 'Muitos cadastros agora. Tente de novo mais tarde.' using errcode = 'check_violation';
  end if;
  return null;
end $$;
revoke execute on function public.waitlist_limit() from public, anon, authenticated;
create trigger waitlist_limite after insert on public.waitlist
  referencing new table as novas for each statement execute function public.waitlist_limit();

-- 5) Limite de tentativas para as Edge Functions (só o service_role chama).
create table public.rate_limits (
  user_id      uuid not null references auth.users (id) on delete cascade,
  action       text not null check (length(action) <= 60),
  window_start timestamptz not null,
  hits         int not null default 1,
  primary key (user_id, action)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create function public.rate_limit_hit(p_user uuid, p_action text, p_max int, p_window_seconds int)
returns boolean language sql security definer set search_path = '' as $$
  insert into public.rate_limits as r (user_id, action, window_start, hits)
  values (p_user, p_action, now(), 1)
  on conflict (user_id, action) do update set
    hits = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning coalesce(hits <= p_max, false);
$$;
revoke execute on function public.rate_limit_hit(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(uuid, text, int, int) to service_role;

-- 6) Registro de segurança: só o servidor grava e só o painel lê.
--    user_id sem chave estrangeira: o registro continua depois que a conta é apagada.
create table public.security_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid,
  event      text not null check (length(event) <= 80),
  ip         text check (length(ip) <= 64),
  detail     jsonb check (octet_length(detail::text) <= 4096)
);
create index security_log_created_idx on public.security_log (created_at);
create index security_log_user_idx on public.security_log (user_id, created_at);
alter table public.security_log enable row level security;
revoke all on public.security_log from anon, authenticated;

create function public.log_security_event(p_user uuid, p_event text, p_ip text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.security_log (user_id, event, ip, detail)
  values (p_user, left(p_event, 80), left(p_ip, 64),
          case when octet_length(p_detail::text) <= 4096 then p_detail end);
$$;
revoke execute on function public.log_security_event(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_security_event(uuid, text, text, jsonb) to service_role;

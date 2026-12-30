-- Limite de pedidos, registro de eventos e fim da gravação livre na lista de espera.
-- As funções r2, conta e admin já chamavam rate_limit_hit e log_security_event, que ainda não existiam no banco.
-- Não mexe no compartilhamento automático da biblioteca nem nas regras de só leitura da cópia.

-- ---------- limite de pedidos ----------
create table public.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  hits int not null,
  primary key (user_id, action)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated, service_role;

-- true = pode seguir. Um comando só: pedidos simultâneos esperam a vez na mesma linha.
create function public.rate_limit_hit(p_user uuid, p_action text, p_max int, p_window_seconds int)
returns boolean language sql volatile security definer set search_path = '' as $$
  insert into public.rate_limits as r (user_id, action, window_start, hits) values (p_user, p_action, now(), 1)
  on conflict (user_id, action) do update set
    hits = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else least(r.hits, p_max) + 1 end,
    window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits <= p_max
$$;

-- ---------- eventos de segurança ----------
-- Sem ligação com auth.users: o registro continua depois que a conta é apagada.
create table public.security_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,
  event text not null,
  ip text,
  detail jsonb not null default '{}'
);
create index security_events_data_idx on public.security_events (created_at);
create index security_events_user_idx on public.security_events (user_id, id desc);
alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated, service_role;
grant select on public.security_events to service_role;
comment on table public.security_events is 'Sigiloso. Eventos de segurança por 6 meses. Só o servidor grava; ninguém altera pelo app.';

create function public.log_security_event(p_user uuid, p_event text, p_ip text, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.security_events (user_id, event, ip, detail) values (p_user, left(p_event, 64), left(p_ip, 64), coalesce(p_detail, '{}'));
  delete from public.security_events where id in (
    select id from public.security_events where created_at < now() - interval '6 months' order by created_at limit 500);
end $$;

-- Acesso anotado pelo servidor quando a pessoa pede uma HQ: não depende do app avisar.
-- Uma linha por hora para a mesma conta e o mesmo IP, guardada por 6 meses.
create function public.note_access(p_user uuid, p_ip text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_ip inet;
begin
  begin v_ip := p_ip::inet; exception when others then v_ip := null; end;
  if exists (select 1 from public.access_logs a where a.user_id = p_user and a.ip is not distinct from v_ip
             and a.acesso_em > now() - interval '1 hour') then return; end if;
  insert into public.access_logs (user_id, ip) values (p_user, v_ip);
  delete from public.access_logs where id in (
    select id from public.access_logs where acesso_em < now() - interval '6 months' order by acesso_em limit 500);
end $$;

revoke all on function public.rate_limit_hit(uuid, text, int, int), public.log_security_event(uuid, text, text, jsonb),
  public.note_access(uuid, text) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(uuid, text, int, int), public.log_security_event(uuid, text, text, jsonb),
  public.note_access(uuid, text) to service_role;

-- ---------- HQs da cópia no registro do administrador ----------
-- O catálogo já era anotado (admin_catalog_note). Aqui entram as HQs da cópia, por qualquer caminho.
-- "via": authenticated = pelo app, service_role = pela função do servidor, sql = direto no banco.
-- Uma falha ao anotar não impede a mudança.
create function public.copy_comics_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare g record; v_ip text;
begin
  begin
    if auth.uid() is not null then
      v_ip := left(trim(nullif(current_setting('request.headers', true), '')::json->>'cf-connecting-ip'), 64);
    end if;
  exception when others then v_ip := null;
  end;
  if tg_op = 'UPDATE' then
    for g in
      select n.user_id, count(*) as n, (array_agg(n.title order by n.title))[1:20] as t
      from novas n join antigas o on o.id = n.id
      where n.app = 'copia' and not n.in_catalog and not o.in_catalog
        and (n.title, n.series, n.issue, n.year, n.collection, n.arc, n.arc_order, n.reading_order, n.file_path)
          is distinct from (o.title, o.series, o.issue, o.year, o.collection, o.arc, o.arc_order, o.reading_order, o.file_path)
      group by n.user_id
    loop
      insert into public.admin_log (admin_id, action, detail, ip) values (coalesce(auth.uid(), g.user_id), 'copia_editar',
        jsonb_build_object('quantas', g.n, 'titulos', to_jsonb(g.t), 'via', coalesce(auth.role(), 'sql')), v_ip);
    end loop;
  else
    for g in
      select m.user_id, count(*) as n, (array_agg(m.title order by m.title))[1:20] as t
      from mudadas m where m.app = 'copia' and not m.in_catalog group by m.user_id
    loop
      insert into public.admin_log (admin_id, action, detail, ip) values (coalesce(auth.uid(), g.user_id),
        case tg_op when 'INSERT' then 'copia_adicionar' else 'copia_apagar' end,
        jsonb_build_object('quantas', g.n, 'titulos', to_jsonb(g.t), 'via', coalesce(auth.role(), 'sql')), v_ip);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'mudança na cópia não anotada: %', sqlerrm;
  return null;
end $$;
revoke all on function public.copy_comics_note() from public, anon, authenticated;

create trigger copy_comics_insert after insert on public.comics referencing new table as mudadas
  for each statement execute function public.copy_comics_note();
create trigger copy_comics_delete after delete on public.comics referencing old table as mudadas
  for each statement execute function public.copy_comics_note();
create trigger copy_comics_update after update on public.comics referencing old table as antigas new table as novas
  for each statement execute function public.copy_comics_note();

-- Convites: anota que houve, sem o e-mail. Não muda quem pode convidar.
create function public.invite_note()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.log_security_event(auth.uid(), case tg_op when 'INSERT' then 'convite_criado' when 'UPDATE' then 'convite_alterado' else 'convite_apagado' end, null,
    jsonb_build_object('app', case tg_op when 'DELETE' then old.app else new.app end, 'via', coalesce(auth.role(), 'sql')));
  return null;
exception when others then
  raise warning 'convite não anotado: %', sqlerrm;
  return null;
end $$;
revoke all on function public.invite_note() from public, anon, authenticated;
create trigger invite_note after insert or delete or update of app on public.signup_allowlist for each row execute function public.invite_note();

-- ---------- lista de espera ----------
-- O app à venda está parado: ninguém de fora grava mais. Os e-mails já guardados ficam.
-- Para reabrir, use uma função com captcha e limite por IP em vez de devolver esta permissão.
drop policy if exists "qualquer pessoa entra na lista" on public.waitlist;
revoke all on public.waitlist from public, anon, authenticated;
revoke all (email) on public.waitlist from public, anon, authenticated;

-- Dois armazenamentos no R2, em contas separadas da Cloudflare: "pessoal" guarda a estante do
-- dono, com tudo o que foi enviado até aqui; "app" guarda o que os clientes enviam.
-- Cada arquivo anota onde está. Só acrescenta; nenhuma HQ muda de lugar.
alter table public.uploads
  add column store text not null default 'pessoal' check (store in ('pessoal', 'app'));

-- reserve_upload, mais o armazenamento. Repetir um pedido devolve o mesmo lugar da primeira vez:
-- o link anterior ainda pode gravar lá.
create or replace function public.reserve_upload_in(p_user uuid, p_comic uuid, p_key text, p_size bigint, p_store text)
returns table (result text, store text) language plpgsql security definer set search_path = '' as $$
declare v_result text; v_known boolean;
begin
  perform 1 from public.accounts a where a.user_id = p_user for update;
  v_known := exists (select 1 from public.uploads u where u.user_id = p_user and u.comic_id = p_comic);
  v_result := public.reserve_upload(p_user, p_comic, p_key, p_size);
  if v_result = 'ok' and not v_known then
    update public.uploads u set store = p_store where u.user_id = p_user and u.comic_id = p_comic;
  end if;
  return query select v_result, (select u.store from public.uploads u where u.user_id = p_user and u.comic_id = p_comic);
end $$;
revoke execute on function public.reserve_upload_in(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.reserve_upload_in(uuid, uuid, text, bigint, text) to service_role;

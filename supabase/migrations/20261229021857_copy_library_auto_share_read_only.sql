-- JÁ APLICADA no banco em 28/12/2026 e FIXA: decisão do dono do projeto, não alterar nem aplicar de novo.
-- Este repositório é público, então o e-mail do dono foi trocado por dono_da_copia@exemplo.invalid.
-- Para montar um banco novo, troque pelo e-mail real antes de aplicar. O resto é igual ao que está no ar.

-- Preserve the current account creation flow and automatically share the copy owner's library.
CREATE OR REPLACE FUNCTION public.create_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.accounts (user_id, quota_bytes, app)
  SELECT NEW.id, c.default_quota_bytes,
         coalesce((SELECT s.app FROM public.signup_allowlist s WHERE s.email = lower(NEW.email)), 'venda')
  FROM public.app_config c
  ON CONFLICT DO NOTHING;

  INSERT INTO public.library_members (owner_id, member_email)
  SELECT owner_user.id, lower(NEW.email)
  FROM auth.users owner_user
  JOIN public.admins adm ON adm.user_id = owner_user.id
  JOIN public.accounts a ON a.user_id = NEW.id AND a.app = 'copia'
  WHERE lower(owner_user.email) = 'dono_da_copia@exemplo.invalid'
    AND NEW.email IS NOT NULL AND owner_user.id <> NEW.id
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END
$function$;

-- Backfill the existing authorized copy accounts only.
INSERT INTO public.library_members (owner_id, member_email)
SELECT owner_user.id, lower(member_user.email)
FROM auth.users owner_user
JOIN public.admins adm ON adm.user_id = owner_user.id
CROSS JOIN public.accounts a
JOIN auth.users member_user ON member_user.id = a.user_id
WHERE lower(owner_user.email) = 'dono_da_copia@exemplo.invalid'
  AND a.app = 'copia' AND member_user.email IS NOT NULL AND member_user.id <> owner_user.id
ON CONFLICT DO NOTHING;

-- Defense in depth: copy accounts and copy comics are read-only for ordinary users.
CREATE POLICY "comics: copia somente admin insert" ON public.comics AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK ((SELECT public.is_admin()) OR ((SELECT public.my_app()) <> 'copia' AND app <> 'copia'));
CREATE POLICY "comics: copia somente admin update" ON public.comics AS RESTRICTIVE FOR UPDATE TO authenticated
USING ((SELECT public.is_admin()) OR ((SELECT public.my_app()) <> 'copia' AND app <> 'copia'))
WITH CHECK ((SELECT public.is_admin()) OR ((SELECT public.my_app()) <> 'copia' AND app <> 'copia'));
CREATE POLICY "comics: copia somente admin delete" ON public.comics AS RESTRICTIVE FOR DELETE TO authenticated
USING ((SELECT public.is_admin()) OR ((SELECT public.my_app()) <> 'copia' AND app <> 'copia'));

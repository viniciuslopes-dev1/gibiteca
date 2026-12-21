// Gera links assinados do Cloudflare R2 para a Gibiteca.
// As chaves do R2 ficam só aqui (segredos da Edge Function); o navegador recebe
// apenas links temporários para enviar, baixar ou apagar os arquivos do próprio usuário.
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const ACCOUNT = Deno.env.get('R2_ACCOUNT_ID');
const KEY_ID = Deno.env.get('R2_ACCESS_KEY_ID');
const SECRET = Deno.env.get('R2_SECRET_ACCESS_KEY');
const BUCKET = Deno.env.get('R2_BUCKET') || 'gibiteca';
const configured = !!(ACCOUNT && KEY_ID && SECRET);
const r2 = configured ? new AwsClient({ accessKeyId: KEY_ID!, secretAccessKey: SECRET!, service: 's3', region: 'auto' }) : null;
const objUrl = (key: string) =>
  `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;

async function presign(method: string, key: string, expires: number) {
  const url = new URL(objUrl(key));
  url.searchParams.set('X-Amz-Expires', String(expires));
  const signed = await r2!.sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { action, keys } = await req.json();
    if (action === 'status') return json({ configured });
    if (!configured) return json({ error: 'R2 não configurado' }, 503);

    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
    const { data: { user }, error } = await sb.auth.getUser(token);
    if (error || !user) return json({ error: 'Não autenticado' }, 401);

    const list: string[] = Array.isArray(keys) ? keys : [];
    if (!list.length || list.length > 50) return json({ error: 'Chaves inválidas' }, 400);
    // escrita: só na própria pasta; leitura: também na estante compartilhada com o usuário
    const prefixes = [user.id + '/'];
    if (action === 'get') {
      const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: 'Bearer ' + token } },
      });
      const { data: owner } = await asUser.rpc('library_owner');
      if (owner && owner !== user.id) prefixes.push(owner + '/');
    }
    if (list.some((k) => typeof k !== 'string' || k.includes('..') || !prefixes.some((p) => k.startsWith(p)))) {
      return json({ error: 'Acesso negado' }, 403);
    }

    if (action === 'put') {
      return json({ urls: await Promise.all(list.map((k) => presign('PUT', k, 6 * 3600))) });
    }
    if (action === 'get') {
      return json({ urls: await Promise.all(list.map((k) => presign('GET', k, 3600))) });
    }
    if (action === 'delete') {
      await Promise.all(list.map((k) => r2!.fetch(objUrl(k), { method: 'DELETE' })));
      return json({ ok: true });
    }
    return json({ error: 'Ação inválida' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});

// Respostas, CORS e identificação de quem chama, comuns às Edge Functions.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGINS = new Set((Deno.env.get('APP_ORIGINS') ||
  'https://viniciuslopes-dev1.github.io,http://localhost:5173,http://localhost:4173').split(',').map((s) => s.trim()));

export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
export type Admin = ReturnType<typeof admin>;
export type Caller = { id: string; email: string; token: string; sb: Admin };

// Erro com texto feito para o cliente ler; qualquer outro vira uma mensagem genérica
export class Refused extends Error {
  constructor(message: string, public status = 400, public code = 'recusado') { super(message); }
}

export function serve(name: string, handler: (body: Record<string, unknown>, req: Request) => Promise<unknown>) {
  Deno.serve(async (req) => {
    const origin = req.headers.get('Origin') || '';
    const headers: Record<string, string> = {
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    if (ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    if (req.method === 'OPTIONS') return new Response('ok', { headers });
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (req.method !== 'POST') return reply({ error: 'Método inválido' }, 405);
    try {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return reply({ error: 'Pedido inválido' }, 400);
      return reply(await handler(body, req));
    } catch (e) {
      if (e instanceof Refused) return reply({ error: e.message, code: e.code }, e.status);
      console.error(name, e);
      return reply({ error: 'Algo deu errado do nosso lado. Tente de novo em instantes.', code: 'erro_interno' }, 500);
    }
  });
}

export async function caller(req: Request): Promise<Caller> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) throw new Refused('Entre na sua conta de novo.', 401, 'nao_autenticado');
  return { id: data.user.id, email: (data.user.email || '').toLowerCase(), token, sb };
}

// Limite de tentativas: a função do banco vem da tarefa de segurança; sem ela, segue.
export async function rateLimit(c: Caller, action: string, max: number, seconds: number) {
  const { data, error } = await c.sb.rpc('rate_limit_hit', { p_user: c.id, p_action: action, p_max: max, p_window_seconds: seconds });
  if (error) { if (error.code !== 'PGRST202') console.error('rate_limit_hit', error); return; }
  if (data !== true) throw new Refused('Muitas tentativas. Espere um pouco e tente de novo.', 429, 'muitas_tentativas');
}

// cf-connecting-ip é escrito pela Cloudflare, na frente do Supabase; o outro pode vir de quem chama
export const ipOf = (req: Request) =>
  req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || null;

export async function logEvent(c: Caller, event: string, req: Request) {
  const { error } = await c.sb.rpc('log_security_event', { p_user: c.id, p_event: event, p_ip: ipOf(req), p_detail: {} });
  if (error && error.code !== 'PGRST202') console.error('log_security_event', error);
}

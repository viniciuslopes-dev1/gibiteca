// Avisos do Asaas (pagamento confirmado, vencido, estornado…). Publicar com verify_jwt = false:
// quem chama é o Asaas, e a prova é o segredo ASAAS_WEBHOOK_TOKEN no cabeçalho asaas-access-token.
import { timingSafeEqual } from 'node:crypto';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAsaas } from '../_shared/asaas.js';
import { BillingError, createBilling } from '../_shared/billing.js';
import { createRepo } from '../_shared/repo.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const billing = createBilling({
  asaas: createAsaas({ key: Deno.env.get('ASAAS_API_KEY') }),
  repo: createRepo(db),
});

const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function authentic(req: Request) {
  const expected = Deno.env.get('ASAAS_WEBHOOK_TOKEN') || '';
  if (expected.length < 32) return false; // sem segredo configurado, ninguém entra
  return timingSafeEqual(await digest(expected), await digest(req.headers.get('asaas-access-token') || ''));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  if (!(await authentic(req))) return new Response('Não autorizado', { status: 401 });
  try {
    return Response.json(await billing.handleEvent(await req.json().catch(() => null)));
  } catch (e) {
    if (e instanceof BillingError) return new Response(e.message, { status: e.status });
    console.error(e);
    return new Response('Falhou, envie de novo', { status: 500 }); // o Asaas repete o aviso
  }
});

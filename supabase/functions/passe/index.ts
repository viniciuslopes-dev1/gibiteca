// Pagamento único que libera o app à venda: gerar o Pix ou o cartão, conferir e devolver.
// Segredo: ASAAS_API_KEY. O cartão nunca passa por aqui: ele é digitado na página do Asaas.
import { serve, caller, rateLimit, Refused } from '../_shared/http.ts';
import { createAsaas } from '../_shared/asaas.js';
import { PassError, createPass } from '../_shared/passe.js';
import { createPassRepo } from '../_shared/passeRepo.js';

const asaas = createAsaas({ key: Deno.env.get('ASAAS_API_KEY') });
const LIMITS: Record<string, number> = { criar: 20, conferir: 900, simular: 20, devolver: 60 };

serve('passe', async (body, req) => {
  const action = String(body.action || '');
  if (!Object.hasOwn(LIMITS, action)) throw new Refused('Ação inválida');
  const c = await caller(req);
  await rateLimit(c, 'passe_' + action, LIMITS[action], 3600, action === 'criar');
  const pass = createPass({ asaas, repo: createPassRepo(c.sb) });
  try {
    if (action === 'criar') return await pass.create(c, body);
    if (action === 'simular') return await pass.simulate(c);
    if (action === 'devolver') return await pass.refund(c);
    return await pass.check(c);
  } catch (e) {
    if (e instanceof PassError) throw new Refused(e.message, e.status, e.code);
    throw e;
  }
});

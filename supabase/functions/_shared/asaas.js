// Cliente mínimo da API do Asaas. O ambiente sai do prefixo da chave, então uma
// chave de teste nunca fala com a API de produção.
export class AsaasError extends Error {
  constructor(status, errors) {
    super(errors?.[0]?.description || `Asaas respondeu ${status}`);
    this.status = status;
    this.code = errors?.[0]?.code || null;
  }
}

export function asaasEnvironment(key) {
  if (key?.startsWith('$aact_prod_')) return 'on';
  if (key?.startsWith('$aact_hmlg_')) return 'test';
  return null;
}

const BASE = { on: 'https://api.asaas.com/v3', test: 'https://api-sandbox.asaas.com/v3' };

export function createAsaas({ key, fetch = globalThis.fetch }) {
  const environment = asaasEnvironment(key);

  async function call(method, path, body) {
    if (!environment) throw new Error('Chave do Asaas ausente ou inválida');
    const res = await fetch(BASE[environment] + path, {
      method,
      headers: {
        access_token: key,
        'User-Agent': 'HQverso',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AsaasError(res.status, data.errors);
    return data;
  }
  const id = encodeURIComponent;
  // apagar o que já não existe é sucesso: permite repetir um cancelamento que parou no meio
  const remove = async (path) => {
    try { await call('DELETE', path); } catch (e) { if (e.status !== 404) throw e; }
  };

  return {
    environment,
    createCustomer: (c) => call('POST', '/customers', c),
    updateCustomer: (cid, c) => call('PUT', `/customers/${id(cid)}`, c),
    createSubscription: (s) => call('POST', '/subscriptions', s),
    getSubscription: (sid) => call('GET', `/subscriptions/${id(sid)}`),
    findSubscriptions: async (ref) => (await call('GET', `/subscriptions?externalReference=${id(ref)}`)).data || [],
    listPayments: async (sid) => (await call('GET', `/subscriptions/${id(sid)}/payments?limit=100`)).data || [],
    createPayment: (p) => call('POST', '/payments', p),
    deletePayment: (pid) => remove(`/payments/${id(pid)}`),
    pixQrCode: (pid) => call('GET', `/payments/${id(pid)}/pixQrCode`),
    // faz o papel de quem paga; a API de produção nem tem este endereço
    confirmSandbox: (pid) => call('POST', `/sandbox/payment/${id(pid)}/confirm`),
    getPayment: (pid) => call('GET', `/payments/${id(pid)}`),
    refundPayment: (pid) => call('POST', `/payments/${id(pid)}/refund`, { description: 'Arrependimento em até 7 dias' }),
    deleteSubscription: (sid) => remove(`/subscriptions/${id(sid)}`),
    listPixAuthorizations: async (sid) => (await call('GET', `/pix/automatic/authorizations?subscriptionId=${id(sid)}`)).data || [],
    cancelPixAuthorization: (aid) => remove(`/pix/automatic/authorizations/${id(aid)}`),
  };
}

// Leitura e escrita dos pagamentos únicos com a chave de serviço (só no servidor).
export function createPassRepo(db) {
  const ok = ({ data, error }) => { if (error) throw new Error(`Banco: ${error.message}`); return data; };
  const table = () => db.from('pass_purchases');
  return {
    settings: async () => ok(await db.from('billing_settings').select('*').single()),
    isExempt: async (uid) => ok(await db.rpc('billing_is_exempt', { uid })),
    isPaid: async (uid, env) => ok(await db.rpc('pass_paid', { p_user: uid, p_env: env })),
    list: async (uid, env) => {
      let q = table().select('*').eq('user_id', uid);
      if (env) q = q.eq('environment', env);
      return ok(await q.order('created_at', { ascending: false }));
    },
    byId: async (id) => ok(await table().select('*').eq('id', id).maybeSingle()),
    byPayment: async (pid) => ok(await table().select('*').eq('payment_id', pid).maybeSingle()),
    // null se já existe um pagamento em aberto (índice único do banco)
    insert: async (row) => {
      const res = await table().insert(row).select().single();
      return res.error?.code === '23505' ? null : ok(res);
    },
    update: async (id, patch) => ok(await table().update(patch).eq('id', id).select().single()),
  };
}

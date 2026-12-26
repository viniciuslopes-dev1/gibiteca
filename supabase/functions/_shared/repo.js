// Leitura e escrita das tabelas da mensalidade com a chave de serviço (só no servidor).
export function createRepo(db) {
  const ok = ({ data, error }) => { if (error) throw new Error(`Banco: ${error.message}`); return data; };
  return {
    settings: async () => ok(await db.from('billing_settings').select('*').single()),
    isExempt: async (uid) => !!ok(await db.from('billing_exempt').select('user_id').eq('user_id', uid).maybeSingle()),
    subscriptions: async (uid, env) => {
      let q = db.from('subscriptions').select('*').eq('user_id', uid);
      if (env) q = q.eq('environment', env);
      return ok(await q.order('created_at', { ascending: false }));
    },
    byId: async (id) => ok(await db.from('subscriptions').select('*').eq('id', id).maybeSingle()),
    byProviderId: async (id) => ok(await db.from('subscriptions').select('*').eq('provider_subscription_id', id).maybeSingle()),
    // devolve null se a pessoa já tem uma assinatura em aberto (índice único do banco)
    insertSubscription: async (row) => {
      const res = await db.from('subscriptions').insert(row).select().single();
      return res.error?.code === '23505' ? null : ok(res);
    },
    updateSubscription: async (id, patch) => ok(await db.from('subscriptions').update(patch).eq('id', id).select().single()),
    // grava só se a linha não mudou desde a leitura; senão devolve null
    updateIfUnchanged: async (row, patch) => ok(await db.from('subscriptions')
      .update({ ...patch, version: row.version + 1 }).eq('id', row.id).eq('version', row.version).select().maybeSingle()),
    payments: async (subId) => ok(await db.from('billing_payments').select('*').eq('subscription_id', subId)),
    upsertPayments: async (rows) => { if (rows.length) ok(await db.from('billing_payments').upsert(rows)); },
    eventDone: async (id, type, objectId) => {
      ok(await db.from('billing_events').upsert({ id, type, object_id: objectId }, { onConflict: 'id', ignoreDuplicates: true }));
      return !!ok(await db.from('billing_events').select('processed_at').eq('id', id).single()).processed_at;
    },
    finishEvent: async (id, error) => {
      ok(await db.from('billing_events').update(error ? { error } : { error: null, processed_at: new Date().toISOString() }).eq('id', id));
    },
  };
}

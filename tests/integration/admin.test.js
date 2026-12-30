// Área de administrador contra um Supabase de verdade no Docker (antes: tests/integration/up.sh).
// Precisa das migrações de contas, mensalidade, catálogo, venda e cópia e LGPD, além da de administrador.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const URL_ = 'http://127.0.0.1:54321';
// chaves públicas e fixas do ambiente local do Supabase
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const DONO = 'aaaaaaaa-0000-4000-8000-000000000001', LEITORA = 'aaaaaaaa-0000-4000-8000-000000000002';
const PW = 'uma-senha-bem-longa-42';
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const client = () => createClient(URL_, ANON, opts);
const service = createClient(URL_, SERVICE, opts);
const run = Date.now();
const ok = ({ data, error }) => { assert.equal(error, null, error && `${error.code} ${error.message}`); return data; };
const denied = ({ data, error }, why = '') => { assert.ok(error, 'devia recusar ' + why); assert.equal(data, null); return error; };

async function login(email, password) {
  const c = client();
  const { user } = ok(await c.auth.signInWithPassword({ email, password }));
  return { c, email, id: user.id };
}
async function newClient(name) {
  const email = `adm-${name}-${run}@teste.local`;
  ok(await service.auth.admin.createUser({ email, password: PW, email_confirm: true }));
  return login(email, PW);
}
async function fn(c, name, body) {
  const { data, error } = await c.functions.invoke(name, { body });
  return error ? { status: error.context.status, ...(await error.context.json()) } : { status: 200, ...data };
}
async function upload(u, size = 10) {
  const comicId = crypto.randomUUID();
  const r = await fn(u.c, 'r2', { action: 'put', comicId, ext: 'pdf', size });
  assert.equal(r.status, 200, JSON.stringify(r));
  await fetch(r.url, { method: 'PUT', body: new Uint8Array(size), headers: { 'Content-Type': r.contentType } });
  assert.equal((await fn(u.c, 'r2', { action: 'confirm', comicId })).status, 200);
  ok(await u.c.from('comics').insert({ id: comicId, title: 'Título secreto', format: 'pdf', storage: 'r2', file_path: r.filePath, file_size: size }));
  return { id: comicId, key: r.filePath };
}
const calls = (id) => [
  ['admin_summary', {}], ['admin_clients', {}], ['admin_client', { p_user: id }], ['admin_requests', {}], ['admin_log_page', {}],
  ['admin_set_block', { p_user: id, p_blocked: true, p_reason: 'x' }], ['admin_set_quota', { p_user: id, p_quota: 1 }],
  ['admin_set_admin', { p_user: id, p_admin: true }], ['admin_answer_request', { p_id: 1, p_answer: 'x' }],
];
const TABLES = ['admins', 'admin_log'];

const HQ_DONO = 'bbbbbbbb-0000-4000-8000-000000000001', HQ_PESSOAL = crypto.randomUUID();
let D, A, B, hqA;
before(async () => {
  // a HQ do banco de teste nasce na cópia: aqui ela é a do catálogo de venda, e outra fica na estante pessoal
  await fetch('http://127.0.0.1:59000/_plant?bucket=hqverso&key=' + `${DONO}/${HQ_DONO}/comic.pdf`, { method: 'POST', body: 'x' });
  ok(await service.from('comics').update({ app: 'venda', in_catalog: true }).eq('id', HQ_DONO));
  ok(await service.from('uploads').update({ app: 'venda' }).eq('comic_id', HQ_DONO));
  ok(await service.from('comics').insert({ id: HQ_PESSOAL, user_id: DONO, title: 'Pessoal', format: 'pdf', storage: 'r2', file_path: `${DONO}/${HQ_PESSOAL}/comic.pdf`, file_size: 1, app: 'copia' }));
  ok(await service.from('app_config').update({ signup_open: true }).eq('id', true));
  [D, A, B] = await Promise.all([login('dono@teste.local', 'senha-de-teste-1'), newClient('a'), newClient('b')]);
  hqA = await upload(A);
});

test('só o dono da estante começa como administrador', async () => {
  assert.deepEqual(ok(await service.from('admins').select('user_id')).map((r) => r.user_id), [DONO]);
  assert.equal(ok(await D.c.rpc('is_admin')), true);
  assert.equal(ok(await A.c.rpc('is_admin')), false);
});

test('cliente comum e visitante não alcançam nada', async () => {
  for (const [who, c] of [['cliente', A.c], ['visitante', client()]]) {
    for (const [name, args] of calls(who === 'cliente' ? A.id : B.id)) assert.equal(denied(await c.rpc(name, args), `${who} ${name}`).code, '42501', name);
    for (const t of TABLES) {
      denied(await c.from(t).select('*'), t);
      denied(await c.from(t).insert(t === 'admins' ? { user_id: A.id } : { admin_id: A.id, action: 'x' }).select(), t);
    }
    for (const [f, args] of [['admin_guard', { p_change: false }], ['admin_note', { p_action: 'x', p_target: A.id, p_detail: {} }], ['admin_subscription', { p_user: B.id }]]) denied(await c.rpc(f, args), f);
  }
  denied(await A.c.from('accounts').update({ quota_bytes: null, blocked_at: null }).eq('user_id', A.id).select(), 'accounts');
  // dizer-se administrador nos próprios dados não muda nada
  ok(await A.c.auth.updateUser({ data: { role: 'admin', is_admin: true } }));
  ok(await A.c.auth.refreshSession());
  assert.equal(ok(await A.c.rpc('is_admin')), false);
  denied(await A.c.rpc('admin_summary'));
  assert.deepEqual(ok(await service.from('admins').select('user_id')).map((r) => r.user_id), [DONO]);
});

test('administrador vê conta, espaço e assinatura, e não vê as HQs', async () => {
  const s = ok(await service.from('subscriptions').insert({ user_id: A.id, environment: 'on', method: 'PIX', price_cents: 2490, status: 'active', first_paid_at: new Date().toISOString(), current_period_end: new Date(Date.now() + 864e5).toISOString() }).select().single());
  ok(await service.from('billing_payments').insert({ provider_payment_id: 'pay-' + run, subscription_id: s.id, amount_cents: 2490, status: 'RECEIVED', due_date: '2026-12-26', paid_on: '2026-12-26' }));
  const list = ok(await D.c.rpc('admin_clients', { p_search: A.email.toUpperCase() }));
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].used, 10); assert.equal(list.rows[0].sub.status, 'active');
  assert.ok(ok(await D.c.rpc('admin_clients', { p_filter: 'em_dia' })).rows.some((r) => r.user_id === A.id));
  assert.ok(!ok(await D.c.rpc('admin_clients', { p_filter: 'atrasados' })).rows.some((r) => r.user_id === A.id));
  assert.equal(ok(await D.c.rpc('admin_clients', { p_search: '%' })).total, 0);
  const one = ok(await D.c.rpc('admin_client', { p_user: A.id }));
  assert.equal(one.files, 1); assert.equal(one.payments[0].amount_cents, 2490); assert.equal(one.sub.price_cents, 2490);
  const total = ok(await service.from('accounts').select('user_id').eq('app', 'venda')).length;
  assert.equal(ok(await D.c.rpc('admin_summary')).clients, total);
  assert.equal(ok(await D.c.rpc('admin_clients')).total, total);
  // quem é só da cópia pessoal não é cliente
  assert.equal(ok(await service.from('accounts').select('app').eq('user_id', LEITORA).single()).app, 'copia');
  assert.equal(ok(await D.c.rpc('admin_clients', { p_search: 'leitora@teste.local' })).total, 0);
  assert.equal(ok(await D.c.rpc('admin_summary', { p_app: 'venda' })).clients, total);
  assert.ok(!JSON.stringify([list, one]).match(/secreto|comic\.pdf/));
  assert.deepEqual(ok(await D.c.from('comics').select('id').eq('id', hqA.id)), []);
  assert.equal((await fn(D.c, 'r2', { action: 'get', keys: [hqA.key] })).status, 403);
});

test('bloquear fecha leitura e envio na hora, e deixa os dados e a exclusão', async () => {
  denied(await D.c.rpc('admin_set_block', { p_user: A.id, p_blocked: true, p_reason: '  ' }));
  ok(await D.c.rpc('admin_set_block', { p_user: A.id, p_blocked: true, p_reason: 'Uso indevido' }));
  // com o acesso que a pessoa já tinha aberto
  assert.equal((await fn(A.c, 'r2', { action: 'get', keys: [hqA.key] })).code, 'conta_bloqueada');
  assert.equal((await fn(A.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 5 })).code, 'conta_bloqueada');
  assert.deepEqual(ok(await A.c.from('comics').update({ title: 'outro' }).eq('id', hqA.id).select()), []);
  denied(await A.c.from('comic_progress').insert({ comic_id: hqA.id, current_page: 1 }).select());
  denied(await A.c.from('comic_bubbles').insert({ comic_id: hqA.id, page: 0, boxes: [] }).select());
  assert.equal(ok(await A.c.from('comics').select('title').eq('id', hqA.id).single()).title, 'Título secreto');
  assert.equal(ok(await A.c.from('accounts').select('blocked_reason').single()).blocked_reason, 'Uso indevido');
  denied(await A.c.from('accounts').update({ blocked_at: null }).eq('user_id', A.id).select());
  assert.ok(ok(await A.c.rpc('criar_pedido_dados', { p_tipo: 'acesso' })).protocolo);
  ok(await D.c.rpc('admin_set_block', { p_user: A.id, p_blocked: false }));
  assert.equal((await fn(A.c, 'r2', { action: 'get', keys: [hqA.key] })).status, 200);
});

test('leitora bloqueada não vê a estante compartilhada', async () => {
  const L = await login('leitora@teste.local', 'senha-de-teste-1');
  assert.equal(L.id, LEITORA);
  assert.equal(ok(await L.c.from('comics').select('id')).length, 1);
  ok(await D.c.rpc('admin_set_block', { p_user: L.id, p_blocked: true, p_reason: 'teste' }));
  assert.deepEqual(ok(await L.c.from('comics').select('id')), []);
  ok(await D.c.rpc('admin_set_block', { p_user: L.id, p_blocked: false }));
  assert.equal(ok(await L.c.from('comics').select('id')).length, 1);
});

test('cópia: lista as contas dela e as de administrador, sem as de cliente', async () => {
  const list = (extra) => D.c.rpc('admin_clients', { p_app: 'copia', p_search: '', p_filter: 'todos', p_offset: 0, ...extra });
  const seen = ok(await list()).rows.map((r) => r.user_id);
  assert.ok(seen.includes(LEITORA) && seen.includes(DONO));
  assert.ok(!seen.includes(A.id) && !seen.includes(B.id));
  const convidada = `adm-convidada-${run}@teste.local`;
  assert.equal(ok(await service.rpc('convidar_para_copia', { p_email: convidada })), 'ok');
  ok(await D.c.rpc('admin_set_block', { p_user: LEITORA, p_blocked: true, p_reason: 'teste' }));
  const s = ok(await D.c.rpc('admin_summary', { p_app: 'copia' }));
  assert.equal(s.clients, seen.length); assert.equal(s.blocked, 1); assert.ok(s.pending.includes(convidada));
  assert.deepEqual(ok(await list({ p_filter: 'bloqueados' })).rows.map((r) => r.user_id), [LEITORA]);
  const L = await login('leitora@teste.local', 'senha-de-teste-1');
  assert.equal((await fn(L.c, 'r2', { action: 'get', keys: [`${DONO}/${HQ_PESSOAL}/comic.pdf`] })).code, 'conta_bloqueada');
  ok(await D.c.rpc('admin_set_block', { p_user: LEITORA, p_blocked: false }));
  denied(await list({ p_app: 'outro' }));
  for (const c of [A.c, L.c, client()]) {
    denied(await c.rpc('admin_summary', { p_app: 'copia' }));
    denied(await c.rpc('admin_clients', { p_app: 'copia', p_search: '', p_filter: 'todos', p_offset: 0 }));
  }
});

test('limite de espaço vale no envio', async () => {
  ok(await D.c.rpc('admin_set_quota', { p_user: B.id, p_quota: 5 }));
  assert.equal((await fn(B.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 6 })).code, 'sem_espaco');
  ok(await D.c.rpc('admin_set_quota', { p_user: B.id, p_quota: null }));
  assert.equal(ok(await B.c.rpc('account_usage')).quota, null);
  for (const q of [-1, 2 ** 50]) denied(await D.c.rpc('admin_set_quota', { p_user: B.id, p_quota: q }));
});

test('pedido: responde uma vez, a pessoa lê e os outros não', async () => {
  const { protocolo } = ok(await B.c.rpc('criar_pedido_dados', { p_tipo: 'copia', p_mensagem: 'quero' }));
  const r = ok(await D.c.rpc('admin_requests')).rows.find((x) => x.protocolo === protocolo);
  assert.equal(r.atrasado, false); assert.equal(r.conta_existe, true);
  ok(await D.c.rpc('admin_answer_request', { p_id: r.id, p_answer: 'Segue.' }));
  denied(await D.c.rpc('admin_answer_request', { p_id: r.id, p_answer: 'De novo.' }));
  assert.equal(ok(await B.c.from('data_requests').select('resposta').single()).resposta, 'Segue.');
  assert.ok(!ok(await A.c.from('data_requests').select('protocolo')).some((x) => x.protocolo === protocolo));
  assert.ok(ok(await D.c.rpc('admin_requests', { p_answered: true })).rows.some((x) => x.protocolo === protocolo));
});

test('dar e tirar administrador: vale na hora, sem ficar sem ninguém', async () => {
  assert.match(denied(await D.c.rpc('admin_set_admin', { p_user: DONO, p_admin: false })).message, /único/);
  assert.equal((await fn(D.c, 'conta', { action: 'delete' })).status, 409);
  ok(await D.c.rpc('admin_set_admin', { p_user: B.id, p_admin: true }));
  ok(await B.c.rpc('admin_summary'));
  assert.match(denied(await D.c.rpc('admin_set_block', { p_user: B.id, p_blocked: true, p_reason: 'x' })).message, /administrador/);
  assert.equal((await fn(B.c, 'conta', { action: 'delete' })).code, 'conta_do_catalogo');
  // os dois tentam se tirar ao mesmo tempo: sobra um
  const r = await Promise.all([D.c.rpc('admin_set_admin', { p_user: B.id, p_admin: false }), B.c.rpc('admin_set_admin', { p_user: DONO, p_admin: false })]);
  assert.equal(r.filter((x) => !x.error).length, 1);
  const left = ok(await service.from('admins').select('user_id'));
  assert.equal(left.length, 1);
  const [on, off] = left[0].user_id === DONO ? [D, B] : [B, D];
  denied(await off.c.rpc('admin_summary'));
  if (on === B) { ok(await B.c.rpc('admin_set_admin', { p_user: DONO, p_admin: true })); ok(await D.c.rpc('admin_set_admin', { p_user: B.id, p_admin: false })); }
});

test('tudo fica no registro, que ninguém altera', async () => {
  const log = ok(await D.c.rpc('admin_log_page', { p_target: A.id }));
  assert.deepEqual(log.map((l) => l.action), ['desbloquear', 'bloquear', 'ver_conta']);
  assert.equal(log[0].admin_email, 'dono@teste.local'); assert.equal(log[1].detail.motivo, 'Uso indevido');
  for (const c of [D.c, service]) {
    denied(await c.from('admin_log').delete().gt('id', 0).select());
    denied(await c.from('admin_log').update({ action: 'x' }).gt('id', 0).select());
  }
  denied(await D.c.from('admins').insert({ user_id: A.id }).select());
});

test('conta de teste: só administrador cria, e ela entra e lê o catálogo com o cadastro fechado', async () => {
  ok(await service.from('app_config').update({ signup_open: false }).eq('id', true));
  const email = `adm-teste-${run}@teste.local`;
  const make = (u, extra) => fn(u.c, 'admin', { action: 'criar_conta', email, password: PW, ...extra });
  assert.equal((await make(A)).status, 403);
  denied(await A.c.rpc('admin_allow_email', { p_email: email }));
  denied(await D.c.rpc('admin_note_by', { p_admin: A.id, p_action: 'x', p_target: null, p_detail: {}, p_ip: null }));
  assert.deepEqual(ok(await service.from('signup_allowlist').select('email').eq('email', email)), []);
  assert.equal((await make(D, { password: 'curta' })).status, 400);
  const r = await make(D);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await make(D)).code, 'ja_existe');
  const amigo = `adm-amigo-${run}@teste.local`;
  assert.equal(ok(await service.rpc('convidar_para_copia', { p_email: amigo })), 'ok');
  assert.equal((await make(D, { email: amigo })).code, 'da_copia');
  const T = await login(email, PW);
  const seen = ok(await T.c.from('comics').select('id, in_catalog, app'));
  assert.ok(seen.length > 0 && seen.every((c) => c.in_catalog && c.app === 'venda'));
  assert.equal(ok(await T.c.rpc('is_admin')), false);
  const log = ok(await D.c.rpc('admin_log_page', { p_target: T.id }));
  assert.deepEqual(log.map((l) => l.action), ['criar_conta']);
  ok(await service.from('app_config').update({ signup_open: true }).eq('id', true));
});

test('catálogo: cliente não altera, administrador altera e fica no registro', async () => {
  const [hq] = ok(await A.c.from('comics').select('*').eq('in_catalog', true).limit(1));
  assert.deepEqual(ok(await A.c.from('comics').update({ license: 'propria' }).eq('id', hq.id).select()), []);
  ok(await D.c.from('comics').update({ license: 'contrato', license_note: 'Contrato 1' }).in('id', [hq.id]));
  assert.equal(ok(await A.c.from('comics').select('license').eq('id', hq.id).single()).license, 'contrato');
  const [last] = ok(await D.c.rpc('admin_log_page'));
  assert.equal(last.action, 'catalogo_editar'); assert.deepEqual(last.detail, { quantas: 1, titulos: [hq.title] });
  ok(await D.c.from('comics').update({ license: 'contrato' }).in('id', [hq.id])); // nada mudou: nada a registrar
  assert.equal(ok(await D.c.rpc('admin_log_page'))[0].id, last.id);
});

test('catálogo: administrador adiciona e apaga em lote; cliente não', async () => {
  const mk = async (u, extra) => {
    const comicId = crypto.randomUUID();
    const r = await fn(u.c, 'r2', { action: 'put', comicId, ext: 'pdf', size: 7 });
    await fetch(r.url, { method: 'PUT', body: new Uint8Array(7), headers: { 'Content-Type': r.contentType } });
    assert.equal((await fn(u.c, 'r2', { action: 'confirm', comicId })).status, 200);
    return { key: r.filePath, res: await u.c.from('comics').insert({ id: comicId, title: 'Lote ' + comicId, format: 'pdf', storage: 'r2', file_path: r.filePath, file_size: 7, ...extra }).select() };
  };
  denied((await mk(A, { in_catalog: true })).res);
  const made = [await mk(D, { in_catalog: true }), await mk(D, { in_catalog: true })];
  made.forEach((m) => ok(m.res));
  assert.equal(ok(await D.c.rpc('admin_log_page'))[0].action, 'catalogo_adicionar');
  const keys = made.map((m) => m.key);
  assert.equal((await fn(A.c, 'r2', { action: 'get', keys })).status, 200);
  assert.equal((await fn(A.c, 'r2', { action: 'delete', keys })).status, 403);
  // um segundo administrador apaga o que o primeiro enviou
  ok(await D.c.rpc('admin_set_admin', { p_user: B.id, p_admin: true }));
  const r = await fn(B.c, 'r2', { action: 'delete', keys });
  assert.equal(r.status, 200); assert.equal(r.deleted, 2);
  const [last] = ok(await D.c.rpc('admin_log_page'));
  assert.equal(last.action, 'catalogo_apagar'); assert.equal(last.detail.quantas, 2); assert.equal(last.admin_email, B.email);
  assert.deepEqual(ok(await service.from('comics').select('id').in('file_path', keys)), []);
  ok(await D.c.rpc('admin_set_admin', { p_user: B.id, p_admin: false }));
});

test('tirar do catálogo: some das outras contas, fica com quem enviou e nada é apagado', async () => {
  const [hq] = ok(await D.c.from('comics').select('id, file_path').eq('in_catalog', true).eq('user_id', DONO).limit(1));
  assert.deepEqual(ok(await A.c.from('comics').update({ in_catalog: false }).eq('id', hq.id).select('id')), []);
  const out = { in_catalog: false, license: 'sem_licenca', license_note: null };
  assert.equal(ok(await D.c.from('comics').update(out).in('id', [hq.id]).select('id')).length, 1);
  assert.deepEqual(ok(await A.c.from('comics').select('id').eq('id', hq.id)), []);
  assert.equal((await fn(A.c, 'r2', { action: 'get', keys: [hq.file_path] })).status, 403);
  assert.equal((await fn(D.c, 'r2', { action: 'get', keys: [hq.file_path] })).status, 200);
  assert.equal(ok(await D.c.rpc('admin_log_page'))[0].action, 'catalogo_editar');
  ok(await D.c.from('comics').update({ in_catalog: true }).eq('id', hq.id).select('id'));
});

test('cópia: criar conta, senha nova e resumo de leitura', async () => {
  const amiga = `copia-${run}@teste.local`, pw2 = 'outra-senha-bem-longa-7';
  const make = (u, over = {}) => fn(u.c, 'admin', { action: 'criar_conta_copia', email: amiga, password: PW, ...over });
  const reset = (u, userId, password = pw2) => fn(u.c, 'admin', { action: 'nova_senha', userId, password });
  assert.equal((await make(B)).code, 'negado');
  assert.equal((await reset(B, LEITORA)).code, 'negado');
  for (const [f, args] of [['admin_reading', { p_app: 'copia' }], ['admin_allow_copy', { p_email: amiga }], ['admin_check_copy_account', { p_user: LEITORA }], ['admin_end_sessions', { p_user: LEITORA }], ['admin_start_deletion', { p_user: LEITORA }], ['admin_cancel_invite', { p_email: 'x@teste.local' }]]) {
    denied(await B.c.rpc(f, args), f); denied(await client().rpc(f, args), f);
  }
  const r = await make(D);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(ok(await service.from('accounts').select('app').eq('user_id', r.user_id).single()).app, 'copia');
  assert.equal(ok(await service.from('library_members').select('owner_id').eq('member_email', amiga)).length, 1);
  assert.equal((await make(D)).status, 409);

  const L = await login(amiga, PW);
  ok(await L.c.from('comic_progress').insert({ comic_id: HQ_PESSOAL, finished: true, last_read_at: new Date().toISOString() }));
  denied(await L.c.rpc('admin_reading', { p_app: 'copia' }));
  const read = ok(await D.c.rpc('admin_reading', { p_app: 'copia' }));
  assert.equal(read[L.id].lidas, 1); assert.equal(read[L.id].lendo, 0);
  assert.ok(!JSON.stringify(read).includes(HQ_PESSOAL));

  assert.equal((await reset(D, L.id)).status, 200);
  assert.ok((await client().auth.signInWithPassword({ email: amiga, password: PW })).error);
  await login(amiga, pw2);
  // nem a de administrador, nem a de cliente do app à venda
  assert.equal((await reset(D, DONO)).status, 409);
  assert.equal((await reset(D, B.id)).status, 409);
  assert.equal((await reset(D, 'x')).status, 400);
  const actions = ok(await D.c.rpc('admin_log_page', { p_target: L.id })).map((l) => l.action);
  assert.deepEqual(actions, ['desconectar', 'nova_senha', 'criar_conta_copia']);
  assert.ok((await L.c.auth.refreshSession()).error, 'a senha nova derruba quem estava dentro');

  // desconectar
  const again = await login(amiga, pw2);
  ok(await D.c.rpc('admin_end_sessions', { p_user: L.id }));
  assert.ok((await again.c.auth.refreshSession()).error);
  denied(await D.c.rpc('admin_end_sessions', { p_user: DONO }));

  // apagar: some a conta, o progresso e o convite; o acervo fica
  const erase = (u, userId) => fn(u.c, 'admin', { action: 'apagar_conta', userId });
  assert.equal((await erase(B, L.id)).code, 'negado');
  assert.equal((await erase(D, DONO)).status, 409);
  assert.equal((await erase(D, B.id)).status, 409);
  const still = await login(amiga, pw2);
  assert.equal((await erase(D, L.id)).status, 200);
  assert.deepEqual(ok(await still.c.from('comics').select('id')), [], 'o acesso ainda aberto não lê mais nada');
  assert.deepEqual(ok(await service.from('comic_progress').select('comic_id').eq('user_id', L.id)), []);
  assert.deepEqual(ok(await service.from('signup_allowlist').select('email').eq('email', amiga)), []);
  assert.equal(ok(await service.from('comics').select('id').eq('id', HQ_PESSOAL)).length, 1);
  assert.ok((await client().auth.signInWithPassword({ email: amiga, password: pw2 })).error);

  // convite
  const convite = `convite-${run}@teste.local`;
  ok(await D.c.rpc('admin_allow_copy', { p_email: convite }));
  ok(await D.c.rpc('admin_cancel_invite', { p_email: convite }));
  assert.deepEqual(ok(await service.from('library_members').select('member_email').eq('member_email', convite)), []);
  denied(await D.c.rpc('admin_cancel_invite', { p_email: 'leitora@teste.local' }));
});

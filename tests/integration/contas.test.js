// Contas, isolamento, limite de espaço e exclusão, contra um Supabase de verdade no Docker.
// Antes: tests/integration/up.sh
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const URL_ = 'http://127.0.0.1:54321';
// chaves públicas e fixas do ambiente local do Supabase
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const R2 = 'http://172.17.0.1:59000';
const DONO = 'aaaaaaaa-0000-4000-8000-000000000001', HQ_DONO = 'bbbbbbbb-0000-4000-8000-000000000001';
const PW = 'uma-senha-bem-longa-42';
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const client = () => createClient(URL_, ANON, opts);
const admin = createClient(URL_, SERVICE, opts);
const run = Date.now();
const mailOf = (n) => `${n}-${run}@teste.local`;
const ok = ({ data, error }) => { assert.equal(error, null, error && `${error.code} ${error.message}`); return data; };
const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' });

async function codeFor(email, after = 0) {
  for (let i = 0; i < 40; i++) {
    const { messages } = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    const m = messages.find((x) => Date.parse(x.Created) > after);
    if (m) {
      const full = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${m.ID}`)).json();
      return { code: full.HTML.match(/>(\d{6,10})<\/p>/)[1], subject: full.Subject };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('e-mail não chegou: ' + email);
}
async function newClient(name) {
  const c = client(), email = mailOf(name);
  ok(await c.auth.signUp({ email, password: PW }));
  const { code } = await codeFor(email);
  const { user } = ok(await c.auth.verifyOtp({ email, token: code, type: 'signup' }));
  return { c, email, id: user.id };
}
async function fn(c, name, body) {
  const { data, error } = await c.functions.invoke(name, { body });
  if (!error) return { status: 200, ...data };
  return { status: error.context.status, ...(await error.context.json()) };
}
const putFile = (r, bytes, type = r.contentType) => fetch(r.url, { method: 'PUT', body: bytes, headers: { 'Content-Type': type } });
async function upload(u, size = 100, comicId = crypto.randomUUID()) {
  const r = await fn(u.c, 'r2', { action: 'put', comicId, ext: 'pdf', size });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await putFile(r, new Uint8Array(size))).status, 200);
  assert.equal((await fn(u.c, 'r2', { action: 'confirm', comicId })).status, 200);
  const cover = r.filePath.replace('comic.pdf', 'cover.jpg');
  ok(await u.c.storage.from('comics').upload(cover, jpg, { contentType: 'image/jpeg', upsert: true }));
  ok(await u.c.from('comics').insert({ id: comicId, title: 'HQ', format: 'pdf', storage: 'r2', file_path: r.filePath, cover_path: cover, file_size: size }));
  return { id: comicId, key: r.filePath, cover };
}
const r2Keys = async (bucket = '') => (await fetch(`${R2}/_keys?bucket=${bucket}`)).json();

let A, B, hqA;
before(async () => {
  await fetch(`${R2}/_plant?key=${DONO}/${HQ_DONO}/comic.pdf`, { method: 'POST', body: 'arquivo do dono' });
  // a HQ do dono nasce na cópia; estes testes a usam como HQ do catálogo de venda
  const [hq] = ok(await admin.from('comics').select('app, in_catalog').eq('id', HQ_DONO));
  if (hq.app === 'copia') assert.equal(hq.in_catalog, false);
  ok(await admin.from('comics').update({ app: 'venda', in_catalog: true }).eq('id', HQ_DONO));
});

test('cadastro fechado recusa quem não foi convidado e aceita convidado', async () => {
  ok(await admin.from('app_config').update({ signup_open: false }).eq('id', true));
  const r = await client().auth.signUp({ email: mailOf('fora'), password: PW });
  assert.ok(r.error);
  ok(await admin.from('signup_allowlist').insert({ email: mailOf('convidado') }));
  const g = await newClient('convidado');
  assert.ok(g.id);
  assert.equal(ok(await client().from('app_config').select('signup_open').single()).signup_open, false);
});

test('cadastro aberto: exige confirmar o e-mail e cria a conta com 20 GB', async () => {
  ok(await admin.from('app_config').update({ signup_open: true }).eq('id', true));
  const c = client(), email = mailOf('semconfirmar');
  const s = ok(await c.auth.signUp({ email, password: PW }));
  assert.equal(s.session, null);
  assert.equal((await c.auth.signInWithPassword({ email, password: PW })).error.code, 'email_not_confirmed');
  [A, B] = await Promise.all([newClient('a'), newClient('b')]);
  const u = ok(await A.c.rpc('account_usage'));
  assert.deepEqual(u, { quota: 20 * 1024 ** 3, used: 0, files: 0, max_file: 2 * 1024 ** 3 });
});

test('recuperação de senha por código', async () => {
  const u = await newClient('esqueci');
  const t = Date.now() - 500;
  await new Promise((r) => setTimeout(r, 1100));
  ok(await client().auth.resetPasswordForEmail(u.email));
  const { code, subject } = await codeFor(u.email, t + 600);
  assert.match(subject, /senha/);
  const c = client();
  const events = [];
  c.auth.onAuthStateChange((e) => events.push(e));
  ok(await c.auth.verifyOtp({ email: u.email, token: code, type: 'recovery' }));
  assert.ok(events.includes('PASSWORD_RECOVERY'));
  ok(await c.auth.updateUser({ password: PW + '-nova' }));
  assert.ok((await client().auth.signInWithPassword({ email: u.email, password: PW })).error);
  ok(await client().auth.signInWithPassword({ email: u.email, password: PW + '-nova' }));
});

test('troca de e-mail pede os códigos dos dois endereços', async () => {
  const u = await newClient('troca'), novo = mailOf('trocado');
  await new Promise((r) => setTimeout(r, 1100));
  const t = Date.now() - 300;
  ok(await u.c.auth.updateUser({ email: novo }));
  const [velho, nov] = await Promise.all([codeFor(u.email, t), codeFor(novo, t)]);
  ok(await u.c.auth.verifyOtp({ email: u.email, token: velho.code, type: 'email_change' }));
  assert.equal(ok(await admin.auth.admin.getUserById(u.id)).user.email, u.email);
  ok(await u.c.auth.verifyOtp({ email: novo, token: nov.code, type: 'email_change' }));
  assert.equal(ok(await admin.auth.admin.getUserById(u.id)).user.email, novo);
});

test('envio completo: reserva, confere, grava e conta no espaço', async () => {
  hqA = await upload(A, 1234);
  const u = ok(await A.c.rpc('account_usage'));
  assert.equal(u.used, 1234); assert.equal(u.files, 1);
  const g = await fn(A.c, 'r2', { action: 'get', keys: [hqA.key] });
  const file = await fetch(g.urls[0]);
  assert.equal(file.status, 200); assert.equal((await file.arrayBuffer()).byteLength, 1234);
});

test('cliente não vê, baixa, altera nem apaga nada de outro cliente ou da estante própria do dono', async () => {
  const donoCover = `${DONO}/${HQ_DONO}/cover.jpg`;
  ok(await admin.from('comics').update({ in_catalog: false }).eq('id', HQ_DONO));
  assert.equal(ok(await B.c.from('comics').select('id')).length, 0); // fora do catálogo, some a lista (e a capa, abaixo)
  for (const [key, id, cover] of [[hqA.key, hqA.id, hqA.cover], [`${DONO}/${HQ_DONO}/comic.pdf`, HQ_DONO, donoCover]]) {
    assert.deepEqual(ok(await B.c.from('comics').select('*').eq('id', id)), []);
    assert.equal((await fn(B.c, 'r2', { action: 'get', keys: [key] })).status, 403);
    assert.equal((await fn(B.c, 'r2', { action: 'delete', keys: [key] })).status, 403);
    assert.ok((await B.c.storage.from('comics').createSignedUrl(cover, 60)).error);
    assert.deepEqual(ok(await B.c.from('comics').update({ title: 'x' }).eq('id', id).select()), []);
    assert.deepEqual(ok(await B.c.from('comics').delete().eq('id', id).select()), []);
    assert.ok((await B.c.from('comic_bubbles').insert({ comic_id: id, page: 0, boxes: [] })).error, 'ocupou página alheia');
    assert.ok((await B.c.from('comic_progress').insert({ comic_id: id })).error, 'progresso em HQ alheia');
  }
  assert.deepEqual(ok(await B.c.from('comics').select('id')), []);
  for (const t of ['uploads', 'accounts']) assert.ok(ok(await B.c.from(t).select('user_id')).every((r) => r.user_id === B.id));
  assert.ok((await r2Keys()).includes(hqA.key));
  ok(await admin.from('comics').update({ in_catalog: true }).eq('id', HQ_DONO));
});

test('catálogo: todas as contas leem, só administrador altera', async () => {
  const key = `${DONO}/${HQ_DONO}/comic.pdf`;
  const dono = client();
  ok(await dono.auth.signInWithPassword({ email: 'dono@teste.local', password: 'senha-de-teste-1' }));
  ok(await dono.storage.from('comics').upload(`${DONO}/${HQ_DONO}/cover.jpg`, jpg, { contentType: 'image/jpeg', upsert: true }));
  ok(await dono.from('comic_bubbles').upsert({ comic_id: HQ_DONO, page: 0, boxes: [{ x: 1 }], edited: true }));
  // lê tudo
  assert.deepEqual(ok(await B.c.from('comics').select('id')).map((r) => r.id), [HQ_DONO]);
  assert.equal(ok(await B.c.from('comic_bubbles').select('page').eq('comic_id', HQ_DONO)).length, 1);
  assert.equal(await (await fetch((await fn(B.c, 'r2', { action: 'get', keys: [key] })).urls[0])).text(), 'arquivo do dono');
  ok(await B.c.storage.from('comics').createSignedUrl(`${DONO}/${HQ_DONO}/cover.jpg`, 60));
  ok(await B.c.from('comic_progress').upsert({ comic_id: HQ_DONO, current_page: 2 }, { onConflict: 'user_id,comic_id' }));
  // não muda nada
  assert.equal(ok(await B.c.rpc('is_admin')), false);
  assert.equal((await fn(B.c, 'r2', { action: 'delete', keys: [key] })).status, 403);
  assert.deepEqual(ok(await B.c.from('comics').update({ title: 'x' }).eq('id', HQ_DONO).select()), []);
  assert.deepEqual(ok(await B.c.from('comics').delete().eq('id', HQ_DONO).select()), []);
  assert.ok((await B.c.from('comic_bubbles').insert({ comic_id: HQ_DONO, page: 9, boxes: [] })).error);
  assert.deepEqual(ok(await B.c.from('comic_bubbles').delete().eq('comic_id', HQ_DONO).select()), []);
  ok(await B.c.storage.from('comics').remove([`${DONO}/${HQ_DONO}/cover.jpg`]));
  ok(await B.c.storage.from('comics').createSignedUrl(`${DONO}/${HQ_DONO}/cover.jpg`, 60));
  // nem publica as próprias HQs ou se promove
  for (const p of [{ in_catalog: true }, { license: 'propria' }, { license_note: 'x' }]) assert.ok((await A.c.from('comics').update(p).eq('id', hqA.id)).error, JSON.stringify(p));
  assert.ok((await A.c.from('admins').insert({ user_id: A.id })).error);
  assert.ok((await A.c.rpc('catalog_unlicensed')).error);
  const visita = await client().from('comics').select('id'); // vazio ou proibido, conforme as permissões do visitante
  assert.ok(visita.error ? visita.error.code === '42501' : visita.data.length === 0);
  // outro administrador edita e apaga HQ do catálogo que não enviou
  const nova = await upload(A, 30);
  ok(await admin.from('comics').update({ in_catalog: true, license: 'propria' }).eq('id', nova.id));
  assert.equal((await fn(A.c, 'r2', { action: 'delete', keys: [nova.key] })).status, 403); // foi para o catálogo: quem enviou não apaga
  assert.deepEqual(ok(await A.c.from('comics').delete().eq('id', nova.id).select()), []);
  assert.equal((await fn(A.c, 'conta', { action: 'delete' })).code, 'conta_do_catalogo');
  assert.equal(ok(await dono.from('comics').update({ title: 'Novo' }).eq('id', nova.id).select()).length, 1);
  assert.deepEqual(ok(await dono.from('comics').update({ title: 'x' }).eq('id', hqA.id).select()), []); // estante de cliente, não
  assert.equal((await fn(dono, 'r2', { action: 'get', keys: [hqA.key] })).status, 403);
  assert.equal((await fn(dono, 'r2', { action: 'delete', keys: [hqA.key] })).status, 403);
  assert.equal((await fn(dono, 'r2', { action: 'delete', keys: [nova.key] })).status, 200);
  assert.ok(!(await r2Keys()).includes(nova.key));
});

test('convidado cria conta com o cadastro fechado e lê o catálogo, mesmo com HQ sem licença', async () => {
  ok(await admin.from('app_config').update({ signup_open: false }).eq('id', true));
  ok(await admin.from('comics').update({ license: 'sem_licenca' }).eq('id', HQ_DONO));
  assert.ok(ok(await admin.rpc('catalog_unlicensed')) >= 1);
  assert.ok((await client().auth.signUp({ email: mailOf('naoconvidado'), password: PW })).error);
  // conta de teste pronta para usar, sem depender de e-mail
  const email = mailOf('convidado2');
  ok(await admin.from('signup_allowlist').insert({ email }));
  ok(await admin.auth.admin.createUser({ email, password: PW, email_confirm: true }));
  const c = client();
  ok(await c.auth.signInWithPassword({ email, password: PW }));
  assert.deepEqual(ok(await c.from('comics').select('id')).map((r) => r.id), [HQ_DONO]);
  const { urls } = await fn(c, 'r2', { action: 'get', keys: [`${DONO}/${HQ_DONO}/comic.pdf`] });
  assert.equal(await (await fetch(urls[0])).text(), 'arquivo do dono');
  ok(await admin.from('app_config').update({ signup_open: true }).eq('id', true));
});

test('app à venda e cópia pessoal não se misturam', async () => {
  const comicId = crypto.randomUUID();
  const dono = client();
  ok(await dono.auth.signInWithPassword({ email: 'dono@teste.local', password: 'senha-de-teste-1' }));
  // o que o cliente envia vai para a conta nova do R2, e ele não envia para a cópia
  assert.ok((await r2Keys('hqverso')).includes(hqA.key));
  assert.ok(!(await r2Keys('gibiteca')).includes(hqA.key));
  assert.equal((await fn(A.c, 'r2', { action: 'put', app: 'copia', comicId, ext: 'pdf', size: 40 })).code, 'so_leitura');
  // o dono envia pela cópia: fica na conta antiga, e repetir o pedido não muda de lugar
  assert.equal((await fn(dono, 'r2', { action: 'put', app: 'copia', comicId, ext: 'pdf', size: 40 })).status, 200);
  const r = await fn(dono, 'r2', { action: 'put', comicId, ext: 'pdf', size: 40 });
  assert.equal((await putFile(r, new Uint8Array(40))).status, 200);
  assert.equal((await fn(dono, 'r2', { action: 'confirm', comicId })).status, 200);
  assert.ok((await r2Keys('gibiteca')).includes(r.filePath));
  assert.ok(!(await r2Keys('hqverso')).includes(r.filePath));
  const cover = r.filePath.replace('comic.pdf', 'cover.jpg');
  ok(await dono.storage.from('comics').upload(cover, jpg, { contentType: 'image/jpeg' }));
  const row = ok(await dono.from('comics').insert({ id: comicId, title: 'Pessoal', format: 'pdf', storage: 'r2', file_path: r.filePath, cover_path: cover, file_size: 40 }).select().single());
  assert.equal(row.app, 'copia'); // quem decide é o arquivo enviado, não o navegador
  assert.equal(ok(await dono.from('comics').update({ app: 'venda' }).eq('id', comicId).select().single()).app, 'copia');
  assert.ok((await dono.from('comics').update({ in_catalog: true }).eq('id', comicId)).error);

  // convite só para a cópia
  assert.ok((await A.c.rpc('convidar_para_copia', { p_email: mailOf('x') })).error);
  assert.equal(ok(await admin.rpc('convidar_para_copia', { p_email: A.email })), 'ja_e_cliente');
  assert.equal(ok(await admin.rpc('convidar_para_copia', { p_email: ` ${mailOf('amigo').toUpperCase()} ` })), 'ok');
  const amigo = await newClient('amigo');
  assert.equal(ok(await amigo.c.from('accounts').select('app').single()).app, 'copia');
  assert.equal(ok(await A.c.from('accounts').select('app').single()).app, 'venda');
  // lê a estante pessoal do dono, e nada da venda
  assert.deepEqual(ok(await amigo.c.from('comics').select('id')).map((x) => x.id), [comicId]);
  assert.equal((await fetch((await fn(amigo.c, 'r2', { action: 'get', keys: [r.filePath] })).urls[0])).status, 200);
  ok(await amigo.c.storage.from('comics').createSignedUrl(cover, 60));
  assert.equal((await fn(amigo.c, 'r2', { action: 'get', keys: [hqA.key] })).status, 403);
  for (const app of ['venda', 'copia']) assert.equal((await fn(amigo.c, 'r2', { action: 'put', app, comicId: crypto.randomUUID(), ext: 'pdf', size: 40 })).code, 'so_leitura');
  assert.equal((await fn(amigo.c, 'r2', { action: 'delete', keys: [r.filePath] })).status, 403);
  // o cliente não vê nada da cópia
  assert.deepEqual(ok(await B.c.from('comics').select('id').eq('app', 'copia')), []);
  assert.equal((await fn(B.c, 'r2', { action: 'get', keys: [r.filePath] })).status, 403);
  assert.ok((await B.c.storage.from('comics').createSignedUrl(cover, 60)).error);
  assert.equal((await fn(dono, 'r2', { action: 'delete', keys: [r.filePath] })).status, 200);
  assert.ok(!(await r2Keys('gibiteca')).includes(r.filePath));
});

test('sem login, nada é visível', async () => {
  const c = client();
  for (const t of ['comics', 'comic_bubbles', 'comic_progress', 'library_members']) {
    const { data, error } = await c.from(t).select('*'); // vazio ou proibido, conforme as permissões do visitante
    assert.ok(error ? error.code === '42501' : data.length === 0, t);
  }
  for (const t of ['accounts', 'uploads', 'signup_allowlist', 'account_deletions']) assert.ok((await c.from(t).select('*')).error);
  assert.equal((await fn(c, 'r2', { action: 'get', keys: [hqA.key] })).status, 401);
  assert.equal((await fn(c, 'conta', { action: 'delete' })).status, 401);
});

test('cliente não se declara dono da estante de outro e-mail', async () => {
  assert.ok((await B.c.from('library_members').insert({ owner_id: B.id, member_email: A.email })).error);
  assert.equal(ok(await A.c.rpc('library_owner')), A.id);
});

test('a leitora convidada continua lendo a estante do dono, só para ler', async () => {
  const c = client();
  ok(await c.auth.signInWithPassword({ email: 'leitora@teste.local', password: 'senha-de-teste-1' }));
  assert.deepEqual(ok(await c.from('comics').select('id')), []); // no catálogo de venda, ela não vê
  ok(await admin.from('comics').update({ app: 'copia', in_catalog: false }).eq('id', HQ_DONO));
  assert.deepEqual(ok(await c.from('comics').select('id')).map((x) => x.id), [HQ_DONO]);
  const key = `${DONO}/${HQ_DONO}/comic.pdf`;
  assert.equal(await (await fetch((await fn(c, 'r2', { action: 'get', keys: [key] })).urls[0])).text(), 'arquivo do dono');
  assert.equal((await fn(c, 'r2', { action: 'delete', keys: [key] })).status, 403);
  ok(await c.from('comic_progress').upsert({ comic_id: HQ_DONO, current_page: 3 }, { onConflict: 'user_id,comic_id' }));
  ok(await admin.from('comics').update({ app: 'venda', in_catalog: true }).eq('id', HQ_DONO));
});

test('cliente não mexe no próprio limite nem nas tabelas do servidor', async () => {
  assert.ok((await A.c.from('accounts').update({ quota_bytes: null }).eq('user_id', A.id)).error);
  assert.ok((await A.c.from('accounts').delete().eq('user_id', A.id)).error);
  assert.ok((await A.c.from('uploads').update({ size_bytes: 0 }).eq('user_id', A.id)).error);
  assert.ok((await A.c.from('uploads').delete().eq('user_id', A.id)).error);
  assert.ok((await A.c.from('uploads').insert({ user_id: A.id, comic_id: crypto.randomUUID(), object_key: 'x', size_bytes: 0, status: 'stored' })).error);
  assert.ok((await A.c.from('app_config').update({ signup_open: false }).eq('id', true)).error);
  for (const [f, p] of [['reserve_upload', { p_user: A.id, p_comic: A.id, p_key: 'x', p_size: 1 }], ['start_account_deletion', { p_user: B.id }]]) assert.ok((await A.c.rpc(f, p)).error, f);
});

test('limite de espaço: recusa o que não cabe, inclusive em envios simultâneos', async () => {
  const u = await newClient('cheio');
  ok(await admin.from('accounts').update({ quota_bytes: 1000 }).eq('user_id', u.id));
  const put = (size) => fn(u.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'cbz', size });
  assert.equal((await put(1001)).code, 'sem_espaco');
  const many = await Promise.all(Array.from({ length: 6 }, () => put(400)));
  assert.equal(many.filter((r) => r.status === 200).length, 2);
  assert.equal(ok(await u.c.rpc('account_usage')).used, 800);
  for (const bad of [0, -5, 1.5, 'abc', null]) assert.equal((await put(bad)).status, 400);
  assert.equal((await fn(A.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 3 * 1024 ** 3 })).code, 'arquivo_grande');
  for (const ext of ['html', 'svg', 'constructor', '../x']) assert.equal((await fn(A.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext, size: 10 })).status, 400);
});

test('trocar de formato ou apagar e reenviar não guarda arquivo fora da conta', async () => {
  const u = await newClient('esperto');
  ok(await admin.from('accounts').update({ quota_bytes: 1000 }).eq('user_id', u.id));
  const comicId = crypto.randomUUID();
  const put = (ext, size = 600) => fn(u.c, 'r2', { action: 'put', comicId, ext, size });
  const r = await put('pdf');
  assert.equal(r.status, 200);
  assert.equal((await put('pdf')).status, 200); // repetir o mesmo pedido pode
  for (const [ext, size] of [['cbz', 600], ['tar', 600], ['pdf', 5]]) assert.equal((await put(ext, size)).code, 'ja_enviado');
  assert.equal((await fn(u.c, 'r2', { action: 'delete', keys: [r.filePath] })).status, 200);
  await putFile(r, new Uint8Array(600)); // o link ainda vale: o arquivo entra, mas segue contado e inacessível
  assert.equal((await fn(u.c, 'r2', { action: 'get', keys: [r.filePath] })).status, 404);
  assert.equal((await fn(u.c, 'r2', { action: 'confirm', comicId })).status, 404);
  assert.equal((await fn(u.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 600 })).code, 'sem_espaco');
  // e a faxina apaga
  ok(await admin.from('uploads').update({ created_at: new Date(Date.now() - 30 * 3600e3).toISOString() }).eq('comic_id', comicId));
  await fn(u.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 1 });
  for (let i = 0; i < 40 && (await r2Keys()).includes(r.filePath); i++) await new Promise((s) => setTimeout(s, 250));
  assert.ok(!(await r2Keys()).includes(r.filePath));
});

test('desistir de um envio não apaga HQ que já entrou na estante', async () => {
  assert.equal((await fn(A.c, 'r2', { action: 'cancel', comicId: hqA.id })).kept, true);
  assert.ok((await r2Keys()).includes(hqA.key));
  const comicId = crypto.randomUUID();
  await fn(A.c, 'r2', { action: 'put', comicId, ext: 'pdf', size: 10 });
  assert.equal((await fn(A.c, 'r2', { action: 'cancel', comicId })).kept, false);
});

test('link de envio só aceita o tamanho e o tipo reservados', async () => {
  const comicId = crypto.randomUUID();
  const r = await fn(A.c, 'r2', { action: 'put', comicId, ext: 'pdf', size: 10 });
  assert.equal((await putFile(r, new Uint8Array(5000))).status, 403);
  assert.equal((await putFile(r, new Uint8Array(10), 'text/html')).status, 403);
  assert.equal((await fn(A.c, 'r2', { action: 'confirm', comicId })).code, 'nao_chegou');
  // mesmo que algo maior apareça no R2, a conferência recusa e apaga
  await fetch(`${R2}/_plant?bucket=hqverso&key=${r.filePath}`, { method: 'POST', body: new Uint8Array(5000) });
  assert.equal((await fn(A.c, 'r2', { action: 'confirm', comicId })).code, 'nao_confere');
  assert.ok(!(await r2Keys()).includes(r.filePath));
});

test('não entra HQ sem arquivo conferido, nem arquivo solto no bucket de capas', async () => {
  const id = crypto.randomUUID();
  const base = { id, title: 'x', format: 'pdf', storage: 'r2' };
  assert.ok((await A.c.from('comics').insert({ ...base, file_path: `${A.id}/${id}/comic.pdf` })).error);
  assert.ok((await A.c.from('comics').insert({ ...base, file_path: `${DONO}/${HQ_DONO}/comic.pdf` })).error);
  assert.ok((await A.c.from('comics').update({ file_path: `${DONO}/${HQ_DONO}/comic.pdf` }).eq('id', hqA.id)).error);
  assert.ok((await A.c.from('comics').update({ user_id: B.id }).eq('id', hqA.id)).error);
  const s = A.c.storage.from('comics');
  assert.ok((await s.upload(`${A.id}/${id}/cover.jpg`, jpg, { contentType: 'image/jpeg' })).error);
  assert.ok((await s.upload(`${A.id}/${hqA.id}/filme.jpg`, jpg, { contentType: 'image/jpeg' })).error);
  assert.ok((await s.upload(hqA.cover, new Blob(['<html>']), { contentType: 'text/html', upsert: true })).error);
  assert.ok((await s.upload(hqA.cover, new Blob([new Uint8Array(600 * 1024)]), { contentType: 'image/jpeg', upsert: true })).error, 'capa grande demais');
  assert.ok((await s.move(hqA.cover, `${A.id}/${hqA.id}/outro.jpg`)).error);
});

test('apagar uma HQ devolve o espaço e apaga o arquivo', async () => {
  const antes = ok(await A.c.rpc('account_usage')).used;
  const h = await upload(A, 777);
  assert.equal((await fn(A.c, 'r2', { action: 'delete', keys: [h.key] })).status, 200);
  assert.deepEqual(ok(await A.c.from('comics').select('id').eq('id', h.id)), []);
  assert.equal((await fn(A.c, 'r2', { action: 'get', keys: [h.key] })).status, 404);
  // o espaço volta uma hora depois do envio, quando o link já não serve
  assert.equal(ok(await A.c.rpc('account_usage')).used, antes + 777);
  ok(await admin.from('uploads').update({ created_at: new Date(Date.now() - 2 * 3600e3).toISOString() }).eq('comic_id', h.id));
  assert.equal(ok(await A.c.rpc('account_usage')).used, antes);
  assert.ok(!(await r2Keys()).includes(h.key));
});

test('apagar a conta leva arquivos, capas, linhas e login, e não toca nos outros', async () => {
  const u = await newClient('tchau');
  const hq = await upload(u, 50);
  ok(await u.c.from('comic_bubbles').insert({ comic_id: hq.id, page: 0, boxes: [], edited: true }));
  ok(await u.c.from('comic_progress').insert({ comic_id: hq.id, current_page: 1 }));
  await fetch(`${R2}/_plant?bucket=hqverso&key=${u.id}/${crypto.randomUUID()}/comic.pdf`, { method: 'POST', body: 'solto' });
  const r = await fn(u.c, 'conta', { action: 'delete' });
  assert.equal(r.status, 200, JSON.stringify(r));
  const keys = await r2Keys();
  assert.ok(!keys.some((k) => k.startsWith(u.id)));
  assert.ok(keys.includes(hqA.key) && keys.includes(`${DONO}/${HQ_DONO}/comic.pdf`));
  assert.deepEqual(ok(await admin.storage.from('comics').list(u.id)), []);
  assert.equal(ok(await admin.storage.from('comics').list(A.id)).length, 1);
  for (const t of ['comics', 'comic_bubbles', 'comic_progress', 'uploads', 'accounts']) assert.deepEqual(ok(await admin.from(t).select('user_id').eq('user_id', u.id)), [], t);
  assert.ok((await admin.auth.admin.getUserById(u.id)).error);
  assert.ok((await client().auth.signInWithPassword({ email: u.email, password: PW })).error);
  // o token antigo ainda não venceu, mas não abre mais nada
  assert.equal((await fn(u.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 5 })).status, 401);
  assert.ok(ok(await admin.from('account_deletions').select('*').eq('user_id', u.id).single()).completed_at);
});

test('se a assinatura não puder ser cancelada, a conta fica como estava', async () => {
  const u = await newClient('presa');
  const hq = await upload(u, 10);
  assert.equal((await fn(u.c, 'conta', { action: 'delete' })).code, 'assinatura');
  assert.ok((await r2Keys()).includes(hq.key));
  await upload(u, 10); // continua podendo enviar
});

test('conta do catálogo não é apagada por engano; conta em exclusão não envia', async () => {
  const c = client();
  ok(await c.auth.signInWithPassword({ email: 'dono@teste.local', password: 'senha-de-teste-1' }));
  assert.equal(ok(await c.rpc('account_usage')).quota, null);
  assert.equal((await fn(c, 'conta', { action: 'delete' })).code, 'conta_do_catalogo');
  assert.equal(ok(await c.from('comics').select('id')).length, 1);
  ok(await admin.from('accounts').update({ deleting_at: new Date().toISOString() }).eq('user_id', B.id));
  assert.equal((await fn(B.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 5 })).code, 'conta_encerrada');
  ok(await admin.from('accounts').update({ deleting_at: null }).eq('user_id', B.id));
});

test('faxina termina exclusão interrompida e solta reserva abandonada', async () => {
  const u = await newClient('interrompida');
  const old = new Date(Date.now() - 30 * 3600e3).toISOString();
  await fetch(`${R2}/_plant?bucket=hqverso&key=${u.id}/${crypto.randomUUID()}/comic.pdf`, { method: 'POST', body: 'x' });
  ok(await admin.rpc('start_account_deletion', { p_user: u.id }));
  ok(await admin.from('account_deletions').update({ requested_at: old }).eq('user_id', u.id));
  const antigo = crypto.randomUUID(), recente = crypto.randomUUID(), anos = (n) => new Date(Date.now() - n * 366 * 24 * 3600e3).toISOString();
  ok(await admin.from('account_deletions').insert([[antigo, 6], [recente, 4]].map(([user_id, n]) => ({ user_id, requested_at: anos(n), completed_at: anos(n), swept_at: anos(n) }))));
  const comicId = crypto.randomUUID();
  await fn(A.c, 'r2', { action: 'put', comicId, ext: 'pdf', size: 9 });
  ok(await admin.from('uploads').update({ created_at: old }).eq('comic_id', comicId));
  await fn(A.c, 'r2', { action: 'put', comicId: crypto.randomUUID(), ext: 'pdf', size: 9 });
  let row;
  for (let i = 0; i < 40; i++) {
    row = ok(await admin.from('account_deletions').select('*').eq('user_id', u.id).single());
    if (row.swept_at && !ok(await admin.from('uploads').select('comic_id').eq('comic_id', comicId)).length) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(row.completed_at && row.swept_at);
  assert.deepEqual(ok(await admin.from('account_deletions').select('user_id').in('user_id', [antigo, recente])).map((r) => r.user_id), [recente]);
  assert.ok((await admin.auth.admin.getUserById(u.id)).error);
  assert.deepEqual(ok(await admin.from('uploads').select('comic_id').eq('comic_id', comicId)), []);
});

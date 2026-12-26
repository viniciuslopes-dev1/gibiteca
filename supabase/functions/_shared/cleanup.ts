// Exclusão de contas e limpeza do que ficou pelo caminho.
import type { Admin } from './http.ts';
import * as r2 from './r2.ts';

const BUCKET = 'comics';
const HOUR = 3600e3;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

async function removeCovers(sb: Admin, userId: string) {
  for (let round = 0; round < 100; round++) {
    const { data: folders, error } = await sb.storage.from(BUCKET).list(userId, { limit: 100 });
    if (error) throw error;
    if (!folders.length) return;
    const names = (await Promise.all(folders.map(async (f) => {
      const path = `${userId}/${f.name}`;
      if (f.id) return [path]; // arquivo solto
      const { data, error } = await sb.storage.from(BUCKET).list(path, { limit: 1000 });
      if (error) throw error;
      return data.map((o) => `${path}/${o.name}`);
    }))).flat();
    const del = await sb.storage.from(BUCKET).remove(names);
    if (del.error) throw del.error;
  }
  throw new Error('storage: sobraram capas da conta');
}

// Arquivos primeiro, login por último: se algo falhar no meio, dá para repetir.
export async function finishDeletion(sb: Admin, userId: string) {
  await r2.removeAllOf(userId);
  await removeCovers(sb, userId);
  const { error } = await sb.auth.admin.deleteUser(userId);
  if (error && error.status !== 404) throw error;
  const done = await sb.from('account_deletions').update({ completed_at: new Date().toISOString() }).eq('user_id', userId).is('completed_at', null);
  if (done.error) throw done.error;
}

// Roda de carona nos envios: termina exclusões interrompidas, repassa o R2 um dia depois
// (um envio em andamento pode ter gravado algo) e apaga de vez reservas abandonadas e HQs excluídas.
export async function sweep(sb: Admin) {
  const { data: gone } = await sb.from('account_deletions').select('*').is('swept_at', null)
    .or(`requested_at.lt.${ago(26 * HOUR)},and(completed_at.is.null,requested_at.lt.${ago(HOUR)})`).limit(3);
  for (const d of gone || []) {
    await finishDeletion(sb, d.user_id);
    if (d.requested_at < ago(26 * HOUR)) await sb.from('account_deletions').update({ swept_at: new Date().toISOString() }).eq('user_id', d.user_id);
  }
  // prazo prometido na política de privacidade: 5 anos
  const old = await sb.from('account_deletions').delete().not('swept_at', 'is', null).lt('requested_at', ago(5 * 365.25 * 24 * HOUR));
  if (old.error) throw old.error;
  const { data: stale } = await sb.from('uploads').select('user_id, comic_id, object_key, app').neq('status', 'stored').lt('created_at', ago(26 * HOUR)).limit(20);
  for (const u of stale || []) {
    await r2.store(u.app).remove(u.object_key);
    const cover = await sb.storage.from(BUCKET).remove([u.object_key.replace(/[^/]+$/, 'cover.jpg')]);
    if (cover.error) throw cover.error;
    await sb.from('uploads').delete().match({ user_id: u.user_id, comic_id: u.comic_id }).neq('status', 'stored');
  }
}

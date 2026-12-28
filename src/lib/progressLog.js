// Progresso de leitura feito neste aparelho. Cada mudança é anotada aqui primeiro e enviada
// quando dá: sem internet, nada se perde e a estante já mostra a página certa.
//
// Uma anotação fica até a próxima estante chegar do servidor, mesmo depois de enviada, porque
// a cópia da estante guardada no aparelho ainda não tem aquela mudança.
export const PROGRESS = ['current_page', 'finished', 'favorite', 'last_read_at'];
const READING = ['current_page', 'finished', 'last_read_at'];
const has = (o, k) => Object.hasOwn(o, k);

// A leitura mais recente vence: se outro aparelho leu depois, a página de lá é a que vale.
// A favorita não depende disso.
export function applyEntry(row, entry) {
  if (!entry) return row;
  const newer = entry.readAt && row.last_read_at && Date.parse(row.last_read_at) > Date.parse(entry.readAt);
  const out = { ...row };
  for (const k of PROGRESS) if (has(entry.patch, k) && !(newer && READING.includes(k))) out[k] = entry.patch[k];
  return out;
}

// load/save: guardam o registro no aparelho. fetchLastRead(id): última leitura no servidor.
// send(id, patch): grava no servidor. Um erro com "refused" não adianta repetir.
export function createProgressLog({ load, save, fetchLastRead, send, now = () => new Date().toISOString() }) {
  let entries = null;
  let ready = null;
  let running = null;
  const late = new Set(); // já falhou uma vez ou ficou de uma abertura anterior: confere antes de enviar

  const open = () => (ready ??= Promise.resolve(load()).catch(() => null).then((saved) => {
    entries = saved || {};
    for (const [id, e] of Object.entries(entries)) if (!e.sent) late.add(id);
  }));
  const pending = () => Object.keys(entries).filter((id) => !entries[id].sent);

  async function sendOne(id) {
    const e = entries[id];
    let patch = e.patch;
    if (late.has(id) && e.readAt) {
      const server = { last_read_at: await fetchLastRead(id) };
      const wins = applyEntry(server, e);
      patch = Object.fromEntries(Object.entries(patch).filter(([k]) => !READING.includes(k) || wins[k] === e.patch[k]));
    }
    if (Object.keys(patch).length) await send(id, patch);
  }

  async function run() {
    await open();
    for (let ids = pending(); ids.length; ids = pending()) {
      for (const id of ids) {
        const e = entries[id];
        if (!e) continue; // apagada no meio do caminho
        try {
          await sendOne(id);
          late.delete(id);
          if (entries[id] === e) entries[id] = { ...e, sent: true }; // mudou durante o envio: vai de novo
        } catch (err) {
          if (!err?.refused) { late.add(id); await save(entries); return false; }
          if (entries[id] === e) delete entries[id];
          late.delete(id);
        }
      }
      await save(entries);
    }
    return true;
  }

  return {
    async record(id, patch) {
      await open();
      const old = entries[id];
      const reading = READING.some((k) => has(patch, k));
      // o que já foi enviado não é reenviado, só continua valendo para a tela
      entries[id] = {
        patch: old && !old.sent ? { ...old.patch, ...patch } : { ...patch },
        shown: { ...old?.shown, ...old?.patch, ...patch },
        readAt: reading ? now() : old?.readAt,
        sent: false,
      };
      await save(entries);
    },
    async overlay(rows) {
      await open();
      return rows.map((r) => (entries[r.id] ? applyEntry(r, { ...entries[r.id], patch: entries[r.id].shown || entries[r.id].patch }) : r));
    },
    // quais já tinham sido enviadas antes de pedir a estante: ela chega com essas mudanças
    async sentIds() { await open(); return Object.entries(entries).filter(([, e]) => e.sent); },
    async settle(list) {
      await open();
      for (const [id, e] of list) if (entries[id] === e) delete entries[id];
      await save(entries);
    },
    async forget(id) { await open(); delete entries[id]; await save(entries); },
    // um envio por vez; devolve false se parou por falta de conexão
    flush() { return (running ??= run().finally(() => { running = null; })); },
    reset() { entries = {}; late.clear(); ready = Promise.resolve(); },
  };
}

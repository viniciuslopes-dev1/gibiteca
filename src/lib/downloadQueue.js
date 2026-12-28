// Fila de downloads: uma HQ por vez (o arquivo inteiro passa pela memória do iPhone).
// Sem internet a fila espera e continua sozinha; o que falta fica salvo para a próxima abertura.
const TRIES = 3;
export const isFull = (e) => e?.name === 'QuotaExceededError' || /quota/i.test(e?.message || '');

// download(id, onProgress, signal): baixa e guarda. save(ids): lembra o que falta.
export function createDownloadQueue({ download, save, online, onSaved, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // paused: null | 'offline' | 'error' | 'full'
  const empty = { queue: [], current: null, progress: 0, done: 0, failed: [], paused: null };
  let state = empty;
  let abort = null;
  let running = false;
  const subs = new Set();
  const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
  const persist = () => save([state.current, ...state.queue].filter(Boolean));

  async function run() {
    if (running) return;
    running = true;
    try {
      while (state.queue.length && !state.paused) {
        if (!online()) { set({ paused: 'offline' }); break; }
        const [id, ...rest] = state.queue;
        const mine = abort = new AbortController();
        set({ current: id, queue: rest, progress: 0 });
        let failure = null;
        for (let i = 0; i < TRIES; i++) {
          failure = null;
          try {
            await download(id, (p) => { if (abort === mine && p - state.progress >= 0.02) set({ progress: p }); }, mine.signal);
            break;
          } catch (e) {
            failure = e;
            if (mine.signal.aborted || e.fromServer || isFull(e) || !online()) break;
            if (i < TRIES - 1) await wait(1500 * (i + 1));
            if (mine.signal.aborted) break;
          }
        }
        if (mine.signal.aborted) continue; // quem cancelou já arrumou a fila
        if (!failure) { set({ current: null, done: state.done + 1 }); onSaved?.(id); }
        // recusa do servidor é desta HQ: a fila segue com as outras
        else if (failure.fromServer) set({ current: null, failed: [...state.failed, { id, message: failure.message }] });
        else set({ current: null, queue: [id, ...state.queue], paused: isFull(failure) ? 'full' : online() ? 'error' : 'offline' });
        persist();
      }
    } finally { running = false; }
  }

  return {
    get: () => state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    add(ids) {
      const busy = new Set([state.current, ...state.queue]);
      const fresh = [...new Set(ids)].filter((id) => !busy.has(id));
      const idle = !state.current && !state.queue.length;
      // pedir de novo também tira a fila da pausa
      set({ queue: [...state.queue, ...fresh], failed: state.failed.filter((f) => !fresh.includes(f.id)), paused: null, ...(idle ? { done: 0 } : {}) });
      persist();
      return run();
    },
    resume() { if (state.paused) set({ paused: null }); return run(); },
    cancel(ids) {
      const out = ids ? new Set(ids) : null;
      const hit = state.current && (!out || out.has(state.current));
      set({ queue: out ? state.queue.filter((id) => !out.has(id)) : [], ...(hit ? { current: null, progress: 0 } : {}), ...(out ? {} : { failed: [], paused: null, done: 0 }) });
      if (!state.queue.length && !state.current) set({ paused: null });
      if (hit) abort?.abort();
      persist();
    },
    dismiss() { set({ failed: [], done: 0 }); },
  };
}

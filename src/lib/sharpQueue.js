// Fila de um trabalho por vez, na ordem de quem deve ficar pronto primeiro.
// run(job) -> {promise, stop}. A promise dá o resultado (ou null) e rejeita com
// STOPPED quando o trabalho foi interrompido (volta para a fila se ainda quiserem).
export const STOPPED = Symbol('stopped');

export function createQueue(run, { max = 24, onEvict = () => {}, onIdle = () => {} } = {}) {
  const done = new Map(); // key -> resultado (null = não deu ou não precisa)
  const subs = new Set();
  let wanted = [], busy = null;

  function next() {
    if (busy) return;
    const job = wanted.find((j) => !done.has(j.key));
    if (!job) { onIdle(); return; }
    const h = run(job);
    const me = busy = { key: job.key, stop: h.stop, stopping: false };
    h.promise.then((r) => store(job.key, r), (e) => { if (e !== STOPPED) store(job.key, null); })
      .finally(() => { if (busy === me) busy = null; next(); });
  }
  function store(key, r) {
    done.set(key, r);
    // esquece os mais antigos, menos os que ainda estão na lista
    for (const k of done.keys()) {
      if (done.size <= max) break;
      if (wanted.some((j) => j.key === k)) continue;
      const old = done.get(k);
      done.delete(k);
      if (old) onEvict(old);
    }
    subs.forEach((f) => f(key));
  }

  return {
    // jobs em ordem de prioridade; urgent: o primeiro está na tela agora
    plan(jobs, urgent = false) {
      wanted = jobs;
      for (const j of jobs) if (done.has(j.key)) { const r = done.get(j.key); done.delete(j.key); done.set(j.key, r); }
      if (busy && !busy.stopping) {
        const first = jobs.find((j) => !done.has(j.key));
        const drop = !jobs.some((j) => j.key === busy.key);
        const jump = urgent && first === jobs[0] && first && first.key !== busy.key;
        if (drop || jump) { busy.stopping = true; busy.stop(); }
      }
      next();
    },
    get: (key) => done.get(key) || null,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    clear() {
      wanted = [];
      if (busy && !busy.stopping) { busy.stopping = true; busy.stop(); }
      for (const r of done.values()) if (r) onEvict(r);
      done.clear();
    },
  };
}

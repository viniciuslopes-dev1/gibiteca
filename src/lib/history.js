// Histórico de leitura agrupado por dia, do mais recente para o mais antigo
const DAY = 86400e3;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function byDay(comics, now = new Date()) {
  const today = startOfDay(now);
  const groups = [
    { name: 'Hoje', items: [] }, { name: 'Ontem', items: [] },
    { name: 'Últimos sete dias', items: [] }, { name: 'Antes disso', items: [] },
  ];
  const read = comics.filter((c) => c.last_read_at).sort((a, b) => new Date(b.last_read_at) - new Date(a.last_read_at));
  for (const c of read) {
    // arredonda porque um dia pode ter 23 ou 25 horas na troca de horário
    const days = Math.round((today - startOfDay(new Date(c.last_read_at))) / DAY);
    groups[days <= 0 ? 0 : days === 1 ? 1 : days < 7 ? 2 : 3].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

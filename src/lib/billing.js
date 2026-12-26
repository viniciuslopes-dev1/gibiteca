// Mensalidade: o que a tela precisa saber e fazer. As regras ficam no servidor (Edge Function "assinatura").
import { sb } from './supabase.js';

export async function getBilling() {
  const { data, error } = await sb().rpc('my_billing');
  if (error) throw error;
  return data;
}

export async function billingAction(action, extra = {}) {
  const { data, error } = await sb().functions.invoke('assinatura', { body: { action, ...extra } });
  if (error) {
    const body = await error.context?.json?.().catch(() => null);
    throw Object.assign(new Error(body?.error || 'Sem conexão. Tente de novo.'), { code: body?.code });
  }
  return data;
}

export const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const day = (iso) => new Date(iso.length === 10 ? iso + 'T12:00:00-03:00' : iso)
  .toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric', month: 'long', year: 'numeric' });

export function maskCpf(v) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^([\d.]{11})(\d)/, '$1-$2');
}

// Qual mensagem mostrar, a partir de my_billing()
export function billingView(b, now = new Date()) {
  const s = b.subscription;
  if (b.exempt) return 'liberada';
  if (!s) return 'nenhuma';
  if (s.refund_requested_at) return s.status === 'refunded' ? 'reembolsada' : 'reembolso';
  if (s.status === 'pending') return 'aguardando';
  if (s.status === 'active') return 'ativa';
  if (s.status === 'past_due') return b.current ? 'atrasada' : 'bloqueada';
  return s.current_period_end && new Date(s.current_period_end) > now ? 'cancelada' : 'encerrada';
}
export const canRefund = (b, now = new Date()) => {
  const s = b.subscription;
  return !!s?.refund_until && s.status !== 'refunded' && (!!s.refund_requested_at || new Date(s.refund_until) > now);
};

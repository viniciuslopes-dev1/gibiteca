// Contas simples da janela de pagamento, sem depender do navegador (testadas em tests/passe.test.js)
export const maskCpf = (v) => v.replace(/\D/g, '').slice(0, 11)
  .replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/(\.\d{3}\.\d{3})(\d)/, '$1-$2');
// HQ que a própria pessoa enviou: abre sempre, mesmo depois de uma devolução
export const isMine = (comic, uid) => !!uid && comic.user_id === uid && !comic.in_catalog;
export const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

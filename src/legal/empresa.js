// Dados do fornecedor usados nos textos legais e no resumo da contratação.
// O que está null só o dono do HQverso pode informar: a página mostra "[A PREENCHER: …]".
// Quando tudo estiver preenchido e o advogado tiver revisado, mude EM_VIGOR para true:
// a partir daí o app pede o aceite a quem entra. Os testes impedem ligar com dado faltando.
// Antes de ligar, confira também que já está no ar o que os textos prometem: migração da LGPD, excluir conta
// (apaga arquivos no R2 e capas, e cancela o Pix em aberto), baixar dados, limpeza do aparelho ao sair,
// arrependimento no app. Os textos dizem que o catálogo só tem HQs com direito de distribuição:
// o banco esconde dos clientes as que estão marcadas como "Sem licença".
export const EM_VIGOR = false;

// Versão = data do texto. Mudou o texto de forma relevante? Mude a data: todos aceitam de novo.
export const VERSAO = '2026-12-30';

export const EMPRESA = {
  nome: null,          // razão social ou nome completo
  documento: null,     // CNPJ (ou CPF, se vender como pessoa física)
  endereco: null,      // endereço físico completo
  email: null,         // atendimento, privacidade e direitos autorais
  encarregado: null,   // quem responde pelos pedidos sobre dados pessoais
  pagamento: null,     // empresa que processa o pagamento
  emails: null,        // serviço que envia os e-mails do app
  hospedagem: null,    // onde as páginas ficam no ar (o GitHub Pages não permite site comercial)
  garantias: null,     // garantia de transferência internacional assinada com cada empresa
  regiaoArquivos: null, // região do bucket de arquivos na Cloudflare
};

export const ROTULOS = {
  nome: 'nome ou razão social',
  documento: 'CNPJ ou CPF',
  endereco: 'endereço físico',
  email: 'e-mail de contato',
  encarregado: 'responsável pelos dados pessoais',
  pagamento: 'empresa de pagamento',
  emails: 'serviço de envio de e-mails',
  hospedagem: 'empresa de hospedagem do app',
  garantias: 'garantia assinada com cada empresa',
  regiaoArquivos: 'região dos arquivos na Cloudflare',
};

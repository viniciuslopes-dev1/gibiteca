import { Texto } from './LegalPage.jsx';
import './legal.css';

// Resumo do contrato antes do pagamento (Decreto 7.962/2013, arts. 2º, 4º e 5º).
// `preco` já formatado, por exemplo "R$ 24,90".
export default function ResumoContratacao({ preco }) {
  return (
    <section className="card-box legal resumo">
      <h3>Resumo da assinatura</h3>
      <ul>
        <li><strong>{preco} por mês</strong>, com renovação automática até você cancelar.</li>
        <li>Cancele quando quiser, no app e sem multa. <strong>Depois do fim do período pago, você não envia HQs novas</strong>, mas continua lendo e baixando as que você enviou.</li>
        <li><strong>Se um pagamento falhar, você tem 7 dias para pagar.</strong> Depois disso, o envio de HQs novas fica bloqueado até a situação ser resolvida.</li>
        <li>Você tem 7 dias para se arrepender e receber 100% de volta, mesmo que já tenha usado.</li>
        <li>Você lê os seus próprios arquivos e as HQs do catálogo do HQverso, que pode mudar com o tempo.</li>
      </ul>
      <p><Texto>{'Fornecedor: {{nome}}, {{documento}}. {{endereco}}. Contato: {{email}}. Pagamento processado por {{pagamento}}.'}</Texto></p>
      <p>Leia os <a href="#/termos" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="#/privacidade" target="_blank" rel="noopener">Política de Privacidade</a>.</p>
    </section>
  );
}

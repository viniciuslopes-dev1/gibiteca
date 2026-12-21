// Mostra para que serve cada lado da tela. Aparece na primeira leitura
// (e pelos ajustes); qualquer toque fecha.
export default function TapGuide({ rtl, invert, tapTurn, onClose }) {
  // mesma regra do leitor: inverter troca os lados; em mangá, a esquerda avança
  let leftForward = rtl;
  if (invert) leftForward = !leftForward;
  const side = (forward) => (tapTurn ? (forward ? 'Avançar' : 'Voltar') : 'Menus');
  return (
    <div className="tap-guide" onClick={onClose} role="dialog" aria-label="Áreas de toque">
      <div className={'tg-zone ' + (leftForward ? 'fwd' : 'back')}><b>{side(leftForward)}</b></div>
      <div className="tg-zone mid">
        <b>Menus</b>
        <small>Toque num balão para ampliar. Dois toques dão zoom. A faixa de cima abre os menus.</small>
      </div>
      <div className={'tg-zone ' + (leftForward ? 'back' : 'fwd')}><b>{side(!leftForward)}</b></div>
      <div className="tg-ok">Toque em qualquer lugar para começar</div>
    </div>
  );
}

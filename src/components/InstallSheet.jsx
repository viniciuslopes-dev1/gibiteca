import { useState, useSyncExternalStore } from 'react';
import { browsersFor, closeInstall, detect, getOffer, installNow, onOffer, wantsInstall } from '../lib/install.js';
import Sheet from './Sheet.jsx';
import { IconAddSquare, IconCheck, IconDock, IconDown, IconInstall, IconMenu, IconMore, IconMoreVertical, IconShare } from './icons.jsx';

const NAMES = { safari: 'Safari', chrome: 'Chrome' };
const DEVICE = { iphone: 'no iPhone', ipad: 'no iPad', android: 'no celular', mac: 'no Mac', pc: 'no computador' };

// Nomes dos botões conferidos nas ajudas da Apple (iOS 27) e do Google em 29/12/2026.
// O caminho até o Compartilhar mudou no Safari 26 e de novo no 27.
function steps(browser, { system, safari }) {
  if (browser === 'safari') {
    if (system === 'mac') return [
      [IconMenu, <>Na barra de menus do Mac, abra <b>Arquivo</b>.</>],
      [IconDock, <>Escolha <b>Adicionar ao Dock</b>.</>],
      [IconCheck, <>Clique em <b>Adicionar</b>.</>],
    ];
    let share = [IconShare, <>Toque em <b>Compartilhar</b>, na barra do Safari.</>, 'Não achou? Ele fica no menu ao lado do endereço.'];
    if (system === 'ipad') share = [IconShare, <>Toque em <b>Compartilhar</b>, no alto da tela.</>];
    else if (safari >= 27) share = [IconMenu, <>Toque no <b>menu</b> à esquerda do endereço e depois em <b>Compartilhar</b>.</>, 'Se o Compartilhar já aparece na barra, toque direto nele.'];
    else if (safari === 26) share = [IconMore, <>Toque nos <b>três pontos</b> ao lado do endereço e depois em <b>Compartilhar</b>.</>, 'Se o Compartilhar já aparece na barra, toque direto nele.'];
    else if (safari) share = [IconShare, <>Toque em <b>Compartilhar</b>, na barra do Safari.</>];
    const recent = !safari || safari >= 26;
    return [
      share,
      [IconAddSquare, <>Role a lista e toque em <b>Adicionar à Tela de Início</b>.</>, recent && <>Lista curta? Toque na seta <IconDown size={13} /> para ver tudo.</>],
      [IconCheck, recent ? <>Deixe <b>Abrir como App da Web</b> ligado e toque em <b>Adicionar</b>.</> : <>Toque em <b>Adicionar</b>.</>],
    ];
  }
  if (system === 'iphone' || system === 'ipad') return [
    [IconShare, <>Toque em <b>Compartilhar</b>, à direita do endereço.</>],
    [IconAddSquare, <>Role a lista e toque em <b>Adicionar à tela inicial</b>.</>],
    [IconCheck, <>Toque em <b>Adicionar</b>.</>],
  ];
  if (system === 'android') return [
    [IconMoreVertical, <>Toque nos <b>três pontos</b>, à direita do endereço.</>],
    [IconInstall, <>Toque em <b>Instalar e criar atalho</b>.</>, 'Em alguns celulares aparece como Adicionar à tela inicial.'],
    [IconCheck, <>Toque em <b>Instalar</b> e confirme.</>],
  ];
  return [
    [IconMoreVertical, <>Clique nos <b>três pontos</b>, no canto de cima.</>],
    [IconShare, <>Abra <b>Transmitir, salvar e compartilhar</b>.</>],
    [IconInstall, <>Clique em <b>Instalar esta página como um app</b>.</>],
  ];
}

export default function InstallSheet({ onClose }) {
  const [here] = useState(() => detect(navigator));
  const offer = useSyncExternalStore(onOffer, getOffer);
  const browsers = browsersFor(here.system);
  const [browser, setBrowser] = useState(browsers.includes(here.browser) ? here.browser : browsers[0]);
  const done = () => { closeInstall(true); onClose(); };
  const later = () => { closeInstall(false); onClose(); };

  return (
    <Sheet onClose={later} label="Como baixar o app" className="install-sheet">
      {(close) => (
        <>
          <h2>Baixe o app {DEVICE[here.system]}</h2>
          <p className="muted">O HQverso ganha um ícone próprio e abre em tela cheia.</p>
          {offer ? (
            <button className="btn primary block" onClick={() => installNow().then((ok) => ok && done()).catch(() => {})}>Instalar agora</button>
          ) : (
            <>
              {browsers.length > 1 && (
                <div className="seg" role="group" aria-label="Navegador">
                  {browsers.map((b) => <button key={b} type="button" className={b === browser ? 'on' : ''} aria-pressed={b === browser} onClick={() => setBrowser(b)}>{NAMES[b]}</button>)}
                </div>
              )}
              {here.browser === 'outro' && <p className="install-note">Primeiro abra este site no {browsers.map((b) => NAMES[b]).join(' ou no ')}.</p>}
              <ol className="install-steps">
                {steps(browser, here).map(([Icon, text, hint], i) => (
                  <li key={browser + i}>
                    <span className="install-icon"><Icon size={24} /></span>
                    <div>{text}{hint && <small>{hint}</small>}</div>
                  </li>
                ))}
              </ol>
              <button className="btn primary block" onClick={close}>Entendi</button>
            </>
          )}
          <button className="btn ghost block" onClick={offer ? close : done}>{offer ? 'Agora não' : 'Já instalei'}</button>
        </>
      )}
    </Sheet>
  );
}

// A mesma telinha, sozinha, ao abrir o site no navegador
export function InstallWelcome() {
  const [open, setOpen] = useState(wantsInstall);
  return open ? <InstallSheet onClose={() => setOpen(false)} /> : null;
}

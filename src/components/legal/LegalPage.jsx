import { useEffect } from 'react';
import privacidade from '../../legal/privacidade.md?raw';
import termos from '../../legal/termos.md?raw';
import cookies from '../../legal/cookies.md?raw';
import direitos from '../../legal/direitos-autorais.md?raw';
import { EM_VIGOR, VERSAO } from '../../legal/empresa.js';
import { inline, parse } from '../../lib/legalText.js';
import { IconBack } from '../icons.jsx';
import './legal.css';

const PAGES = {
  '/privacidade': privacidade,
  '/termos': termos,
  '/cookies': cookies,
  '/direitos-autorais': direitos,
};
export const isLegalRoute = (route) => route in PAGES;
export const voltar = () => { if (history.length > 1) history.back(); else location.hash = '/'; };
export const dataBr = (iso) => iso.slice(0, 10).split('-').reverse().join('/');

export const Texto = ({ children }) => inline(children).map((p, i) => {
  if (p.falta) return <mark key={i} className="legal-falta">[A PREENCHER: {p.falta}]</mark>;
  if (p.b) return <strong key={i}>{p.b}</strong>;
  if (p.href) return <a key={i} href={p.href} {...(p.href.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{p.a}</a>;
  return p.t;
});

function Bloco({ b }) {
  if (b.type === 'h') { const H = `h${b.level}`; return <H><Texto>{b.text}</Texto></H>; }
  if (b.type === 'ul' || b.type === 'ol') { const L = b.type; return <L>{b.items.map((t, i) => <li key={i}><Texto>{t}</Texto></li>)}</L>; }
  if (b.type === 'table') return (
    <table>
      <thead><tr>{b.head.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-col={b.head[j]}><Texto>{c}</Texto></td>)}</tr>)}</tbody>
    </table>
  );
  return <p><Texto>{b.text}</Texto></p>;
}

export default function LegalPage({ route }) {
  useEffect(() => { document.getElementById('root').scrollTop = 0; scrollTo(0, 0); }, [route]);
  return (
    <div className="library settings-page">
      <header className="topbar">
        <button className="icon-btn" onClick={voltar} aria-label="Voltar"><IconBack /></button>
      </header>
      <main className="settings-body legal">
        {!EM_VIGOR && <p className="legal-rascunho" role="note"><strong>Rascunho.</strong> Texto em revisão jurídica, ainda não vale.</p>}
        {parse(PAGES[route]).map((b, i) => <Bloco key={i} b={b} />)}
        <p className="muted small">Versão de {dataBr(VERSAO)}</p>
      </main>
    </div>
  );
}

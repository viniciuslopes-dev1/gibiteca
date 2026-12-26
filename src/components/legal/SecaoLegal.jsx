import { IS_COPY } from '../../lib/appId.js';
import './legal.css';

const LINKS = [
  ['/seus-dados', 'Seus dados'],
  ['/privacidade', 'Política de Privacidade'],
  ['/termos', 'Termos de Uso'],
  ['/cookies', 'Cookies e armazenamento'],
  ['/direitos-autorais', 'Direitos autorais'],
];

export default function SecaoLegal() {
  if (IS_COPY) return null;
  return (
    <section className="card-box">
      <h3>Privacidade e termos</h3>
      <nav className="legal-links" aria-label="Privacidade e termos">
        {LINKS.map(([to, label]) => <a key={to} href={`#${to}`}>{label}</a>)}
      </nav>
    </section>
  );
}

export const RodapeLegal = () => !IS_COPY && (
  <nav className="legal-rodape" aria-label="Privacidade e termos">
    <a href="#/privacidade">Privacidade</a><a href="#/termos">Termos</a><a href="#/cookies">Cookies</a><a href="#/direitos-autorais">Direitos autorais</a>
  </nav>
);

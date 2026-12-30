import { go } from '../App.jsx';
import { IconHome, IconSearch, IconHistory, IconDownload, IconStar } from './icons.jsx';

export const TABS = [
  { id: 'home', path: '/', label: 'Início', Icon: IconHome },
  { id: 'busca', path: '/busca', label: 'Busca', Icon: IconSearch },
  { id: 'historico', path: '/historico', label: 'Histórico', Icon: IconHistory },
  { id: 'baixadas', path: '/baixadas', label: 'Baixadas', Icon: IconDownload },
  { id: 'favoritas', path: '/favoritas', label: 'Favoritas', Icon: IconStar },
];

// Embaixo no celular, no topo em telas largas (styles.css)
export default function TabBar({ active, tabs = TABS }) {
  return (
    <nav className="tabbar" aria-label="Seções">
      {tabs.map(({ id, path, label, Icon }) => (
        <button key={id} className={active === id ? 'on' : ''} aria-current={active === id ? 'page' : undefined}
          onClick={() => (location.hash.slice(1) || '/') === path ? window.scrollTo({ top: 0, behavior: 'smooth' }) : go(path)}>
          <Icon size={23} /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

import { useEffect, useState } from 'react';
import { getConfig, clearConfig } from '../lib/supabase.js';
import { storageEstimate } from '../lib/cache.js';
import { refreshSaved, removeEverything, useSaved } from '../lib/downloads.js';
import { useReaderSettings } from '../lib/settings.js';
import { formatBytes } from '../lib/meta.js';
import { isAdmin } from '../lib/library.js';
import { IS_COPY } from '../lib/appId.js';
import { isInstalled } from '../lib/install.js';
import { go } from '../App.jsx';
import { ReaderSettingsBody } from './ReaderSettings.jsx';
import SecaoLegal from './legal/SecaoLegal.jsx';
import InstallSheet from './InstallSheet.jsx';
import { IconBack } from './icons.jsx';

export default function SettingsPage({ session }) {
  const [settings, set] = useReaderSettings();
  const [est, setEst] = useState(null);
  const nCached = useSaved().size;
  const refresh = () => { storageEstimate().then(setEst); refreshSaved(); };
  useEffect(refresh, []);
  const [admin, setAdmin] = useState(false);
  useEffect(() => { isAdmin().then(setAdmin).catch(() => {}); }, []);
  const [guide, setGuide] = useState(false);

  return (
    <div className="library settings-page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go('/')} aria-label="Voltar"><IconBack /></button>
        <h2 className="topbar-title">Configurações</h2>
      </header>
      <div className="settings-body">
        {!isInstalled() && (
          <section className="card-box install">
            <h3>Baixar o app</h3>
            <p className="muted">O HQverso ganha um ícone próprio e abre em tela cheia.</p>
            <button className="btn block" onClick={() => setGuide(true)}>Ver como baixar</button>
          </section>
        )}
        {admin && (
          <section className="card-box">
            <h3>Administração</h3>
            <p className="muted">{IS_COPY ? 'Acervo, pessoas com acesso e registro do que mudou.' : 'Clientes, catálogo, pedidos sobre dados e registro.'}</p>
            <button className="btn block" onClick={() => go('/admin')}>Abrir administração</button>
          </section>
        )}
        <section className="card-box">
          <h3>Leitura (padrão)</h3>
          <ReaderSettingsBody settings={settings} set={set} direction={settings.direction} />
        </section>
        <section className="card-box">
          <h3>Armazenamento no aparelho</h3>
          <p className="muted">{nCached} {nCached === 1 ? 'HQ baixada abre' : 'HQs baixadas abrem'} sem internet{est ? ` · ${formatBytes(est.usage)} usados` : ''}. Para baixar mais, segure o dedo numa capa ou numa pasta da estante.</p>
          <button className="btn block" onClick={async () => { if (confirm('Apagar as HQs baixadas neste aparelho? Elas continuam na sua estante e podem ser baixadas de novo.')) { await removeEverything(); refresh(); } }}>Tirar todas do aparelho</button>
        </section>
        <section className="card-box">
          <h3>Conta</h3>
          <p className="muted">{session.user.email}</p>
          <button className="btn block" onClick={() => go('/conta')}>Minha conta</button>
          <p className="muted small">E-mail, senha, espaço, seus dados e sair.</p>
          {!getConfig()?.fromEnv && <button className="btn ghost block" onClick={() => { clearConfig(); location.reload(); }}>Trocar projeto Supabase</button>}
        </section>
        <SecaoLegal />
        <p className="muted small center">HQverso · CBZ, CBR, CB7, CBT e PDF</p>
      </div>
      {guide && <InstallSheet onClose={() => setGuide(false)} />}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { sb, getConfig, clearConfig } from '../lib/supabase.js';
import { clearFileCache, storageEstimate, cachedIds } from '../lib/cache.js';
import { useReaderSettings } from '../lib/settings.js';
import { formatBytes } from '../lib/meta.js';
import { r2Configured, migrateToR2 } from '../lib/library.js';
import { go } from '../App.jsx';
import { ReaderSettingsBody } from './ReaderSettings.jsx';
import SubscriptionSection from './SubscriptionSection.jsx';
import { IconBack } from './icons.jsx';

export default function SettingsPage({ session }) {
  const [settings, set] = useReaderSettings();
  const [est, setEst] = useState(null);
  const [nCached, setNCached] = useState(0);
  const refresh = () => { storageEstimate().then(setEst); cachedIds().then((k) => setNCached(k.length)); };
  useEffect(refresh, []);
  const [r2, setR2] = useState(null);
  const [mig, setMig] = useState(null);
  useEffect(() => { r2Configured().then(setR2); }, []);
  const runMigration = async () => {
    try {
      const n = await migrateToR2((st) => setMig({ ...st, running: true }));
      setMig({ running: false, msg: n ? `${n} HQ(s) movidas para o R2.` : 'Todas as HQs já estão no R2.' });
    } catch (e) { setMig({ running: false, msg: e.message, err: true }); }
  };
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

  return (
    <div className="library settings-page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go('/')} aria-label="Voltar"><IconBack /></button>
        <h2 className="topbar-title">Configurações</h2>
      </header>
      <div className="settings-body">
        {!standalone && (
          <section className="card-box install">
            <h3>Instalar no iPhone</h3>
            <p className="muted">No Safari, toque em <b>Compartilhar</b> (o quadrado com a seta) e depois em <b>Adicionar à Tela de Início</b>. O HQverso abre em tela cheia, como um app.</p>
          </section>
        )}
        <SubscriptionSection />
        <section className="card-box">
          <h3>Leitura (padrão)</h3>
          <ReaderSettingsBody settings={settings} set={set} direction={settings.direction} />
        </section>
        <section className="card-box">
          <h3>Onde ficam as HQs</h3>
          <p className="muted">{r2 === null ? 'Verificando…' : r2 ? 'Cloudflare R2 (10 GB grátis). Capas, progresso e balões ficam no Supabase.' : 'Storage do Supabase (1 GB no plano grátis). Configure o Cloudflare R2 para ter 10 GB.'}</p>
          {r2 && <button className="btn block" disabled={mig?.running} onClick={runMigration}>{mig?.running ? `Movendo ${mig.done + 1}/${mig.total}…` : 'Mover HQs antigas para o R2'}</button>}
          {mig?.msg && <p className={mig.err ? 'err' : 'ok'}>{mig.msg}</p>}
        </section>
        <section className="card-box">
          <h3>Armazenamento no aparelho</h3>
          <p className="muted">{nCached} HQ(s) guardadas para ler offline{est ? ` · ${formatBytes(est.usage)} usados` : ''}.</p>
          <button className="btn block" onClick={async () => { if (confirm('Apagar as HQs baixadas neste aparelho? Elas continuam na sua estante e podem ser baixadas de novo.')) { await clearFileCache(); refresh(); } }}>Limpar HQs offline</button>
        </section>
        <section className="card-box">
          <h3>Conta</h3>
          <p className="muted">{session.user.email}</p>
          <button className="btn block" onClick={() => sb().auth.signOut()}>Sair</button>
          {!getConfig()?.fromEnv && <button className="btn ghost block" onClick={() => { clearConfig(); location.reload(); }}>Trocar projeto Supabase</button>}
        </section>
        <p className="muted small center">HQverso · CBZ, CBR, CB7, CBT e PDF</p>
      </div>
    </div>
  );
}

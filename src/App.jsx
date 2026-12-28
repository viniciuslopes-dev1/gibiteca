import { lazy, Suspense, useEffect, useState } from 'react';
import { sb, getConfig, storedSession } from './lib/supabase.js';
import { blockStatus, claimDevice, savedBlock, wrongApp } from './lib/account.js';
import { IS_COPY } from './lib/appId.js';
import { isOnline } from './lib/online.js';
import { startSync } from './lib/sync.js';
import Auth from './components/Auth.jsx';
import NewPassword from './components/NewPassword.jsx';
import AccountPage from './components/AccountPage.jsx';
import WrongApp from './components/WrongApp.jsx';
import SetupPage from './components/SetupPage.jsx';
import Library from './components/Library.jsx';
import Reader from './components/Reader.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import Blocked from './components/Blocked.jsx';

// fora do pacote principal: quase ninguém abre
const AdminPage = lazy(() => import('./components/admin/AdminPage.jsx'));

function useHashRoute() {
  const [hash, setHash] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const on = () => setHash(location.hash.slice(1) || '/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}
export const go = (path) => { location.hash = path; };

// Link de e-mail vencido ou já usado: o Supabase volta com o erro no endereço
const linkError = /[#&]error_code=/.test(location.hash) ? 'Este link venceu ou já foi usado. Entre com sua senha ou peça um código novo.' : null;

export default function App() {
  const route = useHashRoute();
  const [configured, setConfigured] = useState(!!getConfig());
  const [session, setSession] = useState(undefined);
  const [recovering, setRecovering] = useState(false);
  const [refused, setRefused] = useState(null); // id da conta que é do outro app
  const uid = session?.user.id;
  useEffect(() => { if (uid) wrongApp(uid).then((no) => setRefused(no ? uid : null)).catch(() => {}); }, [uid]);

  useEffect(() => {
    if (!configured) return;
    const client = sb();
    let known = false; // o Supabase já respondeu
    // Sem internet, ele leva meio minuto tentando renovar o acesso vencido: abre com a sessão guardada
    const guess = setTimeout(() => {
      const s = storedSession();
      if (s) claimDevice(s.user.id).finally(() => { if (!known) setSession(s); });
    }, isOnline() ? 2500 : 0);
    // o primeiro evento (INITIAL_SESSION) traz a sessão guardada
    const { data } = client.auth.onAuthStateChange((event, fresh) => {
      known = true;
      const s = fresh || (event === 'INITIAL_SESSION' ? storedSession() : null); // abrir offline
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // antes de mostrar a estante, tira do aparelho o que for de outra conta
      if (s) claimDevice(s.user.id).finally(() => setSession(s)); else { setRecovering(false); setSession(null); }
    });
    return () => { clearTimeout(guess); data.subscription.unsubscribe(); };
  }, [configured]);

  // envia o que foi lido offline e continua os downloads que faltaram
  useEffect(() => { if (uid) return startSync(); }, [uid]);

  // confere o bloqueio ao abrir e ao voltar para o app
  const [block, setBlock] = useState(null);
  useEffect(() => {
    if (!uid) return;
    let on = true;
    setBlock(savedBlock(uid));
    const look = () => { if (document.visibilityState === 'visible') blockStatus(uid).then((b) => on && setBlock(b)).catch(() => {}); };
    look();
    document.addEventListener('visibilitychange', look);
    addEventListener('online', look);
    return () => { on = false; document.removeEventListener('visibilitychange', look); removeEventListener('online', look); };
  }, [uid]);

  if (!configured) return <SetupPage onDone={() => setConfigured(true)} />;
  if (session === undefined) return <div className="splash"><div className="spinner" /></div>;
  if (!session) return <Auth notice={linkError} />;
  if (recovering) return <NewPassword email={session.user.email} onDone={() => setRecovering(false)} />;

  if (refused === uid) return <WrongApp email={session.user.email} />;

  if (route === '/conta') return <AccountPage session={session} />;
  if (route.startsWith('/settings')) return <SettingsPage session={session} />;
  if (block) return <Blocked reason={block.reason} onRetry={() => blockStatus(uid).then(setBlock).catch(() => {})} />;
  if (!IS_COPY && /^\/admin(\/|$)/.test(route)) return <Suspense fallback={<div className="splash"><div className="spinner" /></div>}><AdminPage session={session} route={route} /></Suspense>;
  const readMatch = route.match(/^\/read\/([\w-]+)/);
  if (readMatch) return <Reader key={readMatch[1]} comicId={readMatch[1]} />;
  return <Library session={session} route={route} />;
}

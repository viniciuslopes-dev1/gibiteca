import { useEffect, useState } from 'react';
import { sb, getConfig, storedSession } from './lib/supabase.js';
import { claimDevice, wrongApp } from './lib/account.js';
import Auth from './components/Auth.jsx';
import NewPassword from './components/NewPassword.jsx';
import AccountPage from './components/AccountPage.jsx';
import WrongApp from './components/WrongApp.jsx';
import SetupPage from './components/SetupPage.jsx';
import Library from './components/Library.jsx';
import Reader from './components/Reader.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import LegalPage, { isLegalRoute } from './components/legal/LegalPage.jsx';
import SeusDados from './components/legal/SeusDados.jsx';
import { PortaoDoAceite } from './components/legal/Aceite.jsx';
import { IS_COPY } from './lib/appId.js';
import { registrarAcesso } from './lib/legal.js';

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
    // o primeiro evento (INITIAL_SESSION) traz a sessão guardada
    const { data } = client.auth.onAuthStateChange((event, fresh) => {
      const s = fresh || (event === 'INITIAL_SESSION' ? storedSession() : null); // abrir offline
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // antes de mostrar a estante, tira do aparelho o que for de outra conta
      if (s) claimDevice(s.user.id).finally(() => setSession(s)); else { setRecovering(false); setSession(null); }
    });
    return () => data.subscription.unsubscribe();
  }, [configured]);

  useEffect(() => {
    if (!uid || IS_COPY) return;
    // o app instalado fica dias aberto em segundo plano: registra também ao voltar e ao reconectar
    const on = () => { if (document.visibilityState === 'visible') registrarAcesso(); };
    on();
    document.addEventListener('visibilitychange', on);
    addEventListener('online', on);
    return () => { document.removeEventListener('visibilitychange', on); removeEventListener('online', on); };
  }, [uid]);

  // textos legais abrem com ou sem conta; a cópia pessoal não tem
  if (!IS_COPY && isLegalRoute(route)) return <LegalPage route={route} />;
  if (!configured) return <SetupPage onDone={() => setConfigured(true)} />;
  if (session === undefined) return <div className="splash"><div className="spinner" /></div>;
  if (!IS_COPY && route === '/seus-dados') return <SeusDados key={uid ?? 'visitante'} session={session} />;
  if (!session) return <Auth notice={linkError} />;
  if (recovering) return <NewPassword email={session.user.email} onDone={() => setRecovering(false)} />;
  if (refused === uid) return <WrongApp email={session.user.email} />;
  return <PortaoDoAceite key={uid} userId={uid}><Telas session={session} route={route} /></PortaoDoAceite>;
}

function Telas({ session, route }) {
  const readMatch = route.match(/^\/read\/([\w-]+)/);
  if (readMatch) return <Reader key={readMatch[1]} comicId={readMatch[1]} />;
  if (route === '/conta') return <AccountPage session={session} />;
  if (route.startsWith('/settings')) return <SettingsPage session={session} />;
  return <Library session={session} route={route} />;
}

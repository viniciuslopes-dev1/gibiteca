import { useEffect, useState } from 'react';
import { sb, getConfig } from './lib/supabase.js';
import Auth from './components/Auth.jsx';
import SetupPage from './components/SetupPage.jsx';
import Library from './components/Library.jsx';
import Reader from './components/Reader.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import LegalPage, { isLegalRoute } from './components/legal/LegalPage.jsx';
import SeusDados from './components/legal/SeusDados.jsx';
import { PortaoDoAceite } from './components/legal/Aceite.jsx';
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

export default function App() {
  const route = useHashRoute();
  const [configured, setConfigured] = useState(!!getConfig());
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    if (!configured) return;
    const client = sb();
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [configured]);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return;
    // o app instalado fica dias aberto em segundo plano: registra também ao voltar e ao reconectar
    const on = () => { if (document.visibilityState === 'visible') registrarAcesso(); };
    on();
    document.addEventListener('visibilitychange', on);
    addEventListener('online', on);
    return () => { document.removeEventListener('visibilitychange', on); removeEventListener('online', on); };
  }, [userId]);

  // textos legais abrem com ou sem conta
  if (isLegalRoute(route)) return <LegalPage route={route} />;
  if (!configured) return <SetupPage onDone={() => setConfigured(true)} />;
  if (session === undefined) return <div className="splash"><div className="spinner" /></div>;
  if (route === '/seus-dados') return <SeusDados key={userId ?? 'visitante'} session={session} />;
  if (!session) return <Auth />;
  return <PortaoDoAceite key={userId} userId={userId}><Telas session={session} route={route} /></PortaoDoAceite>;
}

function Telas({ session, route }) {
  const readMatch = route.match(/^\/read\/([\w-]+)/);
  if (readMatch) return <Reader key={readMatch[1]} comicId={readMatch[1]} />;
  if (route.startsWith('/settings')) return <SettingsPage session={session} />;
  return <Library session={session} route={route} />;
}

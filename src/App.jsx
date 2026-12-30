import { lazy, Suspense, useEffect, useState } from 'react';
import { sb, getConfig, storedSession } from './lib/supabase.js';
import { blockStatus, claimDevice, savedBlock, wrongApp } from './lib/account.js';
import { isOnline } from './lib/online.js';
import { startSync } from './lib/sync.js';
import { removeEverything } from './lib/downloads.js';
import { isBarred, loadPass, mustPay, openPaywall, usePass } from './lib/pass.js';
import Auth from './components/Auth.jsx';
import NewPassword from './components/NewPassword.jsx';
import AccountPage from './components/AccountPage.jsx';
import WrongApp from './components/WrongApp.jsx';
import SetupPage from './components/SetupPage.jsx';
import Library from './components/Library.jsx';
import Reader from './components/Reader.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import Blocked from './components/Blocked.jsx';
import Paywall from './components/Paywall.jsx';
import { InstallWelcome } from './components/InstallSheet.jsx';
import LegalPage, { isLegalRoute } from './components/legal/LegalPage.jsx';
import SeusDados from './components/legal/SeusDados.jsx';
import { PortaoDoAceite } from './components/legal/Aceite.jsx';
import { IS_COPY } from './lib/appId.js';
import { registrarAcesso } from './lib/legal.js';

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
const readId = (path) => path.match(/^\/read\/([\w-]+)/)?.[1];
// quem ainda não pagou: em vez da HQ, abre a janela de pagamento
export const go = (path) => { const id = readId(path); if (!(id && mustPay(id))) location.hash = path; };
let shelf = '/'; // última tela da estante, para onde a leitura volta
export const goShelf = () => go(shelf);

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

  // confere o bloqueio ao abrir, ao voltar para o app e de tempos em tempos com ele aberto
  const [block, setBlock] = useState(null);
  useEffect(() => {
    if (!uid) return;
    let on = true;
    setBlock(savedBlock(uid));
    const look = () => { if (document.visibilityState === 'visible') blockStatus(uid).then((b) => on && setBlock(b)).catch(() => {}); };
    look();
    const timer = setInterval(look, 5 * 60_000);
    document.addEventListener('visibilitychange', look);
    addEventListener('online', look);
    return () => { on = false; clearInterval(timer); document.removeEventListener('visibilitychange', look); removeEventListener('online', look); };
  }, [uid]);
  // bloqueada: as HQs baixadas saem deste aparelho. O progresso de leitura fica.
  useEffect(() => { if (block) removeEverything().catch(() => {}); }, [block]);

  // registro de acesso do app à venda: ao abrir, ao voltar para o app e ao reconectar
  useEffect(() => {
    if (!uid || IS_COPY) return;
    const on = () => { if (document.visibilityState === 'visible') registrarAcesso(); };
    on();
    document.addEventListener('visibilitychange', on);
    addEventListener('online', on);
    return () => { document.removeEventListener('visibilitychange', on); removeEventListener('online', on); };
  }, [uid]);

  // app à venda: situação do pagamento, também de quem ainda não tem conta
  const pass = usePass();
  const known = session !== undefined;
  useEffect(() => {
    if (IS_COPY || !known) return;
    const look = () => { if (document.visibilityState === 'visible') loadPass(uid ?? null); };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [uid, known]);
  const signIn = /^\/(entrar|criar-conta)$/.test(route);
  useEffect(() => { if (uid && signIn) go('/'); }, [uid, signIn]); // entrou: volta para a estante
  // chegou na HQ por um link direto
  const reading = readId(route);
  const barred = !!reading && pass.locked && isBarred(reading);
  useEffect(() => { if (barred) { goShelf(); openPaywall(reading); } }, [barred]);

  // textos legais abrem com ou sem conta; a cópia pessoal não tem
  if (!IS_COPY && isLegalRoute(route)) return <LegalPage route={route} />;
  if (!configured) return <SetupPage onDone={() => setConfigured(true)} />;
  if (session === undefined) return <div className="splash"><div className="spinner" /></div>;
  if (!IS_COPY && route === '/seus-dados') return <SeusDados key={uid ?? 'visitante'} session={session} />;
  // venda aberta: quem não tem conta passeia pela estante e vê as capas; cada ação abre a janela de pagamento
  if (!IS_COPY && !session && !linkError) {
    if (pass.uid !== null || !pass.ready) return <div className="splash"><div className="spinner" /></div>;
    if (pass.mode === 'on' && !/^\/(entrar|criar-conta|conta|settings|admin)/.test(route)) {
      if (!barred) shelf = route;
      return <><Library guest route={shelf} /><Paywall nag /></>;
    }
    return <><Auth key={route} start={route === '/criar-conta' ? 'signup' : 'login'} onBack={pass.mode === 'on' ? () => go('/') : null} />{pass.mode !== 'on' && <InstallWelcome />}</>;
  }
  if (!session) return <><Auth notice={linkError} />{!linkError && <InstallWelcome />}</>;
  if (recovering) return <NewPassword email={session.user.email} onDone={() => setRecovering(false)} />;

  if (refused === uid) return <WrongApp email={session.user.email} />;

  if (route === '/conta') return <AccountPage session={session} />;
  if (route.startsWith('/settings')) return <SettingsPage session={session} />;
  // conta, pagamento e exclusão ficam acima do aceite e do bloqueio: ninguém fica preso sem poder pedir devolução ou sair
  if (block) return <Blocked reason={block.reason} onRetry={() => blockStatus(uid).then(setBlock).catch(() => {})} />;
  if (/^\/admin(\/|$)/.test(route)) return <Suspense fallback={<div className="splash"><div className="spinner" /></div>}><AdminPage session={session} route={route} /></Suspense>;
  if (reading && !barred) return <PortaoDoAceite key={uid} userId={uid}><Reader key={reading} comicId={reading} />{!IS_COPY && <Paywall />}</PortaoDoAceite>;
  if (!barred) shelf = signIn ? '/' : route;
  return <PortaoDoAceite key={uid} userId={uid}><Library session={session} route={shelf} />{shelf === '/' && (IS_COPY || (pass.ready && !pass.locked && !pass.open)) && <InstallWelcome />}{!IS_COPY && <Paywall nag />}</PortaoDoAceite>;
}

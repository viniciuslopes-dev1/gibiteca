import { go } from '../App.jsx';
import { IS_COPY } from '../lib/appId.js';

// Conta bloqueada por um administrador. Dados, pagamento e exclusão continuam ao alcance da pessoa.
export default function Blocked({ reason, onRetry }) {
  return (
    <main className="library settings-page">
      <div className="settings-body">
        <section className="card-box danger-box">
          <h1 className="topbar-title">Sua conta está bloqueada</h1>
          {reason && <p>{reason}</p>}
          <p className="muted">A estante e a leitura ficam fechadas enquanto durar o bloqueio, e as HQs baixadas foram apagadas deste aparelho. {IS_COPY ? 'Você ainda pode baixar seus dados e apagar a conta.' : 'Suas HQs continuam guardadas na nuvem. Você ainda pode baixar seus dados, pedir a devolução do pagamento e apagar a conta.'}</p>
          <button className="btn block" onClick={onRetry}>Verificar de novo</button>
          <button className="btn block" onClick={() => go('/conta')}>Minha conta</button>
          <button className="btn block" onClick={() => go('/settings')}>Configurações</button>
        </section>
      </div>
    </main>
  );
}

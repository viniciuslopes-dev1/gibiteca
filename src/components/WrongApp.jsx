import { signOut } from '../lib/account.js';
import { IS_COPY } from '../lib/appId.js';

// A conta existe, mas é do outro app
export default function WrongApp({ email }) {
  return (
    <main className="library settings-page">
      <div className="settings-body">
        <section className="card-box">
          <h1 className="topbar-title">Esta conta não entra aqui</h1>
          <p>{IS_COPY ? 'Este app é de uso pessoal, só para convidados.' : 'Este e-mail foi convidado para outro app.'}</p>
          <p className="muted">Você entrou como {email}.</p>
          <button className="btn block" onClick={() => signOut()}>Sair e usar outra conta</button>
        </section>
      </div>
    </main>
  );
}

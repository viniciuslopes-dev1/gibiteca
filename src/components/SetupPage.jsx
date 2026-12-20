import { useState } from 'react';
import { saveConfig } from '../lib/supabase.js';

// Só aparece se o app foi publicado sem URL/chave do Supabase
export default function SetupPage({ onDone }) {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  return (
    <div className="auth">
      <div className="auth-card">
        <img src="icons/icon-192.png" alt="" className="auth-logo" />
        <h1>Conectar ao Supabase</h1>
        <p className="muted">Cole a URL e a chave publicável (anon) do seu projeto.</p>
        <form onSubmit={(e) => { e.preventDefault(); saveConfig(url, key); onDone(); }}>
          <input className="field" placeholder="https://xxxx.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} required />
          <input className="field" placeholder="Chave publicável" value={key} onChange={(e) => setKey(e.target.value)} required />
          <button className="btn primary block">Salvar</button>
        </form>
      </div>
    </div>
  );
}

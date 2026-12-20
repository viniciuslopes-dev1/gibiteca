import { createClient } from '@supabase/supabase-js';

const LS_KEY = 'gibiteca.supabase';

// Projeto "gibiteca" no Supabase. A chave publicável é feita para ficar no navegador;
// quem protege os dados são as regras RLS (cada usuário só vê as próprias HQs).
const DEFAULT_URL = 'https://qilzvabibnfhjeidwgim.supabase.co';
const DEFAULT_KEY = 'sb_publishable_3Ww9im_wSZbJIm0eq2C4lA_GNnzNNtF';

export function getConfig() {
  const envUrl = import.meta.env.VITE_SUPABASE_URL || DEFAULT_URL;
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_KEY;
  if (envUrl && envKey) return { url: envUrl, key: envKey, fromEnv: true };
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (saved?.url && saved?.key) return { ...saved, fromEnv: false };
  } catch { /* ignore */ }
  return null;
}

export function saveConfig(url, key) {
  localStorage.setItem(LS_KEY, JSON.stringify({ url: url.trim().replace(/\/+$/, ''), key: key.trim() }));
  client = null;
}

export function clearConfig() {
  localStorage.removeItem(LS_KEY);
  client = null;
}

let client = null;
export function sb() {
  if (client) return client;
  const cfg = getConfig();
  if (!cfg) return null;
  client = createClient(cfg.url, cfg.key, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'gibiteca.auth' },
  });
  return client;
}

export const BUCKET = 'comics';

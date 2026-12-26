// Política de segurança da página (Content-Security-Policy), posta no index.html no build.
// Se um código estranho entrar na página, o navegador não o executa nem deixa mandar dados para fora.
// Não vale dentro dos workers (PDF, RAR, balões): para eles a política precisa vir do servidor.
export function buildCsp(supabaseUrl) {
  const url = new URL(supabaseUrl);
  const supabase = [url.origin];
  if (url.hostname.endsWith('.supabase.co')) {
    supabase.push(`https://${url.hostname.replace('.supabase.co', '.storage.supabase.co')}`); // envio em partes
  }
  return Object.entries({
    'default-src': ["'self'"],
    'script-src': ["'self'", "'wasm-unsafe-eval'"], // WebAssembly: RAR/7z e detector de balões
    'worker-src': ["'self'", 'blob:'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...supabase],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', 'blob:', ...supabase, 'https://*.r2.cloudflarestorage.com'],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
  }).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

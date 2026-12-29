// Quem já abriu ou instalou o app neste endereço tem o app antigo guardado no aparelho, que abriria
// no lugar do desvio. Este arquivo toma o lugar do antigo, apaga só o que era dele e se desliga.
// A cópia pessoal mora no mesmo domínio (/Hqversocopia/): os guardados dela não podem ser tocados.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const scope = self.registration.scope;
  for (const k of await caches.keys()) if (k.endsWith('-' + scope)) await caches.delete(k);
  await self.clients.claim();
  const pages = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const p of pages) p.navigate(scope + '?mudou').catch(() => {});
})()));

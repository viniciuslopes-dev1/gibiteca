// Internet do aparelho. "onLine" verdadeiro não garante conexão (Wi-Fi sem internet),
// por isso todo pedido que segura a tela também tem um limite de tempo.
import { useSyncExternalStore } from 'react';

export const isOnline = () => navigator.onLine !== false;
export const offlineError = (message = 'Sem internet. Conecte-se e tente de novo.') => Object.assign(new Error(message), { offline: true });

export function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(offlineError('Sem resposta do servidor. Confira sua internet e tente de novo.')), ms); }),
  ]).finally(() => clearTimeout(t));
}

const subscribe = (cb) => {
  addEventListener('online', cb);
  addEventListener('offline', cb);
  return () => { removeEventListener('online', cb); removeEventListener('offline', cb); };
};
export const useOnline = () => useSyncExternalStore(subscribe, isOnline);

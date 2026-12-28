// Quando há internet: envia o que foi feito offline e continua os downloads
import { flushProgress } from './library.js';
import { flushBubbles } from './bubbles.js';
import { continueDownloads } from './downloads.js';
import { isOnline } from './online.js';

export async function sendPending() {
  if (!isOnline()) return;
  await Promise.all([flushProgress(), flushBubbles()].map((p) => p.catch(() => {})));
}
export function startSync() {
  const go = () => { if (document.visibilityState === 'visible') { sendPending(); continueDownloads(); } };
  go();
  addEventListener('online', go);
  document.addEventListener('visibilitychange', go);
  return () => { removeEventListener('online', go); document.removeEventListener('visibilitychange', go); };
}

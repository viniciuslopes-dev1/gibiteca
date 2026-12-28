import { useEffect, useState } from 'react';

// Capa da HQ. crossOrigin deixa o service worker guardar a imagem para a estante offline;
// se ela não vier (sem internet e nunca vista), aparece o título no lugar.
export default function Cover({ src, title, lazy }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  useEffect(() => {
    if (!failed) return;
    const again = () => setFailed(false);
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, [failed]);
  if (src && !failed) return <img src={src} crossOrigin="anonymous" alt="" loading={lazy ? 'lazy' : undefined} draggable={false} onError={() => setFailed(true)} />;
  return title ? <span className="cover-fallback">{title}</span> : null;
}

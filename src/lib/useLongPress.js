import { useRef } from 'react';

// Segurar abre as opções; tocar abre a HQ ou a pasta. O toque que vem depois de segurar não conta.
export function useLongPress(onLong, onTap) {
  const timer = useRef(null);
  const long = useRef(false);
  const end = () => clearTimeout(timer.current);
  return {
    onPointerDown: () => { long.current = false; end(); timer.current = setTimeout(() => { long.current = true; navigator.vibrate?.(10); onLong(); }, 480); },
    onPointerUp: end, onPointerLeave: end, onPointerCancel: end,
    onContextMenu: (e) => { e.preventDefault(); end(); if (!long.current) { long.current = true; onLong(); } },
    onClick: () => { if (!long.current) onTap(); long.current = false; },
  };
}

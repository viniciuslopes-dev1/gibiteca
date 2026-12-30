import { useCallback, useEffect, useRef, useState } from 'react';

// Folha que sobe de baixo. Fecha tocando fora, com Esc ou arrastando para baixo a partir do topo.
// "children" pode ser uma função, que recebe o fechar com animação.
export default function Sheet({ onClose, label, className = '', light, locked, children }) {
  const box = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const latest = useRef({});
  latest.current = { onClose, locked };
  const timer = useRef(0);
  const close = useCallback(() => {
    if (latest.current.locked || timer.current) return;
    setLeaving(true);
    timer.current = setTimeout(() => latest.current.onClose(), 200);
  }, []);
  useEffect(() => () => { clearTimeout(timer.current); timer.current = 0; }, []);

  useEffect(() => {
    const el = box.current;
    let from = null, dy = 0, dragging = false;
    const start = (e) => {
      dy = 0; dragging = false;
      // campos e controles deslizantes ficam com o próprio gesto
      from = e.touches.length === 1 && el.scrollTop <= 0 && !latest.current.locked && !e.target.closest('input, select, textarea')
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null;
    };
    const move = (e) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      dy = e.touches[0].clientY - from.y;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 6) return;
        if (e.touches.length > 1 || dy <= Math.abs(dx)) { from = null; return; } // rolagem para cima ou fileira de lado
        dragging = true;
        el.style.transition = 'none';
      }
      e.preventDefault();
      el.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const finish = (e) => {
      if (!dragging) { from = null; return; }
      const fast = dy / Math.max(1, e.timeStamp - from.t) > 0.6;
      from = null; dragging = false;
      el.style.transition = '';
      if (e.type === 'touchend' && (dy > 120 || (fast && dy > 30))) close();
      else el.style.transform = '';
    };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', finish);
    el.addEventListener('touchcancel', finish);
    document.addEventListener('keydown', key, true);
    return () => {
      el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', finish); el.removeEventListener('touchcancel', finish);
      document.removeEventListener('keydown', key, true);
    };
  }, [close]);

  return (
    <div className={'sheet-backdrop' + (light ? ' light' : '') + (leaving ? ' leaving' : '')} onClick={close}>
      <div className={'sheet ' + className} role="dialog" aria-modal="true" aria-label={label} ref={box} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        {typeof children === 'function' ? children(close) : children}
      </div>
    </div>
  );
}

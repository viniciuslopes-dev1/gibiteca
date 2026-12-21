import { useEffect, useLayoutEffect, useState } from 'react';
import { bubbleMask } from '../lib/bubbleShape.js';

// Mostra o balão atual ampliado, saindo do lugar dele na página,
// recortado no formato do próprio balão (sem moldura).
// boxes: um balão, ou vários (fala encadeada em balões colados) mostrados juntos.
export default function BubbleLayer({ src, rect, boxes, index, total, zoom, dim, showCount = true }) {
  const box = unionBox(boxes);
  // folga ao redor do balão: precisa de um pouco de fundo para achar o contorno
  const pad = Math.max(0.01, Math.max(box.w, box.h) * 0.06);
  const bx = Math.max(0, box.x - pad), by = Math.max(0, box.y - pad);
  const bw = Math.min(1 - bx, box.w + (box.x - bx) + pad), bh = Math.min(1 - by, box.h + (box.y - by) + pad);

  const src0 = { left: rect.left + bx * rect.width, top: rect.top + by * rect.height, width: bw * rect.width, height: bh * rect.height };
  const vw = innerWidth, vh = innerHeight;
  const margin = 8;
  const scale = Math.max(1, Math.min(zoom, (vw - margin * 2) / src0.width, (vh * 0.82) / src0.height));
  const w = src0.width * scale, h = src0.height * scale;
  const cx = src0.left + src0.width / 2, cy = src0.top + src0.height / 2;
  const target = {
    left: Math.min(Math.max(cx - w / 2, margin), vw - margin - w),
    top: Math.min(Math.max(cy - h / 2, margin + 36), vh - margin - 36 - h),
    width: w,
    height: h,
  };

  const [pos, setPos] = useState(src0);
  const [shown, setShown] = useState(false);
  // undefined = calculando, null = sem formato (usa retângulo arredondado)
  const [mask, setMask] = useState(undefined);

  useEffect(() => {
    let alive = true;
    bubbleMask(src, { x: bx, y: by, w: bw, h: bh }, boxes).then((m) => alive && setMask(m));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, box.x, box.y, box.w, box.h]);

  // só anima depois de saber o formato, para não piscar um retângulo
  const ready = mask !== undefined;
  useLayoutEffect(() => {
    if (!ready) return;
    const r = requestAnimationFrame(() => requestAnimationFrame(() => { setPos(target); setShown(true); }));
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // sem formato: recorta só o balão (sem a folga), com cantos arredondados
  const inset = {
    t: ((box.y - by) / bh) * 100, l: ((box.x - bx) / bw) * 100,
    b: ((by + bh - box.y - box.h) / bh) * 100, r: ((bx + bw - box.x - box.w) / bw) * 100,
  };
  const shapeStyle = mask
    ? { WebkitMaskImage: `url(${mask})`, maskImage: `url(${mask})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' }
    : { clipPath: `inset(${inset.t}% ${inset.r}% ${inset.b}% ${inset.l}% round 12px)` };

  return (
    <div className="bubble-layer">
      <div className="bubble-dim" style={{ opacity: shown ? dim : 0 }} />
      <div className={'bubble-zoom' + (ready ? '' : ' wait')} style={{ left: pos.left, top: pos.top, width: pos.width, height: pos.height }}>
        <div className="bubble-shape" style={shapeStyle}>
          <img
            src={src}
            alt=""
            draggable={false}
            style={{
              width: `${100 / bw}%`,
              height: `${100 / bh}%`,
              left: `${(-bx / bw) * 100}%`,
              top: `${(-by / bh) * 100}%`,
            }}
          />
        </div>
      </div>
      {showCount && <div className="bubble-count">{index + 1} / {total}</div>}
    </div>
  );
}

function unionBox(list) {
  const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

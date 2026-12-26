import { useEffect, useLayoutEffect, useState } from 'react';
import { bubbleMask } from '../lib/bubbleShape.js';
import { bubbleArea, bubbleScale, unionBox, MARGIN } from '../lib/bubbleView.js';
import { useSharp } from '../lib/sharp.js';

// Mostra o balão atual ampliado, saindo do lugar dele na página,
// recortado no formato do próprio balão (sem moldura).
// boxes: um balão, ou vários (fala encadeada em balões colados) mostrados juntos.
// sharpKey: a versão nítida deste balão (sharp.js); aparece por cima quando fica pronta.
export default function BubbleLayer({ src, rect, boxes, index, total, zoom, dim, showCount = true, sharpKey = null }) {
  const box = unionBox(boxes);
  const { x: bx, y: by, w: bw, h: bh } = bubbleArea(boxes);
  const sharp = useSharp(sharpKey);

  const src0 = { left: rect.left + bx * rect.width, top: rect.top + by * rect.height, width: bw * rect.width, height: bh * rect.height };
  const vw = innerWidth, vh = innerHeight;
  const margin = MARGIN;
  const scale = bubbleScale(src0.width, src0.height, zoom, vw, vh);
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

  // contorno vindo do detector (vetor): recorte exato e nítido em qualquer zoom
  const vector = boxes.every((b) => b.s && b.s.length >= 6) ? svgMask(boxes, { x: bx, y: by, w: bw, h: bh }) : null;
  useEffect(() => {
    let alive = true;
    if (vector) { setMask(vector); return; }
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
    ? { WebkitMaskImage: `url("${mask}")`, maskImage: `url("${mask}")`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' }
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
          {sharp && (
            <img
              className="bubble-sharp"
              src={sharp.url}
              alt=""
              draggable={false}
              style={{
                width: `${(sharp.w / bw) * 100}%`,
                height: `${(sharp.h / bh) * 100}%`,
                left: `${((sharp.x - bx) / bw) * 100}%`,
                top: `${((sharp.y - by) / bh) * 100}%`,
              }}
            />
          )}
        </div>
      </div>
      {showCount && <div className="bubble-count">{index + 1} / {total}</div>}
    </div>
  );
}

// máscara SVG com o polígono de cada balão, no espaço da área ampliada (0..1)
function svgMask(list, a) {
  const f = (v) => Math.round(v * 10000) / 10000;
  const d = list.map((b) => {
    let p = '';
    for (let i = 0; i < b.s.length; i += 2) p += (i ? 'L' : 'M') + f((b.s[i] - a.x) / a.w) + ' ' + f((b.s[i + 1] - a.y) / a.h);
    return p + 'Z';
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><path d="${d}" fill="#fff"/></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

import { useLayoutEffect, useState } from 'react';

// Mostra o balão atual ampliado, saindo do lugar dele na página.
export default function BubbleLayer({ src, rect, box, index, total, zoom, dim }) {
  const pad = 0.006;
  const bx = Math.max(0, box.x - pad), by = Math.max(0, box.y - pad);
  const bw = Math.min(1 - bx, box.w + pad * 2), bh = Math.min(1 - by, box.h + pad * 2);

  const src0 = { left: rect.left + bx * rect.width, top: rect.top + by * rect.height, width: bw * rect.width, height: bh * rect.height };
  const vw = innerWidth, vh = innerHeight;
  const margin = 12;
  const scale = Math.max(1, Math.min(zoom, (vw - margin * 2) / src0.width, (vh * 0.8) / src0.height));
  const w = src0.width * scale, h = src0.height * scale;
  const cx = src0.left + src0.width / 2, cy = src0.top + src0.height / 2;
  const target = {
    left: Math.min(Math.max(cx - w / 2, margin), vw - margin - w),
    top: Math.min(Math.max(cy - h / 2, margin + 40), vh - margin - 40 - h),
    width: w,
    height: h,
  };

  const [pos, setPos] = useState(src0);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => { setPos(target); setShown(true); }));
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="bubble-layer">
      <div className="bubble-dim" style={{ opacity: shown ? dim : 0 }} />
      <div className="bubble-hole" style={{ left: src0.left, top: src0.top, width: src0.width, height: src0.height }} />
      <div className="bubble-zoom" style={{ left: pos.left, top: pos.top, width: pos.width, height: pos.height }}>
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
      <div className="bubble-count">{index + 1} / {total}</div>
    </div>
  );
}

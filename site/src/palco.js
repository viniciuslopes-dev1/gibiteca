import { WebGLRenderer, PerspectiveCamera, Scene, TextureLoader, SRGBColorSpace } from 'three';

// Um palco = um canvas que só desenha enquanto está na tela e enquanto algo se mexe.
export function criarPalco(canvas, { fov = 30, quadro, aoRedimensionar, aoPerder }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  gl.outputColorSpace = SRGBColorSpace;
  const cena = new Scene(), camera = new PerspectiveCamera(fov, 1, 0.1, 60);
  let visivel = false, id = 0, antes = 0, lentos = 0, dpr = Math.min(devicePixelRatio || 1, 2), perdido = false;

  const passo = (agora) => {
    id = 0;
    const bruto = antes ? (agora - antes) / 1000 : 1 / 60;
    antes = agora;
    // Aparelho sofrendo (30 qps é normal no modo de pouca energia do iPhone): baixa a resolução em vez de engasgar
    if (bruto > 0.042 && bruto < 0.2) lentos++; else if (lentos > 0) lentos--;
    if (lentos > 30 && dpr > 1.25) { dpr = Math.max(1.25, dpr - 0.4); lentos = 0; medir(); }
    const continua = quadro(Math.min(bruto, 1 / 25), agora / 1000);
    gl.render(cena, camera);
    if (continua) acordar(); else antes = 0;
  };
  const acordar = () => { if (!id && visivel && !document.hidden && !perdido) id = requestAnimationFrame(passo); };
  const medir = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    gl.setPixelRatio(dpr);
    gl.setSize(w, h, false);
    camera.aspect = w / h;
    aoRedimensionar?.(w, h);
    camera.updateProjectionMatrix();
    acordar();
  };
  new ResizeObserver(medir).observe(canvas);
  new IntersectionObserver(([e]) => { visivel = e.isIntersecting; antes = 0; acordar(); }, { rootMargin: '80px' }).observe(canvas);
  document.addEventListener('visibilitychange', () => { antes = 0; acordar(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perdido = true; aoPerder?.(true); });
  canvas.addEventListener('webglcontextrestored', () => { perdido = false; medir(); aoPerder?.(false); });

  const carregador = new TextureLoader();
  const textura = (url) => new Promise((ok, erro) => carregador.load(url, (t) => {
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    gl.initTexture(t);
    ok(t); acordar();
  }, undefined, erro));
  return { gl, cena, camera, acordar, medir, textura };
}

// Arrasto horizontal que não rouba a rolagem da página: a vertical continua com o navegador (touch-action: pan-y).
export function arrastar(el, { inicio, move, fim, toque }) {
  let p = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button || p) return;
    p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, ativo: false };
  });
  el.addEventListener('pointermove', (e) => {
    if (!p || e.pointerId !== p.id) return;
    if (e.pointerType === 'mouse' && !e.buttons && !p.ativo) { p = null; return; } // soltou fora do canvas
    const dx = e.clientX - p.x0;
    if (!p.ativo) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - p.y0)) return;
      p.ativo = true; p.x0 = e.clientX; p.x = e.clientX;
      el.setPointerCapture(p.id); el.classList.add('pegando');
      inicio?.(e); return;
    }
    const dt = Math.max(1, e.timeStamp - p.t);
    p.v = p.v * 0.6 + ((e.clientX - p.x) / dt) * 1000 * 0.4;
    p.x = e.clientX; p.t = e.timeStamp;
    move?.(dx, p.v);
  });
  const soltar = (e) => {
    if (!p || e.pointerId !== p.id) return;
    const q = p; p = null; el.classList.remove('pegando');
    if (q.ativo) fim?.(e.type === 'pointercancel' || e.timeStamp - q.t > 90 ? 0 : q.v);
    else if (e.type === 'pointerup' && Math.hypot(e.clientX - q.x0, e.clientY - q.y0) < 8) toque?.(e);
  };
  el.addEventListener('pointerup', soltar);
  el.addEventListener('pointercancel', soltar);
}

export const mola = (o, alvo, dt, k = 120, c = 18) => { o.v += ((alvo - o.x) * k - o.v * c) * dt; o.x += o.v * dt; return Math.abs(o.v) > 0.002 || Math.abs(alvo - o.x) > 0.0008; };
export const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
export const mistura = (a, b, t) => a + (b - a) * t;

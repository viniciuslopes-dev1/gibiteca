import { Group, Mesh, BoxGeometry, PlaneGeometry, MeshBasicMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { criarPalco, arrastar, mola, limitar, mistura } from './palco.js';
import HQS from './hqs.json';

const urls = import.meta.glob('./arte/hq-*.webp', { eager: true, import: 'default', query: '?url' });
const arte = (n) => urls[`./arte/hq-${n}.webp`];
const N = HQS.length, AFUNDO = N - 1;

// Caixa de gibis de feira: as revistas ficam em pé, uma atrás da outra, e o dedo passa por elas.
export function montarCaixa(canvas, { aoTrocar, aoPuxar }) {
  const pos = { x: 0, v: 0 }, puxada = { x: 0, v: 0 };
  let alvo = 0, pegando = false, base = 0, puxando = 0, qual = 0, atual = -1, largo = false;
  const itens = [];

  const palco = criarPalco(canvas, {
    fov: 28,
    aoRedimensionar(w, h) {
      largo = w / h > 1.1;
      const c = palco?.camera; if (!c) return;
      const d = largo ? 6.1 : Math.max(5.7, 4 / (w / h));
      c.position.set(0, d * 0.4, d * 0.92); c.lookAt(0, largo ? 0.18 : 0.22, -0.5);
    },
    quadro(dt) {
      let vivo = pegando;
      if (!pegando) vivo = mola(pos, alvo, dt, 70, 15) || vivo;
      vivo = mola(puxada, puxando, dt, 60, 13) || vivo;
      const perto = Math.round(pos.x);
      if (perto !== atual) { atual = perto; aoTrocar?.(((perto % N) + N) % N); }
      itens.forEach((m, i) => {
        let d = i - pos.x;
        d = ((((d + 1) % N) + N) % N) - 1;            // -1..N-1: a que passou cai e volta para o fundo
        const frente = d < 0 ? -d : 0, eu = i === qual ? puxada.x : 0;
        m.visible = d > -0.98;
        const chega = limitar((AFUNDO - d) / 0.9, 0, 1); // a que volta sobe por trás
        m.position.set(0, d < 0 ? -frente * 1.35 : mistura(-0.9, d * 0.105, chega), d < 0 ? frente * 0.75 : -d * 0.3);
        m.rotation.set(d < 0 ? mistura(-0.16, 1.45, frente) : -0.16, 0, Math.sin(i * 12.9) * 0.022 * (1 - eu));
        if (eu > 0.001) {
          m.position.y += eu * 0.52; m.position.z += eu * 0.75;
          m.rotation.y = Math.sin(eu * Math.PI) * -0.5; m.rotation.x = mistura(m.rotation.x, -0.38, eu);
        }
        const luz = d < 0 ? 1 - frente * 0.5 : 1 - Math.min(d, 6) * 0.075;
        m.material.forEach((mt) => mt.color.setScalar(luz));
      });
      return vivo;
    },
  });
  const { cena, textura, acordar } = palco;

  const geo = new BoxGeometry(1.24, 1.86, 0.024), papel = 0xe9dfc8;
  HQS.forEach((h, i) => {
    const lateral = () => new MeshBasicMaterial({ color: papel });
    const capa = new MeshBasicMaterial({ color: 0xffffff }), verso = lateral();
    const m = new Mesh(geo, [lateral(), lateral(), lateral(), lateral(), capa, verso]);
    itens.push(m); cena.add(m);
    const por = (mt, u) => textura(u).then((t) => { mt.map = t; mt.needsUpdate = true; acordar(); });
    setTimeout(() => por(capa, arte(h.id)), i < 3 ? 0 : 200 * (i - 2));
  });

  // A caixa: papelão roxo, desenhado na mão
  const caixa = new Group();
  const desenho = (w, h, fn) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    fn(x, w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return new MeshBasicMaterial({ map: t });
  };
  const papelao = (x, w, h, tom) => {
    x.fillStyle = tom; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(255,255,255,.035)'; x.lineWidth = 2;
    for (let i = 8; i < w; i += 15) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); }
    x.strokeStyle = '#4a3673'; x.lineWidth = 7; x.strokeRect(3, 3, w - 6, h - 6);
  };
  document.fonts.load('60px "Dela Gothic One"').finally(() => {
    const frente = new Mesh(new PlaneGeometry(1.52, 0.72), desenho(1064, 504, (x, w, h) => {
      papelao(x, w, h, '#2a1b47');
      x.save(); x.translate(w / 2, h / 2 + 6); x.rotate(-0.02);
      x.fillStyle = '#e9e6f2'; x.fillRect(-330, -104, 660, 208);
      x.fillStyle = '#140e28'; x.font = '78px "Dela Gothic One"'; x.textAlign = 'center'; x.fillText('Suas HQs', 0, 28);
      x.restore();
    }));
    frente.position.set(0, -0.74, 0.2);
    const lado = desenho(700, 252, (x, w, h) => papelao(x, w, h, '#1f1437'));
    lado.side = 2;
    for (const s of [-1, 1]) { const l = new Mesh(new PlaneGeometry(2.7, 0.72), lado); l.rotation.y = Math.PI / 2; l.position.set(s * 0.76, -0.74, -1.15); caixa.add(l); }
    caixa.add(frente); cena.add(caixa); acordar();
  });

  const puxar = (v) => {
    if (v) qual = ((Math.round(alvo) % N) + N) % N;
    puxando = v; aoPuxar?.(v ? qual : -1); acordar();
  };
  const ir = (n) => { puxar(0); alvo = n; acordar(); };
  const passo = () => Math.min(canvas.clientWidth, 520) * 0.3;
  arrastar(canvas, {
    inicio() { pegando = true; puxar(0); base = pos.x; pos.v = 0; acordar(); },
    move(dx) { pos.x = base - dx / passo(); acordar(); },
    fim(v) { pegando = false; pos.v = limitar(-v / passo(), -14, 14); alvo = Math.round(pos.x + limitar((-v / passo()) * 0.32, -4, 4)); acordar(); },
    toque() { puxar(puxando ? 0 : 1); },
  });
  palco.medir();
  return { avancar: () => ir(alvo + 1), voltar: () => ir(alvo - 1), puxar: () => puxar(puxando ? 0 : 1) };
}

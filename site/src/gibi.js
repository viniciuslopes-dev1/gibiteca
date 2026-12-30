import { Group, Mesh, PlaneGeometry, ShaderMaterial, FrontSide, BackSide } from 'three';
import { criarPalco, arrastar, mola, limitar, mistura } from './palco.js';
import capa from './arte/capa.webp';
import p1 from './arte/p1.webp';
import p2 from './arte/p2.webp';
import p3 from './arte/p3.webp';
import p4 from './arte/p4.webp';
import p5 from './arte/p5.webp';

// Papel que dobra: cada folha é um arco. A ponta vai na frente e a lombada vem atrás,
// então o ângulo cresce ao longo da folha e a posição é a integral desse ângulo.
const vertice = /* glsl */`
uniform float t, z, dobra, lado;
varying vec2 vUv; varying vec3 vN; varying float vAng;
void main() {
  vUv = vec2(lado > 0. ? uv.x : 1. - uv.x, uv.y);
  float s = uv.x, viva = sin(t * 3.14159265);
  float tl = clamp(t + viva * dobra * (.5 - uv.y) * .16, 0., 1.);
  float ang = tl * 3.14159265, B = .92 * sin(ang) + .0001;
  float a = ang - B, k = 2. * B, f = a + k * s;
  vec3 p = vec3((sin(f) - sin(a)) / k, position.y, (cos(a) - cos(f)) / k + z);
  vN = normalize(normalMatrix * vec3(-sin(f), 0., cos(f)) * lado);
  vAng = f;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
const fragmento = /* glsl */`
uniform sampler2D mapa; uniform float pronto, sombra, lado;
varying vec2 vUv; varying vec3 vN; varying float vAng;
void main() {
  vec3 c = mix(vec3(.93, .87, .74), texture2D(mapa, vUv).rgb, pronto);
  float luz = .62 + .42 * max(dot(normalize(vN), normalize(vec3(-.25, .35, .9))), 0.);
  float s = lado > 0. ? vUv.x : 1. - vUv.x;
  luz *= mix(.72, 1., smoothstep(0., .13, s));       // calha da lombada
  luz *= 1. - sombra * smoothstep(1.05, .1, s) * .55; // sombra da folha que passa por cima
  gl_FragColor = vec4(c * luz, 1.);
  #include <colorspace_fragment>
}`;

const FACES = [[capa, p1], [p2, p3], [p4, p5]];
const N = FACES.length;

export function montarGibi(canvas, { aoVirar, aoPerder }) {
  const livro = new Group();
  const folhas = [];
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let arrastando = null, mexeu = false, abertura = 0, inclX = { x: 0, v: 0 }, inclY = { x: 0, v: 0 }, alvoX = 0, alvoY = 0, retrato = true;
  const centro = { x: -0.5, v: 0 }, zoom = { x: 0, v: 0 };

  const palco = criarPalco(canvas, {
    fov: 26, aoPerder,
    aoRedimensionar(w, h) { retrato = w / h < 1; palco && enquadrar(); },
    quadro(dt, agora) {
      let vivo = false;
      folhas.forEach((f, i) => {
        // Convite: enquanto ninguém mexe, a capa respira e a rolagem começa a abrir
        const convite = i === 0 && !mexeu && !calmo ? 0.075 + 0.03 * Math.sin(agora * 1.9) + abertura * 0.3 : 0;
        if (arrastando?.i !== i) vivo = mola(f.t, f.alvo || convite, dt, f.alvo || mexeu ? 62 : 30, f.alvo || mexeu ? 13 : 9) || vivo;
        else vivo = true;
        const t = limitar(f.t.x, 0, 1);
        f.u.t.value = t;
        f.u.z.value = mistura((N - i) * 0.006, (i + 1) * 0.006, t);
      });
      folhas.forEach((f, i) => {
        const cima = folhas[i - 1], baixo = folhas[i + 1];
        const passa = (o) => (o ? Math.sin(Math.PI * limitar(o.u.t.value, 0, 1)) : 0);
        f.frente.uniforms.sombra.value = passa(cima);
        f.verso.uniforms.sombra.value = passa(baixo);
      });
      const primeira = limitar(folhas[0].t.x, 0, 1), ultima = limitar(folhas[N - 1].t.x, 0, 1);
      const aberto = primeira - ultima;
      vivo = mola(centro, -0.5 + primeira * 0.5 + ultima * 0.5, dt, 90, 17) || vivo;
      vivo = mola(zoom, aberto, dt, 60, 14) || vivo;
      vivo = mola(inclX, alvoX, dt, 40, 10) || vivo;
      vivo = mola(inclY, alvoY, dt, 40, 10) || vivo;
      livro.position.set(centro.x + (retrato ? 0 : 0.2 * limitar(zoom.x, 0, 1)), 0, 0); // no PC, aberto, sai de cima do título
      livro.rotation.set(-0.34 + 0.2 * zoom.x + inclX.x, inclY.x, mistura(-0.1, 0, zoom.x));
      enquadrar();
      return vivo || (!mexeu && !calmo);
    },
  });
  const { cena, camera, textura, acordar } = palco;

  function enquadrar() {
    const meia = Math.tan((camera.fov * Math.PI) / 360);
    const larg = mistura(retrato ? 1.24 : 1.5, retrato ? 2.16 : 2.72, limitar(zoom.x, 0, 1)), alt = 1.72;
    camera.position.set(0, 0, Math.max(alt / 2 / meia, larg / 2 / meia / camera.aspect));
    camera.updateMatrixWorld();
  }

  const geo = new PlaneGeometry(1, 1.5375, 40, 12);
  FACES.forEach((par, i) => {
    const u = { t: { value: 0 }, z: { value: 0 }, dobra: { value: 1 } };
    const face = (url, lado) => {
      const m = new ShaderMaterial({ vertexShader: vertice, fragmentShader: fragmento, side: lado > 0 ? FrontSide : BackSide, uniforms: { ...u, lado: { value: lado }, mapa: { value: null }, pronto: { value: 0 }, sombra: { value: 0 } } });
      const malha = new Mesh(geo, m); malha.frustumCulled = false; livro.add(malha);
      return [m, () => textura(url).then((t) => { m.uniforms.mapa.value = t; m.uniforms.pronto.value = 1; acordar(); })];
    };
    const [frente, cf] = face(par[0], 1), [verso, cv] = face(par[1], -1);
    folhas.push({ u, frente, verso, carregar: [cf, cv], t: { x: 0, v: 0 }, alvo: 0 });
  });
  cena.add(livro);

  const viradas = () => folhas.filter((f) => f.alvo === 1).length;
  function ir(n) {
    mexeu = true;
    n = limitar(n, 0, N);
    folhas.forEach((f, i) => { f.alvo = i < n ? 1 : 0; });
    aoVirar?.(n, N); acordar();
  }
  const largura = () => canvas.clientWidth * (retrato ? 0.8 : 0.42);
  arrastar(canvas, {
    inicio() { mexeu = true; arrastando = { i: -1 }; acordar(); },
    move(dx) {
      if (arrastando.i < 0) {
        const n = viradas(), i = dx < 0 ? n : n - 1;
        if (i < 0 || i >= N) return;
        arrastando = { i, de: folhas[i].alvo };
      }
      const f = folhas[arrastando.i], x = limitar(arrastando.de - dx / largura(), 0, 1);
      f.t.v = 0; f.t.x += (x - f.t.x) * 0.55; acordar();
    },
    fim(v) {
      const { i } = arrastando; arrastando = null;
      if (i < 0) return acordar();
      const f = folhas[i];
      f.t.v = limitar(-v / largura(), -6, 6);
      const passou = f.t.x - (v / largura()) * 0.18 > 0.5;
      ir(passou ? i + 1 : i);
    },
    toque(e) {
      const r = canvas.getBoundingClientRect(), n = viradas();
      ir(n && e.clientX - r.left < r.width * 0.42 ? n - 1 : n + 1);
    },
  });
  if (matchMedia('(hover:hover)').matches) {
    addEventListener('pointermove', (e) => { alvoY = (e.clientX / innerWidth - 0.5) * 0.36; alvoX = (e.clientY / innerHeight - 0.5) * 0.2; acordar(); }, { passive: true });
  }
  addEventListener('scroll', () => { abertura = limitar(scrollY / (innerHeight * 0.6), 0, 1); acordar(); }, { passive: true });

  return {
    ir, avancar: () => ir(viradas() + 1), voltar: () => ir(viradas() - 1),
    pronto: folhas[0].carregar[0]().then(() => { palco.medir(); folhas.flatMap((f) => f.carregar).slice(1).reduce((p, c) => p.then(c, c), Promise.resolve()); }),
  };
}

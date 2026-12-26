import './estilo.css';
import PAGINA from './baloes.json';
import HQS from './hqs.json';

const recortes = import.meta.glob('./arte/balao*.webp', { eager: true, import: 'default', query: '?url' });
const limitar = (v, a, b) => Math.min(b, Math.max(a, v));

const $ = (s) => document.querySelector(s);

/* Balão a balão */
{
  const pagina = $('#pagina'), lido = $('#lido'), { w: W, h: H, baloes } = PAGINA;
  const els = baloes.map((b, i) => {
    const im = new Image();
    im.className = 'b'; im.alt = ''; im.loading = 'lazy'; im.src = recortes[`./arte/balao${i + 1}.webp`];
    im.style.cssText = `left:${(b.x / W) * 100}%;top:${(b.y / H) * 100}%;width:${(b.w / W) * 100}%`;
    pagina.append(im);
    return im;
  });
  let passo = -1;
  const mostrar = (n) => {
    const focado = document.activeElement?.closest('.controles');
    passo = n; pagina.classList.add('mexeu');
    const vivo = n >= 0 && n < baloes.length;
    pagina.classList.toggle('lendo', vivo);
    els.forEach((el, i) => {
      const eu = i === n, b = baloes[i];
      el.classList.toggle('agora', eu);
      if (!eu) { el.style.transform = ''; return; }
      const k = Math.min((W * 0.92) / b.w, (H * 0.42) / b.h);
      const y = limitar(b.y + b.h / 2, (b.h * k) / 2 + H * 0.03, H * 0.97 - (b.h * k) / 2);
      el.style.transform = `translate(${((W / 2 - b.x - b.w / 2) / b.w) * 100}%, ${((y - b.y - b.h / 2) / b.h) * 100}%) scale(${k})`;
    });
    lido.textContent = vivo ? baloes[n].fala : '';
    $('#proximo').hidden = n >= baloes.length;
    $('#recomecar').hidden = n < baloes.length;
    if (focado) $(n >= baloes.length ? '#recomecar' : '#proximo').focus({ preventScroll: true });
  };
  const andar = (d) => mostrar(passo >= baloes.length ? 0 : Math.max(-1, passo + d));
  pagina.addEventListener('click', (e) => { const r = pagina.getBoundingClientRect(); andar(passo > 0 && e.clientX - r.left < r.width * 0.25 ? -1 : 1); });
  $('#proximo').addEventListener('click', () => { andar(1); const r = pagina.getBoundingClientRect(); if (r.top > innerHeight * 0.45) pagina.scrollIntoView({ block: 'center' }); });
  $('#recomecar').addEventListener('click', () => mostrar(0));
}

/* 3D: chega depois do texto. Sem WebGL, ficam a capa e a lista de títulos. */
const webgl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
if (webgl) {
  import('./gibi.js').then(async ({ montarGibi }) => {
    const el = $('#gibi'), dica = $('#dica'), [volta, vai] = el.querySelectorAll('button');
    const falas = ['Puxe a capa', 'Vire a página', 'Mais uma', 'Fim do número 1'];
    const g = montarGibi(el.querySelector('canvas'), {
      aoVirar(n, total) { dica.textContent = falas[n]; volta.setAttribute('aria-disabled', n === 0); vai.setAttribute('aria-disabled', n === total); },
      aoPerder(sumiu) { el.classList.toggle('vivo', !sumiu); },
    });
    volta.addEventListener('click', g.voltar); vai.addEventListener('click', g.avancar);
    await g.pronto; el.classList.add('vivo');
  }).catch(() => $('.folhear').remove());

  const caixa = $('#caixa');
  const espia = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    espia.disconnect();
    import('./caixa.js').then(({ montarCaixa }) => {
      const nome = caixa.querySelector('.nome');
      const c = montarCaixa(caixa.querySelector('canvas'), {
        aoTrocar(i) { nome.textContent = HQS[i].titulo; },
        aoPuxar(i) { nome.setAttribute('aria-pressed', i >= 0); },
      });
      for (const b of caixa.querySelectorAll('[data-caixa]')) b.addEventListener('click', c[b.dataset.caixa]);
    }).catch(() => caixa.remove());
  }, { rootMargin: '900px' });
  espia.observe(caixa);
} else {
  $('.folhear').remove(); $('#caixa').remove();
}

/* Lista de espera */
{
  const URL_LISTA = 'https://qilzvabibnfhjeidwgim.supabase.co/rest/v1/waitlist';
  const CHAVE = 'sb_publishable_3Ww9im_wSZbJIm0eq2C4lA_GNnzNNtF'; // pública de propósito: a tabela só aceita inclusão
  const form = $('#formulario'), campo = $('#email'), aviso = $('#aviso'), botao = form.querySelector('button');
  const falar = (t, erro) => { aviso.textContent = t; aviso.classList.toggle('erro', !!erro); campo.setAttribute('aria-invalid', !!erro); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = campo.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { falar('Confira o e-mail: falta alguma parte dele.', true); campo.focus(); return; }
    if (import.meta.env.VITE_PREVIA) { falar('Esta é a prévia. O e-mail só é guardado no site publicado.', true); return; }
    botao.disabled = true; falar('Enviando...');
    try {
      const r = await fetch(URL_LISTA, { method: 'POST', headers: { apikey: CHAVE, 'content-type': 'application/json', prefer: 'return=minimal' }, body: JSON.stringify({ email }) });
      if (!r.ok && r.status !== 409) throw new Error(r.status); // 409 = já estava na lista
      $('#cupom').classList.add('dentro');
      falar('Pronto. Quando abrir, o convite chega no seu e-mail.'); aviso.focus({ preventScroll: true });
    } catch { falar('Não deu pra enviar. Veja sua internet e tente de novo.', true); }
    botao.disabled = false;
  });
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getComic, updateComic, downloadComic, coverUrls, listComics, localComics, canEdit } from '../lib/library.js';
import { getCachedFile } from '../lib/cache.js';
import { openBook } from '../lib/formats.js';
import { getBubbles } from '../lib/bubbles.js';
import { bubbleSteps } from '../lib/readingOrder.js';
import { sharpJob, planSharp, closeSharp, sharpSupported } from '../lib/sharp.js';
import { guard } from '../lib/crashGuard.js';
import { panelZoom, nextPanel } from '../lib/panelView.js';
import { useReaderSettings } from '../lib/settings.js';
import { neighbors } from '../lib/neighbors.js';
import { comicPlace } from '../lib/order.js';
import { go, goShelf } from '../App.jsx';
import { openPaywall } from '../lib/pass.js';
import ReaderSettings from './ReaderSettings.jsx';
import BubbleLayer from './BubbleLayer.jsx';
import BubbleEditor from './BubbleEditor.jsx';
import PageCurl from './PageCurl.jsx';
import { IconBack, IconBubble, IconPanels, IconSliders, IconEdit } from './icons.jsx';
import Cover from './Cover.jsx';
import PageScrubber from './PageScrubber.jsx';
import TapGuide from './TapGuide.jsx';

const KEEP = 5; // páginas mantidas em memória ao redor da atual
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default function Reader({ comicId }) {
  const [settings, setSettings] = useReaderSettings();
  const [comic, setComic] = useState(null);
  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState({ step: 'Abrindo…', progress: null });
  const [error, setError] = useState(null);
  const [cover, setCover] = useState(null); // capa na tela de abertura
  const [page, setPage] = useState(0);
  const [urls, setUrls] = useState({});
  const [ui, setUi] = useState(false); // tela cheia: menus só aparecem com um toque no meio
  const [panel, setPanel] = useState(null); // 'settings' | null
  const [end, setEnd] = useState(false); // tela de fim
  const [editing, setEditing] = useState(false);
  const [editable, setEditable] = useState(false); // ajustar balões: só quem pode mudar a HQ
  useEffect(() => { if (comic) canEdit(comic).then(setEditable); }, [comic]);
  const [showGuide, setShowGuide] = useState(false); // guia das áreas de toque

  const rtl = (comic?.reading_dir || settings.direction) === 'rtl';
  const bubbleOn = settings.bubbleMode;
  const panelOn = settings.panelMode && !bubbleOn; // quadro a quadro
  const guided = bubbleOn || panelOn;
  const mode = guided ? 'paged' : settings.mode;
  const count = book?.pageCount || 0;

  // ---------- abrir a HQ ----------
  useEffect(() => {
    let alive = true;
    let opened = null;
    (async () => {
      try {
        let blob = await getCachedFile(comicId).catch(() => null);
        const row = await getComic(comicId, { saved: !!blob });
        if (!alive) return;
        setComic(row);
        coverUrls([row]).then((u) => alive && setCover(u[row.id])).catch(() => {});
        if (!blob) {
          setLoading({ step: 'Baixando…', progress: 0 });
          blob = await downloadComic(row, (p) => alive && setLoading({ step: 'Baixando…', progress: p }));
        }
        if (!alive) return;
        setLoading({ step: 'Preparando páginas…', progress: null });
        opened = await openBook(blob, row.format);
        if (!alive) { opened.close(); return; }
        setPage(clamp(row.finished ? 0 : row.current_page || 0, 0, opened.pageCount - 1));
        setBook(opened);
        if (row.page_count !== opened.pageCount) updateComic(row.id, { page_count: opened.pageCount }).catch(() => {});
      } catch (e) {
        if (alive && e.code === 'sem_passe') { openPaywall(comicId); goShelf(); return; } // o servidor barrou: ainda não pagou
        if (alive) setError(e.message || String(e));
      }
    })();
    return () => { alive = false; opened?.close(); };
  }, [comicId]);

  // ---------- páginas ao redor ----------
  useEffect(() => {
    if (!book || mode === 'scroll') return;
    let alive = true;
    for (const i of [page, page + 1, page - 1, page + 2]) {
      if (i < 0 || i >= count) continue;
      book.getPageUrl(i).then((u) => alive && u && setUrls((o) => (o[i] === u ? o : { ...o, [i]: u }))).catch(() => {});
    }
    book.trim(page, KEEP);
    setUrls((o) => {
      const n = {};
      for (const k in o) if (Math.abs(k - page) <= KEEP) n[k] = o[k];
      return n;
    });
    return () => { alive = false; };
  }, [book, page, mode, count]);

  // ---------- salvar progresso ----------
  useEffect(() => {
    if (!comic || !count) return;
    const t = setTimeout(() => {
      const finished = page >= count - 1 ? true : comic.finished && page !== 0 ? comic.finished : false;
      const patch = { current_page: page, last_read_at: new Date().toISOString(), finished };
      updateComic(comic.id, patch, comic).catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [page, comic, count]);

  // ---------- tela sempre ligada ----------
  useEffect(() => {
    if (!settings.keepAwake || !('wakeLock' in navigator)) return;
    let lock = null;
    const req = () => navigator.wakeLock.request('screen').then((l) => { lock = l; }).catch(() => {});
    req();
    const onVis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release().catch(() => {}); };
  }, [settings.keepAwake]);

  // ---------- virar página ----------
  const stageRef = useRef(null);
  const [drag, setDrag] = useState(0);
  const [anim, setAnim] = useState(false);
  const turning = useRef(false);
  const enterFromEnd = useRef(false);
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const [curl, setCurl] = useState(null); // {fold, under, p}: folha virando
  const curlRaf = useRef(0);

  // anima a folha de p0 até p1 e chama done no fim
  const animateCurl = useCallback((c, p1, ms, done) => {
    cancelAnimationFrame(curlRaf.current);
    const p0 = c.p, t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      const p = p0 + (p1 - p0) * ease(t);
      setCurl({ ...c, p });
      if (t < 1) curlRaf.current = requestAnimationFrame(step);
      else done();
    };
    curlRaf.current = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => cancelAnimationFrame(curlRaf.current), []);

  // HQ anterior e próxima na ordem de leitura (barra de baixo e tela de fim)
  const [nb, setNb] = useState({ prev: null, next: null });
  const [nextCover, setNextCover] = useState(null);
  useEffect(() => { if (end && nb.next) coverUrls([nb.next]).then((u) => setNextCover(u[nb.next.id])).catch(() => {}); }, [end, nb.next]);
  const comicKey = comic?.id;
  useEffect(() => {
    if (!comicKey) return;
    let alive = true;
    localComics().then((l) => l || listComics()).then((all) => { if (alive) setNb(neighbors(all, comic)); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comicKey]);

  const finishBook = useCallback(() => { setEnd(true); }, []);

  const turn = useCallback((delta, fromEnd = false) => {
    if (turning.current) return;
    const target = page + delta;
    if (target >= count) { finishBook(); return; }
    if (target < 0) return;
    enterFromEnd.current = fromEnd;
    setZoom({ s: 1, x: 0, y: 0 });
    if (settings.animation === 'curl' && mode === 'paged' && urls[page] && urls[target]) {
      turning.current = true;
      const c = delta > 0 ? { fold: page, under: target, p: 0 } : { fold: target, under: page, p: 1 };
      setCurl(c);
      animateCurl(c, delta > 0 ? 1 : 0, 480, () => {
        setPage(target);
        setCurl(null);
        turning.current = false;
      });
    } else if (settings.animation === 'slide' && mode === 'paged') {
      const W = stageRef.current?.clientWidth || innerWidth;
      turning.current = true;
      setAnim(true);
      setDrag(-delta * (rtl ? -1 : 1) * W);
      setTimeout(() => {
        setAnim(false);
        setDrag(0);
        setPage(target);
        turning.current = false;
      }, 230);
    } else {
      setPage(target);
    }
  }, [page, count, settings.animation, mode, rtl, finishBook, urls, animateCurl]);

  const jump = (p) => { setZoom({ s: 1, x: 0, y: 0 }); setPage(clamp(p, 0, count - 1)); };

  // ---------- balões ----------
  const [bubbles, setBubbles] = useState(null); // {page, boxes, panels} | null
  const [bIdx, setBIdx] = useState(-1); // índice do passo (um balão ou uma fala encadeada)
  const together = settings.bubbleTogether;
  const steps = useMemo(() => (bubbles ? bubbleSteps(bubbles.boxes, together) : []), [bubbles, together]);
  const [bubbleBusy, setBubbleBusy] = useState(false);
  const [peek, setPeek] = useState(null); // balão ampliado por toque, fora do modo balão
  const wantBubbles = guided || (settings.tapBubbleZoom && mode === 'paged');
  const [nextBubbles, setNextBubbles] = useState(null); // balões da página seguinte
  const sharpOn = settings.bubbleSharp && sharpSupported() && wantBubbles && !panelOn;
  useEffect(() => { setPeek(null); }, [page, guided]);
  useEffect(() => {
    if (!wantBubbles || !book || !comic) { setBubbles(null); return; }
    let alive = true;
    setBubbleBusy(guided);
    setBubbles(null);
    // fora do modo balão, procura sem pressa (não atrapalha virar a página)
    let waitT, nextT;
    const wait = guided ? Promise.resolve() : new Promise((r) => { waitT = setTimeout(r, 1200); });
    wait.then(() => alive && getBubbles(comic.id, page, () => book.getPageBlob(page), rtl))
      .then((r) => {
        if (!alive || !r) return;
        setBubbles({ page, ...r });
        const first = settings.bubbleShowPageFirst ? -1 : 0;
        const ns = bubbleSteps(r.boxes, together).length;
        setBIdx(enterFromEnd.current ? ns - 1 : Math.min(first, ns - 1));
        const np = Math.max(1, r.panels?.length || 0);
        setPIdx(enterFromEnd.current ? np - 1 : first);
        enterFromEnd.current = false;
      })
      .catch(() => alive && setBubbles({ page, boxes: [], panels: [] }))
      .finally(() => alive && setBubbleBusy(false));
    // adianta a próxima página (fora do modo balão, só para a versão nítida, e sem pressa)
    setNextBubbles(null);
    if ((guided || sharpOn) && page + 1 < count) {
      nextT = setTimeout(() => wait
        .then(() => alive && getBubbles(comic.id, page + 1, () => book.getPageBlob(page + 1), rtl))
        .then((r) => alive && r && setNextBubbles({ page: page + 1, ...r }))
        .catch(() => {}), guided ? 400 : 2500);
    }
    return () => { alive = false; clearTimeout(waitT); clearTimeout(nextT); };
  }, [wantBubbles, guided, book, comic, page, rtl, count, settings.bubbleShowPageFirst, together, sharpOn]);

  // ---------- balões nítidos, prontos antes do toque ----------
  // ordem: o que está na tela, os próximos, a página seguinte e, por fim, os que já passaram
  const jobFor = (i, list) => (sharpOn && urls[i] ? sharpJob(urls[i], list, settings.bubbleZoom, settings.fit) : null);
  const peekStep = peek != null ? steps.find((st) => st.includes(peek)) || [peek] : null;
  useEffect(() => {
    if (!sharpOn) { closeSharp(); return; }
    const here = bubbles?.page === page ? steps.map((st) => jobFor(page, st.map((i) => bubbles.boxes[i]))) : [];
    const cur = bubbleOn ? bIdx : peekStep ? steps.indexOf(peekStep) : -1;
    const open = cur >= 0 && cur < here.length;
    const after = nextBubbles?.page === page + 1
      ? bubbleSteps(nextBubbles.boxes, together).map((st) => jobFor(page + 1, st.map((i) => nextBubbles.boxes[i]))) : [];
    const from = Math.max(0, cur);
    planSharp([...here.slice(from), ...after, ...here.slice(0, from).reverse()].filter(Boolean), open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharpOn, bubbles, nextBubbles, steps, together, page, urls[page], urls[page + 1], bubbleOn, bIdx, peek, settings.bubbleZoom, settings.fit]);
  useEffect(() => closeSharp, []);
  useEffect(() => (sharpOn && book ? guard() : undefined), [sharpOn, book]);

  const bubbleStep = useCallback((dir) => {
    if (bubbleBusy || !bubbles) return;
    const n = steps.length;
    const min = settings.bubbleShowPageFirst ? -1 : 0;
    if (dir > 0) {
      if (bIdx < n - 1) setBIdx(bIdx + 1);
      else turn(1);
    } else {
      if (bIdx > min && n) setBIdx(bIdx - 1);
      else turn(-1, true);
    }
  }, [bubbleBusy, bubbles, steps, bIdx, settings.bubbleShowPageFirst, turn]);

  // ---------- gestos ----------
  const g = useRef({ pointers: new Map() });
  const lastTap = useRef({ t: 0, x: 0, y: 0, timer: null });
  const live = useRef({});

  const clampZoom = (z) => {
    const el = stageRef.current; if (!el) return z;
    const W = el.clientWidth, H = el.clientHeight;
    const s = clamp(z.s, 1, 5);
    return { s, x: clamp(z.x, W - W * s, 0), y: clamp(z.y, H - H * s, 0) };
  };

  const handleTap = (x, y) => {
    const L = live.current;
    const W = stageRef.current.clientWidth;
    let zone = x < W * 0.3 ? 'left' : x > W * 0.7 ? 'right' : 'center';
    if (L.settings.invertTap && zone !== 'center') zone = zone === 'left' ? 'right' : 'left';
    const forward = (zone === 'right') !== L.rtl; // em mangá, a esquerda avança

    if (L.ui) { setUi(false); return; } // com menus abertos, o toque só fecha os menus
    if (L.peek != null) { setPeek(null); return; } // balão ampliado: o toque fecha
    // a faixa de cima (no meio) sempre abre os menus, mesmo em cima de um balão
    if (zone === 'center' && y < stageRef.current.clientHeight * 0.15) { setUi(true); return; }
    if (L.guided) {
      const dir = zone !== 'center' && !forward ? -1 : 1;
      L.bubbleOn ? L.bubbleStep(dir) : L.panelStep(dir);
      return;
    }
    // tocou em cima de um balão? amplia ele (a faixa de 10% de cada borda continua virando a página)
    const hit = hitBubble(x, y, W);
    if (zone === 'center' || hit >= 0 || !L.settings.tapTurn || L.mode === 'scroll') {
      const single = () => (hit >= 0 ? setPeek(hit) : setUi((u) => !u));
      if (L.settings.doubleTapZoom && L.mode === 'paged') {
        const lt = lastTap.current;
        if (Date.now() - lt.t < 280 && Math.hypot(x - lt.x, y - lt.y) < 40) {
          clearTimeout(lt.timer); lt.t = 0;
          setZoom((z) => (z.s > 1 ? { s: 1, x: 0, y: 0 } : clampZoom({ s: 2.5, x: x - x * 2.5, y: y - y * 2.5 })));
          return;
        }
        lt.t = Date.now(); lt.x = x; lt.y = y;
        lt.timer = setTimeout(single, 280);
        return;
      }
      single();
      return;
    }
    setUi(false);
    L.turn(forward ? 1 : -1);
  };

  function hitBubble(x, y, W) {
    const L = live.current;
    if (L.guided || !L.settings.tapBubbleZoom || L.mode !== 'paged' || L.zoom.s > 1) return -1;
    if (!L.bubbles || L.bubbles.page !== L.page || !L.imgRect) return -1;
    if (x < W * 0.1 || x > W * 0.9) return -1;
    const st = stageRef.current.getBoundingClientRect();
    const r = L.imgRect;
    const nx = (x + st.left - r.left) / r.width, ny = (y + st.top - r.top) / r.height;
    const e = 0.012;
    let best = -1, bestA = Infinity;
    L.bubbles.boxes.forEach((b, i) => {
      if (nx >= b.x - e && nx <= b.x + b.w + e && ny >= b.y - e && ny <= b.y + b.h + e && b.w * b.h < bestA) { best = i; bestA = b.w * b.h; }
    });
    return best;
  }

  const onPointerDown = (e) => {
    if (editing) return;
    const st = g.current;
    const rect = stageRef.current.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    st.pointers.set(e.pointerId, p);
    if (st.pointers.size === 1) {
      st.start = { ...p, t: performance.now() };
      st.moved = false; st.dragging = false; st.zoom0 = live.current.zoom; st.long = false;
      clearTimeout(st.longTimer);
      st.longTimer = setTimeout(() => { if (!st.moved && st.pointers.size === 1) { st.long = true; setUi((u) => !u); } }, 550);
    } else if (st.pointers.size === 2 && live.current.mode === 'paged' && !live.current.guided) {
      const [a, b] = [...st.pointers.values()];
      st.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, z: live.current.zoom };
      st.dragging = false; st.moved = true; setDrag(0);
    }
  };

  const onPointerMove = (e) => {
    const st = g.current;
    if (!st.pointers.has(e.pointerId)) return;
    const rect = stageRef.current.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    st.pointers.set(e.pointerId, p);
    const L = live.current;
    if (st.pinch && st.pointers.size === 2) {
      const [a, b] = [...st.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const z0 = st.pinch.z;
      const s = clamp(z0.s * (d / st.pinch.d), 1, 5);
      const k = s / z0.s;
      setZoom(clampZoom({ s, x: cx - (st.pinch.cx - z0.x) * k, y: cy - (st.pinch.cy - z0.y) * k }));
      return;
    }
    const dx = p.x - st.start.x, dy = p.y - st.start.y;
    if (!st.moved && Math.hypot(dx, dy) > 10) { st.moved = true; clearTimeout(st.longTimer); }
    if (!st.moved) return;
    if (L.zoom.s > 1 && !L.guided) {
      setZoom(clampZoom({ s: st.zoom0.s, x: st.zoom0.x + dx, y: st.zoom0.y + dy }));
      return;
    }
    if (L.mode === 'paged' && L.settings.swipeTurn && !L.guided) {
      if (!st.dragging && Math.abs(dx) > Math.abs(dy) * 1.2) st.dragging = true;
      if (st.dragging) {
        const forwardDrag = (dx < 0) !== L.rtl;
        const atEdge = (forwardDrag && L.page >= L.count - 1) || (!forwardDrag && L.page <= 0);
        if (L.settings.animation === 'curl') {
          if (atEdge || turning.current) return;
          const W = stageRef.current.clientWidth;
          const k = Math.min(1, Math.abs(dx) / (W * 0.85));
          setCurl(forwardDrag ? { fold: L.page, under: L.page + 1, p: k } : { fold: L.page - 1, under: L.page, p: 1 - k });
          return;
        }
        setDrag(atEdge ? dx * 0.3 : dx);
      }
    }
  };

  const onPointerUp = (e) => {
    const st = g.current;
    if (!st.pointers.has(e.pointerId)) return;
    const rect = stageRef.current.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    st.pointers.delete(e.pointerId);
    clearTimeout(st.longTimer);
    if (st.long) { st.long = false; return; }
    if (st.pinch) { if (st.pointers.size === 0) st.pinch = null; return; }
    if (st.pointers.size) return;
    const L = live.current;
    if (st.dragging) {
      const dx = p.x - st.start.x;
      const v = dx / (performance.now() - st.start.t);
      const W = stageRef.current.clientWidth;
      if (Math.abs(dx) > W * 0.18 || Math.abs(v) > 0.45) {
        const forward = (dx < 0) !== L.rtl;
        const target = L.page + (forward ? 1 : -1);
        if (target >= 0 && target < L.count && L.settings.animation === 'curl') {
          if (turning.current) return;
          turning.current = true;
          const c = L.curl || (forward ? { fold: L.page, under: target, p: 0 } : { fold: target, under: L.page, p: 1 });
          animateCurl(c, forward ? 1 : 0, 320, () => { setPage(target); setCurl(null); setZoom({ s: 1, x: 0, y: 0 }); turning.current = false; });
          return;
        }
        if (target >= 0 && target < L.count) {
          turning.current = true;
          setAnim(true);
          setDrag((dx < 0 ? -1 : 1) * W);
          setTimeout(() => { setAnim(false); setDrag(0); setPage(target); setZoom({ s: 1, x: 0, y: 0 }); turning.current = false; }, 200);
          return;
        }
        if (target >= L.count) { setCurl(null); setAnim(true); setDrag(0); setTimeout(() => setAnim(false), 200); finishBook(); return; }
      }
      if (L.curl && !turning.current) {
        // não virou: a folha volta a deitar
        const forward = L.curl.fold === L.page;
        turning.current = true;
        animateCurl(L.curl, forward ? 0 : 1, 260, () => { setCurl(null); turning.current = false; });
        return;
      }
      setAnim(true); setDrag(0); setTimeout(() => setAnim(false), 200);
      return;
    }
    if (!st.moved && performance.now() - st.start.t < 500) handleTap(p.x, p.y);
  };
  const onPointerCancel = (e) => {
    const st = g.current;
    st.pointers.delete(e.pointerId);
    if (st.dragging) {
      st.dragging = false;
      const c = live.current.curl;
      if (c && !turning.current) { turning.current = true; animateCurl(c, c.fold === live.current.page ? 0 : 1, 260, () => { setCurl(null); turning.current = false; }); }
      else { setAnim(true); setDrag(0); setTimeout(() => setAnim(false), 200); }
    }
    st.pinch = null;
  };

  // teclado (iPad / computador)
  useEffect(() => {
    const onKey = (e) => {
      const L = live.current;
      const step = L.bubbleOn ? L.bubbleStep : L.guided ? L.panelStep : L.turn;
      if (e.key === 'ArrowRight' || e.key === ' ') step(L.rtl ? -1 : 1);
      else if (e.key === 'ArrowLeft') step(L.rtl ? 1 : -1);
      else if (e.key === 'Escape') goShelf();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  // ---------- imagem atual (para posicionar os balões) ----------
  const imgRefs = useRef({});
  const [imgRect, setImgRect] = useState(null);
  const measure = useCallback(() => {
    const el = imgRefs.current[page];
    if (el && el.naturalWidth) setImgRect(el.getBoundingClientRect());
  }, [page]);
  useLayoutEffect(() => { measure(); }, [measure, urls, settings.fit, drag === 0, zoom.s === 1]);
  useEffect(() => { addEventListener('resize', measure); return () => removeEventListener('resize', measure); }, [measure]);

  // ---------- quadro a quadro ----------
  const [pIdx, setPIdx] = useState(-1); // -1 = página inteira
  const panels = useMemo(() => {
    const list = bubbles?.page === page ? bubbles.panels || [] : [];
    return list.length ? list : [{ x: 0, y: 0, w: 1, h: 1 }];
  }, [bubbles, page]);
  const panelStep = useCallback((dir) => {
    if (bubbleBusy || !bubbles) { if (!bubbleBusy) turn(dir, dir < 0); return; }
    const t = nextPanel(pIdx, panels.length, dir, settings.bubbleShowPageFirst);
    if (t == null) turn(dir, dir < 0);
    else setPIdx(t);
  }, [bubbleBusy, bubbles, panels, pIdx, settings.bubbleShowPageFirst, turn]);
  const [frame, setFrame] = useState(null); // quadro na tela (para escurecer o resto)
  useLayoutEffect(() => {
    if (!panelOn) { setFrame(null); return; }
    const el = imgRefs.current[page], st = stageRef.current;
    if (curl || !el || !st || !el.naturalWidth || bubbles?.page !== page || pIdx < 0 || !panels[pIdx]) {
      setFrame(null);
      if (!curl) setZoom((z) => (z.s === 1 && !z.x && !z.y ? z : { s: 1, x: 0, y: 0 }));
      return;
    }
    const base = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
    const z = panelZoom(panels[pIdx], base, st.clientWidth, st.clientHeight);
    setZoom({ s: z.s, x: z.x, y: z.y });
    setFrame(z.frame);
  }, [panelOn, page, pIdx, panels, bubbles, curl, imgRect]);
  // ao sair do modo, volta a página inteira
  useEffect(() => { if (!panelOn) setZoom({ s: 1, x: 0, y: 0 }); }, [panelOn]);

  // valores atuais para os gestos (handlers leem daqui)
  live.current = { page, count, settings, mode, rtl, zoom, bubbleOn, guided, turn, bubbleStep, panelStep, ui, bubbles, peek, imgRect, curl };

  // ---------- render ----------
  const bg = { black: '#000', gray: '#1d1d22', white: '#f4f4f4' }[settings.background];
  const title = comic?.title || '';
  const place = comic ? comicPlace(comic) : '';
  const light = Math.max(0.2, settings.brightness ?? 1);

  if (error) {
    return (
      <div className="reader-msg">
        <p className="err">{error}</p>
        <button className="btn" onClick={() => goShelf()}>Voltar para a estante</button>
      </div>
    );
  }
  if (!book) {
    return (
      <div className="reader-msg opening">
        <div className="opening-art" aria-hidden="true"><Cover src={cover} /></div>
        {cover ? <div className="comic-cover"><Cover src={cover} /></div> : <div className="spinner" />}
        {title && <h1>{title}</h1>}
        <p>{loading.step}{loading.progress != null ? ` ${Math.round(loading.progress * 100)}%` : ''}</p>
        <div className={'bar wide' + (loading.progress == null ? ' busy' : '')}><i style={{ width: loading.progress == null ? '30%' : Math.round(loading.progress * 100) + '%' }} /></div>
        <button className="btn ghost" onClick={() => goShelf()}>Cancelar</button>
      </div>
    );
  }

  const showBubble = bubbleOn && bubbles?.page === page && bIdx >= 0 && steps[bIdx] && imgRect && drag === 0 && !anim && !curl;
  const showPeek = !bubbleOn && peek != null && bubbles?.page === page && bubbles.boxes[peek] && imgRect && drag === 0 && !anim && !curl;

  return (
    <div className={`reader fit-${settings.fit}`} style={{ background: bg }}>
      {mode === 'scroll' ? (
        <ScrollView book={book} count={count} page={page} onPage={setPage} onTap={() => setUi((u) => !u)} fit={settings.fit} />
      ) : (
        <div
          ref={stageRef}
          className={'stage' + (zoom.s > 1 ? ' zoomed' : '') + (panelOn ? ' guided' : '')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        >
          {[page - 1, page, page + 1].filter((i) => i >= 0 && i < count).map((i) => {
            const off = (i - page) * (rtl ? -1 : 1);
            if (curl) return null;
            if (settings.animation !== 'slide' && i !== page && drag === 0) return null;
            const current = i === page;
            return (
              <div
                key={i}
                className={'slot' + (anim ? ' anim' : '') + (current && settings.animation === 'fade' ? ' fade' : '')}
                style={{ transform: `translate3d(calc(${off * 100}% + ${drag}px),0,0)` }}
              >
                <div className="zoomer" style={current ? { transform: `translate(${zoom.x}px,${zoom.y}px) scale(${zoom.s})` } : undefined}>
                  {urls[i] ? (
                    <img
                      ref={(el) => { imgRefs.current[i] = el; }}
                      src={urls[i]}
                      alt={`Página ${i + 1}`}
                      draggable={false}
                      onLoad={current ? measure : undefined}
                    />
                  ) : <div className="spinner" />}
                </div>
              </div>
            );
          })}
          {curl && (
            <PageCurl width={stageRef.current?.clientWidth || innerWidth} fold={urls[curl.fold]} under={urls[curl.under]} p={curl.p} rtl={rtl} />
          )}
        </div>
      )}

      {showBubble && (
        <BubbleLayer
          key={`${page}:${bIdx}`}
          src={urls[page]}
          rect={imgRect}
          boxes={steps[bIdx].map((i) => bubbles.boxes[i])}
          index={bIdx}
          total={steps.length}
          zoom={settings.bubbleZoom}
          dim={settings.bubbleDim}
          sharpKey={jobFor(page, steps[bIdx].map((i) => bubbles.boxes[i]))?.key}
        />
      )}
      {showPeek && (
        <BubbleLayer
          key={`peek:${page}:${peek}`}
          src={urls[page]}
          rect={imgRect}
          boxes={peekStep.map((i) => bubbles.boxes[i])}
          zoom={settings.bubbleZoom}
          dim={settings.bubbleDim * 0.85}
          sharpKey={jobFor(page, peekStep.map((i) => bubbles.boxes[i]))?.key}
          showCount={false}
        />
      )}
      {panelOn && frame && drag === 0 && !curl && (
        <>
          <div className="panel-frame" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height, '--panel-shade': bg }} aria-hidden="true" />
          <div className="bubble-count">{pIdx + 1} / {panels.length}</div>
        </>
      )}
      {guided && bubbleBusy && <div className="bubble-busy" aria-label={bubbleOn ? 'Procurando balões' : 'Procurando quadros'} />}
      {bubbleOn && !bubbleBusy && bubbles?.page === page && bubbles.boxes.length === 0 && ui && <div className="bubble-status">Nenhum balão nesta página</div>}

      {/* barras */}
      <div className={'reader-top' + (ui ? '' : ' hidden')}>
        <button className="icon-btn" onClick={() => goShelf()} aria-label="Voltar"><IconBack /></button>
        <div className="reader-title">
          <strong>{title}</strong>
          {place && <small>{place}</small>}
        </div>
        {bubbleOn && editable && <button className="icon-btn" onClick={() => setEditing(true)} aria-label="Editar balões"><IconEdit /></button>}
        <button className={'icon-btn' + (panelOn ? ' active' : '')} onClick={() => setSettings({ panelMode: !panelOn, bubbleMode: false })} aria-label="Ler quadro a quadro" aria-pressed={panelOn}><IconPanels /></button>
        <button className={'icon-btn' + (bubbleOn ? ' active' : '')} onClick={() => setSettings({ bubbleMode: !bubbleOn, panelMode: false })} aria-label="Modo balão a balão" aria-pressed={bubbleOn}><IconBubble /></button>
        <button className="icon-btn" onClick={() => setPanel('settings')} aria-label="Ajustes de leitura"><IconSliders /></button>
      </div>
      <PageScrubber
        hidden={!ui}
        page={page}
        count={count}
        rtl={rtl}
        book={book}
        prev={nb.prev}
        next={nb.next}
        onJump={jump}
      />
      {settings.warm > 0 && <div className="reader-light warm" style={{ opacity: settings.warm }} aria-hidden="true" />}
      {light < 1 && <div className="reader-light dim" style={{ opacity: 1 - light }} aria-hidden="true" />}
      {mode === 'paged' && !guided && (showGuide || !settings.tapGuideSeen) && (
        <TapGuide
          rtl={rtl}
          invert={settings.invertTap}
          tapTurn={settings.tapTurn}
          onClose={() => { setShowGuide(false); if (!settings.tapGuideSeen) setSettings({ tapGuideSeen: true }); }}
        />
      )}
      {!ui && settings.showPageNumber && <div className="page-pill">{page + 1} / {count}</div>}

      {panel === 'settings' && (
        <ReaderSettings
          settings={settings}
          set={setSettings}
          direction={rtl ? 'rtl' : 'ltr'}
          onDirection={(d) => { setComic((c) => ({ ...c, reading_dir: d })); updateComic(comic.id, { reading_dir: d }).catch(() => {}); }}
          onClose={() => setPanel(null)}
          onShowGuide={() => { setPanel(null); setUi(false); setShowGuide(true); }}
        />
      )}

      {editing && urls[page] && (
        <BubbleEditor
          comicId={comic.id}
          page={page}
          src={urls[page]}
          data={bubbles?.page === page ? bubbles : { boxes: [], panels: [] }}
          rtl={rtl}
          getBlob={() => book.getPageBlob(page)}
          onClose={(updated) => { setEditing(false); if (updated) { setBubbles({ page, ...updated }); setBIdx(settings.bubbleShowPageFirst ? -1 : 0); } }}
        />
      )}

      {end && (
        <div className="end-screen" onClick={() => setEnd(false)}>
          <div className="end-card" onClick={(e) => e.stopPropagation()}>
            <h2>Fim</h2>
            <p className="muted">Você terminou <strong>{title}</strong>.</p>
            {nb.next && (
              <>
                <div className="end-next">
                  {nextCover && <div className="comic-cover"><Cover src={nextCover} /></div>}
                  <div><small>A próxima é</small><strong>{nb.next.title}</strong></div>
                </div>
                <button className="btn primary block" onClick={() => go('/read/' + nb.next.id)}>Ler a próxima</button>
              </>
            )}
            <button className="btn block" onClick={() => goShelf()}>Voltar para a estante</button>
            <button className="btn ghost block" onClick={() => setEnd(false)}>Continuar aqui</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- rolagem vertical contínua ----------
function ScrollView({ book, count, page, onPage, onTap, fit }) {
  const ref = useRef(null);
  const [urls, setUrls] = useState({});
  const [ratios, setRatios] = useState({});
  const startPage = useRef(page);
  const tap = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current?.querySelector(`[data-i="${startPage.current}"]`);
    el?.scrollIntoView({ block: 'start' });
  }, []);

  useEffect(() => {
    const root = ref.current;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const i = Number(en.target.dataset.i);
        if (en.isIntersecting) {
          for (const j of [i, i + 1, i + 2]) {
            if (j < count) book.getPageUrl(j).then((u) => setUrls((o) => (o[j] ? o : { ...o, [j]: u }))).catch(() => {});
          }
        }
      }
    }, { root, rootMargin: '150% 0px' });
    const cur = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) onPage(Number(en.target.dataset.i));
    }, { root, rootMargin: '-45% 0px -45% 0px' });
    root.querySelectorAll('[data-i]').forEach((n) => { io.observe(n); cur.observe(n); });
    return () => { io.disconnect(); cur.disconnect(); };
  }, [book, count, onPage]);

  const items = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);
  return (
    <div
      ref={ref}
      className={'scroller fit-' + fit}
      onPointerDown={(e) => { tap.current = { x: e.clientX, y: e.clientY, t: Date.now() }; }}
      onPointerUp={(e) => { const t = tap.current; if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 8 && Date.now() - t.t < 350) onTap(); }}
    >
      {items.map((i) => (
        <div key={i} data-i={i} className="scroll-page" style={{ aspectRatio: urls[i] ? undefined : `1 / ${ratios[i] || 1.54}` }}>
          {urls[i] && <img src={urls[i]} alt={`Página ${i + 1}`} draggable={false} onLoad={(e) => { const im = e.currentTarget; setRatios((r) => ({ ...r, [i]: im.naturalHeight / im.naturalWidth })); }} />}
        </div>
      ))}
    </div>
  );
}

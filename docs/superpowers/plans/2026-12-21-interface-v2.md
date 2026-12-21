# Interface v2 (estante e leitor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar a Gibiteca com cara de app de leitura de verdade: estante mais visual e leitor com controles melhores.

**Architecture:** Mudanças só no front (Vite + React). Nada muda no Supabase. Lógica pura nova em `src/lib/` com teste em `node --test`; telas verificadas com o harness Playwright (`.harness/`, fora do git).

**Tech Stack:** React 19, CSS puro (`src/styles.css`), Node 22 `node:test`.

**Spec:** pedido do Vinicius no projeto (2026-12-21): "melhorias de interface pra ficar um aplicativo melhor, faça estudo de interfaces e layouts". Referências: Apple Books, Kindle, Mihon (ReaderPreferences: brilho, filtro de cor, guia de toque, transição de capítulo), Kavita (manga-reader: brilho, capítulo anterior/próximo, primeira/última página).

## Global Constraints

- Textos em português do Brasil.
- iPhone primeiro: alvos de toque ≥ 44 px, respeitar `env(safe-area-inset-*)`.
- Nenhuma dependência nova.
- Ajustes novos do leitor entram em `DEFAULT_READER` (`src/lib/settings.js`) sem trocar escolhas já salvas.

## Review Focus

- Coleção com uma HQ só, ou HQ sem coleção/série: anterior/próxima somem sem quebrar.
- HQ sem capa: hero e cartões usam o fundo padrão, sem imagem quebrada.
- Brilho em 0% não pode deixar a tela totalmente preta (mínimo 20% de luz).
- Guia de toque com "Inverter as laterais" e com mangá (rtl) mostra os lados certos.
- Arrastar a barra de páginas rápido não deve travar: a miniatura usa só páginas já abertas ou carrega sob demanda.

---

### Task 1: Vizinhas na ordem de leitura

**Files:** Create `src/lib/neighbors.js`, `tests/neighbors.test.js`; Modify `package.json` (script `test`).

**Interfaces:** Produces `neighbors(all: Comic[], comic: Comic) -> { prev: Comic|null, next: Comic|null }`. Coleção: ordem `byReadingOrder` dentro da mesma `collection`; sem coleção: mesma `series` (sem coleção) por `naturalCompare(issue)`; senão nulos.

- [ ] Teste: coleção com 3 → meio tem prev e next; primeira sem prev; HQ solta sem série → ambos null; série solta ordena "2" antes de "10".
- [ ] `node --test tests/` falha; implementar; passa; commit.
- [ ] `Reader.finishBook` passa a usar `neighbors`.

### Task 2: Leitor, barra de baixo e de cima

**Files:** Modify `src/components/Reader.jsx`, `src/styles.css`.

- [ ] Barra de cima: título + linha menor com "coleção › fase" (ou série).
- [ ] Barra de baixo: botões ‹ HQ anterior / próxima › (de `neighbors`), rótulo "Página X de Y · N%", slider.
- [ ] Ao arrastar o slider: balão com miniatura da página (via `book.getPageUrl`) acima do polegar; só troca a página ao soltar.

### Task 3: Brilho e luz quente

**Files:** Modify `src/lib/settings.js` (`brightness: 1`, `warm: 0`), `src/components/ReaderSettings.jsx`, `Reader.jsx`, `styles.css`.

- [ ] Camada `.reader-light` por cima da página (pointer-events none): preto com opacidade `1 - brightness` (brightness 0.2–1) e laranja `rgba(255,140,40, warm*0.35)` com mix-blend multiply.
- [ ] Sliders "Brilho" e "Luz quente" na seção nova "Tela".

### Task 4: Guia das áreas de toque

**Files:** Modify `settings.js` (`tapGuideSeen: false`), `Reader.jsx`, `ReaderSettings.jsx`, `styles.css`.

- [ ] Primeira vez no leitor (modo página): sobreposição com 3 colunas 30/40/30 rotuladas "Voltar", "Menu", "Avançar" (respeitando invertTap e rtl); qualquer toque fecha e grava `tapGuideSeen: true`.
- [ ] Botão "Mostrar áreas de toque" nos ajustes reabre.

### Task 5: Estante

**Files:** Modify `src/components/Library.jsx`, `ComicCard.jsx`, `styles.css`.

- [ ] Início: cartão grande "Continuar lendo" com a HQ lida por último (capa desfocada de fundo, capa, título, lugar, barra e botão "Continuar · pág X de Y"); as demais seguem na fileira.
- [ ] Capas: tirar o selo de formato (CBZ/PDF); "LIDA" vira um selo de check; manter "NOVA" e a posição na fase.
- [ ] Coleção: hero com capa desfocada de fundo, nome grande, 3 números (lidas, fases, faltam) e barra; capas em leque dentro da tela; botão continuar.
- [ ] Corrigir o aviso de `key` espalhada em `cardProps`.

### Task 6: Verificação e entrega

- [ ] `npm test` e `npm run build` passam.
- [ ] Harness: capturas antes/depois de início, coleção, fase, folha da HQ, leitor com menus, guia e luz quente.
- [ ] Revisão de código (skill code-review) e simplify; PR.

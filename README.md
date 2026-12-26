# HQverso 📚

Antes se chamava Gibiteca. O repositório, o bucket do R2, o projeto no Supabase e as chaves guardadas no aparelho (`gibiteca.*`) mantêm o nome antigo de propósito: trocar as chaves deslogaria o usuário e apagaria o que está salvo offline.

Leitor de HQs em PWA para instalar no iPhone, com estante e progresso salvos no Supabase.

## O que faz

- **Formatos:** CBZ, CBR (RAR 4 e 5), CB7, CBT e PDF. O formato real é detectado pelos bytes do arquivo, então `.cbr` que na verdade é zip também abre.
- **Estante:** capas geradas automaticamente, busca, filtros (lendo, não lidas, lidas, favoritas), agrupamento por série, "continuar lendo", edição de título/série/número/ano.
- **Leitura:**
  - página a página (toque nas laterais e/ou arrastar a folha, com animação de deslizar, esmaecer ou nenhuma) ou rolagem vertical contínua;
  - sentido ocidental ou mangá (por HQ), ajuste à tela, largura ou altura, fundo preto/cinza/branco;
  - zoom com pinça ou toque duplo, barra de páginas, tela sempre ligada;
  - progresso salvo sozinho e tela de fim com "ler a próxima" da série.
- **Balão a balão:** detecta os balões e recordatórios de cada página e, a cada toque, amplia o próximo na ordem de leitura (quadro a quadro, de cima para baixo, na direção da HQ). Toque na lateral de trás volta. A detecção usa um detector de texto por IA (2,4 MB, roda no próprio aparelho, sem servidor) e acha o balão em volta de cada texto: balões brancos, recordatórios coloridos, balões colados; onomatopeias grandes ficam de fora. Na primeira vez baixa ~6 MB (modelo + WebAssembly) e depois funciona offline; sem ele, usa a heurística antiga. Se a detecção errar, o botão ✎ abre um editor: arraste para marcar um balão, toque para apagar. As correções ficam salvas no Supabase.
- **Balões mais nítidos:** o balão ampliado abre na hora e ganha uma versão redesenhada por IA (Real-ESRGAN compacto, 1,2 MB), feita na placa de vídeo do aparelho (WebGPU, iOS 26 ou mais novo). Os balões da página e da próxima são preparados antes do toque. Se o leitor cair com ela ligada, ela se desliga sozinha. O botão fica nas configurações do leitor.
- **Offline:** toda HQ aberta fica guardada no aparelho (IndexedDB) e abre sem internet.

## Como funciona

| Parte | Tecnologia |
|---|---|
| App | React + Vite, PWA com `vite-plugin-pwa` |
| ZIP | `fflate` |
| RAR / 7z / TAR | `libarchive.js` (WebAssembly, roda num worker) |
| PDF | `pdf.js` |
| Balões | detector próprio em `src/workers/bubbles.worker.js` (regiões claras fechadas com texto dentro + corte de quadros pelas calhas) |
| Banco | Supabase: tabelas `comics` e `comic_bubbles` com RLS, bucket privado `comics` |
| Arquivos das HQs | Cloudflare R2 (10 GB grátis) via links assinados da Edge Function `supabase/functions/r2`; sem R2, caem no storage do Supabase (TUS, partes de 45 MB) |

O esquema do banco está em [`supabase/schema.sql`](supabase/schema.sql).

## Landing page

Fica em `site/` e sai em `dist/conheca`, então publica junto com o app em `/conheca/`. Para editar: `npm run dev:site`.

- **Artes:** capas e páginas de HQs da estante (Marvel), sem licença da editora. `site/src/arte` é gerada por `python3 site/arte-fonte/gerar.py <capas> <páginas> <telas do app>`; a posição dos balões sai em `site/src/baloes.json`.
- **Lista de espera:** tabela `waitlist` no Supabase. O site só consegue incluir; os e-mails se leem pelo painel (Table Editor).

## Rodar no computador

```bash
npm install
npm run dev
```

A URL e a chave publicável do projeto Supabase já estão em `src/lib/supabase.js`. Para usar outro projeto, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (veja `.env.example`).

## Publicar

O app é estático (`npm run build` gera `dist/`). Duas opções:

- **Vercel:** importe o repositório em vercel.com/new. Ele detecta o Vite sozinho.
- **GitHub Pages:** o workflow `.github/workflows/pages.yml` publica a cada push na `main`. Em Settings → Pages, escolha "GitHub Actions". (Pages em repositório privado exige plano pago do GitHub.)

No Supabase, em Authentication → URL Configuration, coloque a URL publicada em **Site URL** para o link de confirmação de e-mail voltar para o app.

## Instalar no iPhone

Abra o endereço publicado no **Safari** → botão **Compartilhar** → **Adicionar à Tela de Início**.

## Cloudflare R2

1. Na Cloudflare, ative o R2 e crie o bucket `gibiteca`.
2. No bucket, em Settings → CORS Policy, cole:
   ```json
   [{"AllowedOrigins":["https://viniciuslopes-dev1.github.io","http://localhost:5173"],"AllowedMethods":["GET","PUT"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
   ```
3. Em R2 → Manage API tokens, crie um token "Object Read & Write" só para esse bucket.
4. No Supabase, em Edge Functions → Secrets, crie `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (e `R2_BUCKET`, se o nome não for `gibiteca`).

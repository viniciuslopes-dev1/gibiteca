# Gibiteca 📚

Leitor de HQs em PWA para instalar no iPhone, com estante e progresso salvos no Supabase.

## O que faz

- **Formatos:** CBZ, CBR (RAR 4 e 5), CB7, CBT e PDF. O formato real é detectado pelos bytes do arquivo, então `.cbr` que na verdade é zip também abre.
- **Estante:** capas geradas automaticamente, busca, filtros (lendo, não lidas, lidas, favoritas), agrupamento por série, "continuar lendo", edição de título/série/número/ano.
- **Leitura:**
  - página a página (toque nas laterais e/ou arrastar a folha, com animação de deslizar, esmaecer ou nenhuma) ou rolagem vertical contínua;
  - sentido ocidental ou mangá (por HQ), ajuste à tela, largura ou altura, fundo preto/cinza/branco;
  - zoom com pinça ou toque duplo, barra de páginas, tela sempre ligada;
  - progresso salvo sozinho e tela de fim com "ler a próxima" da série.
- **Balão a balão:** detecta os balões e recordatórios de cada página e, a cada toque, amplia o próximo na ordem de leitura (quadro a quadro, de cima para baixo, na direção da HQ). Toque na lateral de trás volta. Se a detecção errar, o botão ✎ abre um editor: arraste para marcar um balão, toque para apagar. As correções ficam salvas no Supabase.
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
| Upload | TUS (retomável); arquivos acima de 45 MB vão em partes, por causa do limite de 50 MB por arquivo do plano grátis |

O esquema do banco está em [`supabase/schema.sql`](supabase/schema.sql).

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

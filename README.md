# HQverso 📚

Este é o repositório do app à venda. Em 30/12/2026 ele recebeu o código da cópia pessoal (`Hqversocopia`), que segue separada: nada é copiado de um para o outro sozinho.

O app antes se chamava Gibiteca. O projeto no Supabase, o nome do pacote e as chaves guardadas no aparelho (`gibiteca.*`) mantêm o nome antigo de propósito: trocá-las deslogaria o usuário e apagaria o que está salvo offline.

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
- **Offline:** o app abre sem internet com a última estante, as capas já vistas e as HQs baixadas. Segure uma capa para baixar a HQ, a fase ou a série inteira; segure uma pasta para baixar tudo dela. Toda HQ aberta também fica guardada (IndexedDB).
  - Os downloads vão um por vez, esperam a internet voltar e continuam na próxima abertura (`src/lib/downloadQueue.js`). No iPhone, só andam com o app aberto na tela.
  - Página, lidas, favoritas e balões corrigidos offline são enviados quando a conexão volta; se outro aparelho leu depois, vale a página de lá (`src/lib/progressLog.js`).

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

O app é estático (`npm run build` gera `dist/`):

- **App à venda:** o workflow do GitHub Pages publica em https://viniciuslopes-dev1.github.io/gibiteca/ a cada mudança na `main`. O que falta para vender está em [`docs/pagamento.md`](docs/pagamento.md).

No Supabase, em Authentication → URL Configuration, coloque a URL publicada em **Site URL** para o link de confirmação de e-mail voltar para o app.

## Instalar no celular

Ao abrir o site no navegador, uma telinha mostra os passos para Safari e Chrome conforme o aparelho. Fechada, ela volta em uma semana; "Já instalei" a tira de vez. Ela também abre por Configurações → Baixar o app. Os passos ficam em `src/components/InstallSheet.jsx`.

## Contas de clientes

- **Cadastro:** fechado até `app_config.signup_open` virar `true`. Enquanto isso, só entram os e-mails de `signup_allowlist`. Quem decide é o gatilho em `auth.users`, não o app.
- **Isolamento:** cada cliente só lê e grava as próprias linhas e arquivos. `library_members` dá leitura da estante de outra conta e só o servidor escreve nela.
- **Catálogo:** HQs com `comics.in_catalog` são lidas por todas as contas e só mudam pelas mãos de quem está em `admins` (só o servidor escreve nela). `comics.license` registra o direito de distribuir cada uma: as marcadas `sem_licenca` só aparecem para administradores.
- **Conta de teste sem e-mail:** Configurações → Abrir administração → Criar conta de teste.
- **Espaço:** `accounts.quota_bytes` (20 GB por padrão em `app_config`; nulo = sem limite). A função `r2` reserva o espaço antes de assinar o envio e confere o tamanho no R2 depois.
- **Apagar a conta:** a função `conta` cancela o Pix em aberto, apaga R2, capas, linhas e login. Uma exclusão interrompida é terminada sozinha nos envios seguintes de qualquer cliente.
- **Dados do cliente em tabela nova:** inclua a tabela em `EXPORT_TABLES` (`src/lib/account.js`).

Para abrir ao público, no painel do Supabase:

1. Authentication → SMTP: um serviço de e-mail próprio. O padrão do Supabase só entrega para a equipe do projeto.
2. Authentication → Email Templates: cole os arquivos de `supabase/templates/`. O app pede o código (`{{ .Token }}`), porque no iPhone o link abre fora do app instalado.
3. Authentication → URL Configuration: o endereço publicado em Site URL.
4. Authentication → Providers → Email: "Confirm email" e "Secure email change" ligados, senha mínima de 10.

Testes contra um Supabase local (precisa de Docker): `tests/integration/up.sh && npm run test:integration`.

## Pagamento e textos legais (só no app à venda)

- **Pagamento único:** quem não pagou, com ou sem conta, vê a estante e as capas, e a janela de pagamento aparece em cada ação e de minuto em minuto. Como ligar e testar está em [`docs/pagamento.md`](docs/pagamento.md).
- **Termos, privacidade, cookies e direitos autorais:** os textos ficam em `src/legal/*.md` e os dados do fornecedor em `src/legal/empresa.js`. Enquanto `EM_VIGOR` for `false`, as páginas aparecem como rascunho e o app não pede aceite.
- **O catálogo vendido só tem HQ com direito de distribuição.** O banco e a função `r2` escondem dos clientes as `sem_licenca`.

## Administração

Em Configurações → Abrir administração, só para quem está em `admins`. Quem barra é o banco: toda função `admin_*` passa por `admin_guard()`.

- **O que faz:** lista clientes, espaço e pagamentos; bloqueia conta; muda o limite; dá e tira acesso de administrador; responde pedidos sobre dados; cuida do catálogo; cria contas de teste.
- **O que não faz:** mostrar as HQs que o cliente enviou para a própria estante.
- **Na cópia pessoal** as telas são outras (`src/components/admin/CopyAdmin.jsx`): painel com o que falta arrumar; acervo, para editar várias HQs, mudar a ordem de uma fase, apagar e baixar uma planilha; usuários, para criar e apagar conta, dar senha nova, desconectar os aparelhos, bloquear, cancelar convite e ver quantas HQs cada pessoa leu, sem os títulos; e registro. No app à venda, as contas da cópia não aparecem.
- **Esses controles de conta na cópia**, menos bloquear, dependem da função `admin` e da migração `20261229050000_admin_copia_pessoas.sql`, publicadas nessa ordem. Sem a migração, eles aparecem desligados. Conta de administrador não muda por aí.
- **Mudanças em contas e pedidos** exigem senha digitada nos últimos 15 minutos.
- **Registro:** `admin_log` guarda quem fez o quê por 5 anos, sem e-mails. Ninguém altera pelo app nem pela chave do servidor.
- **Eventos de segurança:** `security_events` guarda por 6 meses exclusões e convites, e `access_logs`, quem abriu HQs e de qual IP. Só se leem pelo painel do Supabase.
- **Limite de pedidos:** `rate_limit_hit` conta por conta e por ação. Excluir e criar conta param se a contagem falhar; ler continua.
- **Conta bloqueada:** não lê, não baixa nem envia. As HQs já baixadas saem do aparelho assim que o app fala com o servidor. Aparelho que fica sem internet não sabe do bloqueio e continua lendo o que baixou até se conectar. Ainda baixa os próprios dados, faz pedidos, pede a devolução do pagamento e apaga a conta. Um link de download já entregue vale até uma hora.
- **Primeiro administrador num banco vazio:** a migração do catálogo só promove quem já tem HQs, então um banco novo começa sem nenhum. No SQL Editor do Supabase, libere o seu e-mail, crie a conta (pelo app ou em Authentication → Users) e promova. Os outros administradores saem da própria tela.

  ```sql
  insert into public.signup_allowlist (email) values (lower('voce@exemplo.com')) on conflict do nothing;
  -- depois de criar a conta e confirmar o e-mail:
  insert into public.admins (user_id) select id from auth.users where email = lower('voce@exemplo.com') and email_confirmed_at is not null;
  ```
- **Publicar:** a migração `20261226200000_admin.sql` precisa das de contas, mensalidade, catálogo, venda e cópia, e LGPD já aplicadas. Depois dela, as funções `r2`, `conta` e `admin`, e por fim o app. O teste `admin.test.js` também precisa de todas elas na pasta `supabase/migrations`.

## Cloudflare R2

1. Na Cloudflare, ative o R2 e crie o bucket `gibiteca`.
2. No bucket, em Settings → CORS Policy, cole:
   ```json
   [{"AllowedOrigins":["https://viniciuslopes-dev1.github.io","https://hqverso.vercel.app","http://localhost:5173"],"AllowedMethods":["GET","PUT"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
   ```
3. Em R2 → Manage API tokens, crie um token "Object Read & Write" só para esse bucket.
4. No Supabase, em Edge Functions → Secrets, crie `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (e `R2_BUCKET`, se o nome não for `gibiteca`).

### App à venda e cópia pessoal

O mesmo Supabase serve dois apps. O build deste repositório gera o app à venda; `VITE_APP=copia` geraria a cópia pessoal, que é publicada do outro repositório (`src/lib/appId.js`). A coluna `app` (`venda` ou `copia`) em `comics`, `uploads` e `accounts` diz de quem é cada coisa, e o servidor separa: cliente não vê HQ da cópia, conta da cópia não vê o catálogo de venda. Administradores entram nos dois. Mudança no banco ou nas funções vale para os dois.

Na cópia, só o administrador envia HQ; as outras contas só leem.

| | HQs | Segredos no Supabase | Bucket padrão |
|---|---|---|---|
| `venda` | catálogo e estantes dos clientes | `R2_APP_ACCOUNT_ID`, `R2_APP_ACCESS_KEY_ID`, `R2_APP_SECRET_ACCESS_KEY`, `R2_APP_BUCKET` | `hqverso` |
| `copia` | estante pessoal do dono | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | `gibiteca` |

- **Não troque os valores de `R2_*`**: as HQs antigas parariam de abrir.
- Sem os segredos `R2_APP_*`, o app à venda não aceita envios.
- Para cadastrar um e-mail só na cópia, rode no SQL Editor `select public.convidar_para_copia('email');`. A pessoa cria a conta na cópia e lê a estante do dono, sem enviar nem alterar.

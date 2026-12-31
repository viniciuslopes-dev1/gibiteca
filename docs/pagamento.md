# Pagamento único

Só no app à venda, que é o build normal deste repositório. Nasce **desligado** (`billing_settings.mode = 'off'`): sem janela e sem bloqueio. A cobrança passa pelo Asaas, por Pix ou cartão.

| Quem | Vê | Lê e envia |
|---|---|---|
| Visitante sem conta (só com a venda aberta) | Catálogo e capas | Não: cada ação abre a janela |
| Conta que não pagou | O mesmo, com a janela de pagar | Só as HQs que ela já tinha enviado |
| Conta que pagou | Tudo | Sim |
| Administrador e contas da cópia | Tudo | Sim, sem pagar |

A janela abre 5 segundos depois da estante, de novo 1 minuto depois de fechada, e em ler, baixar, favoritar, marcar como lida, recomeçar e enviar.

| Peça | Onde |
|---|---|
| Tabela, `my_pass()`, vitrine e bloqueio | `supabase/migrations/20261230035531_pagamento_unico.sql` |
| Regras | `supabase/functions/_shared/passe.js` |
| Ações do cliente | função `passe` |
| Avisos do Asaas | função `asaas-webhook` (publicar com `verify_jwt = false`) |
| Quem barra a leitura e o envio | função `r2` e `reserve_upload` |
| Tela | `src/components/Paywall.jsx`, `PurchaseSection.jsx`, `src/lib/pass.js` |

## O que o cliente recebe

O catálogo vendido só mostra HQ com direito de distribuição marcado na administração (com contrato, domínio público ou obra própria). As `sem_licenca` não aparecem na vitrine, não abrem e não têm link de download, mesmo para quem pagou.

## Publicar, nesta ordem

O Supabase é o mesmo da cópia pessoal: a migração e as funções `r2` e `conta` também atendem quem usa a cópia. Depois de publicar, abra uma HQ na cópia. Os arquivos ficam em buckets separados (`R2_*` e `R2_APP_*`).

1. Migração `20261230035531_pagamento_unico.sql`.
2. Funções `passe` (`verify_jwt = true`), `asaas-webhook`, `r2`, `conta` e `assinatura`.
3. O app à venda, num endereço próprio, com esse endereço em `APP_ORIGINS` e no CORS do R2.

## Testar sem dinheiro

1. Criar a conta em sandbox.asaas.com e gerar uma chave (`$aact_hmlg_…`).
2. No Supabase, em Edge Functions → Secrets: `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` (32 a 255 caracteres aleatórios, diferente da chave).
3. No Asaas, criar o webhook para `https://<projeto>.supabase.co/functions/v1/asaas-webhook`, com o mesmo token e os eventos de cobranças.
4. `update billing_settings set mode = 'test';` Só os administradores veem a janela, com o botão "Simular pagamento".

## Abrir a venda

- Dados do fornecedor em `src/legal/empresa.js`, textos revisados e `EM_VIGOR = true`.
- Conta do Asaas aprovada, com chave Pix cadastrada. Sem ela, o Asaas não gera o QR Code (visto na conta de teste em 30/12/2026).
- `ASAAS_API_KEY` de produção (`$aact_prod_…`) e o webhook criado também na conta de produção.
- Cadastro aberto (`app_config.signup_open`) e e-mail próprio. Sem isso, quem toca em "Criar conta e pagar" vê "O cadastro abre em breve".
- `update billing_settings set mode = 'on';`

## Ajustes e cuidados

```sql
update billing_settings set price_cents = 1990;  -- só para quem ainda não pagou
select user_id, attention from pass_purchases where attention is not null; -- precisa de uma pessoa; aparece também na administração
```

- A situação vem sempre da API do Asaas. O aviso e o app só dizem qual cobrança olhar.
- Um Pix vencido é apagado no Asaas. Se alguém pagar uma cobrança antiga mesmo assim, a conta é liberada ou a compra fica marcada para devolver.
- Devolução em até 7 dias em Minha conta. Se o Asaas falhar, o pedido fica registrado e pode ser repetido.
- A mensalidade antiga continua no banco, mas a função `assinatura` não aceita assinatura nova.

`npm test` cobre as regras. `supabase/tests/pagamento_unico.sql` cobre bloqueio e permissões, num Postgres vazio.

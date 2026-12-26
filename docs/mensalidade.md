# Mensalidade

A cobrança passa pelo Asaas (cartão e Pix, com Pix Automático quando a conta puder usar). Ela nasce **desligada**: ninguém vê a tela e ninguém é bloqueado.

| Peça | Onde |
|---|---|
| Tabelas, bloqueio e `my_billing()` | `supabase/migrations/20261226171000_mensalidade.sql` |
| Regras (assinar, cancelar, reembolsar, atraso) | `supabase/functions/_shared/billing.js` |
| Ações do cliente | Edge Function `assinatura` |
| Avisos do Asaas | Edge Function `asaas-webhook` (publicar com `verify_jwt = false`) |
| Tela | `src/components/SubscriptionSection.jsx` |

O bloqueio de envio está em `reserve_upload` (contas de clientes), que chama `has_active_subscription(uid)`.

## Ligar o modo de teste

1. Criar a conta em sandbox.asaas.com e gerar uma chave de API (`$aact_hmlg_…`).
2. No Supabase, em Edge Functions → Secrets: `ASAAS_API_KEY` (a chave) e `ASAAS_WEBHOOK_TOKEN` (32 a 255 caracteres aleatórios, diferente da chave).
3. Aplicar a migração e publicar as duas funções.
4. No Asaas, criar o webhook para `https://<projeto>.supabase.co/functions/v1/asaas-webhook`, envio sequencial, com o mesmo token e os eventos de cobranças e assinaturas.
5. `insert into billing_exempt (user_id) select id from auth.users where email = '…';` e `update billing_settings set mode = 'test';`

## Conferir no sandbox antes de cobrar de verdade

- Cartão digitado na página da primeira cobrança é usado sozinho nas seguintes (a documentação não diz isso com clareza).
- Pagar com outro cartão uma cobrança vencida troca o cartão das próximas.
- O primeiro QR Code oferece o Pix Automático, e cancelar no app encerra a autorização.
- Reembolso de Pix e de cartão.

## Antes de `mode = 'on'`

- A função `assinatura` precisa estar publicada: sem ela, apagar a conta não cancela a cobrança.
- As contas que usam a estante pessoal precisam estar em `billing_exempt`, senão perdem o envio de HQs.

## Ajustes

```sql
update billing_settings set price_cents = 1990, updated_at = now(); -- só para assinaturas novas
update billing_settings set grace_days = 10;                        -- tolerância no atraso
update billing_settings set mode = 'on';                            -- cobrança real; exige chave $aact_prod_
select id, status, attention from subscriptions where attention is not null; -- precisa de uma pessoa
```

## Testes

`npm test` cobre as regras. `supabase/tests/mensalidade.sql` cobre bloqueio e permissões, num Postgres vazio.

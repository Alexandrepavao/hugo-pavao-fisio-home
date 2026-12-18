# Encerramento da Sprint 02 — pendências fechadas (18/12/2026)

Migration **264** (aditiva; nada é apagado) + ajustes de tela e de teste. **Só Dev e preview; produção não foi alterada.**

| Pendência | O que foi feito | Evidência |
|---|---|---|
| Textos dos cartões **Conciliado** e **Faturado** | Saíram “Em breve / indisponível / Disponível na Sprint 02.7”. Os cartões leem a Conciliação: mostram o último mês com dado oficial da Meta (Conciliado) e o último mês com fatura importada (Faturado); sem dado, dizem “sem dados”. Link “Abrir a Conciliação”. | N72 (E2E) atualizado: `não contém “Em breve”`. |
| **Fuso** America/Sao_Paulo × ID 25 da Meta | Tabela `chat_meta_timezones` (ID 25 → `America/Sao_Paulo`, `TZ_AMERICA_SAO_PAULO`, fonte: lista oficial de IDs de fuso da Marketing API). A consulta à conta na Meta passa a marcar o fuso como “confirmado pela Meta” **só quando há correspondência**; ID sem correspondência nunca confirma. Botão “Confirmar o fuso” na aba Conta. | N80 · ENC-01 (6 verificações). |
| **Sincronização automática** de custos da Meta | Preparada e **DESLIGADA**: rota `POST /billing/auto-sync` (somente servidor, `x-cron-secret` = Segredo `CHAT_SYNC_SECRET`), funções de serviço `chat_meta_auto_*` (somente `service_role`), agendador `chat-meta-sync-hourly` (pg_cron, `17 * * * *`) que **não faz nada** sem (1) `auto_enabled` ligado pela organização (padrão desligado) e (2) URL/segredo no Vault. Só leitura na Meta; reaproveita a mesma leitura da sincronização manual (refatorada em `pricingSync`). | N80 · ENC-03 (17 verificações) + Vitest `hp-chat-auto-sync` (10) + os 25 testes antigos de `pricing-sync` continuam passando. |
| Histórico **sem cobrança** | Mensagens enviadas e entregues antes do livro de custos entram como **“custo desconhecido”** (valor NULO, `est_basis.historico = true`). R$ 0 continua só para gratuidade identificada (linhas já existentes não são tocadas). Idempotente; mensagem que falhou não gera custo. Em produção há 23 mensagens; as que ainda não têm linha serão registradas por `chat_cost_backfill_history()` (executada pela própria migration). | N80 · ENC-02 (7 verificações). |
| **N63** (teste do Meta Growth no Dev) | Agora **relativo ao estado inicial** (`n_base`, `done_base`): conta o que o teste cria, não o total da organização. Nenhum lead real foi tocado e nenhuma verificação foi enfraquecida (continua exigindo 1 novo, 1 duplicado, 4 concluídos, privacidade). | `N63`: **35 OK / 0 falha** (antes 33/2). |

## Estado de configuração (inalterado)
Orçamento R$ 500/mês · avisos internos ligados · conversão financeira desligada · e-mails reais desligados · somente administradores · sincronização automática **desligada**.

## Para ligar a sincronização automática (decisão futura, em produção)
1. Cadastrar o Segredo `CHAT_SYNC_SECRET` na função `hp-chat` (Supabase → Edge Functions → Secrets).
2. Criar no Vault `chat_sync_url` (URL da função + `/billing/auto-sync`) e `chat_sync_secret` (mesmo valor).
3. `update chat_meta_sync_settings set auto_enabled = true where org_id = …` (ou pela tela, quando exposta).
Reverter: `auto_enabled = false` (ou apagar os segredos do Vault).

## Reversão da 264
Aditiva. Para desfazer: `select cron.unschedule('chat-meta-sync-hourly')`; remover as funções `chat_meta_auto_*`, `chat_billing_timezone_*`, `chat_cost_backfill_history` e a tabela `chat_meta_timezones`; restaurar `chat_billing_meta_set` da migration 259. As linhas “desconhecido” históricas podem ser identificadas por `est_basis ->> 'historico' = 'true'`.

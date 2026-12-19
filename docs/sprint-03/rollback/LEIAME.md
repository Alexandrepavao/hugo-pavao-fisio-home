# Rollback da Sprint 03 (migrations 264 → 277)

Arquivos desta pasta, **todos testados** por `node supabase/tools/rollback-teste-s03.mjs` (transação descartável no Dev; relatório em `ultimo-relatorio-teste.txt`).

| Arquivo | O que faz | Apaga dados? |
|---|---|---|
| `A1-desativar-operacional.sql` | Desliga a captura de origem (CTWA), o identificador de clique e a sincronização automática da Meta; fecha (REVOKE) as RPCs da Central (inclusive as de notificações dos alertas, `biz_alert_sync/inbox/occurrences/…`). | **Não** — origens, toques, atribuições, custos, históricos e agentes permanecem. Não altera nenhuma função existente. |
| `A2-reativar-operacional.sql` | Devolve o acesso às RPCs. A captura e a sincronização **não** são religadas sozinhas. | Não |
| `rollback-destrutivo-277.sql` … `-264.sql` | Desfaz cada migration, **em ordem inversa**. | Sim (só o que a migration criou) — faça backup antes |
| `manifest.json` | Funções, tabelas, funções existentes alteradas, restrições e agendamentos de cada migration. | — |

## Funções EXISTENTES alteradas pela Sprint 03 (não só a 266)
| Migration | Objeto existente alterado | Como o rollback restaura | Prova |
|---|---|---|---|
| **264** | `public.chat_billing_meta_set(text,text)` (redefinida) | definição da migration 259 | md5 e permissões iguais às da **produção** |
| **264** | agendamento `chat-meta-sync-hourly` (pg_cron, novo) | `cron.unschedule` | agendamento ausente após o rollback |
| **264** | `chat_message_cost`: linhas “desconhecido/histórico” inseridas pelo preenchimento retroativo | apaga só as ainda marcadas `historico=true` sem valor | a linha de gratuidade (R$ 0) e as linhas reais não são tocadas |
| **266** | `private.chat_apply_message(chat_events)` (redefinida) | definição da migration 258 | md5 e permissões iguais às da **produção** |
| **273** | `public.chat_events_enqueue(jsonb)` (redefinida) | definição da migration 252 | md5 e permissões iguais às da **produção** |
| **273** | `private.chat_apply_message(chat_events)` (redefinida de novo) | definição da migration 266 (e depois a 258, pelo rollback da 266) | md5 do corpo igual ao arquivo |
| **275** | `public.biz_alerts(...)` e `public.biz_alert_rules()` (redefinidas) | definições da migration 271 | verificado pelo teste: o rollback restaura a 271 e remove `biz_alert_config*`, `private.biz_alerts_eval/biz_alert_cfg/biz_alert_catalog/biz_alert_text` |
| **276** | `public.biz_alert_config_get()` (redefinida: acrescenta `delivery`) e publicação `supabase_realtime` (entram `biz_alert_notifications` e `crm_tasks`; **em produção só havia** `chat_media`, `crm_conversation_participants`, `crm_conversations`, `crm_messages`) | definição da migration 275; `alter publication … drop table` das duas tabelas | verificado pelo teste: função sem `email_live` e publicação sem `crm_tasks`/notificações |
| **277** | `public.biz_creatives(...)` (redefinida: `delivery` por criativo e `meta_access`) | definição da migration 274 | verificado pelo teste: sem `meta_access`/`delivery` |
| 274, 275 e 276 | só criam objetos novos (a 276: 6 tabelas `biz_alert_*` e 12 funções) (`mkt_creatives`, `biz_creatives`, `biz_creative_detail`, `mkt_creatives_ingest`, `biz_alert_config`, `biz_alert_config_history`, funções `biz_alert_config_*`) | — | o rollback destrutivo apaga esses dados; o operacional (A1) só retira a exposição |
| **266** | `mkt_touches_kind_check` (aceita `click_to_whatsapp`) | restaura (`form`,`quiz`,`lead_ad`) | restrição e ausência de toques CTWA |

Não há outra função, coluna ou política existente alterada (a 276 e a 277 foram acrescentadas ao teste nesta rodada: OK=76/0; conferido por impressão digital de funções, colunas, índices, gatilhos, políticas, restrições e permissões antes/depois; 265, 267–272 e 274 só criam objetos novos).

## Rollback do 266 — efeito nos dados
Remove `chat_conversation_origin`, `biz_commercial_settings`, os toques `click_to_whatsapp` e as linhas de `mkt_attributions`, `mkt_sale_attributions` e `mkt_person_origin` que dependiam deles; `first_touch_id` de outras atribuições vira nulo (FK `set null`). Oportunidades afetadas podem ser recalculadas com a rotina existente `private.mkt_attribute_opportunity`.

## Edge Function `hp-chat`
O código do webhook (`referralOf`) **não** faz parte do banco: para reverter, republicar a versão anterior (v12 no momento da Sprint 02) com `node supabase/tools/chat-publicar-funcao.mjs` a partir do commit `cd0c7fd`.

## Como rodar
```powershell
node supabase/tools/rollback-teste-s03.mjs --gerar   # só gera o SQL
node supabase/tools/rollback-teste-s03.mjs           # executa no Dev (termina sempre em erro proposital: nada fica)
```

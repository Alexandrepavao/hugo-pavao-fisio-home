# Procedimento definitivo de publicação — Sprint 03 (NÃO EXECUTADO)

Estado conferido em 18/12/2026 (somente leitura): produção serve o commit `cd0c7fda29ac`; o banco de produção (`wfqkjrpqkaarpavjheoj`, 174 migrations registradas, a última `20261218153049`) **não tem nenhum objeto da Sprint 03**. **Nada foi publicado e a produção não foi alterada nesta rodada.** Este documento é o roteiro; cada etapa com efeito em produção só roda com a autorização do responsável.

## 1. Encadeamento das PRs
| PR | Base ← Cabeça | Conteúdo | Estado |
|---|---|---|---|
| #89 | `main` ← `fix/sprint-02-encerramento` | Encerramento da Sprint 02 (migration 264) | aberta, mesclável |
| #90 | `fix/sprint-02-encerramento` ← `feat/sprint-03-inteligencia-comercial` | Sprint 03 inteira (migrations **265–277**, funções de borda, Central, notificações, docs) | aberta, mesclável; #89 é ancestral |

Ordem obrigatória: **mesclar #89 → a base da #90 passa a ser `main` → mesclar #90**. Nunca o contrário.

## 2. Nenhum deploy intermediário do front pode ficar incompatível com o banco
- O GitHub App da Netlify conectado ao repositório publica só o site **`leafy-cascaron-325147`** (outra conta; não é o do HP). **Mesclar uma PR não publica nada em `hpfisioterapia.com.br`.** A produção só muda por `netlify deploy --prod` no site `hp-group-hub-producao`, a partir da `main`, normalmente pelo `promover`.
- Regra desta publicação: **o banco vem antes do front**. Em cada etapa o front só é implantado depois que as migrations daquela etapa estão aplicadas e conferidas. Se o front novo subisse antes do banco, o efeito seria só ausência (o sino não mostra alertas, a Central e os Criativos mostram erro de "função inexistente"); nenhum dado se perde, mas **isso não se faz**.
- O `promover` aplica as migrations pendentes **antes** do merge e do deploy (a ordem certa) e para se achar `DROP/TRUNCATE/DELETE`. A migration 275 tem um `delete from public.biz_alert_config …` **dentro do corpo de uma função** ("restaurar padrões"; não roda ao aplicar a migration). O responsável confirma explicitamente e usa-se `--aceito-destrutivo`.

## 3. Compatibilidade das migrations 264–277 com as versões atuais das funções de borda (conferido)
Funções de borda em produção: `hp-chat` (v11) e `marketing-ads`, do commit `cd0c7fd`. As 17 RPCs que elas chamam foram comparadas entre a **produção** e o **Dev após 264–277** (assinatura, retorno, `SECURITY DEFINER`, permissões):

- **16 idênticas, corpo inclusive**: `chat_events_drain`, `chat_media_mark/pending/quota_ok`, `chat_send_begin/accepted/failed`, `chat_templates_sync`, `mkt_accounts_upsert`, `mkt_connection_set_state`, `mkt_ingest_entities`, `mkt_ingest_metrics`, `mkt_run_start/heartbeat/finish`, `mkt_whoami`.
- **1 com o mesmo contrato e corpo novo**: `chat_events_enqueue(jsonb)` (migration 273: descarta o `referral` quando a captura está desligada; aceita payload sem `referral`, que é o que a `hp-chat` antiga envia). Permissões iguais (`service_role`).
- `private.chat_apply_message` (266 e 273) só lê colunas e tabelas novas **aditivas**; sem origem capturada o resultado é idêntico ao da produção (testes N82, N90 e os N7x da Sprint 02 passam sobre o esquema novo).
- Nenhuma migration 264–277 remove coluna, tabela ou função usada pelas funções antigas. **Recebimento e envio do WhatsApp não são afetados**: `webhook → chat_events_enqueue → chat_events_drain → chat_apply_message` e `chat_send_*` mantêm assinatura e comportamento.
- Ordem entre borda e banco: **migration 273 antes de publicar a `hp-chat` nova** (a nova envia `referral`); a `hp-chat` antiga funciona antes e depois da 273.

## 4. Passo a passo (cada passo só com autorização)
**A. Antes de tudo**
1. Confirmar que o responsável autorizou a publicação, a janela e o que fica **desligado** (§5).
2. `npm run backup:producao` (plano Free, sem backup automático); guardar o arquivo fora do Git.
3. Preview da #90 conferido no commit final (`npm run preview:publicar`) e regressão registrada em `homologacao-final.md`.
4. Leitura da produção (somente `select`): `version.json`, nº de migrations, hashes de `chat_billing_meta_set`, `chat_apply_message` e `chat_events_enqueue` (iguais aos do rollback) e a publicação Realtime (`chat_media`, `crm_conversation_participants`, `crm_conversations`, `crm_messages`).

**B. Etapa 1 — PR #89 (Sprint 02 encerrada)**
5. `node supabase/tools/promover.mjs --pr=89` (backup → migration 264 → merge → deploy da `main` → conferência). A 264 agenda `chat-meta-sync-hourly`, que só trabalha para organizações com `auto_enabled` ligado (padrão: desligado; `A1` desliga).
6. Homologar: Central de Atendimento abre; **uma mensagem recebida e uma enviada** pelo número oficial (celular do responsável).

**C. Etapa 2 — PR #90 (Sprint 03)**: migrations **265 → 277, uma a uma**, conferindo o projeto `wfqkjrpqkaarpavjheoj` antes de cada uma (todas aditivas ou redefinições de função; ver `rollback/LEIAME.md`).
7. 265–272 e 274 (criativos), 275 (configuração dos alertas), **276** (notificações; acrescenta `crm_tasks` e `biz_alert_notifications` à publicação Realtime) e **277** (estados dos criativos).
8. **273 antes** de publicar a `hp-chat` nova: `node supabase/tools/chat-publicar-funcao.mjs` (com a captura ainda desligada).
9. `promover --pr=90` (confere que não há pendência), deploy do front a partir da `main`, conferência no domínio.
10. `marketing-ads` só se for desejada a sincronização de criativos (§7); **não é necessária** para publicar.

**D. Homologação em produção (somente leitura; sem alterar campanha, pagamento ou mensagem)**
11. A Central de Inteligência abre nas 12 abas, com "sem dados" onde não há dado; a Biblioteca de criativos mostra "Não sincronizado" (esperado com a sincronização desligada).
12. Sino: o administrador vê "Alertas comerciais" depois da primeira avaliação; o comercial **não** vê. Nenhum e-mail sai.
13. Conferir `chat_events` sem erro novo e que a próxima mensagem recebida entra normalmente.

## 5. Mantido DESLIGADO na publicação
| Item | Padrão | Observação |
|---|---|---|
| `CHAT_CAPTURE_CTWA_ORIGIN` | desligada | também exige a chave por organização (`biz_commercial_settings`) |
| `CHAT_CAPTURE_CTWA_CLID` | desligada | exige validação jurídica registrada |
| `MKT_SYNC_CREATIVES` | desligada | só leitura; roteiro em `criativos-estados-e-homologacao-controlada.md` |
| Conversions API | desativada | nenhum dado de paciente vai à Meta |
| E-mail real dos alertas | desligado | chave por organização desligada; módulo sem rota nem cron; `BIZ_ALERT_MAIL_MODE` ausente (= `mock`) |
| Conversão automática em contas a pagar | desligada | custos de mensagens seguem como registro/estimativa |
| Avaliação agendada dos alertas (`pg_cron`) | **não criada** | a avaliação ocorre quando um administrador abre o Hub; cron só com autorização (§7) |

## 6. Variáveis e chaves
Nada novo é exigido para publicar. Para ligar depois, uma decisão por vez, sempre com teste (e-mails de teste só para `jan.darioush@yahoo.com.br`).

## 7. Opcionais pós-publicação (cada um precisa de autorização)
- **Cron da avaliação dos alertas** (a cada 30 min): `select cron.schedule('biz-alert-sync', '*/30 * * * *', $$select private.biz_alert_sync_all()$$);` — desfazer com `select cron.unschedule('biz-alert-sync');`. Só gera e atualiza ocorrências e notificações internas.
- **Sincronização de criativos**: roteiro controlado no documento dos criativos.
- **E-mail dos alertas**: ver `notificacoes-dos-alertas.md` (cinco condições).

## 8. Reversão
1. **Operacional, sem perder dados**: `docs/sprint-03/rollback/A1-desativar-operacional.sql` (desliga captura de origem e do identificador de clique, desliga a sincronização automática de custos da Meta e fecha as RPCs da Central **e as de notificação dos alertas**; religar com `A2`). Testado por `rollback-teste-s03.mjs`: **76 verificações, 0 falha** (transação descartável no Dev; relatório em `rollback/ultimo-relatorio-teste.txt`).
2. **Front**: voltar ao deploy anterior na Netlify (`hp-group-hub-producao`); o banco novo é compatível com o front antigo (só adiciona).
3. **Borda**: republicar a `hp-chat` anterior (`chat-publicar-funcao.mjs` a partir do commit `cd0c7fd`); o banco novo aceita o payload antigo.
4. **Destrutiva** (só com backup e autorização): `rollback-destrutivo-277.sql` → … → `-264.sql`, em ordem inversa; cada um restaura a função existente que redefiniu (hashes conferidos contra a produção).

## 9. O que fica de fora / depende de pessoas
Validação do `referral` com um anúncio de teste real; homologações 02.3–02.5 do celular do responsável; classificação do DRE "Tecnologia e comunicação"; oportunidades de produção sem atribuição (a retroatividade é opcional e só com autorização).

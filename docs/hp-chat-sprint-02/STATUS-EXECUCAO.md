# HP Chat · Sprint 02 — STATUS DE EXECUÇÃO (execução autônoma noturna, 18–19/12/2026)

Arquivo vivo: se a sessão for compactada ou interrompida, **continue a partir daqui**. Autorização do responsável (mensagem de 18/12/2026): desenvolver 02.6.1 → 02.7 **somente em Dev e preview**; produção, merge na `main`, e-mail real, WhatsApp real, DNS, HP Growth e dados existentes **não** são tocados. Produção só com autorização explícita.

## Regras da rodada (resumo)
Dev `fsvtzowcwhvwtluwrhnb` (nunca produção `wfqkjrpqkaarpavjheoj`) · migrations aditivas, conferindo o projeto antes · `media_auto_delete=false` · rollout `admins` · sem envio real · sem segredo no chat/Git · testes não são enfraquecidos · não apagar leads reais (divergência N63 fica como está, documentada).

## Estado das etapas

| Etapa | Branch / PR | Estado |
|---|---|---|
| 02.6.1 base de custos | `feat/hp-chat-02-6-1-custos` · [PR #83](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/83) | **pronta** (Dev + preview) · migration 259 |
| 02.6.2 Central completa | `feat/hp-chat-02-6-2-central` · [PR #84](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/84) | **pronta** · migration 260 · commit aef5087 |
| 02.6.3 orçamentos e alertas | `feat/hp-chat-02-6-3-orcamentos` · [PR #85](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/85) | **pronta** · migration 261 · commit 7fbc90e |
| 02.6.4 dados oficiais da Meta | `feat/hp-chat-02-6-4-meta` · [PR #86](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/86) | **pronta** · migration 262 · commit 2482b9d (dados reais indisponíveis no Dev; simulação identificada) |
| 02.7 conciliação financeira | `feat/hp-chat-02-7-conciliacao` · [PR #87](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/87) | **pronta** · migration 263 · commit 00197ba |

PRs empilhados (cada um sobre o anterior; o #83 é o único com base `main`). Ordem de publicação: #83 → #84 → #85 → #86 → #87, ou publicar a ponta (#87) de uma vez após mesclar a pilha. **Nada foi publicado em produção.**

## Próximo passo exato
Aguardar a decisão do responsável sobre publicar em produção (ver `relatorio-executivo-sprint-02.md`, seção Plano de publicação). Nenhuma etapa independente restante na Sprint 02. Sprint 03+ **não** iniciada.

## Testes (última rodada, 18–19/12/2026)
SQL no Dev: N57 88 · N57_site_heart 16 · N64 23 · N66 23 · N67 58 · N68 7 · N69 64 · N70 25 · N71 49 · N72 83 · N73 29 · N74 37 · N75 29 · **N76 75**, todos 0 falha. Vitest 36 arquivos / 465 testes. tsc limpo · ESLint 0 erros · build OK. E2E: N72 13/13, N77 8/8, N65+N66+N67+N68+N71 34/34.

## Auditoria: o que a 02.6.1 já entregou das etapas seguintes (não refazer)
- 02.6.2 (parcial): Visão geral com orçamento, hoje/ontem/mês/mês anterior/projeção/franquia, níveis estimado·classificado·conciliado·faturado, gráficos (dia, categoria, gratuitas×tarifadas), filtros período/unidade/atendente, detalhe por clique no dia, tabelas por atendente/unidade/lead/conversa, tarifas (vigentes/futuras/histórico/fontes), conta de cobrança.
- 02.6.3 (parcial): orçamento mensal R$ 500 editável com histórico e autor, alertas 50/75/90/100 únicos por mês e limite, destinatários configuráveis, banner no Hub, projeção com faixa.
- **Falta (a implementar):** abas Consumo/Mensagens/Orçamentos/Conciliação/Configurações; 7 e 30 dias, média diária, enviadas×entregues, custo médio por mensagem/atendimento; consumo por horário e dia da semana, acumulado × orçamento, comparação de períodos; período personalizado e filtros por número, categoria, tipo de cobrança, status, origem; extrato de mensagens e CSV; orçamento por unidade e por número; data de esgotamento, saldo médio diário, risco; rótulos dos alertas e preparação de e-mail (Resend, só mock); 02.6.4; 02.7.

## Regras oficiais da Meta conferidas em 18/12/2026 (páginas oficiais)
- Cobrança **por mensagem entregue**, por categoria e país; franquia de **1.000 mensagens de serviço por número por mês** desde 01/10/2026 00h (fuso da conta de mensagens); tabelas em **01/10/2026** e **01/01/2027** (esta confere com o banco: 28 tarifas do Brasil idênticas às planilhas, com SHA-256).
- Aviso de status `pricing`: `billable` (será descontinuado), `pricing_model` (PMP/CBP), `type` (`regular`, `free_customer_service`, `free_entry_point`, `free_group_customer_service`), `category` (`authentication`, **`authentication-international`** com hífen, `marketing`, `marketing_lite`, `referral_conversion`, `service`, `utility`, `group_*`), `subtype` (`free_tier`, `paid_exempt`). **Não há valor nem moeda.** Valores só no `pricing_analytics`.
- Correções feitas por isso: hífen → sublinhado na captura; `marketing_lite` usa a tarifa de marketing (a planilha diz que a tabela vale para o Lite); qualquer `type` `free_*` não é cobrado. Testes novos no N72 (83 OK) e no Vitest.
- `pricing_analytics`: `GET /{WABA_ID}?fields=pricing_analytics.start(UNIX).end(UNIX).granularity(DAILY|HALF_HOUR|MONTHLY)` com `dimensions` (COUNTRY, PHONE, PRICING_CATEGORY, PRICING_TYPE, TIER), `metric_types` (COST, VOLUME), `phone_numbers`, `country_codes`; COST na moeda da conta; histórico máximo de 1 ano. Permissão exata e fuso **não encontrados** nas páginas lidas → documentar como dependência a confirmar.

## Moeda e fuso da conta Meta (prioridade 3)
Dev **não tem** segredos de WhatsApp (só `META_*` do Meta Growth); a produção tem, mas a rota `/billing/sync` só existe depois da publicação da função e **não publico em produção**. Continua “assumida” (BRL, America/Sao_Paulo). Pendência do responsável: autorizar a publicação ou informar a moeda/fuso lidos no Meta Business.

## Auditoria do financeiro existente (para a 02.7) — resumo
- `finance_categories(kind, dre_classification)` plano simples, sem subcategoria; **não existe** “Tecnologia e comunicação”. `cost_centers` sem ligação a unidade e não usados nas telas.
- `payables`: `unit_id` obrigatório, `supplier` texto livre, `amount_cents bigint`, `competence_month`, status só `open|paid|cancelled` (**sem rascunho/aprovado**), sem chave de duplicidade, sem anexo. DRE (`dre_report`) lê **apenas `paid`** (caixa); `open` entra só em previsão.
- Permissão: `private.can_finance(unit)` (manager, ops_admin, unit_manager, finance); RLS por unidade; auditoria via `private.audit_row` (não cobre categorias/centros).
- Buckets privados com URL temporária (padrão `createSignedUrl`); não há bucket para documentos do financeiro.
- Decisão provisória para a 02.7: a proposta de lançamento fica em tabela própria da conciliação (**rascunho humano**), e só vira `payables` por RPC `security definer` idempotente depois de revisão, **no Dev**, com categoria nova “Tecnologia e comunicação”; nada de pagamento, nada na DRE de produção.

## Log
- 18/12 noite: PR #83 (02.6.1) aberto; preview publicado; N72 83 OK; Vitest 183 (funções); E2E N72 7/7.
- 19/12 madrugada: 02.6.2, 02.6.3, 02.6.4 e 02.7 concluídas no Dev; PRs #84–#87 abertos (empilhados); defeito achado pelo E2E da 02.7 e corrigido (política de apagar documento do bucket → `private.chat_doc_in_use`); lista de migrations para produção: 259–263 (ver relatório).

## HOMOLOGAÇÃO FINAL (18/12/2026) — concluída, aguardando autorização para publicar
Relatório: `relatorio-homologacao-final.md` · plano: `plano-publicacao-sprint-02.md` · auditoria financeira: `auditoria-financeira.md` · Meta/Resend: `auditoria-meta-e-resend.md` · Sprint 03 (só planejamento): `sprint-03-auditoria-e-planejamento.md` · capturas: `img-auditoria/` · rollback: `rollback/` (`node supabase/tools/rollback-teste.mjs`, 121 OK).
Correções desta rodada: migration 263 (permissão de `chat_fin_ok` e categoria sem classificação de DRE), notify usa `EMAIL_FROM`, testes N78/N79, limpeza dos E2E N77.
**Produção intacta. Próximo passo: o responsável autorizar a publicação (backup → migrations 259–263 → função hp-chat → `promover --pr=87` com base `main`).** Sprint 03 não iniciada.

## PUBLICADO EM PRODUÇÃO (18/12/2026) — Sprint 02 completa
Commit `cd0c7fd` · função hp-chat v12 · migrations 259–263 · deploy `6b25525fe51368b33158fc2d`. Relatório: `relatorio-publicacao-sprint-02.md`. Backup: `D:\Claude\backups-hp-group\2026-12-18-15-25-producao-core`. Meta real: moeda BRL confirmada, fuso id 25 (= America/Sao_Paulo pela lista oficial), `pricing_analytics` disponível.
Sprint 03: planejamento consolidado e maquete entregues (`sprint-03-auditoria-e-planejamento.md`, `maquete-inteligencia-comercial.html`); **não implementar até aprovação**.

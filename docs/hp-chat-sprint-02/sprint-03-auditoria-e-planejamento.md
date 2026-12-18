# Sprint 03 — Inteligência comercial integrada (auditoria aprofundada e planejamento)

**Somente planejamento. Nada da Sprint 03 foi implementado, nenhuma migration/função/tela foi criada.** Aguarda a aprovação do responsável.
Maquete visual (dados fictícios): [`maquete-inteligencia-comercial.html`](maquete-inteligencia-comercial.html).

Data: 18/12/2026 · Base: produção com a Sprint 02 publicada (commit `cd0c7fd`). A "estabilização" da Sprint 02 ainda não tem massa real de mensagens (ver §2.6): a decisão final de escopo deve esperar os primeiros dias de dados reais de custo.

## 1. Objetivo
Responder, com número auditável e sem inventar nada: **quanto custa trazer, atender, agendar e fidelizar cada paciente, por origem** — ligando HP Growth + Meta Ads + HP Chat + CRM + Agenda + Pacientes + Contratos + Financeiro (e, depois, OpenBot).

Princípios:
1. **Reaproveitar, não recriar.** A atribuição já existe no HP Growth; a Sprint 03 *lê* e *liga*, não duplica.
2. **Uma fonte por número.** Custo, gasto e receita continuam nas tabelas de origem; a inteligência é uma **camada de leitura** (views/RPCs), não cópias.
3. **Honestidade.** Sem base → "sem dados" (nunca R$ 0); volume pequeno → "volume baixo"; estimado ≠ faturado.
4. **Saúde e LGPD primeiro.** Nenhum dado clínico sai do sistema; nada vai à Meta/Google sem consentimento e sem parecer jurídico (ver `marketing-conversoes-externas.md`).
5. **Tudo atrás de flags**, só administradores, com rollback operacional como na Sprint 02.

## 2. Auditoria do que existe (verificado em produção/Dev em 18/12/2026)

### 2.1 HP Growth / atribuição (já pronto)
| Peça | Conteúdo | Volume em produção |
|---|---|---|
| `mkt_touches` | toque de atribuição: UTMs, `ext_campaign_id`, `ext_adset_id`, `ext_ad_id`, `click_id_kind`/`click_id` (com consentimento), `platform`, `is_paid`, `kind` (`quiz`, `lead_ad`, `form`…), `entry_path`, `referrer_host` | 167 toques (131 quiz orgânico, 34 Meta pago) |
| `mkt_attributions` | modelo `last_paid_touch`, janela 30 dias, `outcome` (`attributed`/`organic`/`no_touch`), `touch_id`, `first_touch_id` | 203 (33 atribuídas, 160 orgânicas, 10 sem toque) |
| `mkt_person_origin` | origem principal da pessoa | 148 |
| `mkt_sale_attributions` | venda ↔ oportunidade ↔ toque (`link_basis`, `customer_type`) | tabela existe |
| `mkt_spend_daily` / `mkt_entity_daily` / `mkt_ads`… | gasto diário por campanha/anúncio vindo da API (moeda, fuso, versão da API, `run_id`) | 41 / 112 / 9 |
| `meta_leads` + função `meta-growth` | leads de formulário da Meta (webhook assinado, só GET na Graph) | 22 |
| RPCs | `mkt_attribution_recompute`, `mkt_touches_relink` + ~100 funções `mkt_*` (cartões, funil, qualidade por campanha, retorno por mês) | — |

### 2.2 HP Chat (Sprint 02)
`chat_message_cost` (razão em micros por mensagem, níveis estimado→classificado→faturado, com conversa, pessoa, unidade, número e atendente), orçamento por escopo, tarifas versionadas, dados oficiais da Meta, faturas, conciliação, propostas de lançamento. `crm_conversations.channel` existe (hoje só WhatsApp).
**Moeda BRL confirmada pela Meta; fuso id 25 = `TZ_AMERICA_SAO_PAULO` (lista oficial); `pricing_analytics` disponível** (3 linhas reais lidas em 18/12, dia alinhado a 00:00 de São Paulo).

### 2.3 CRM, Agenda, Pacientes, Contratos, Financeiro (tabelas confirmadas; relações a mapear na 03.0)
- **CRM:** `opportunities`, `opportunity_events`, `pipelines`, `pipeline_stages`, `interactions`, `crm_tasks`, `crm_conversations/messages`, `quiz_leads`, `people` (campo `origin`).
- **Agenda/atendimento:** `appointments`, `session_ledger`, `session_notes`.
- **Pacientes/planos:** `patient_enrollments`, `client_packages`, `patient_plans`, `credit_packages`, `credit_payment_orders`.
- **Vendas:** `sales`, `sale_items`, `site_checkout_orders`.
- **Contratos:** `contracts`, `recurring_contracts`, `recurring_contract_changes`, `adm_contracts`, `corporate_contracts`.
- **Financeiro:** `payables`, `receivables`, `finance_categories`, `payable_allocations`, DRE.

### 2.4 Lacunas confirmadas (o que a Sprint 03 resolve)
1. **O HP Chat não grava a origem de anúncio** da conversa: nenhuma referência a `referral`/`ctwa_clid`/`source_url` na função `hp-chat`. Quem chega por anúncio Click-to-WhatsApp perde o vínculo com campanha/anúncio.
2. **Razão de custos só tem WhatsApp** (sem `source_system`): não soma gasto de anúncio nem IA ao custo por paciente.
3. **Sem "jornada da pessoa"** unificada (toque → conversa → oportunidade → agendamento → comparecimento → venda/contrato → recorrência) numa só leitura.
4. **Receita por origem** existe em `mkt_sale_attributions`, mas **não chega à Central de Custos** nem inclui mensalidade recorrente de contratos.
5. **Sem outros canais** (Instagram Direct/Messenger) e **sem agente/IA** (OpenBot) no modelo de custo.
6. **Massa de dados real de custo ainda é zero** no razão (a função v12 acabou de entrar no ar).

### 2.5 O que a documentação oficial da Meta confirma (e o que não)
- **Confirmado (página da Conversions API para mensagens):** o objeto `referral` da mensagem de anúncio traz `body`, `ctwa_clid`, `headline`, `image`, `source_id`, `source_type` e `source_url`; o `ctwa_clid` deve ser guardado com a conversa. A API de Conversões para WhatsApp existe, exige `whatsapp_business_manage_events`, um dataset e `ctwa_clid`; eventos como `Purchase`, `LeadSubmitted`, `QualifiedLead`; a Meta **não deduplica**; atribuição por dados com hash só cobre 7 dias.
- **Não confirmado** (a verificar na 03.1 antes de projetar): regras por campo do `referral` (ex.: `media_type`), quando exatamente aparece além de "via anúncio", e qualquer janela de conversa gratuita de ponto de entrada.
- **Envio de conversões à Meta/Google está FORA da Sprint 03** (dado de saúde; decisão jurídica pendente).

## 3. Arquitetura proposta

```text
 CAPTURA            IDENTIDADE        JORNADA (eventos)                 DINHEIRO
 ─────────          ──────────        ─────────────────                 ────────
 Meta Ads/Lead Ads ┐                  toque (mkt_touches)               gasto de anúncio  (mkt_spend_daily)
 Quiz / site / UTM ├─► people ──────► conversa (crm_conversations)  ──► custo de mensagem  (chat_message_cost)
 HP Chat (referral)┘   (pessoa única) oportunidade (opportunities)      custo de IA/agente (futuro: mesmo razão)
 Instagram/Messenger (futuro)         agendamento → comparecimento      receita à vista    (sales / receivables)
 OpenBot (futuro)                     venda → contrato → recorrência    receita recorrente (recurring_contracts)
                                               │                                  │
                                               └──────── CAMADA DE LEITURA ───────┘
                                          v_person_journey · v_commercial_costs · v_commercial_revenue
                                                            │
                                  RPCs de métricas (CPL, CAC, ROAS, LTV parcial, payback) com "estados honestos"
                                                            │
                                            Central de Inteligência Comercial (CRM → Inteligência)
```

Decisões de arquitetura:
- **Pessoa é o eixo** (`people`), com `touch_id` e `conversation_id` como chaves de ligação; nada novo de identidade.
- **Camada de leitura por views/RPCs** `security definer` + `private.mkt_admin()`; escrita só por funções; auditoria por `private.audit_row`; isolamento por `org_id`.
- **Custos**: ou uma view `v_commercial_costs` que une as fontes (preferida), ou — só se a performance exigir — uma tabela `biz_cost_entries` alimentada por gatilho com chave idempotente (`source_system` + `source_key`), nunca digitada à mão.
- **Atribuição**: continua `last_paid_touch` / 30 dias do HP Growth; a Sprint 03 só **acrescenta o toque de origem do WhatsApp** (`kind='click_to_whatsapp'`) em `mkt_touches`, sem alterar as regras nem as tabelas do HP Growth (apenas inserções pelo caminho oficial).
- **Moeda/fuso**: tudo em micros + moeda da fonte; conversão só com cotação registrada (`chat_fx_rates`).

## 4. Estrutura de dados proposta (rascunho para aprovação)

| Objeto | Tipo | Finalidade | Observação |
|---|---|---|---|
| `chat_conversation_origin` | tabela nova | origem da conversa: `conversation_id`, `touch_id`, `source_type`, `source_id` (id do anúncio na Meta), `has_click_id` (bool; o valor do `ctwa_clid` só se houver consentimento), `referral_redacted jsonb`, `captured_at` | 1 linha por conversa; imutável; RLS por org |
| `mkt_touches` (inserção) | existente | novo `kind` `click_to_whatsapp` | **sem alterar colunas** |
| `v_person_journey` | view | linha do tempo da pessoa: toque, conversa, oportunidade, agendamento, comparecimento, venda, contrato | leitura; filtrada por org/unidade |
| `v_commercial_costs` | view | une `chat_message_cost` + `mkt_spend_daily` (+ IA futura) com `source_system`, `campaign_id`, `ad_id`, `day`, `amount_micros`, `currency`, `level` (estimado/classificado/faturado) | uma linha por fato; sem copiar |
| `v_commercial_revenue` | view | receita por pessoa/origem: à vista + recorrente com data de competência | usa `sales`, `receivables`, `recurring_contracts` |
| `biz_commercial_settings` | tabela nova | flags e regras aprovadas: janela de atribuição, modelo, mostrar CAC/ROAS, consentimento exigido | 1 por org |
| RPCs `biz_*` | funções | `biz_funnel`, `biz_cost_per_stage`, `biz_cac_by_origin`, `biz_roas_by_campaign`, `biz_patient_cost(person)`, `biz_journey(person)` | todas somente leitura exceto settings |

Campos futuros já previstos, **sem criar agora:** `agent_id`, `channel` por mensagem, custo de IA (tokens × tarifa versionada), `source_system` `instagram_direct`/`messenger`/`openbot`.

## 5. Funcionalidades (visão do usuário)
1. **Funil por origem**: toques → conversas → oportunidades → agendados → compareceram → compraram → renovaram; taxa e custo em cada degrau, por campanha/anúncio/unidade.
2. **Custo por etapa** (CPL, custo por conversa, por agendamento, por comparecimento, por paciente adquirido) com o estado honesto de cada número.
3. **CAC e ROAS por campanha/anúncio**, e **retorno por mês de captação** (já existe no HP Growth; passa a incluir o custo de mensagens).
4. **Jornada do paciente** (linha do tempo) com quanto custou trazê-lo e quanto já pagou — só para administradores/gestores.
5. **Qualidade do atendimento comercial**: tempo até 1ª resposta, conversas sem resposta, custo de mensagens por conversa convertida.
6. **Alertas**: campanha cara com baixa conversão, orçamento de mensagens + anúncios, conversa de anúncio parada.
7. **Receita recorrente**: LTV parcial e payback usando contratos recorrentes (com a regra de competência já auditada).
8. **Futuro (não nesta sprint):** custo de agente/IA do OpenBot no mesmo razão, outros canais.

## 6. Subetapas (cada uma entregável, reversível e com testes próprios)

| Etapa | Entrega | Reaproveita | Depende de | Risco | Rollback |
|---|---|---|---|---|---|
| **03.0 Auditoria de dados e identidade** (só leitura) | mapa real das chaves entre `people`, `opportunities`, `appointments`, `sales`, contratos; % de pessoas ligáveis de ponta a ponta; relatório de lacunas | tudo | dados de produção (leitura) | baixo | nenhum (só doc) |
| **03.1 Origem da conversa (Click-to-WhatsApp)** | gravar `referral` do webhook em `chat_conversation_origin` + `mkt_touches` (`click_to_whatsapp`) e `people.origin` quando vazio; `ctwa_clid` só com consentimento | webhook do HP Chat, HP Growth | confirmação da Meta sobre os campos; decisão LGPD | **médio** (caminho crítico de recebimento) | flag desliga a captura; função anterior republicável |
| **03.2 Camada de custos** | `v_commercial_costs` (+ `source_system`), Central mostra custo por campanha/anúncio/origem | razão 259, `mkt_spend_daily` | 03.1 (para custo por anúncio de conversa) | médio (mistura de moedas/duplicidade) | drop de views (sem dados) |
| **03.3 Receita e jornada** | `v_commercial_revenue`, `v_person_journey`, tela "Jornada" | `mkt_sale_attributions`, contratos, agenda | 03.0 | médio (competência) | drop de views |
| **03.4 Indicadores** | CAC, ROAS, CPL por etapa, LTV parcial, payback, com estados honestos e período | `mkt_*` cartões | 03.2 + 03.3 + decisão da regra de atribuição | médio | flag oculta a aba |
| **03.5 Central de Inteligência Comercial (tela)** | a maquete: funil, campanhas, jornada, alertas; mobile; exportação CSV | design system do HP | 03.4 | baixo | flag |
| **03.6 Alertas e rotinas** | alertas de campanha/atendimento; resumo semanal interno (e-mail só após autorização) | notificações da Sprint 02 | 03.5 | baixo | desliga |
| **03.7 Preparação OpenBot/outros canais** (só modelo) | `agent_id`/`channel` nos eventos; tarifa de IA versionada; sem agente ativo | tarifas, razão | aprovação do OpenBot | baixo | — |

Ordem sugerida de entrega em produção: 03.0 → 03.1 (atrás de flag, só admin) → 03.2 → 03.3 → 03.4/03.5 → 03.6; 03.7 por último. Cada etapa segue o fluxo: branch → PR → preview → backup → migration aditiva → publicação → homologação, como na Sprint 02.

## 7. Riscos e como tratar
| Risco | Tratamento |
|---|---|
| LGPD / dado de saúde | nada clínico em eventos de marketing; `ctwa_clid` e UTMs só com consentimento; logs mascarados (`redact`); sem envio de conversões (fora do escopo) |
| Atribuição enganosa | regra e janela documentadas e aprovadas; mostrar "orgânico" e "sem toque" explicitamente; volume baixo nunca vira conclusão |
| Custo duplicado (duas fontes) | view única, chave idempotente por fonte; teste de "nenhum custo contado duas vezes" (padrão N78) |
| Mistura de moedas/fusos | micros + moeda da fonte; conversão só com cotação registrada; dia no fuso da conta |
| Receita recorrente vs. competência | reutilizar a regra de competência auditada; DRE inalterada |
| Caminho crítico do webhook | flag, testes N57/N64–N71 como regressão, rollback operacional A1-style |
| HP Growth | somente leitura e inserção de toque pelo caminho oficial; nenhuma coluna/regra alterada |

## 8. Decisões que preciso de você para aprovar o planejamento
1. **Regra de atribuição** para conversas de anúncio: manter `last_paid_touch`/30 dias ou usar outra janela?
2. **Consentimento:** o que o paciente aceita ao clicar no anúncio permite guardar o `ctwa_clid`? (parecer jurídico)
3. **Escopo de pessoas:** a Inteligência mostra paciente identificado ou só agregado por origem para cargos abaixo de administrador?
4. **Receita:** incluir mensalidade recorrente de contratos no ROAS/LTV desde a 03.4, ou só vendas à vista na primeira versão?
5. **Prioridade:** começar por 03.1 (origem da conversa) ou por 03.2/03.3 (custos e receita sobre o que já existe, sem tocar o webhook)? *Recomendação:* 03.0 → 03.2 → 03.3 primeiro (zero risco no atendimento), e 03.1 em seguida.
6. Confirmar a leitura oficial do `referral` (03.1) e a cobertura de países/consentimento da API de Conversões — **apenas leitura de documentação**, sem ligar nada.

## 9. Critérios de aceite da Sprint 03
Cada número da tela é reproduzível por SQL; nenhum zero inventado; nenhum custo duplicado; DRE e HP Growth inalterados (hash antes/depois); só administradores; regressão HP Chat e HP Growth verde; capturas desktop/celular; relatório e plano de reversão por etapa.

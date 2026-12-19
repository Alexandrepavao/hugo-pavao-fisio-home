# Preparação para o white label (AUREUSH OS) — Inteligência Comercial (Sprint 03)

Auditoria feita sobre as migrations 264–275, a Central (`src/pages/admin/crm/inteligencia`) e as funções de borda. **Não foi criado nenhum sistema white label novo**: este documento registra o que já está pronto, o que ainda é específico do HP Group e o que precisa ser extraído. Complementa [`docs/white-label-roadmap.md`](../white-label-roadmap.md).

## 1. Isolamento por empresa (já existe e está testado)
| Garantia | Como é feita | Teste |
|---|---|---|
| Todo dado comercial tem `org_id`; a organização vem do usuário autenticado (`private.current_org()`), nunca do cliente | todas as funções `biz_*` e `mkt_creatives*`, `biz_alert_config*` | N85, N86, N91, N92, N93 (organização B isolada) |
| Só administradores (`private.mkt_admin()`) leem/gravam | erro 42501 para os demais | N85–N92 |
| Escrita só por função, leitura por RLS, auditoria por `private.audit_row` / histórico próprio | `biz_alert_config_history` (append-only) | N92 |
| Funções internas não são executáveis pelo cliente (`private.*`) | `revoke` + teste de privilégio | N85 (KPI-30) |
| Isolamento por unidade | filtro `unit` em todos os indicadores | N85/N86 |

Limite conhecido: o modelo é multi-organização, mas **só existe uma organização real** (HP Group). Os testes N92/N93 exercitam duas organizações fictícias; falta o teste com uma segunda empresa real.

## 2. Configurações independentes por empresa
| Configuração | Onde mora | Escopo |
|---|---|---|
| Modelo/janela de atribuição, etapas "qualificado" | `mkt_settings` | por organização |
| Captura da origem (CTWA) e do identificador de clique | `biz_commercial_settings` | por organização (a chave `CHAT_CAPTURE_*` do servidor é só um **teto global**) |
| **12 regras de alerta** (liga/desliga, limites, janela, prioridade, frequência, destinatários) | `biz_alert_config` + histórico | por organização; padrões vêm do catálogo |
| Orçamento do HP Chat (versões) e moeda | `chat_budget_versions`, `chat_billing_account` | por organização |
| Metas comerciais | `crm_goals` (org/unidade/usuário/mês) | por organização |
| Criativos importados | `mkt_creatives` | por conta de anúncios → organização |

Sem tabela nova de metas/orçamento nesta sprint: as metas e o orçamento continuam nos módulos que já existiam, e já são por organização. A Central **não** cruza metas com indicadores ainda (próximo passo possível).

## 3. O que é geral × específico de fisioterapia
**Regras comerciais gerais (qualquer empresa de serviços com anúncio → WhatsApp → agenda → venda):** funil lead→conversa→qualificado→agendamento→comparecimento→contrato; CPL, CAC, ROAS (só mídia no denominador), ROI, LTV realizado, payback, margem de contribuição parcial; classes de venda (aquisição, reativação, remarketing, renovação, venda adicional); modelos de atribuição; as 12 regras de alerta; criativos.

**Específico do HP Group / fisioterapia (a extrair ou parametrizar):**
- Vocabulário da interface: "paciente", "jornada do paciente", "atendimento", "no-show de consulta" (`Jornada.tsx`, `Quebra.tsx`, textos das regras).
- Agenda de **atendimentos clínicos** (`appointments`, `professionals`) como fonte de agendamento/comparecimento; `client_packages` como gatilho de renovação.
- Marca no texto: "HP Growth", "HP Chat" aparecem em comentários SQL, mensagens de erro e algumas frases da tela (`Config.tsx`). São nomes de módulo; devem virar o nome do produto configurável.
- Fuso e moeda: `America/Sao_Paulo` fixo em ~23 pontos das migrations 264–275 e `BRL` como padrão. A moeda já vem da conta de cobrança; **o fuso ainda não é por organização** (usar `units.timezone`/configuração da organização).
- Janela de reativação (180 dias) e de atribuição (30 dias) são padrões do HP — a atribuição já é configurável; a reativação ainda é constante em `private.biz_sale_class`.
- Idioma: tudo em português; sem camada de i18n.

Nenhum identificador do HP (UUID de organização, domínio, e-mail, conta) está fixo no código da Sprint 03 — conferido por busca.

## 4. Dependências para extrair o módulo
1. **Tabelas-base lidas** (precisam existir na empresa-cliente): `opportunities`, `people`, `sales/sale_items/receivables/payments`, `appointments`, `crm_conversations`, `mkt_*` (HP Growth), `chat_message_cost`, `recurring_contracts*`.
2. **Funções-base**: `private.current_org`, `private.mkt_admin`, `private.audit_row`, `private.contract_state_at`, `private.mkt_attribute_*`.
3. **Edge functions**: `hp-chat` (webhook/referral), `marketing-ads` (sincronização, criativos opcionais).
4. **Variáveis**: `CHAT_CAPTURE_CTWA_ORIGIN`, `CHAT_CAPTURE_CTWA_CLID`, `MKT_SYNC_CREATIVES` (todas desligadas por padrão), credenciais Meta por empresa (hoje 1 conjunto global).
5. **Front**: pasta `inteligencia/` é autocontida (usa `@/lib/ui`, `PeriodFilter`, `supabase` client).

## 5. Ordem sugerida de extração (não executar agora)
1. Nome de produto e textos de domínio em um dicionário por organização.
2. Fuso por organização (substituir a constante nas funções `biz_*`).
3. Janela de reativação e limiares de classe de venda em `biz_commercial_settings`.
4. Credenciais Meta por organização (cofre por organização) em vez de globais.
5. Segunda organização real em Dev com todos os testes N8x–N93 repetidos.

# HP Chat · preparação para as próximas frentes (SOMENTE DOCUMENTAÇÃO)

Nada abaixo foi implementado nem iniciado. É o mapa de como a Sprint 02 deixa o terreno pronto, para HP Growth, anúncios, outros canais, agentes e white label. As Sprints 03, 04 e 05 **não** foram começadas.

## O que a Sprint 02 já deixa pronto (reutilizável)
| Peça | Onde | Serve para |
|---|---|---|
| Razão de custos por mensagem (`chat_message_cost`) com níveis estimado → classificado → faturado, em **micros** (inteiro, 1 R$ = 1.000.000) | migration 259 | qualquer custo por evento: mensagem, token de IA, clique |
| Escopos `org` / `unit` / `phone` em orçamentos e alertas | 261 | orçamento por canal, campanha ou agente |
| Tarifas oficiais **versionadas** com vigência | 259 | tabelas de preço de outros provedores (Meta Ads, Google Ads, modelos de IA) |
| Dados oficiais do provedor + comparação + divergência + dados simulados identificados | 262 | conciliar qualquer provedor com o que o sistema estimou |
| Faturas imutáveis, conciliação mensal, ajustes justificados, fechamento e reabertura | 263 | fatura de anúncios, de IA, de infraestrutura |
| Proposta de lançamento com revisão humana, sem pagar | 263 | lançar despesas de qualquer fornecedor |
| Tudo por `org_id` (RLS) e gate `private.mkt_admin()` | todas | white label / multiempresa |

## Identificadores que ligam custo a resultado (a definir em sprint própria)
Cada custo e cada receita precisam carregar a mesma cadeia de origem; o HP Chat já grava `unit_id`, `account_id` (número) e `person`/`conversation`.

```text
origem (canal) ─► campanha ─► conjunto ─► anúncio ─► lead (person) ─► conversa ─► paciente ─► venda/pacote
        └─ custo (micros) em cada elo, no mesmo razão ──────────────────────────────┘
```
Campos a acrescentar **quando a frente começar** (não existem hoje): `source_system` (meta_ads, google_ads, instagram_direct, messenger, openbot, ai_agent), `campaign_id`, `adset_id`, `ad_id`, `click_id` (fbclid/gclid), `lead_id` do HP Growth, `agent_id`, `model` e `tokens_in/out` (para IA).

## Frentes e o que cada uma reaproveita
- **HP Growth / Meta Ads / Google Ads:** custo do anúncio entra como novo `source_system` no razão (gasto diário vindo da API do provedor, nunca digitado); a conciliação mensal e a proposta de lançamento funcionam sem mudança. **Não** alterar o HP Growth nesta sprint.
- **Instagram Direct e Messenger:** mesma infraestrutura de webhook/conversa; custo por mensagem pode ser zero ou outro modelo de tarifa — usar a tabela de tarifas versionada por provedor.
- **OpenBot / agentes de IA:** custo por chamada = tokens × preço do modelo (tarifa versionada por modelo), no mesmo razão; orçamento por agente usa o escopo já existente; aprovação humana mantida.
- **Indicadores de negócio:** CAC = custo de aquisição ÷ pacientes adquiridos; ROAS = receita atribuída ÷ gasto de anúncio; ROI e margem = receita − custos (mensagens + anúncios + IA) por origem. **Dependem** de atribuição de receita por origem (hoje inexistente) — não calcular nem exibir antes disso; nunca mostrar zero no lugar de "sem dado".
- **White label / multiempresa:** moeda e fuso por organização (`chat_billing`), tarifas por organização, bucket com pasta por `org_id`, RLS em todas as tabelas. Antes de vender a terceiros: revisar que nenhuma tarifa, categoria do plano de contas ("Tecnologia e comunicação") ou fornecedor ("Meta Platforms") fique fixo no código.

## Riscos a tratar antes de cada frente
Mistura de moedas (usar câmbio registrado por fatura), atribuição incorreta (documentar a regra de janela de atribuição), dado pessoal em parâmetros de anúncio (LGPD), e custo duplicado quando duas fontes descrevem o mesmo gasto (chave idempotente por provedor+período+dimensões, como em `chat_meta_pricing`).

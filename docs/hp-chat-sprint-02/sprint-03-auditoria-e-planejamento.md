# HP Chat · Sprint 03 — Auditoria técnica e planejamento (SOMENTE DOCUMENTAÇÃO)

**Nada da Sprint 03 foi implementado.** Este documento só audita o terreno e propõe um plano para o responsável aprovar. Nenhuma migration, função ou tela foi criada para ele.

> Aviso de honestidade: o repositório **não traz uma definição fechada da Sprint 03** (só "Sprints 03, 04 e 05 não foram começadas", em `preparacao-futuro.md`). O escopo abaixo é uma **proposta** montada a partir do que a Sprint 02 deixou pronto e do que o HP Growth já tem; precisa da sua decisão.

## 1. Estado do terreno (verificado no Dev em 18/12/2026)

### Já existe e pode ser reaproveitado
| Peça | Onde | Observação |
|---|---|---|
| Razão de custos em micros, com níveis estimado → classificado → faturado | `chat_message_cost` (259) | aceita qualquer evento de custo; hoje só mensagens do WhatsApp |
| Escopos `org`/`unit`/`phone` em orçamento e alerta | 261 | extensível a canal, campanha, agente |
| Tarifas versionadas por vigência | 259 | modelo serve a outros provedores/modelos de IA |
| Dados oficiais do provedor + comparação + simulação identificada | 262 | padrão para conciliar Meta Ads, Google Ads, IA |
| Faturas imutáveis, conciliação, ajustes, proposta de lançamento humana | 263 | funciona para qualquer fornecedor |
| **Atribuição do HP Growth**: `mkt_touches` (UTMs, `ext_campaign_id`/`adset_id`/`ad_id`, `click_id` com consentimento, `platform`, `is_paid`), `mkt_attributions`, `mkt_person_origin`, `mkt_sale_attributions`, `mkt_spend_daily` (gasto diário por campanha, moeda, fuso, API) | HP Growth (519 toques, 559 atribuições, 41 dias de gasto, 400 origens no Dev) | **já existe** — a Sprint 03 não deve recriar |
| `crm_conversations.channel` e `people.origin` | CRM | canal e origem já têm onde morar |

### Lacunas confirmadas
1. **O HP Chat não grava origem de anúncio.** Nenhuma referência a `referral`/`ctwa_clid`/`source_url` no código da função `hp-chat`: mensagens que chegam por anúncio "Click-to-WhatsApp" perdem o vínculo com campanha/anúncio. É a lacuna central para CAC/ROAS por conversa.
2. **Sem `source_system` no razão de custos** — todo custo é WhatsApp. Para somar gasto de anúncio e IA no mesmo painel falta o campo (e a regra de idempotência por fornecedor+dia+chave).
3. **Sem outros canais** (Instagram Direct, Messenger): `channel` existe, mas só há conversas de WhatsApp.
4. **Sem receita por origem na Central de Custos** — as tabelas de venda atribuída existem no HP Growth, mas a Central ainda mostra "Por paciente convertido: sem dados" (honesto, não zero).
5. **Moeda/fuso reais da conta Meta** e `pricing_analytics` só serão conhecidos na homologação controlada da 02.x em produção (ver `plano-publicacao-sprint-02.md` §6).

## 2. Proposta de escopo (a decidir)

Ordem sugerida, cada item entregável e reversível sozinho:

| Etapa | O que entrega | Reaproveita | Risco |
|---|---|---|---|
| **03.1 Origem do contato no HP Chat** | gravar `referral` (campanha/anúncio/`ctwa_clid`, com consentimento) do webhook em `mkt_touches` e em `people.origin`, sem alterar o HP Growth | `mkt_touches`, `mkt_person_origin` | LGPD (parâmetros de anúncio com dado pessoal); mudança no caminho do webhook (função crítica) |
| **03.2 Custo por origem** | `source_system` + `campaign_id`/`ad_id` no razão; Central mostra custo de mensagens por campanha/anúncio/origem do lead | razão 259, filtros da Central | custo duplicado se a mesma mensagem tiver duas fontes → chave idempotente |
| **03.3 Gasto de anúncios dentro da Central** | ler `mkt_spend_daily` (não copiar) e somar ao custo de mensagens → custo total de aquisição | HP Growth | mistura de moedas/fusos; **não alterar o HP Growth** |
| **03.4 CAC / ROAS / ROI por origem** | indicadores com receita vinda de `mkt_sale_attributions`; "sem dados" quando não houver venda atribuída | atribuição existente | regra de janela de atribuição precisa ser documentada e aprovada |
| Fora da 03 | Instagram Direct/Messenger, OpenBot/IA, white label (Sprints 04/05) | — | — |

## 3. Pré-requisitos antes de começar
1. Sprint 02 publicada e homologada (custos reais, tarifas importadas, moeda/fuso conhecidos).
2. Decisão do responsável sobre **janela de atribuição** e **consentimento** para `click_id`/UTMs vindos do WhatsApp.
3. Confirmar com a Meta (documentação oficial) o formato do objeto `referral` no webhook da versão da Graph API em uso — **não verificado nesta rodada**; verificar antes de projetar a 03.1.
4. Teste de regressão do webhook (N57/N64–N71) como porta de entrada: a 03.1 mexe no caminho crítico de recebimento.

## 4. Riscos transversais
- **LGPD:** `click_id`, nome de campanha e parâmetros podem identificar a pessoa → guardar só com consentimento e mascarar nos logs (padrão `redact` já usado).
- **Atribuição incorreta:** documentar janela e regra (último toque pago vs. primeiro) antes de exibir CAC/ROAS.
- **Moedas:** gasto de anúncio pode estar em USD; usar câmbio registrado por fatura, nunca converter silenciosamente.
- **HP Growth intocável:** leitura apenas; qualquer coluna nova entra do lado do HP Chat.
- **Custo de implementação do webhook:** é o caminho crítico de atendimento; exige flag de ligar/desligar e rollback operacional, como na Sprint 02.

## 5. O que preciso de você para começar (nada foi iniciado)
1. Confirmar/ajustar a ordem 03.1 → 03.4 (ou trazer a definição oficial da Sprint 03).
2. Autorizar a leitura da documentação oficial do `referral` e o desenho da migration (só Dev/preview).
3. Definir a regra de atribuição desejada.

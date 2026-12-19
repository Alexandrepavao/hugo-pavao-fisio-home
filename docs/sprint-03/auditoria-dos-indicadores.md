# Auditoria dos indicadores comerciais (Sprint 03 — homologação)

Teste: `supabase/tests/novos/N93_biz_s3_auditoria_indicadores.sql` — **41 verificações, 0 falha** (Dev, organização fictícia, transação desfeita).
Cada indicador foi conferido de duas formas: (a) valor calculado **à mão** a partir do cenário; (b) **consulta SQL independente**, escrita só sobre as tabelas-base (`opportunities`, `sales`, `receivables`, `payments`, `mkt_touches`, `mkt_spend_daily`, `appointments`, `crm_conversations`, `chat_message_cost`), sem usar nenhuma função `biz_*`. Nenhuma divergência foi encontrada: não foi preciso alterar função de produção/Dev nesta etapa.

## Cenários fictícios (organização A, período = últimos 30 dias, mídia R$ 1.000: campanha 1 R$ 600 + campanha 2 R$ 400)
| Pessoa | Cenário | Efeito esperado |
|---|---|---|
| P1 | lead **orgânico**, compra R$ 500 | cliente novo, venda **não** creditável a anúncio |
| P2 | lead de **anúncio** (c1), venda **parcelada** R$ 2.000 em 4×, estorno **parcial** R$ 200, parcela 3 vencida | cliente novo pago; recebida líquida R$ 800; inadimplência R$ 500 |
| P3 | lead com **duas campanhas** (c1 antigo, c2 recente), horário **reagendado** e depois **falta** | 1 lead, contado 1× (c2 no último toque; c1 no primeiro) |
| P4 | **paciente recorrente**, compra o mesmo plano 40 dias depois; contrato recorrente ativo | classe **renovação** (receita da base, não creditável); MRR R$ 250 |
| P5 | **reativação** (última compra há 300 dias), toque pago c1 | classe reativação (creditável), **não** é cliente novo |
| P6 | **venda adicional** (outro produto) | classe venda adicional (base) |
| P7 | venda **cancelada** R$ 700 + contrato recorrente **cancelado** | fora da contratada; aparece só em "cancelada"; MRR não conta |
| P8 | **inadimplente**: R$ 900 em 3×, só a 1ª paga (toque pago c2) | cliente novo pago; vencido em aberto R$ 300 |

## Resultado por indicador (valor = à mão = SQL independente)
| Indicador | Fórmula | Valor |
|---|---|---|
| Leads | oportunidades criadas no período | 8 |
| CPL | mídia ÷ leads | R$ 1.000 ÷ 8 = **R$ 125,00** |
| Custo por conversa | mídia ÷ leads com conversa | ÷ 5 = **R$ 200,00** |
| Custo por qualificado / agendamento / comparecimento | mídia ÷ (4 / 4 / 3) | R$ 250 / R$ 250 / R$ 333,33 |
| Clientes novos | pessoas com 1ª compra no período | 3 (P1, P2, P8) |
| CAC mídia / monitorado | mídia (+ mensagens R$ 0,10) ÷ clientes novos | R$ 333,33 / R$ 333,37 |
| Receita contratada | vendas confirmadas | R$ 4.550 (cancelada fica fora) |
| Contratada creditável com toque pago | aquisição+reativação com toque pago | R$ 3.500 |
| Recebida líquida dessas vendas | pagamentos − estornos | R$ 1.700 |
| **ROAS contratado / recebido** | receita ÷ **só mídia** | **3,50 / 1,70** |
| Receita sobre custos monitorados | recebida ÷ (mídia + mensagens) | 1.700 ÷ 1.000,10 (indicador **separado** do ROAS) |
| ROI | (recebida − custos monitorados) ÷ custos monitorados | ≈ 0,70 |
| LTV realizado | recebido líquido de todas as vendas dos adquiridos ÷ nº de pessoas | R$ 533,33 |
| Payback | CAC ÷ recebido mensal por cliente | **sem dados** com 3 clientes (mínimo 10) |
| Margem de contribuição | recebida líquida do período − custos monitorados (parcial) | R$ 2.750 − R$ 1.000,10 = R$ 1.749,90 |
| Inadimplência | vencido em aberto ÷ vencido total | R$ 800 ÷ R$ 4.650 = 17,20% |
| No-show | faltas ÷ (comparecimentos + faltas) | 25% (reagendado não conta) |
| Conversões | lead→contrato / lead→agendamento / agend.→compar. | 50% / 50% / 75% |
| Primeira resposta | mediana | 2,5 h |

Organização B (isolada, 10 clientes de R$ 100, mídia R$ 500): CPL e CAC R$ 50, ROAS 2,0, ROI 1,0, LTV R$ 100, LTV÷CAC 2,0, **payback 0,5 mês** (atingido o mínimo de 10 clientes), margem R$ 500.

## Garantias verificadas (sem dupla contagem)
- Cada venda cai em **uma** classe; a soma das classes = contratada total; só aquisição e reativação são creditáveis.
- Lead com duas campanhas conta **uma vez** por modelo; mudar o modelo (último/primeiro toque pago) muda a divisão, **nunca o total** (5 pagos + 3 sem origem paga = 8).
- Mídia vem do nível da campanha; conjunto/anúncio não somam de novo; soma das campanhas = mídia total.
- Filtros que não se aplicam à verba (tipo de paciente, atendente…) devolvem "não se aplica ao filtro" em vez de ratear.
- Amostra pequena é **sinalizada**; sem base mínima (payback, LTV projetado, renovação) o indicador fica sem dados — nunca zero inventado.
- Leituras são repetíveis e não alteram vendas/pagamentos; organizações não enxergam umas às outras.

## Limites conhecidos (declarados na tela)
CAC "completo" não é exibido (só mídia e mensagens são monitoradas); LTV projetado exige ≥ 20 contratos e histórico; taxa de renovação é estimada pelo fim do pacote; margem é parcial.

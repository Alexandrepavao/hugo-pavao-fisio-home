# Sprint 03 — Inteligência Comercial e Atribuição · relatório final

Branch `feat/sprint-03-inteligencia-comercial` (empilhada sobre `fix/sprint-02-encerramento`, PR #89). **Desenvolvimento e testes só no Dev e no preview. Produção não foi alterada** (somente leituras de auditoria na 03.0). Nada foi enviado à Meta, nenhuma campanha foi alterada, nenhuma mensagem ou e-mail real foi enviado, a Conversions API **não** foi ativada.

## O que foi entregue
| Etapa | Entrega | Migration | Testes |
|---|---|---|---|
| Encerramento da Sprint 02 | textos Conciliado/Faturado; fuso America/Sao_Paulo ↔ ID 25 da Meta; sincronização automática de custos preparada **desligada** em produção; histórico sem tarifa = **custo desconhecido**; N63 com datas relativas | 264 | N80 31 · N63 35 · Vitest · E2E N72 13 |
| 03.0 Auditoria | identidade (pessoas, toques, oportunidades), fotografia de produção só por leitura (`auditoria-identidade.mjs`) | 265 | N81 14 |
| 03.1 Origem | captura Click-to-WhatsApp (`referral`) **desligada por padrão**, só campos permitidos, sem payload completo; identificador de clique atrás de validação jurídica | 266 | N82 29 · Vitest +7 |
| 03.2 Custos | custo diário consolidado (mídia + mensagens), sem duplicar níveis, desconhecido ≠ R$ 0 | 267 | N83 15 |
| 03.3 Receita e jornada | classes de venda (aquisição, reativação, remarketing, renovação, venda adicional); receita contratada/recebida/competência/recorrente/cancelada/estorno separadas; jornada sem dado clínico | 268 | N84 30 |
| 03.4 Indicadores | `biz_kpis` com fórmula, fonte, base e amostra; modelos de atribuição (último toque pago padrão, 30 dias; primeiro pago; primeiro; último); **ROAS só com mídia**; CAC de mídia / monitorado / completo (sempre “incompleto” enquanto faltarem custos) | 269 | N85 32 |
| 03.5 Central | CRM → Inteligência comercial, 12 abas, filtros globais, drill-down conta → campanha → conjunto → anúncio → criativo, registros de origem, jornada | 270 | N86 31 · N87 E2E 6 |
| 03.6 Alertas | 12 regras explicáveis com evidência, período, comparação, amostra e ação sugerida; sem ação automática | 271 | N88 SQL 23 · E2E 3 |
| 03.7 IA/omnichannel | tabelas de agentes e atividade (vazias), leitura por agente/canal, sem integração | 272 | N89 22 |
| Homologação: privacidade do referral | referral limpo/descartado já na fila (`chat_events_enqueue`); captura de origem desligada por padrão também no servidor | 273 | N90 24 · Vitest 16 |
| Homologação: inteligência de criativos | biblioteca (grade/tabela), detalhe, comparação, sincronização de criativos opcional (desligada) | 274 | N91 32 · Vitest 7 |
| Homologação: configuração dos alertas | 12 regras configuráveis por organização, histórico, restaurar padrões; sem envio | 275 | N92 56 |
| Homologação: auditoria dos indicadores | cenários fictícios completos, SQL independente | — | N93 41 |

## Homologação final e estabilização (18/12/2026)
Detalhes em [`homologacao-final.md`](homologacao-final.md). Resumo: typecheck ok · lint 0 erros · build ok · Vitest **514/514** · SQL **106/106 arquivos com 0 falha** (N06/N07 resolvidos: eram gasto real da Meta no Dev, isolado dentro da transação) · rollback **76/76** (264–277) · E2E HP Chat 68/68, Central/alertas/criativos/ficha (N87, N88, N94, N96, N98, N99) e release (R02, R07, R08, R11, R18, R19, R20, R21) passando · R21 eram expectativas antigas (ficha aberta por padrão desde a 02.1; pacote só após a 1ª parcela paga) · defeitos reais corrigidos: estouro de largura no celular na Central de notificações e meta gravada no dia 02 depois das 21h (`CrmTeam`) · intermitências em lote registradas, causa não determinada. Procedimento definitivo de publicação em [`estrategia-de-publicacao.md`](estrategia-de-publicacao.md). **Nada foi publicado.**

## Entregas da estabilização
- **Notificações internas dos alertas** (migration 276): sino com não lidas, Central de notificações (abertas/resolvidas/histórico, evidência, ir ao indicador, resolver), sem duplicidade, por destinatário/frequência/prioridade, e fila de e-mail **desligada** com módulo Resend preparado (mock): [`notificacoes-dos-alertas.md`](notificacoes-dos-alertas.md).
- **Estados da biblioteca de criativos** (migration 277): entrega pausada/inativa, referência expirada, vídeo sem miniatura, acesso da Meta (ok / sem permissão / falha) e roteiro de homologação controlada pós-publicação: [`criativos-estados-e-homologacao-controlada.md`](criativos-estados-e-homologacao-controlada.md).
- **Próxima frente (só planejamento):** [`../sprint-05/openbot-planejamento-aprofundado.md`](../sprint-05/openbot-planejamento-aprofundado.md) e mockup da Central de Agentes.

## Regressão da entrega original (Dev)
SQL: N80 31 · N81 14 · N82 29 · N83 15 · N84 30 · N85 32 · N86 31 · N88 23 · N89 22 · N63 35 · N60–N79 sem falhas. Vitest das funções: 226 passando. E2E (`--workers=1`): N87 6 · N88 3 · N72 13. `typecheck` sem erros, `lint` 0 erros (88 avisos antigos), `build` ok.

## Capturas reais
`docs/sprint-03/img-03-5/` (15, desktop e celular) e `docs/sprint-03/img-03-6/` (desktop e celular). Usam dados **fictícios “Demo N87”**, criados e removidos pelos próprios testes (conferido: 0 restantes no Dev).

## Limitações (honestas)
- **Produção não tem dados para receita/ROAS:** 0 vendas, 0 recebíveis, 0 agendamentos e 0 conversas CTWA na auditoria; a Central mostra “sem dados” / “sem origem paga”, nunca zero. 84 das 288 oportunidades de produção ainda não têm atribuição calculada.
- Criativos: a biblioteca existe, mas a **sincronização dos detalhes (miniatura, texto, título, botão) está desligada** (`MKT_SYNC_CREATIVES`) e nunca rodou contra a Meta real; sem ela a tela mostra "não sincronizado". Miniaturas da Meta têm endereço temporário (validade não documentada).
- Alcance é soma diária (não aditiva); frequência só para um dia.
- Filtros que a verba não acompanha (atendente, canal, produto…) mostram “não se aplica ao filtro”, sem ratear verba.
- Campos do `referral` do Click-to-WhatsApp **não foram validados com um anúncio real**; por isso a captura fica desligada.
- Limites, frequência, prioridade e destinatários dos alertas são configuráveis e valem para as **notificações internas do Hub**; **nenhum e-mail ou WhatsApp é enviado** (fila e módulo Resend preparados, desligados). A avaliação ocorre quando um administrador abre o Hub; sem cron agendado.
- LTV projetado e CAC completo ficam indisponíveis até haver contratos/meses/churn suficientes e todos os custos monitorados.
- A tela de “Agentes” (humano × IA) não existe: só a estrutura e a função de leitura (03.7).

## Migrations 264–277 (aditivas, nenhuma destrutiva)
264 encerramento Sprint 02 (PR #89) · 265 auditoria de identidade · 266 origem CTWA + `biz_commercial_settings` + `chat_apply_message` · 267 custos · 268 receita/jornada · 269 indicadores · 270 central (drill-down, quebra, registros) · 271 alertas · 272 agentes/omnichannel · 273 privacidade do referral · 274 criativos · 275 configuração dos alertas. Dev: aplicadas. Produção: **nenhuma** aplicada.

## Reversão
Operacional sem perder dados e destrutivo por migration: `docs/sprint-03/rollback/` (testado: 76 verificações, Dev idêntico antes e depois). Frontend: reverter o PR / rollback do deploy. Antes, a descrição original: só a 266 altera função existente (`chat_apply_message`: reaplicar a definição da 262/263) e cria `chat_conversation_origin`. 265, 267–272 só criam funções/tabelas novas. O gerador `rollback-teste.mjs` cobre apenas 259–263; os rollbacks 264+ estão documentados, **não** testados como reversão automatizada.

## Plano de publicação (aguarda autorização explícita)
1. Mesclar PR #89, depois o PR da Sprint 03. 2. Backup (`npm run backup:producao`). 3. `npm run migrar:producao` (dry-run) e `-- --aplicar` das migrations 264–272, uma a uma. 4. Publicar a função `hp-chat` (webhook com `referral`) com `chat-publicar-funcao.mjs --producao`. 5. Deploy do frontend a partir da `main` (`promover.mjs`). 6. Conferir `/admin/crm/inteligencia` (gestor), a rota bloqueada para quem não é administrador e a captura **desligada**. 7. Ativar a captura CTWA só após um teste real com anúncio de teste e decisão jurídica sobre o identificador de clique.

## Decisões pendentes
Regra de crédito exclusivo por agente (humano × IA) · quais custos comerciais entram no CAC completo · limites das regras de alerta · validação jurídica do identificador de clique · revisão da política de privacidade para atendimento por IA.

**Lembrete:** revogar o token do Supabase (e, se quiser, o do Netlify) usados nesta sessão.

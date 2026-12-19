# Sprint 03 — Inteligência Comercial e Atribuição · estado de execução

Branch `feat/sprint-03-inteligencia-comercial` (sobre `fix/sprint-02-encerramento`, PR #89). **Só Dev e preview. Produção intocada.** Atualizado ao fim de cada subetapa.

| Etapa | Estado | Migration | Testes | Observações |
|---|---|---|---|---|
| Encerramento Sprint 02 | pronto (PR #89) | 264 | N80 31 OK · N63 35 OK · Vitest 10 novos · E2E N72 13 | cartões, fuso 25, sync automática desligada, histórico “desconhecido” |
| 03.0 Auditoria de dados e identidade | pronto | 265 | N81 14 OK | `docs/sprint-03/03.0-auditoria-dados-identidade.md` |
| 03.1 Origem das conversas | pronto | 266 | N82 29 OK · Vitest +7 · regressão N57–N80 OK | captura **desligada por padrão**; `03.1-origem-das-conversas.md` |
| 03.2 Consolidação de custos | pronto | 267 | N83 15 OK | sem duplicar níveis; desconhecido ≠ 0; `03.2-consolidacao-de-custos.md` |
| 03.3 Receita e jornada | pronto | 268 | N84 30 OK | classes de venda; visões separadas; jornada sem dado clínico; `03.3-receita-e-jornada.md` |
| 03.4 Indicadores | pronto | 269 | N85 31 OK | ROAS só com mídia; modelos de atribuição; filtros sem ratear verba; `03.4-indicadores-comerciais.md` |
| 03.5 Central de Inteligência Comercial | pronto | 270 | N86 31 OK · N87 E2E 6 | 12 abas (Alertas na 03.6); drill-down sem somar níveis; capturas reais; `03.5-central-de-inteligencia-comercial.md` |
| 03.6 Alertas e recomendações | pronto | 271 | N88 SQL 23 OK · E2E 3 | 12 regras explicáveis, amostra mínima, nenhuma ação automática; `03.6-alertas-e-recomendacoes.md` |
| 03.7 Preparação IA/omnichannel | pronto | 272 | N89 22 OK | só estrutura vazia + leitura; Sprints 04/05 não iniciadas; `03.7-preparacao-ia-e-omnichannel.md` |
| Relatório final | pronto | 264–272 | regressão completa | `RELATORIO-FINAL.md` |

## Homologação final (18/12/2026)

| Item | Estado | Migration | Testes | Documento |
|---|---|---|---|---|
| Auditoria de rollback | pronto | — | ferramenta 72 OK | `rollback/LEIAME.md` |
| Privacidade do referral | pronto | 273 | N90 24 · Vitest 16 | `auditoria-privacidade-referral.md` |
| Inteligência de criativos | pronto (sincronização real desligada) | 274 | N91 32 · Vitest 7 | `inteligencia-de-criativos.md` |
| Configuração dos alertas | pronto (sem envio) | 275 | N92 56 | `configuracao-dos-alertas.md` |
| Auditoria dos indicadores | pronto | — | N93 41 | `auditoria-dos-indicadores.md` |
| Auditoria visual (12 abas, desktop e celular) | pronto | — | E2E N94 4 | `img-03-homologacao/` |
| White label | documento | — | — | `preparacao-white-label.md` |
| Sprints 04/05 | só planejamento | — | — | `proximas-sprints-04-05-planejamento.md` |
| Homologação final | feita | — | ver relatório | `homologacao-final.md`, `estrategia-de-publicacao.md` |

## Estabilização final (18/12/2026)

| Item | Estado | Migration | Testes | Documento |
|---|---|---|---|---|
| N06/N07 | resolvidos (gasto real da Meta no Dev; isolado na transação) | — | N06 27 · N07 31 | `homologacao-final.md` |
| R21 | resolvido (2 expectativas antigas; tarefas da ficha em tempo real) | 276 (publicação Realtime) | R21 8/8 · N98 5 | `homologacao-final.md` |
| Notificações dos alertas | pronto (sem envio) | 276 | N96 SQL 43 · N96 E2E 5 · Vitest 13 | `notificacoes-dos-alertas.md` |
| Estados dos criativos | pronto (sem sincronização real) | 277 | N97 17 · N99 E2E 5 · Vitest 3 | `criativos-estados-e-homologacao-controlada.md` |
| Regressão consolidada | feita | 264–277 | SQL 106/106 · Vitest 514 · rollback 76 | `homologacao-final.md` |
| Procedimento de publicação | pronto, **não executado** | — | — | `estrategia-de-publicacao.md` |
| OpenBot (Sprint 05) | só planejamento | — | — | `../sprint-05/openbot-planejamento-aprofundado.md` |

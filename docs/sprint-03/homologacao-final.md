# Homologação final — Sprint 03 (18/12/2026, Dev e preview; produção NÃO alterada)

| Verificação | Resultado |
|---|---|
| `npm run typecheck` | sem erros |
| `npm run lint` | 0 erros (88 avisos antigos) |
| `npm run build` | ok |
| Vitest completo (frontend + funções) | **498/498** em 39 arquivos |
| SQL novos + release (`supabase/tests/novos/N*.sql` e `release/S*.sql`, 104 arquivos) | **102 com 0 falha, 2 com falha (N06, N07)** — N80–N93 (Sprint 03), N57–N78 (HP Chat/Meta Growth), S01–S41 (release: isolamento, vendas/financeiro, agenda…) |
| E2E (`--workers=1`) Central/alertas/visual | N87 6 ✔ · N88 3 ✔ · **N94 4 ✔** (12 abas desktop e celular, criativos, configuração de alertas) |
| E2E HP Chat custos/conciliação | N71, N72, N77, N79 sem falha |
| E2E release (financeiro por linha, central de conversas, permissões) | R02, R08, R19: ✔ · **R21: 1 falha** (ver abaixo) — 28 passaram |
| Rollback | `rollback-teste-s03.mjs`: **72/72**, Dev idêntico antes e depois |
| Isolamento/permissões | N85–N93 (organizações A e B, administrador × comercial × anônimo) |
| Concorrência | os testes SQL rodam em transação isolada; E2E sempre `--workers=1`. Não há teste de carga novo (as funções `biz_*` são só leitura) |
| PRs | #89 (`main` ← `fix/sprint-02-encerramento`) e #90 (`fix/sprint-02-encerramento` ← `feat/sprint-03-inteligencia-comercial`), ambas abertas e mesclável; #89 é ancestral de #90; `main` está contida na #89 |

## Falhas encontradas e o que se sabe
1. **N06 (4 verificações) e N07 (2)** — painel de Marketing antigo (gasto/série/canais, migrations 107–119). Nenhuma migration da Sprint 03 toca as funções `mkt_*` desses testes (conferido por diff contra a `main`); a causa **não foi determinada** nesta rodada (suspeita: mudança de leitura de gasto nas migrations do Meta Growth 227/231, de 13/12, ou dados do Dev). Não bloqueia a Sprint 03, mas fica **registrada como pendência de investigação**.
2. **R21** (`CRM: da oportunidade, abrir conversa… criar tarefa`) — espera que a tarefa fique escondida na ficha recolhida e ela aparece visível. A Sprint 03 não altera a tela de conversas; causa **não determinada**; precisa de verificação contra a `main` antes de qualquer promoção.

## Achados corrigidos durante a homologação
- Barra de abas da Central cortava as últimas abas no desktop (Receita, Alertas, Configurações): agora quebram em linhas a partir de telas médias.
- Remoção dos dados fictícios N94 falhava (itens de venda confirmada são imutáveis): reordenada; 0 restos no Dev.

## O que NÃO foi verificado
Recebimento real de `referral` da Meta; sincronização real de criativos; envio de alertas (não existe); testes em celular físico; carga/concorrência de leitura em produção; segunda organização real.

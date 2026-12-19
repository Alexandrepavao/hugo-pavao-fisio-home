# Homologação final — Sprint 03 (18/12/2026, Dev e preview; produção NÃO alterada)

Rodada de **estabilização final**. Nada foi publicado; a produção não foi tocada (só leituras `select` para conferir hashes e a publicação Realtime).

| Verificação | Resultado |
|---|---|
| `npm run typecheck` | sem erros |
| `eslint .` | **0 erros** (88 avisos antigos; nenhum nos arquivos novos) |
| `npm run build` | ok |
| Vitest completo (frontend + funções) | **514/514** em 42 arquivos |
| SQL novos + release (`N*.sql` e `release/S*.sql`) | **106 de 106 arquivos com 0 falha** (inclui N06 27/0, N07 31/0, N92 56/0, N96 43/0, N97 17/0, N80–N93, N57–N79 e S01–S41) |
| Rollback `rollback-teste-s03.mjs` (264–**277**) | **76/76**, Dev idêntico antes e depois |
| E2E HP Chat (N65–N69, N71, N72, N77, N79) | **68/68** |
| E2E Central de Inteligência (N87, N88, N94) + CRM (N53, N27) | passam (N88 e N94 de celular acharam um estouro real de largura — corrigido, ver abaixo; reexecutados: 7/7) |
| E2E release (R02, R07, R08, R11, R18, R19, R20, R21) | passam (R18 acusou um defeito latente — corrigido, ver abaixo) |
| E2E Marketing (N22, N25, N26) e login/rotas (`01-auth-and-routes`) | passam; login/rotas 5/5 |
| E2E desta rodada: N96 (alertas) 5/5 · N98 (oportunidade → conversa → ficha → tarefa) 5/5 · N99 (criativos) 5/5 | passam |
| Compatibilidade das migrations 264–277 com as funções de borda atuais | ver `estrategia-de-publicacao.md` §3: 16 de 17 RPCs idênticas, `chat_events_enqueue` com o mesmo contrato |

## Itens pendentes da rodada anterior — resolvidos com causa provada
1. **N06 e N07** (6 verificações): **não era defeito de código.** O Dev tem gasto **real** da Meta (sincronização horária `source='api'`, 41 linhas de 06/11 a 18/12, R$ 1.343,78) na mesma organização dos testes; ele somava aos períodos do teste (ex.: +R$ 331,14 na série). Com o gasto da organização isolado **dentro da transação desfeita** (`delete from mkt_spend_daily where org_id = v_org`), ambos passam; as funções `mkt_series/overview/spend_manual_upsert` só existem nas migrations 106/107/109/119 (nenhuma ≥ 264). O gasto real do Dev ficou intacto (41 linhas).
2. **R21**: **eram duas expectativas antigas do teste, não defeito de tela.** (a) A ficha da conversa abre **por padrão** desde a Sprint 02.1 (`hp-conv-panel-v3`, já em produção; antes era "-v2", recolhida) — o teste agora valida a ficha aberta, ocultar, reabrir e restaurar. (b) Desde a migration 131 o **pacote só nasce quando a 1ª parcela é paga** — confirmar a venda não cria pacote (esperado `p: 0`). Melhoria acrescentada: a lista de tarefas da ficha agora **atualiza em tempo real** quando a tarefa é criada em outro lugar (`crm_tasks` no Realtime; migration 276). Cobertura nova no N98 (desktop, tempo real, preferência salva e celular 390).

## Defeitos reais achados pela regressão e corrigidos nesta rodada
- **Estouro de largura no celular (390 px)** na Central de notificações dos alertas (botões "Marcar todas…/Reavaliar agora" sem quebrar linha e nome de campanha longo): `flex-wrap`, `min-w-0` e quebra de palavras. Pegos por N88 e N94; N88/N94 7/7 depois.
- **Mensagem "Alerta resolvido." sumia** porque o cartão era desmontado quando a lista atualizava: a mensagem agora fica no componente pai (era também uma intermitência do teste N96).
- **Defeito latente fora da Sprint 03** (`src/pages/admin/crm/CrmTeam.tsx`, de setembro): a meta do comercial era gravada com `period_start` no **dia 02** quando salva depois das 21h de Brasília (`toISOString()` em UTC), e então o progresso da meta não a encontrava. Corrigido (1º dia do mês local); R18 passa. Linhas de teste antigas com dia 02 ficaram no Dev (dados de QA).

## Intermitências observadas (registradas, causa NÃO determinada)
Na execução em lote, uma vez cada: R07 (Administrativo), R11 (filtros), N22 e N25 (painel de Marketing "Falha ao carregar os indicadores"), N99 (celular). **Todos passaram ao serem reexecutados isolados** (R07 4/4, R11/R18/R20 24/24, N25 8/8, N22/N26 passaram, N99 5/5) e nenhum arquivo da Sprint 03 toca essas telas. Há uma coincidência a considerar: durante a execução de R07 eu editei um arquivo do front (o servidor de desenvolvimento recarrega a página) — isso explica R07/R11 prováveis, mas não N22/N25. Não declaro "instabilidade" como causa: fica **aberto**; se reaparecer, investigar o `statement_timeout` das RPCs `mkt_*` com o gasto real somado no Dev.

## O que NÃO foi verificado
Recebimento real de `referral` da Meta; sincronização real de criativos (desligada; roteiro controlado em `criativos-estados-e-homologacao-controlada.md`); envio de e-mail/WhatsApp dos alertas (não existe; fila e módulo preparados, mock); avaliação agendada dos alertas (sem cron); testes em celular físico; carga em produção; segunda organização real; E2E completo de todas as 100+ especificações (rodei os grupos listados acima, em lotes pequenos e `--workers=1`).

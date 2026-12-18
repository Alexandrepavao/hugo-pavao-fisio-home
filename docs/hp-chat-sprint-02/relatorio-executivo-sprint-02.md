# HP Chat · Sprint 02 — Relatório executivo da execução noturna (18–19/12/2026)

**Resumo em uma frase:** as etapas 02.6.1 a 02.7 estão **prontas e testadas no Dev e no preview**; **nada foi publicado em produção**, nenhum e-mail ou WhatsApp real foi enviado e nenhuma permissão, credencial ou dado real foi alterado.

## 1. O que foi construído
| Etapa | PR | Migration (Dev) | O que entrega |
|---|---|---|---|
| 02.6.1 | [#83](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/83) | 259 | razão de custos por mensagem (estimado → classificado pela Meta), tarifas oficiais versionadas, orçamento de R$ 500/mês editável, **estimativa do custo do modelo fora da janela de 24 h antes de confirmar o envio** |
| 02.6.2 | [#84](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/84) | 260 | Central de Custos com 9 abas, filtros, detalhe por clique, CSV auditado |
| 02.6.3 | [#85](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/85) | 261 | orçamento por organização, unidade e número; alertas 50/75/90/100 (só avisam); destinatários; projeção; e-mail **simulado** |
| 02.6.4 | [#86](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/86) | 262 | leitura oficial `pricing_analytics` (somente leitura), sincronização manual e estrutura da automática, histórico, comparação estimado × webhook × Meta, tela de divergências, **dados simulados identificados** |
| 02.7 | [#87](https://github.com/Alexandrepavao/hugo-pavao-fisio-home/pull/87) | 263 | faturas (manual e CSV), documento em bucket privado, conciliação mensal com 9 estados, ajustes justificados, fechamento/reabertura, propostas de lançamento com revisão humana |

## 2. Estado por subetapa
Todas **prontas no Dev/preview**. Ressalvas honestas:
- **Dados reais da Meta não foram lidos**: o Dev não tem credenciais do WhatsApp e a função não foi publicada em produção. A tela mostra "não lidos" (nunca zeros) e oferece dados **simulados** com faixa "DADOS SIMULADOS" e confirmação digitada.
- **Moeda e fuso da conta Meta continuam "assumidos"** (BRL, America/Sao_Paulo): sem acesso à conta, não foi possível confirmar.
- **E-mail**: estrutura pronta (`supabase/functions/hp-chat/notify.ts`, Resend) e testada com simulação; **não está ligada** e nenhum e-mail real saiu.
- **PDF de fatura não é lido automaticamente** (só guardado); os campos digitados/CSV são a fonte dos valores.

## 3. Funcionalidades principais (02.7, o que o responsável vai usar)
Fechamento mensal de 12 meses · importar fatura (manual ou CSV com prévia e modelo) · recusa de fatura duplicada (número+conta e SHA-256 do documento) · documento aberto por link temporário de 60 s · composição (líquido da fatura − referência do HP − ajustes) com tolerância configurável (padrão R$ 0,05 ou 0,5%) · a fatura é total do mês: **nenhuma mensagem individual é marcada como faturada** · fechar mês guarda retrato · reabrir só gestor, com motivo e histórico · proposta de lançamento (Meta Platforms · Tecnologia e comunicação · WhatsApp Business API · rateio por unidade · competência = mês da fatura).

## 4. Links
PRs: #83 a #87 (empilhados: #83 base `main`; #84 sobre #83; #85 sobre #84; #86 sobre #85; #87 sobre #86). **Preview atualizado** (login da equipe Netlify; banco Dev): https://preview--hp-group-hub.netlify.app — commit `1e75e6fd9d14` (ponta da pilha, inclui 02.6.1–02.7).

## 5. Capturas reais (desktop e celular)
`docs/hp-chat-sprint-02/` → `img-02-6-1/` (visão geral, orçamento, compositor; desktop e mobile) · `img-02-6-2/` (1366×768, 1920×1080, 390 e 375 px; claro/escuro) · `img-02-6-3/` · `img-02-6-4/` (desktop e 390) · `img-02-7/` (6 de desktop e 4 de 390 px: fechamento, faturas, CSV, mês fechado, proposta).

## 6. Resultados dos testes (rodada final)
- SQL no Dev: N72 **83**, N73 **29**, N74 **37**, N75 **29**, N76 **75**; regressão N57 88, N57_site_heart 16, N64 23, N66 23, N67 58, N68 7, N69 64, N70 25, N71 49 — **0 falha em todos**.
- Vitest: 36 arquivos, **465 testes** passaram. `tsc` limpo · ESLint **0 erros** (88 avisos) · build OK.
- E2E (Edge, `--workers=1`): N72 **13/13**, N77 **8/8**, N65+N66+N67+N68+N71 **34/34**.
- Cobertura do que foi pedido: RLS e isolamento por organização (N73–N76), papéis sem permissão (N76, N77), precisão monetária em inteiros (micros/centavos; teste de 0,1+0,2), arredondamento e tolerância, mudança de competência, mudança de tarifa e de moeda, webhook duplicado e fora de ordem, Meta indisponível/limite de taxa/permissão ausente, fatura duplicada, reabertura, documento privado.
- Defeito achado pelo E2E e corrigido: a política de apagar documento do bucket consultava a tabela de faturas sem permissão (agora `private.chat_doc_in_use`).
- **Divergência N63** (leads de teste): não resolvida e **nenhum lead real foi apagado**, conforme orientado.

## 7. Migrations necessárias para produção (nesta ordem, todas aditivas, sem DROP/TRUNCATE/DELETE de dados)
`20261219000259_hp_chat_s2_custos` · `20261220000260_hp_chat_s2_central` · `20261221000261_hp_chat_s2_orcamentos` · `20261222000262_hp_chat_s2_meta_oficial` · `20261223000263_hp_chat_s2_conciliacao` (esta cria o bucket privado `chat-finance-docs` e 3 políticas em `storage.objects`). Aplicar por `npm run migrar:producao -- --aplicar` **depois** do backup.

## 8. Dependências externas
1. **Publicar a função `hp-chat`** em produção (rotas `billing/sync`, `billing/pricing-sync`, captura do `pricing` no webhook) — só a partir da `main` mesclada.
2. **Meta:** confirmar moeda e fuso da conta; confirmar a permissão exata do `pricing_analytics` (a documentação consultada não a fixa) e o fuso do "dia" da consulta; sem isso a leitura oficial responde com mensagem explicativa.
3. **Resend:** chave e domínio verificado para o e-mail de alertas (hoje simulado).
4. Plano de contas: a categoria "Tecnologia e comunicação" só é criada por ação explícita do gestor; a **conversão em conta a pagar está desligada por padrão** e só liga nas configurações da Conciliação.

## 9. Pendências do responsável
Autorizar (ou não) a publicação em produção · ligar/ não a conversão em contas a pagar · fornecer/confirmar os itens da seção 8 · homologar pelo celular o que depende dele (02.3/02.4/02.5) · arquivar a resposta rápida de teste `/homolog025` em produção · **revogar o token do Supabase** usado nesta rodada.

## 10. Riscos
- Estimativa ≠ fatura: por isso o sistema separa estimado/classificado/faturado e só diz "conciliado" com a fatura importada e dentro da tolerância.
- Dados da Meta ainda não confirmados em conta real (seção 2); a tela nunca preenche com zero.
- Bucket e políticas de armazenamento novos em produção (testados no Dev, inclusive acesso negado fora da organização e sem URL pública).
- Pilha de 5 PRs: mesclar na ordem; mesclar o #87 sozinho traria os anteriores (a ponta contém tudo).

## 11. Plano de publicação (aguarda autorização explícita)
1. `npm run backup:producao` (plano Free, sem backup automático). 2. `npm run migrar:producao -- --aplicar` (259–263). 3. Mesclar a pilha (#83 → #87) na `main`. 4. Deploy do frontend a partir da `main`. 5. Publicar a função `hp-chat` com `--producao`. 6. Conferir `version.json`, abrir Custos/Conciliação como administrador, sincronizar a Meta, sem enviar mensagem. 7. Homologar com o responsável antes de ligar a conversão.

## 12. Plano de backup
Exportação completa antes de aplicar (`supabase/tools/backup-projeto.mjs`), guardada em `D:\Claude\backups-hp-group\<data>-producao-core`. Só tabelas novas são criadas; nenhuma existente é alterada além de grants/funções novas.

## 13. Plano de reversão
- **Banco:** `rollback-263.sql`, `-262`, `-261`, `-260`, `-259` (nessa ordem), em `docs/hp-chat-sprint-02/`; **escritos, mas nenhum desta rodada (259–263) foi executado como teste de reversão** — rodar cada um no Dev antes de depender dele em produção (o bucket só se remove vazio).
- **Frontend:** *Publish deploy* no deploy anterior da produção (02.5: `6b24ac8333315953feed7679`).
- **Função:** republicar o `hp-chat` v11 a partir do commit da `main` anterior (`c117583`).

## 14. Impacto na infraestrutura
Novas tabelas pequenas e um bucket privado (limite de 10 MB por arquivo; só PDF, CSV, PNG, JPG). A leitura da Meta é só `GET`, em lotes de 31 dias, com limite de páginas e *backoff*; sem agendamento automático ligado. Nenhum custo de serviço novo foi contratado.

## 15. Produção intacta
Confirmado: produção (`wfqkjrpqkaarpavjheoj`) **só foi lida** nesta rodada (consulta de leitura); migrations 259–263 aplicadas **apenas no Dev**; nenhuma função publicada; nada mesclado na `main`; DNS, credenciais, HP Growth e permissões da Meta não foram tocados; `media_auto_delete=false` e `rollout='admins'` mantidos; HP Chat segue restrito a administradores.

## 16. Roadmap atualizado
02.1–02.5 em produção · **02.6.1–02.7 prontas, aguardando decisão** · depois: publicação em produção (seção 11) → homologação com dados reais da Meta → só então Sprints 03–05 (HP Growth, anúncios, canais, agentes de IA). Ver `preparacao-futuro.md` (somente documentação).

## 17. Lembrete
**Revogue o token do Supabase (`SUPABASE_ACCESS_TOKEN`) usado nesta rodada** e, se quiser, o do Netlify.

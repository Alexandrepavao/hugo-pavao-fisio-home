# HP Chat · Sprint 02 (02.6.1 → 02.7) — Plano de publicação em produção

**Status: preparado, NÃO executado.** Nada abaixo foi feito em produção. Cada passo marcado 🔒 exige a autorização do responsável.

## 1. Validação da ordem dos cinco PRs empilhados

Conferido em 18/12/2026 contra `origin`:

| PR | Branch | Base atual | Commits à frente do anterior | Atrás do anterior |
|---|---|---|---|---|
| #83 02.6.1 | `feat/hp-chat-02-6-1-custos` | `main` | 2 | 0 |
| #84 02.6.2 | `feat/hp-chat-02-6-2-central` | #83 | 1 | 0 |
| #85 02.6.3 | `feat/hp-chat-02-6-3-orcamentos` | #84 | 1 | 0 |
| #86 02.6.4 | `feat/hp-chat-02-6-4-meta` | #85 | 1 | 0 |
| #87 02.7 | `feat/hp-chat-02-7-conciliacao` | #86 | 4 (+3 desta homologação, ainda locais) | 0 |

- Cadeia **linear**: cada branch contém a anterior inteira (`git merge-base --is-ancestor` = sim em todos os elos) e a `main` (`c117583`) **não andou** desde a base — não há conflito nem reordenação a fazer.
- Os cinco PRs estão `MERGEABLE`.
- As migrations 259–263 são as únicas novas e não colidem com a `main` (a última é 258).

### Estratégia recomendada: **um único PR para a `main`** (a ponta, #87)
O `promover.mjs` só aceita PR cuja base é `main`. Mesclar a pilha elo a elo faria o `promover` publicar cinco vezes (cinco deploys de frontend, cinco rodadas de migration), com versões intermediárias incompletas no ar — exatamente o que se quer evitar.

1. 🔒 Depois da autorização, enviar (`push`) os commits desta homologação ao #87.
2. Mudar a base do **#87 para `main`** (`gh pr edit 87 --base main`). O diff passa a conter as cinco etapas; todos os commits de 02.6.1…02.7 continuam presentes, porque a ponta já contém a pilha.
3. O `promover` mescla com `--merge` (merge commit, sem squash) → o histórico das cinco etapas fica na `main`.
4. Os PRs #83–#86 passam a ter seus commits dentro da `main`; o GitHub normalmente os marca como mesclados. Se algum ficar aberto, fechar com comentário "incluído no #87".
5. **Conferência pós-merge:** `git diff origin/main origin/feat/hp-chat-02-7-conciliacao` deve ser vazio e `git log main --oneline` deve conter os 9 commits das cinco etapas.

Alternativa mais granular (só se o responsável quiser publicar por etapa): mesclar #83 sozinho (base `main`) com `promover`, depois retargetar #84 para `main` e repetir. Não recomendo: a 02.6.1 sozinha deixa a tela de Custos sem alertas/orçamento por escopo e dobra o trabalho de backup/deploy.

**Nenhum deploy intermediário incompatível:** o merge na `main` não publica nada por si só (a produção só muda por `netlify deploy --prod`, feito pelo `promover`, e pela publicação da função). Confirmar na hora que o site `hp-group-hub-producao` não tem build automático por push (`netlify api getSite`), por segurança.

## 2. Ordem de execução em produção 🔒

A ordem abaixo difere do plano do relatório anterior em **um ponto**: a função `hp-chat` nova entra **antes** do frontend. Motivo: a função nova só acrescenta rotas e funciona com o frontend antigo, enquanto o frontend novo chama essas rotas (sincronizar a Meta). Assim nenhum momento intermediário tem tela sem rota.

| # | Passo | Comando / ação | Reversível? |
|---|---|---|---|
| 0 | Pré-checagens | `git status` limpo, `node supabase/tools/promover.mjs --pr=87 --ate-preview` passou ("passou, pronto para produção"), preview conferido | — |
| 1 | **Backup** (plano Free, sem backup automático) | `npm run backup:producao` → `D:\Claude\backups-hp-group\<data>-producao-core` | — |
| 2 | **Migrations 259→263** (aditivas; sem DROP/TRUNCATE/DELETE de dados) | `npm run migrar:producao` (simulação) e depois `npm run migrar:producao -- --aplicar` | Sim (ver §4) |
| 3 | **Função `hp-chat`** (v12) | `node supabase/tools/chat-publicar-funcao.mjs --producao` | Sim: republicar a v11 do commit `c117583` |
| 4 | **Merge + deploy do frontend** | `node supabase/tools/promover.mjs --pr=87` (migrations já aplicadas ⇒ "nenhuma pendente"; merge `--merge`; deploy a partir da `main`; confere `version.json`) | Sim: *Publish deploy* no deploy anterior |
| 4b | Atenção (worktree) | `promover.mjs` não termina dentro de um worktree (o passo de produção faz `git checkout main`). Rodar `--ate-preview` aqui e fazer o resto pelo fluxo manual validado em 16/12: `gh pr edit 87 --base main` → `gh pr merge 87 --merge` → `git checkout --detach origin/main` → apagar `.env.local` → `netlify deploy --build --prod --context production --site 324307d8-7697-4f3a-907f-95e572b5b77d` (com `APPDATA`/`GH_CONFIG_DIR` contornando o EXDEV) → conferir `version.json` | — |
| 5 | **Validação pós-publicação** | §5 | — |
| 6 | **Homologação controlada** | §6 | — |

Não se muda: DNS, permissões da Meta, credenciais, HP Growth. Conversão financeira, e-mail real e `media_auto_delete` seguem **desligados**; rollout segue `admins`.

## 3. O que a produção precisa depois do deploy (configuração, não código)
- **Importar a tabela oficial de tarifas** (aba Tarifas; o arquivo BRL já usado no Dev). Sem ela os custos aparecem como "desconhecido" (nunca como grátis).
- **Orçamento mensal:** a migration cria o orçamento inicial de R$ 500; o responsável confirma/ajusta.
- **Categoria "Tecnologia e comunicação":** é criada só quando se gera a primeira proposta de lançamento; nasce **sem classificação de DRE** (o responsável/contador classifica depois).
- **Destinatários de alerta:** e-mails de alerta ficam desligados; ligar só depois de autorizar envio real (ver `auditoria-meta-e-resend.md`).

## 4. Plano de reversão (testado no Dev: 121 verificações, 0 falha)
Material em [`rollback/`](rollback/LEIAME.md); teste reproduzível: `node supabase/tools/rollback-teste.mjs` (Dev only, transação desfeita, compara o Dev antes/depois).

1. **Reversão operacional (preferida, não destrutiva):** `A1-desativar-operacional.sql` — desliga conversão, sincronização automática e e-mail; restaura as definições pré-259 de `chat_send_accepted` e `chat_apply_status` (idênticas às de produção por md5); revoga a execução das 51 novas RPCs. **Nenhum dado é apagado**; contas, faturas, ajustes, propostas, auditoria e conversas ficam preservados. `A2-reativar-operacional.sql` desfaz.
2. **Frontend:** *Publish deploy* no deploy anterior da produção (02.5: `6b24ac8333315953feed7679`).
3. **Função:** republicar a v11 a partir de `c117583`.
4. **Reversão destrutiva (último recurso, só com autorização expressa):** `rollback-destrutivo-263 … 259` nessa ordem; remove as 36 tabelas novas. Contas a pagar já geradas, a categoria criada, o `audit_log` e o bucket `chat-finance-docs` **não** são removidos. Provado no teste: após 263→259 o banco volta ao esquema original e a reaplicação 259→263 reproduz o esquema idêntico.
5. Se algo der errado **depois** de dados reais entrarem (faturas, ajustes): usar só a reversão operacional (1); a destrutiva perderia esses dados.

## 5. Validação pós-publicação (somente leitura / sem envio)
1. `https://hpfisioterapia.com.br/version.json` mostra o commit da `main` publicado; ambiente `production`, banco Core.
2. Versão da função `hp-chat` = v12; `GET /hp-chat/status` (administrador) responde sem segredos.
3. Login de administrador: Custos do HP Chat abre (Visão geral, Consumo, Mensagens, Atendentes, Unidades, Tarifas, Orçamentos, Conciliação, Configurações) sem erro de console; não-administrador não vê o menu.
4. SQL de leitura em produção: 5 migrations registradas; `conversion_enabled=false`; contas a pagar = 0; contagem de `chat_message_cost` coerente com `crm_messages` enviadas.
5. DRE: abrir e comparar com o retrato anterior (nenhum valor muda).
6. Conversas existentes intactas (contagem de `crm_messages`, `chat_events`, `chat_accounts` igual à do backup).

## 6. Homologação controlada (depois do deploy, com o responsável)
Tudo que depende da conta Meta real e não podia ser consultado antes (ver `auditoria-meta-e-resend.md`):
1. `POST /hp-chat/billing/sync` (botão "Consultar a Meta agora"): confirma **moeda** e **fuso** reais da conta.
2. `billing/pricing-sync` para **um dia fechado** (ex.: ontem): confirma disponibilidade do `pricing_analytics`, permissões, estrutura real da resposta, e se o `start` das barras alinha com o fuso de cobrança; compara com o razão.
3. Histórico de consumo: puxar 1 mês fechado, só leitura, e conferir a comparação (a divergência é mostrada, nunca corrigida em silêncio).
4. **Uma** mensagem real (somente com autorização, para o número do próprio administrador) para ver o objeto `pricing` no aviso de status e confirmar o nível "classificado".
5. Só então: importar a primeira fatura real e conciliar. A conversão financeira continua desligada até decisão do responsável.

Não gerar tokens novos, não alterar permissões da Meta, não copiar segredos de produção para o Dev.

## 7. Riscos e mitigação
| Risco | Mitigação |
|---|---|
| Migration 259 redefine `chat_send_accepted` e `chat_apply_status` (caminho de envio/recebimento) | testada no Dev e no teste de rollback; reversão operacional restaura as definições de produção por md5 |
| Frontend publicado antes da função | ordem do §2 (função antes) |
| Custos "desconhecido" até importar tarifas e a v12 capturar `pricing` | documentado; nunca vira zero |
| DRE "despesas totais" passa de n/d a 0 na primeira conta a pagar | só com a conversão ligada; sem mudança de valores; categoria nasce sem classificação |
| Nenhum backup automático (Free) | passo 1 obrigatório |

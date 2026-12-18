# Rollback das migrations 259–263 (HP Chat Sprint 02.6.1 → 02.7)

Estes arquivos foram **gerados a partir das próprias migrations** e **testados** em transação descartável do Dev (`node supabase/tools/rollback-teste.mjs`; último relatório em [`ultimo-relatorio-teste.txt`](ultimo-relatorio-teste.txt): 121 verificações, 0 falhas, e o Dev idêntico antes e depois). Nada disto foi executado em produção.

## Qual rollback usar

| Situação | Use | Apaga dados? |
|---|---|---|
| Problema depois de publicar (qualquer um) | **A1 – operacional** | **Não** |
| Voltar a ligar depois de corrigir | **A2 – reativar** | Não |
| Descartar de vez o módulo, só em Dev/ambiente descartável ou com autorização expressa | rollback destrutivo 263 → 262 → 261 → 260 → 259 | **Sim** |

**Em produção só o A1 é permitido sem nova autorização.** Os destrutivos exigem decisão expressa do responsável e backup prévio (`npm run backup:producao`).

## A1 — desativar sem apagar nada (`A1-desativar-operacional.sql`)

Ordem sugerida: (1) reverter o frontend no Netlify para o deploy anterior; (2) reverter a função `hp-chat` à versão anterior; (3) rodar o A1.

O A1 faz, em uma transação:

1. Desliga a **conversão em contas a pagar**, a **sincronização automática com a Meta** e o **e-mail de alertas** (os valores anteriores ficam na auditoria, que continua gravando).
2. Devolve `public.chat_send_accepted` e `private.chat_apply_status` às definições de **produção anteriores à 259** (o conteúdo é idêntico ao da produção; só as quebras de linha CRLF da produção foram desconsideradas na comparação): o razão de custos **deixa de ser alimentado** e nenhuma mensagem nova gera custo. O envio continua normal.
3. Fecha o acesso (`REVOKE EXECUTE`) às 51 RPCs novas. As tabelas continuam com RLS e sem acesso direto.

Fica tudo guardado: faturas, custos, tarifas, orçamentos, alertas, ajustes, propostas, conciliações, dados da Meta e auditoria. O teste confere a contagem de **todas** as tabelas antes e depois.

## A2 — reativar (`A2-reativar-operacional.sql`)

Reaplica as duas funções da migration 259 e devolve os acessos. Depois dele o esquema e as permissões ficam **idênticos** ao original (conferido por impressão digital de funções, colunas, índices, gatilhos, políticas e permissões). **Não** religa conversão, sincronização automática nem e-mail: isso continua sendo decisão manual.

## Rollback destrutivo (`rollback-destrutivo-26X.sql`)

Executar **na ordem inversa**: 263, 262, 261, 260, 259. Cada arquivo remove só o que a sua migration criou:

- 263: tabelas de faturas, conciliações, ajustes, eventos, propostas e configurações; funções; políticas do bucket.
- 262: tabelas da Meta (execuções, preços, configuração) e funções.
- 261: orçamentos por unidade/número, alertas, fila de e-mail e funções; **devolve** `chat_budget_check`, `chat_budget_alerts_pending` e `chat_budget_alert_read` à definição da 259.
- 260: só funções de leitura.
- 259: devolve as duas funções de envio/status às definições de produção e remove o razão, as tarifas, os orçamentos e as funções.

**Não removem:** contas a pagar já convertidas (`public.payables`), a categoria “Tecnologia e comunicação”, centros de custo, a auditoria (`audit_log`) e o bucket `chat-finance-docs` (a API do Storage não permite apagar bucket por SQL; esvazie e remova pelo painel, se quiser). O teste confirma que contas a pagar, categoria, auditoria, mensagens, eventos e números continuam intactos após cada passo.

Depois de cada passo o teste verifica que (a) tudo o que a migration criou sumiu e (b) as etapas anteriores continuam funcionando (por exemplo, após o 263 a Meta, os orçamentos e os custos respondem; após o 261 o orçamento global e os alertas voltam à versão da 259).

## O que o teste cobre

Cenário com dados: cinco ou mais faturas, ajustes, 2 propostas (uma convertida em 2 contas a pagar), conciliações com histórico, mês fechado e reaberto, orçamentos por unidade e por número com alertas, e-mails simulados na fila, dados simulados da Meta e auditoria. Sequência: A1 → A2 → rollbacks destrutivos 263…259 → reaplicação das migrations 259…263 → comparação de esquema com o original → importar fatura e abrir Conciliação, Custos, Orçamentos e Meta.

## Defeitos achados pelo teste (já corrigidos)

1. O rollback antigo da 263 removia funções antes das tabelas e falhava (`chat_recon_row` depende do tipo da tabela). Agora: funções que não são gatilhos → tabelas → gatilhos.
2. **A migration 263 perdia o `GRANT EXECUTE` de `private.chat_fin_ok()`**: o `REVOKE` do final do arquivo apagava o `GRANT` do início. No Dev isto estava mascarado por uma correção manual; numa aplicação do zero (produção) o envio de documentos de fatura falharia. A migration foi corrigida (o `revoke` não inclui mais essa função e o `grant` vem depois), e a reaplicação do zero agora reproduz o esquema do Dev.

## Limites

- O teste usa uma transação do Dev (DDL do PostgreSQL é transacional); não há cópia física do banco. Um ensaio em branch/projeto Supabase separado não foi feito porque exigiria criar recurso pago.
- O bucket e seus arquivos não participam do rollback por SQL.
- O rollback do frontend e da função `hp-chat` é feito pelo Netlify/Supabase (versão anterior), não por SQL.

# HP Chat · Sprint 02.1 — publicação e rollback

Referência: commit `e433ed7` da branch `development/hp-chat-sprint-02` (base = `main` em `0f98b9c`, sem conflitos).

## Conferências antes de publicar (17/12/2026)
- `main` não andou desde a base (`0f98b9c`); nenhum arquivo em comum com outras entregas.
- PRs abertas: #73 usa a migration 251; #63, #51, #39 e #2 não usam o prefixo 254 → 254 livre.
- Produção: 164 migrations, **1 pendente (254)**; as funções `crm_conversations_inbox_v2` e `crm_conversations_counts` ainda não existem lá (nada é substituído).
- Migration 254: só `create or replace function` de **dois nomes novos** + `revoke/grant`. Nenhum `DROP`, `DELETE`, `TRUNCATE`, `ALTER`, nenhuma tabela, coluna, índice, política ou dado tocado. `crm_conversations_inbox` (antiga) continua intacta.
- Backup lógico da produção: `D:\Claude\backups-hp-group\2026-12-17-20-39-producao-core` (manifest + `restaurar.sql`).

## Rollback
**Frontend (resolve tudo; o banco não precisa voltar):** a tela antiga usa só `crm_conversations_inbox`, que não foi alterada.
1. Netlify (site `hp-group-hub-producao`, `324307d8-7697-4f3a-907f-95e572b5b77d`) → Deploys → *Publish deploy* no deploy anterior à 02.1: **`6b242d2bac7e7ab21a232f5a`** (commit `0f98b9c`, 17/12 18:42 UTC). Publicação instantânea, sem build.
2. Alternativa pelo Git: `git revert -m 1 <merge da 02.1>` numa branch + PR + `promover`.

**Banco (opcional; só se alguém quiser remover as funções novas — exige autorização, pois é `DROP`):**
```sql
drop function if exists public.crm_conversations_inbox_v2(text, text, text, boolean, timestamptz, int);
drop function if exists public.crm_conversations_counts();
```
Sem a migration o frontend novo não lista conversas; por isso o rollback do banco só vale **depois** do rollback do frontend.

## Validação pós-publicação (produção, só administradores)
Recebimento, envio e status (entrega/leitura), janela de 24 h, lead automático, nota interna, busca e filtros, contadores, ficha lateral, rascunhos, responsividade, permissões e demais módulos do Hub — conferidos sem enviar mensagens a pacientes reais e sem alterar token, webhook ou configuração da Meta.

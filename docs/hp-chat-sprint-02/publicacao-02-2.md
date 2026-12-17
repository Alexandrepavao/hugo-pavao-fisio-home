# HP Chat · Sprint 02.2 — Gestão de atendimento (publicação e rollback)

Branch `development/hp-chat-sprint-02-2` (base = `main` em `70f971f`, já com a 02.1 em produção). **Ainda não publicada**: aguarda autorização.

## O que muda
- **Gestor assume antes de responder.** Conversa com outro atendente: o gestor/administrador lê, acompanha, escreve **nota interna**, assume/transfere e vê o histórico, mas **não envia nem registra mensagem** sem assumir (regra no banco, vale para o HP Chat, o WhatsApp manual e o registro de resposta recebida).
- **Conversa na fila**: quem responde primeiro vira o responsável (assunção automática, registrada). No HP Chat a assunção só acontece quando o envio realmente é aceito (janela fechada, descadastrado etc. não assumem).
- **Assumir com controle de concorrência** (`crm_conversation_assume`, linha travada + responsável esperado): se outra pessoa assumiu antes, nada muda e a tela avisa quem é o responsável agora. Atendente comum só assume conversa da fila; gestor assume de qualquer um (o anterior vira colaborador).
- **Devolver para a fila**, **encerrar/reabrir** (reabrir também ao responder), entrar/sair/adicionar/transferir — tudo no **histórico de responsáveis** (`crm_conversation_events`, só leitura, auditável), visível em "Atendimento da conversa".

## Conferências antes de publicar
- Migration `20261217000255_hp_chat_s2_atendimento.sql`: cria **1 tabela nova** (`crm_conversation_events`, RLS só leitura), 3 funções privadas, 2 funções públicas novas (`crm_conversation_assume`, `crm_conversation_release`) e **redefine** 8 funções existentes (mesmas assinaturas, GRANT/REVOKE repetidos): `crm_conversation_open/post/join/leave/add_participant/transfer/set_status`, `chat_send_prepare`, `private.conv_add_message`. Nenhum `DROP`/`TRUNCATE`/`ALTER` de dado; os `DELETE` aparecem **só dentro do corpo das funções** (sair da conversa / devolver à fila remove a *participação*, como já fazia a função de sair). Nenhum dado existente é alterado ao aplicar.
- Prefixo 255 livre em `main` e nas PRs abertas (#73 usa 251; #63, #51, #39, #2 sem migration nessa faixa).
- Testes: SQL `N67` (48/48), `N57` (88/88), `N64` (23/23), `S19` (96/96), `N66` (23/23); E2E `N67` (5), `R19` (9), `N65` (6), `N66` (6); Vitest 312/312; typecheck e lint sem erros.

## Rollback
**Frontend:** *Publish deploy* no deploy anterior à 02.2 no Netlify (`hp-group-hub-producao`): **`6b244cf4a2ef9c091b79cc7d`** (02.1, commit `70f971f`). A tela da 02.1 funciona com o banco novo (gestor sem assumir apenas recebe a mensagem "assuma a conversa antes de responder").

**Banco (só se necessário; exige autorização por envolver `DROP`):** restaurar as definições anteriores das funções (migrations 077/253/254 = estado de hoje em produção) e remover os objetos novos:
```sql
drop function if exists public.crm_conversation_assume(uuid, uuid);
drop function if exists public.crm_conversation_release(uuid);
drop table if exists public.crm_conversation_events;
-- + reaplicar as definições anteriores de open/post/join/leave/add_participant/transfer/set_status, chat_send_prepare e private.conv_add_message
```
O backup lógico da produção é feito antes de aplicar (`npm run backup:producao`).

## Validação pós-publicação (produção, só administradores)
Responder em conversa da fila (assume); admin em conversa de outro atendente (bloqueio + nota + assumir); assumir com tela desatualizada; devolver à fila; encerrar/reabrir; histórico; envio/recebimento do HP Chat e demais módulos sem regressão.

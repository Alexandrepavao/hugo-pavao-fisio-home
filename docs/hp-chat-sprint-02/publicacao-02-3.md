# HP Chat · Sprint 02.3 — Tempo real e notificações (publicação e rollback)

Branch `development/hp-chat-sprint-02-3` (base = `main` em `df591c7`, com a 02.2 em produção). Publicação aprovada em 17/12/2026 com a condição de privacidade abaixo.

## Privacidade das notificações externas (condição do responsável)
A notificação do navegador (fora do Hub) é **sempre genérica**: "HP Chat — Nova mensagem recebida", "HP Chat — Novo atendimento na fila" ou "HP Chat — Atendimento transferido para você", com o corpo "Abra o Hub para ver." Nunca leva nome, telefone, trecho da mensagem ou dado clínico (`desktopPayload` em `notify.ts` nem recebe esses dados). As prévias dentro do Hub continuam para os usuários autorizados. Testes: Vitest (textos aprovados e corpo fixo) e E2E N68 "Privacidade" (captura o que sairia da `Notification` e confirma que nenhum nome, telefone, texto da mensagem ou identificador aparece).

## O que muda para a equipe
- **Mensagens em tempo real:** a mensagem do contato, o envio da equipe e a mudança de estado (enviada → entregue → lida) aparecem na conversa aberta e na lista sem recarregar. Indicador **"Ao vivo"** no topo da lista (vira "Reconectando…" se a conexão cair).
- **Aviso interno:** conversa minha ou da fila que recebe mensagem (e que eu não estou vendo) mostra um aviso no pé da lista (10 s, clicável abre a conversa) e toca um som; conversa passada para mim também avisa. Conversa de outra pessoa nunca avisa.
- **Contadores:** Minhas / Fila / Não lidas atualizam na hora e o título da aba mostra "(3) Conversas".
- **Configurável (sino ao lado de "Conversas"):** avisar sobre *minhas e fila / só minhas / nenhuma*, som ligado/desligado, tom (suave/claro), volume, "Ouvir o som" e notificação do navegador (só com a permissão da pessoa, só com a aba em segundo plano e sempre com texto genérico). Fica salvo por usuário **neste navegador**; o som é gerado na hora (nenhum arquivo, nenhum serviço).
- **Reconexão automática:** o cliente reconecta sozinho; ao voltar (ou quando a internet/aba volta), a tela busca de novo tudo o que passou. Sem mensagem duplicada: o evento só avisa que algo mudou e a tela busca a lista pelo servidor; avisos têm trava por mensagem.
- As buscas periódicas que já existiam (8/20/30 s) continuam como rede de segurança.

## Banco (migration 256, aditiva)
- Publica `crm_messages`, `crm_conversations` e `crm_conversation_participants` no Realtime do Supabase (já incluso no plano; sem custo extra, sem serviço novo). O Realtime respeita o **RLS**: cada pessoa só recebe o que já pode ler (testado: usuário fora do CRM não recebe nada). Tabelas de histórico, contas e eventos brutos do WhatsApp **não** são publicadas.
- Corrige o texto do aviso de sistema ao assumir conversa da fila ("assumiu a conversa de Usuário" → "assumiu a conversa") e a repetição "por Você: Você" no histórico.
- Sem `DROP`/`DELETE`/`TRUNCATE`. Nenhum dado é alterado.

## Conferências
- Prefixo 256 livre em `main` e nas PRs abertas.
- SQL `N68` 7/7 (Realtime só nas 3 tabelas, RLS ligado nas 3, texto corrigido, usuário sem CRM não lê); E2E `N68` 7/7 (as 6 primeiras rodaram 3 vezes seguidas sem falha): mensagem aparece em <6 s (antes da busca de 8 s), entrega/leitura mudam sozinhas, rajada sem duplicar, aviso + som + contador + título, outra pessoa não avisa, preferências salvas e respeitadas, atribuição avisa, queda de conexão recupera, quem não é do CRM não recebe eventos. Regressão: N65/N66/N67/R19. Vitest 321/321; typecheck e lint sem erros.
- **Não testado em produção real:** o som e a notificação do navegador dependem do navegador de cada pessoa (som só toca depois de a pessoa interagir com a página; notificação exige permissão). Em produção só há conversas de teste do administrador.

## Rollback
- **Frontend (resolve tudo):** *Publish deploy* no deploy anterior à 02.3 (o da 02.2: `6b245c968653408f86ecb06e`). O banco pode ficar como está (a publicação não atrapalha a tela antiga).
- **Banco (opcional, exige autorização por envolver `DROP`):** [`rollback-256.sql`](rollback-256.sql) tira as 3 tabelas da publicação (nenhum dado é apagado) — validado no Dev em transação desfeita.

# HP Chat · Sprint 02.5 — Respostas rápidas, emojis e citação (preview e plano de publicação)

**Status: EM PRODUÇÃO desde 18/12/2026 (UTC)**, aprovada pelo responsável em 18/12/2026 condicionada aos ajustes de citação abaixo (feitos e testados). Registro da publicação e da homologação no fim deste documento.

## Ajustes exigidos pela aprovação (citações)
1. **Falha ao preparar a citação → nada sai, o rascunho fica e a tela pede confirmação.** A função `hp-chat` passou a conferir a citação **antes** de criar a mensagem (`chat_quote_resolve`, só leitura). Se não der (original não encontrada, nota, mensagem sem identificador do WhatsApp, erro de rede), responde `reason: "citacao"` e **não cria nem envia nada**. A tela mostra “Enviar mesmo assim, sem citar?” com **Enviar sem citação** / **Voltar**; o texto e a citação continuam no compositor. Só com a confirmação a tela reenvia com `sem_citacao: true`.
2. **Citação só é registrada se entrou no pedido à Meta.** Ordem na função: resolver → criar a mensagem → montar o corpo com `context.message_id` → **só então** gravar `reply_to_id` (`chat_send_reply_context`, que confere de novo e exige o mesmo identificador). Se não gravar, a mensagem **não sai** (falha registrada como `citacao`) e a tela pede a confirmação. Se a Meta recusar o pedido, a mensagem fica como falha, nunca como enviada.
3. **Nota interna nunca é citada em mensagem ao paciente.** Três travas: (a) o banco só aceita original com `direction` recebida/enviada (nota e aviso do sistema são recusados **mesmo com identificador de WhatsApp forjado**); (b) a tela não oferece “Responder” em nota, nem em mensagem registrada à mão ou sem identificador; (c) em modo “Nota interna” a barra de citação some e nada é citado. O recebimento também ignora citação do contato que aponte para nota.


## O que muda para a equipe
- **Respostas rápidas com “/”:** ao digitar `/` no começo da mensagem (ou depois de um espaço) abre uma lista sobre o texto, agrupada por categoria; continue digitando para filtrar (`/conf`). **↑ ↓** escolhem, **Enter** ou **Tab** inserem (Enter **não envia**), **Esc** fecha. O botão ⚡ abre a mesma lista sem digitar. Endereços (`https://…`) e datas (`10/12`) **não** abrem o menu. No celular o toque na resposta insere.
- **Variáveis:** `{nome}` (primeiro nome do contato) e `{atendente}` (quem está atendendo); a lista já mostra o texto com elas preenchidas. A pontuação que sobrar sem a variável é removida.
- **Personalizar (somente gestor):** menu “⋯ → Gerenciar respostas rápidas” (também no link “Gerenciar” da lista): categoria, atalho (`a-z`, `0-9`, `-`, `_`, 2 a 30 caracteres, único na organização), título e texto de até 1000 caracteres; **arquivar** em vez de excluir (nada é apagado); 5 modelos de partida que só são criados se o gestor clicar. Atendentes **usam** as respostas, mas não alteram.
- **Emojis:** botão 🙂 no compositor, busca em português (“obrigado”, “coração”), abas por grupo, **recentes** (guardados só no navegador), inserção **na posição do cursor**.
- **Citação:** em cada mensagem, **Responder** (e **Copiar**). A barra “Respondendo a …” aparece acima do texto; **✕** ou **Esc** cancelam antes de enviar. A mensagem enviada leva o bloco citado e, no WhatsApp do contato, aparece como resposta àquela mensagem (campo `context.message_id` da API oficial). Quando o **contato** cita uma mensagem, a conversa mostra o original; clicar na citação rola até ele e o destaca. Original muito antigo (fora das últimas mensagens carregadas) é buscado à parte.
- **Celular:** no toque, tocar na bolha mostra **Responder / Copiar** logo abaixo (botões de 36 px+); menu e emojis cabem em 375 px, sem rolagem lateral.

## Banco (migration `20261218000258_hp_chat_s2_comunicacao.sql`, aditiva)
- `crm_messages.reply_to_id` (referência opcional à mensagem citada; `on delete set null`) + índice parcial.
- Tabela `chat_quick_replies` (RLS: leitura por gestão/operação/unidade/comercial; **sem escrita direta**; auditoria). Função `chat_quick_reply_save` (só administrador, `manager`/`ops_admin`; valida e normaliza o atalho; arquivar = `active=false`).
- Função `chat_send_reply_context` (só o autor da mensagem de saída; o original precisa ser da mesma conversa; grava uma vez).
- Redefine `private.chat_apply_message` (webhook) para ler a citação feita pelo contato (`reply_to`), só dentro da mesma conversa. Todo o resto do recebimento segue igual.
- Sem `DROP`/`DELETE`/`TRUNCATE`; nenhum dado existente é alterado. **Não muda permissões existentes, não altera o HP Growth, não liga exclusão automática.**

## Função `hp-chat` (publicar junto)
- `webhook.ts`: lê `context.id` do aviso da Meta (validado como WAMID) e entrega como `reply_to`.
- `handler.ts`: em `/send`, se vier `reply_to` (UUID), registra o contexto pelo banco e acrescenta `context: { message_id }` ao corpo enviado à Meta. **Falha na citação nunca bloqueia o envio** (a mensagem sai sem citar; o motivo vai ao log, sem dados pessoais).
- Já publicada no **Dev** (versão 5). Produção: `node supabase/tools/chat-publicar-funcao.mjs --producao` somente após aprovação.

## Conferências (todas contra o Dev)
- SQL `N71` **49/49** (permissões do gestor/atendente, validação e unicidade do atalho, isolamento entre organizações, anônimo sem acesso, regras de citação, recebimento com citação e idempotência). Regressão SQL N57, N64, N66, N67, N68, N69, N70: todas sem falha (88, 23, 23, 58, 7, 64, 25).
- Vitest completo **393/393** (inclui 19 de respostas rápidas/emoji e 69 da função, 16 deles sobre citação: ordem resolver→criar→gravar, nota, sem identificador, erro de rede, confirmação, Meta recusando). `tsc` sem erros; ESLint sem erros.
- E2E `N71` **8/8** no banco real do Dev (só a chamada à Meta é simulada): criação/arquivamento de respostas, menu `/` por teclado e toque, variáveis, emojis no cursor e recentes, citação (enviar, cancelar por ✕ e Esc, exibir, ir ao original), citação recebida, celular 375 px. Capturas em [`img-02-5/`](img-02-5/).
- **Divergência herdada, não relacionada:** o SQL `N63_meta_growth` acusa 2 falhas no Dev porque o teste supõe a organização sem leads da Meta e há 3 leads reais “Teste Hub”. Investigada e documentada em [`n63-divergencia.md`](n63-divergencia.md); nenhum lead foi apagado e o teste não foi alterado.
- **Não testado com a Meta de verdade:** como a citação aparece no WhatsApp do contato e o recebimento de citação feito pelo celular. Isso exige o número oficial/celular do responsável e será feito só na homologação, só no número de teste.

## Plano de publicação (só após aprovação)
1. Backup da produção (`npm run backup:producao`). 2. Migration 258 (`npm run migrar:producao -- --aplicar`). 3. Merge da PR. 4. Deploy do frontend (`main`). 5. `chat-publicar-funcao.mjs --producao`. 6. Homologar no número do administrador: criar uma resposta rápida, usar `/`, emoji e citar uma mensagem; confirmar no celular como a citação aparece.

## Rollback
- **Frontend:** *Publish deploy* no deploy anterior (`6b2497699b4b2ae7112b0e78`, 02.4). **Função:** republicar a versão anterior do `hp-chat` (Git, commit `7273f89`).
- **Banco, passo 1 (sem apagar nada):** [`rollback-258.sql`](rollback-258.sql) devolve `chat_apply_message` à definição da 02.4 em produção (hash `a8ae9299…`, conferido: o resultado no Dev é idêntico ao da produção). Coluna, tabela e funções novas ficam (inofensivas).
- **Banco, passo 2 (destrutivo, só com autorização expressa):** comentado no mesmo arquivo.

## Publicação (executada em 18/12/2026, UTC)
1. **Backup completo da produção:** `D:\Claude\backups-hp-group\2026-12-18-03-40-producao-core` (113 arquivos, 7,8 MB; a primeira tentativa caiu por reinício de conexão ANTES de qualquer alteração e foi repetida do zero).
2. **Migration 258** aplicada (produção: 169 migrations). O aviso de “DROP/TRUNCATE/DELETE” do script foi conferido: são só ações de chave estrangeira (`on delete set null/restrict`), o gatilho de auditoria e um `revoke`; nenhum comando apaga dado.
3. **Merge da PR #81** → `5cb08e6`. 4. **Frontend** (deploy `6b24ac8333315953feed7679`, `version.json` = `5cb08e61ecf3`, banco de produção). 5. **Função `hp-chat` v11** (`--producao`, a partir da `main`).
6. **Conferências pós-publicação:** `/send`, `/webhook` e rota desconhecida sem credencial → 401; `media_auto_delete = false`; todas as contas do HP Chat com `rollout = admins` (acesso só de administradores); HP Growth intocado.
7. **Rollback verificado:** frontend — deploys anteriores prontos no Netlify (02.4: `6b2497699b4b2ae7112b0e78`; 02.3: `6b247dce8567ba0dec5cb969`); função — fonte da v10 no Git (`7273f89`); banco — [`rollback-258.sql`](rollback-258.sql) (passo 1 produz exatamente a definição de produção anterior, hash `a8ae9299…`, conferido no Dev) e o backup acima.

## Homologação em produção (só o número de teste do administrador e arquivos fictícios)
| Item | Resultado |
|---|---|
| Gerenciar respostas rápidas (criar `/homolog025`) | **OK** em produção. |
| Menu “/” (filtro `/homolog` + Enter insere sem enviar; `{nome}` e `{atendente}` preenchidos) | **OK**. |
| Emoji pelo seletor | **OK**. |
| Responder a mensagem (toque na bolha → Responder → barra “Respondendo a Você”) e enviar | **OK**: a Meta aceitou o pedido **com** `context`; a mensagem ficou com `reply_to_id` apontando para a original e o identificador do WhatsApp. |
| Como a citação aparece no WhatsApp do celular | **Depende do celular do responsável** (não verificado por mim). |
| Falha de preparo da citação, nota interna, mensagem sem identificador | Cobertos por teste (SQL, Vitest, E2E); **não forçados em produção** para não alterar dado real. |

A resposta rápida de teste `/homolog025` continua cadastrada (visível só a quem acessa o HP Chat, hoje só administradores); arquive-a em *Gerenciar respostas rápidas* quando terminar a homologação.

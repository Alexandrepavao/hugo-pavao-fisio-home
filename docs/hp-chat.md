# HP Chat — WhatsApp Business oficial nas Conversas do CRM

App Meta **HP Chat** (separado do **HP Growth**: segredos `WHATSAPP_*` × `META_*`). Usa a WhatsApp Cloud API oficial, Graph API **v25.0**. Reaproveita `crm_conversations` / `crm_messages` (migration 077): nada de tabela paralela de mensagens, e o fluxo manual (“Abrir WhatsApp”, wa.me) continua existindo.

## O que a v1 faz (e o que não faz)

| Faz | Não faz (ainda) |
|---|---|
| Recebe mensagens pelo webhook, grava no CRM (pessoa → contato → lead → oportunidade → tarefa → conversa → mensagem) | Baixar mídia (imagem, áudio, documento): grava só o tipo |
| Envia texto livre **dentro de 24 h** da última mensagem do contato | Enviar mídia, botões, listas ou modelos com mídia |
| Envia **modelo aprovado de utilidade** fora da janela, com autorização do contato registrada | Modelos de marketing, disparo em massa, automações, OpenBot |
| Mostra o estado real: na fila → enviando → aceita (aguardando confirmação) → enviada → entregue → lida / não enviada | Dizer “enviada” antes de a Meta confirmar |
| Respeita PARAR / STOP / SAIR / DESCADASTRAR (opt-out) | Reenviar sozinho uma mensagem de que não se sabe o destino |

## Arquitetura

```
Meta ──POST /webhook──▶ hp-chat (Edge Function, sem verify_jwt)
                          ├─ confere X-Hub-Signature-256 (HMAC com o App Secret) e responde só depois de GRAVAR o evento
                          └─ chat_events_enqueue (chave única = sem duplicidade)
pg_cron (1 min) ─▶ chat_tick ─▶ chat_events_drain ─▶ chat_apply_message / chat_apply_status
Equipe ──POST /send (JWT)──▶ chat_send_prepare (banco decide) ─▶ Graph /{phone-number-id}/messages ─▶ chat_send_accepted | failed
Admin ──/status /test /process /templates/sync (JWT + papel)
```

* **A função não confia no navegador**: `/send` e as rotas de admin conferem o JWT e o papel no banco; o webhook é protegido por token de verificação + assinatura.
* **Envio no máximo uma vez**: a mensagem nasce `queued`, passa a `sending` por uma transição atômica, e o `request_id` do clique é único por conversa. Falha de rede sem resposta **não** é reenviada sozinha (“não foi possível confirmar se saiu”).
* **Status só avança** (queued < sending < accepted < sent < delivered < read; `failed` não sobrescreve `delivered`/`read`). Status que chega antes da mensagem fica guardado e é aplicado depois.
* **Janela de 24 h** conta só `last_customer_message_at`, que só o webhook preenche (resposta registrada à mão não abre janela).
* **Isolamento**: o contato é procurado só na organização e na **unidade** da conta (com variação do 9º dígito). A tabela `chat_accounts` liga `phone_number_id` ↔ unidade ↔ funil.
* **Retenção**: o conteúdo bruto do evento é apagado ao concluir (e em 14 dias); eventos concluídos somem em 30 dias e status em 60 dias (`chat_events_purge`, 06:30).

## Liberação gradual (migration 253)

Cada conta tem `rollout`: **`admins`** (padrão) ou **`team`**.

* `admins`: só `manager` e `ops_admin` veem o compositor do HP Chat e conseguem enviar; o banco recusa o envio de qualquer outra pessoa (motivo `restrito`). Os demais seguem com “Abrir WhatsApp”.
* `team`: quem já pode atender a conversa (participante, ou gestor da unidade) envia.
* **Receber não depende da liberação**: com a conta ativa, quem escrever para o número entra no CRM como lead para a fila da unidade, mesmo em `admins`.
* Quem muda: administrador, em **CRM → HP Chat (WhatsApp)** (pede confirmação ao liberar), com registro na auditoria. Desativar a conta (`active=false`) devolve tudo ao fluxo manual e para de receber.

## Secrets (Supabase → Edge Functions → Secrets). Nunca em `.env`, Git, chat ou documento

| Nome | Obrigatório | Origem |
|---|---|---|
| `WHATSAPP_APP_ID` | sim | Meta → app HP Chat → Configurações → Básico |
| `WHATSAPP_APP_SECRET` | sim | idem (**Chave secreta do app**); usada para validar a assinatura do webhook |
| `WHATSAPP_ACCESS_TOKEN` | sim | token **permanente** de Usuário do Sistema (permissões `whatsapp_business_messaging` e `whatsapp_business_management`) |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | sim | ID da conta do WhatsApp Business (WABA) |
| `WHATSAPP_PHONE_NUMBER_ID` | opcional | ID do número; se informado, o envio só sai por ele |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | sim | valor aleatório **criado por você** (comando abaixo) |
| `WHATSAPP_GRAPH_API_VERSION` | opcional | `v25.0` |

Já existentes e também usados (origens aceitas pela tela): `MKT_RETURN_URL`, `MKT_ALLOWED_ORIGINS`.

```powershell
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
```

A tela **CRM → HP Chat** mostra só “configurado / não configurado” e identificadores públicos. Valores secretos nunca voltam ao navegador, ao banco ou aos logs.

## Webhook

URL: `https://<projeto>.supabase.co/functions/v1/hp-chat/webhook` (produção: projeto `wfqkjrpqkaarpavjheoj`). Em Meta → app HP Chat → WhatsApp → Configuração: cole a URL e o mesmo `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, **Verificar e salvar**, e assine o campo **`messages`**.

## Publicação

```powershell
node supabase/tools/chat-publicar-funcao.mjs               # Dev
node supabase/tools/chat-publicar-funcao.mjs --producao    # só depois de: backup, migrations e testes
```

Ordem em produção: `npm run backup:producao` → migrations 252 e 253 → função → site → Secrets → webhook → cadastrar a conta → validar → só então “Liberar para a equipe”.

## Validação com o número oficial (feita por quem tem o celular)

1. Em **CRM → HP Chat**: “Testar conexão” (todos os itens verdes) e “Sincronizar modelos”.
2. Do seu celular, mande “oi” para o número do HP Chat: a conversa aparece em **Conversas**, na fila da unidade, com “Recebida pelo WhatsApp” e a janela de 24 h aberta.
3. Entre na conversa e envie um texto pelo HP Chat: a mensagem passa por “aceita pelo WhatsApp” e depois “entregue”/“lida” no seu celular.
4. Responda de novo e confirme a janela; mande `PARAR` e confirme que o HP Chat deixa de enviar a você.

## Testes

* SQL (Dev, transação desfeita): `supabase/tests/novos/N57_hp_chat.sql` (87 verificações), `N64_hp_chat_liberacao_gradual.sql` (22).
* Função (sem Meta real): `supabase/tests/functions/hp-chat.novo.test.ts` (27).
* Regressão: S19 (conversas), S01 (isolamento), E2E `R19-central-conversas` (fluxo manual intacto) e `e2e/novos/N65-hp-chat.spec.ts` (tela sem credenciais).
* Nenhum teste chama a Meta de verdade.

## Reversão

Nada é removido por esta entrega. Para pausar: desativar a conta na tela (ou `active=false`). Para voltar ao estado anterior: apagar a função `hp-chat` e remover o webhook na Meta; as colunas e tabelas novas são aditivas e não afetam o restante do Hub. O CHECK de `crm_messages.delivery` foi **ampliado** (acrescenta `whatsapp_cloud`); nenhum valor existente muda.

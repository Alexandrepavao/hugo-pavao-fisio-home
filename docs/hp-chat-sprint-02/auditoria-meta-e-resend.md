# Auditoria da integração real com a Meta e da infraestrutura de e-mail (Resend)

Data: 18/12/2026 · Regras desta rodada: produção só em **leitura**; nenhum secret copiado para o Dev; nenhuma permissão alterada; nenhum token novo; nenhuma mensagem enviada; nada publicado.

## 1. Meta (WhatsApp Business) — o que foi e o que não foi possível confirmar

### Por que a consulta real à Meta não pôde ser feita agora
As credenciais da Meta (`WHATSAPP_ACCESS_TOKEN` etc.) existem **somente como Secrets da Edge Function** `hp-chat` em produção. Nenhuma API do Supabase devolve o valor de um secret, e eu não devo (nem posso, sem publicar código) ler esse valor. A função em produção (v11) **não tem** as rotas que leem moeda, fuso e `pricing_analytics` (`billing/sync` e `billing/pricing-sync` existem só no código da Sprint 02.6.4, ainda não publicado). Executá-las exigiria publicar a nova função, o que a rodada proíbe. Conforme a sua instrução, essas consultas ficam **reservadas para a homologação controlada após o deploy** (§1.4).

### Confirmado em produção, somente leitura (sem usar o token)
| Item | Resultado | Como foi obtido |
|---|---|---|
| Secrets do WhatsApp existem em produção | Sim: `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_API_VERSION`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (**só os nomes**; valores não lidos) | API de gestão do Supabase, listagem de nomes |
| Segredos do HP Growth separados | Sim: os `META_*` são outros nomes; o HP Chat só lê `WHATSAPP_*` | idem + `config.ts` |
| Identificação da conta | 1 conta cadastrada, ativa, não é de teste, 1 WABA (final …0076), `rollout = admins` | tabela `chat_accounts` |
| O token consegue ler a conta | **Indício forte, não prova**: há 2 modelos sincronizados da Meta (`message_templates`, categoria UTILITY, status APPROVED) em 17/12, e essa leitura exige acesso de gestão à conta | tabela `chat_templates` |
| Envio e status reais | 11 mensagens com status “lida” e 33 avisos de status processados (17–18/12) | `chat_message_status`, `chat_events` |
| Função publicada | `hp-chat` **v11** (18/12), sem as rotas de custo | API de gestão, listagem de funções |

### Não confirmado (e por quê)
| Item pedido | Situação |
|---|---|
| Moeda da conta | **Não confirmada.** O valor vem de `GET /{waba}?fields=currency,timezone_id`, rota só existente na função nova. Continua “assumida: BRL” e marcada como tal na tela. |
| Fuso de faturamento | **Não confirmado.** Idem (`timezone_id`). Continua “assumido: America/Sao_Paulo”. |
| Disponibilidade de `pricing_analytics` e permissões | **Não confirmada.** A documentação da Meta não nomeia a permissão exigida para este campo; só um pedido real mostra se o token atual basta. |
| Estrutura real da resposta | Só a **documentada** (abaixo); a real fica para a homologação. |
| Histórico de consumo | A documentação informa lookback de **1 ano** (desde 01/12/2025). Disponibilidade real: a confirmar. |
| Objeto `pricing` nos avisos de status | Os 33 avisos em produção estão com o conteúdo já limpo após o processamento, e a v11 não grava o objeto `pricing`. Só será observado depois do deploy, nos primeiros envios reais. |

### 1.3 O que a documentação da Meta diz (fonte: [Analytics — WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/analytics))
- Pedido: `GET /{WABA_ID}?fields=pricing_analytics.start(<unix>).end(<unix>).granularity(DAILY|HALF_HOUR|MONTHLY)…` com `dimensions` (COUNTRY, PHONE, PRICING_CATEGORY, PRICING_TYPE, TIER) e `metric_types` (COST, VOLUME).
- Resposta: `pricing_analytics.data[].data_points[]` com `start`, `end`, `country`, `pricing_type`, `pricing_category`, `volume`, `cost` e, com a dimensão TIER, `tier` (ex.: `"0:750000"`).
- **A resposta não traz a moeda.** `COST` é “aproximado” e vem na moeda da conta de mensagens, por isso a moeda precisa ser lida do WABA (`currency`) — é exatamente o que `billing/sync` faz.
- **O fuso dos dias não está documentado** para este campo (a página só diz que os dados de modelos usam UTC). Isto importa: nossa leitura pede os dias à meia-noite de São Paulo. **Verificação obrigatória na homologação:** comparar o `start` do primeiro ponto com o `start` pedido.
- Paginação não é descrita para este campo (o código tolera a ausência de `paging`).
- Permissão exigida: **não informada** na página.
- Os dados são descritos como aproximados — por isso a comparação com a fatura (02.7) continua sendo a verdade financeira.

### 1.4 Plano de homologação controlada (depois do deploy, todos só leitura, com o administrador logado, sem enviar mensagem)
1. `POST /hp-chat/billing/sync` → grava moeda e `timezone_id` reais. **Critério:** moeda de 3 letras; se ≠ BRL, parar e definir a cotação (a tela já exige câmbio documentado para faturas em outra moeda).
2. `POST /hp-chat/billing/pricing-sync` para **um dia** já encerrado (ex.: 17/12). **Critérios:** HTTP 200; `status = ok`; `start` dos pontos = dia pedido (senão, ajustar o recorte antes de qualquer conciliação); categorias reconhecidas pela tabela de tarifas; nenhuma linha “desconhecida” sem ser reportada.
3. Se a Meta recusar (código de permissão): registrar o código e a mensagem, **não** gerar token novo nem mudar permissão sem a sua decisão; a tela já mostra o erro e “não lido”, nunca zero.
4. Comparar o dia com o razão estimado (aba Integração Meta) e registrar a diferença.
5. Enviar **uma** mensagem real apenas se você autorizar, para conferir o objeto `pricing` do aviso de status.

## 2. Resend — infraestrutura existente

**Conclusão: não é necessária outra chave nem outro domínio.** O Hub já tem Resend como provedor único de e-mail desde setembro/2026.

| Verificação | Resultado |
|---|---|
| Código existente | `auth-email-hook` (e-mails de autenticação), `notify-dispatch` (lembretes), `patient-invite` e `netlify/functions/send-email.mts` (convite de equipe), todos pela API do Resend |
| Secrets em produção (só nomes) | `RESEND_API_KEY`, `EMAIL_FROM`, `SEND_EMAIL_HOOK_SECRET` **existem** nas Edge Functions de produção (a documentação antiga dizia que não; isso mudou) |
| Remetente | `EMAIL_FROM` = “HP Group <contato@hpfisioterapia.com.br>” (documentado; valor não lido) |
| Domínio (DNS público, leitura) | `resend._domainkey.hpfisioterapia.com.br` publicado (DKIM); `send.hpfisioterapia.com.br` com SPF e MX do provedor; SPF da raiz inclui o Hostinger; DMARC `p=none`. Compatível com domínio verificado. O **painel do Resend não foi consultado** (exigiria a chave): status “Verified” não está provado por mim |
| Dev | segundo o `docs/transferencia-claude.md`, domínio verificado e envio real validado só para `jan.darioush@yahoo.com.br` |

Mudança feita no código: o módulo de avisos de orçamento (`supabase/functions/hp-chat/notify.ts`) agora **reaproveita `EMAIL_FROM`** quando `CHAT_NOTIFY_FROM` não existe (teste Vitest cobre). **Os disparos reais continuam desligados:** o modo é sempre “simulado” a menos que existam `CHAT_NOTIFY_MODE` e, para envio real, `CHAT_NOTIFY_CONFIRM=ENVIAR_DE_VERDADE`; o módulo ainda **não está ligado a nenhuma rota**, e o teste prova que ter `RESEND_API_KEY` + `EMAIL_FROM` sozinhos nunca liga o envio.

Para ligar no futuro (decisão sua): (1) ligar o módulo a uma rota/cron; (2) `CHAT_NOTIFY_MODE=teste` com `CHAT_NOTIFY_TEST_RECIPIENT` (só e-mail autorizado) e conferir; (3) só então `real` + confirmação. Nenhuma chave nova é pedida.

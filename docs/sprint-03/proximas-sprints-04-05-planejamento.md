# Planejamento — Sprint 04 (Instagram Direct e Messenger) e Sprint 05 (OpenBot e agentes de IA)

**Somente auditoria e planejamento. Nada foi implementado, ligado ou contratado.** Base: código e migrations até a 275 (Dev). Fatos sobre a Meta marcados "(confirmar)" precisam ser relidos na documentação oficial no início de cada sprint — mudam com frequência e **não foram verificados nesta rodada**. Valores em reais **não** são prometidos aqui: só fórmulas e fatores de custo.

## 0. O que já existe e será reaproveitado
| Peça | Onde | Uso nas sprints |
|---|---|---|
| Webhook assinado + fila de eventos idempotente (`chat_events`, `chat_events_enqueue/drain`) | `supabase/functions/hp-chat`, migrations 252–273 | mesma fila para Instagram/Messenger (mesma assinatura do app Meta); só muda o *parser* |
| Aplicação da mensagem (`private.chat_apply_message`), mídia, status, custos | HP Chat Sprint 02 | generalizar de "telefone" para "identificador do canal" |
| Conversa por pessoa e canal | `crm_conversations` (`unique (org_id, person_id, channel)`; check `whatsapp/phone/email`) | ampliar o check para `instagram_direct`, `messenger` |
| Origem do anúncio (referral) e atribuição | `biz_ctwa_capture`, `mkt_touches`, N82/N90 | anúncios "Click-to-Instagram Direct/Messenger" (confirmar campos do `referral`) |
| Cadastro de agentes e atividade (humano/IA/sistema, repasse, tokens, custo) | `biz_agents`, `biz_agent_activity`, `private.biz_agent_log`, `biz_agent_summary` (migração 272, vazias) | base do Sprint 05 |
| Dimensão canal e filtro "canal" na Central | `biz_breakdown('channel')` | passa a mostrar os novos canais sem mudar a tela |
| Alertas configuráveis, custos consolidados | 267, 275 | custo de IA vira categoria de custo monitorado → CAC "completo" |
| Flags por organização e privacidade do referral | `biz_commercial_settings`, 273 | o mesmo padrão (desligado por padrão, validação jurídica) |

Lacunas já conhecidas: `chat_accounts` é específico de WhatsApp (`phone_number_id`, `waba_id`); `chat_message_cost` mede custo do WhatsApp (categorias de preço da Meta); a Caixa de conversas assume telefone como identidade.

---
## SPRINT 04 — Instagram Direct e Messenger

### Arquitetura sugerida
```
Meta (Page / Instagram profissional) ──webhook assinado──▶ edge hp-chat (rota única, parser por "object")
        object=instagram | page                                  │
                                                                 ▼
                         chat_events_enqueue (idempotência por mid) ─▶ chat_events ─▶ drain ─▶ chat_apply_message (generalizada)
                                                                                                  │
   chat_channel_accounts (nova; 1 por Página/IG, token em segredo do servidor) ◀── resolve a conta  ├─▶ crm_conversations (channel = instagram_direct|messenger)
   chat_contact_identities (nova; IGSID/PSID ↔ people)                                            ├─▶ mkt_touches (referral de anúncio)
                                                                                                  └─▶ biz_agent_activity (quando houver agente)
Envio: Send API da Meta pela mesma fila de saída (outbox) com checagem da janela de 24 h
```
Decisão central: **não criar um segundo "HP Chat"**; generalizar o caminho existente com `channel` e uma tabela de identidades. WhatsApp não pode regredir (flag por canal).

### Dependências
- Conta Instagram **profissional** ligada a uma Página do Facebook; acesso ao Gerenciador de Negócios do HP; verificação do negócio (confirmar se exigida).
- App Meta com produto Messenger/Instagram e **App Review** das permissões de mensagens (confirmar nomes atuais; historicamente `pages_messaging`, `instagram_manage_messages` / equivalentes do login do Instagram) — **o prazo de análise da Meta é o gargalo: abrir cedo**.
- Webhook inscrito por Página/IG; política de privacidade e termos já publicados no site (conferir texto para mensagens de redes sociais).
- Segredos novos no servidor (token de Página/IG): nunca no banco em texto aberto, nunca no chat/Git.

### Permissões e privacidade
Somente administradores configuram; atendentes veem conversas do canal conforme a regra atual da Caixa. Identificadores IGSID/PSID são **escopados por app/página** (não são telefone): não cruzar automaticamente com pessoas do WhatsApp — unificação por **ação humana** (mesclar contatos) ou por dado fornecido pelo contato. Consentimento/LGPD: mesma base legal e aviso do WhatsApp; nenhum dado de paciente enviado à Meta (inclusive Conversions API continua desligada).

### Custos esperados
- Mensagens Instagram/Messenger: historicamente **sem cobrança por mensagem** pela Meta dentro das regras de janela (confirmar). Custo do canal = esforço de atendimento + infra do Supabase/Netlify (marginal).
- Custo que muda: **tempo de desenvolvimento e homologação** e o App Review. Sem custo recorrente novo conhecido; registrar `cost_micros = 0 (conhecido)` ≠ `nulo (desconhecido)`, para não inventar zero.

### Sub-etapas
| # | Entrega | Pronto quando |
|---|---|---|
| 04.0 | Auditoria da documentação oficial, definição de permissões, contas de teste, **abrir o App Review** | checklist assinado; contas de teste funcionando; pedido enviado |
| 04.1 | Modelo: ampliar `crm_conversations.channel`; `chat_channel_accounts`; `chat_contact_identities`; migrations aditivas, rollback documentado | testes SQL (isolamento, unicidade, RLS) verdes; WhatsApp inalterado (N60–N92) |
| 04.2 | Recebimento: parser `instagram`/`page` → fila; assinatura; idempotência; eventos ignorados contados | testes de função (Vitest) com cargas fictícias; nenhuma mensagem real |
| 04.3 | Identidade e pessoa: criar/achar pessoa por identificador; mesclar manualmente com WhatsApp | N-novo de identidade; sem mescla automática por nome |
| 04.4 | Envio com regras da janela (24 h; etiquetas de agente humano — confirmar), erros traduzidos, limites | simulador de Graph; homologação com conta de teste |
| 04.5 | Caixa de conversas: selo/filtro de canal, composer com aviso de janela, mídia suportada | E2E + capturas desktop/celular |
| 04.6 | Origem de anúncio e atribuição para os novos canais; Central mostra canal | referral fictício → toque pago → CPL por canal |
| 04.7 | Homologação, flags por canal, plano de publicação com backup | relatório e rollback de teste |

### Riscos
App Review negado/demorado; mudanças de política/API da Meta; janela de 24 h bloqueando respostas tardias; identidade fragmentada entre canais (duplicidade de leads e CAC inflado → mostrar "possível duplicidade", nunca mesclar sozinho); tokens de Página expirando; volume de mídia diferente do WhatsApp.

---
## SPRINT 05 — OpenBot e agentes de IA

> **Aprofundado em `docs/sprint-05/openbot-planejamento-aprofundado.md`** (OpenBot antes de Instagram/Messenger; VPS Hostinger KVM 4 dedicada, nunca a da Lumina; agentes, repasse, conhecimento, memória, custos, auditoria, kill switch, modos simulação/aprovação humana, limites clínicos, sub-etapas e mockup da Central de Agentes). Nada implementado nem provisionado.

> "OpenBot" é tratado como **runtime de agentes externo ou próprio, ainda a definir** (provedor, hospedagem e contrato não estão documentados no repositório). A primeira decisão da sprint é essa.

### Arquitetura sugerida
```
Mensagem recebida (qualquer canal) ──▶ chat_apply_message ──▶ regra de roteamento por conversa (humano | IA | híbrido)
                                                                          │ (IA)
                                    fila "agent_jobs" (servidor) ◀───────┘
                                          │
                              Edge Function "agente" ──▶ LLM (chave só no servidor) + ferramentas LIMITADAS
                                          │                 (ler contexto comercial; propor resposta; agendar só por função auditada)
                                          ├─▶ modo SOMBRA: grava sugestão (não envia)
                                          ├─▶ modo ASSISTIDO: humano aprova e envia
                                          └─▶ modo LIMITADO: envia sozinho só em intenções autorizadas, com limite e escalonamento
                                          ▼
                       biz_agent_log (início/fim, repasse, tokens, custo)  ──▶ custos consolidados (categoria "IA") ──▶ CAC completo
```
Reaproveita `biz_agents`/`biz_agent_activity`; o **repasse IA↔humano** já está modelado (`handoff_from_agent_id`, motivo).

### Dependências
Definição do runtime/OpenBot e contrato de integração; chave do provedor de LLM em segredo do servidor; Sprint 04 não é pré-requisito técnico para o WhatsApp (a IA pode começar no canal que já existe); base de conhecimento aprovada (serviços, preços, políticas) mantida pelo comercial; revisão jurídica (LGPD, saúde, consentimento, transparência de que é IA).

### Permissões e segurança
Agente **nunca** altera preço, cancela venda, envia cobrança, dá orientação clínica/diagnóstico, nem toca em dados clínicos; ferramentas por lista permitida; todo envio auditado com o agente responsável; botão "assumir conversa" sempre disponível; limites por conversa/dia; dados mínimos no prompt (sem prontuário); registros de conversa retidos conforme política; testes com pessoas fictícias. Prompt injection: conteúdo do paciente é dado, não instrução.

### Custos esperados (fórmula, sem valores inventados)
`custo da conversa = Σ(tokens de entrada × preço de entrada + tokens de saída × preço de saída) × nº de turnos × (1 + reprocessamentos) + infra`
Fatores: modelo escolhido, tamanho do contexto (histórico + conhecimento), nº de mensagens por conversa, modo (sombra gera custo sem envio), avaliação/QA (também consome tokens). Medir em **piloto sombra** antes de qualquer estimativa para o orçamento; gravar `cost_micros` por atividade e orçar em `chat_budget_versions` (avisa, não bloqueia). Pode haver cobrança do OpenBot/hospedagem (a definir).

### Sub-etapas
| # | Entrega | Pronto quando |
|---|---|---|
| 05.0 | Decisão do runtime/OpenBot, escopo de intenções, política de IA (jurídico) | documento aprovado |
| 05.1 | Contrato de integração e fila `agent_jobs`; função interna de gravação já existente | testes de isolamento e idempotência |
| 05.2 | Guardrails: lista de ferramentas, limites, filtros de saída, escalonamento por palavra/sentimento/valor | suíte de casos adversariais fictícios |
| 05.3 | Base de conhecimento versionada e aprovada | revisão do responsável |
| 05.4 | **Modo sombra** no WhatsApp (sugere, não envia) + painel de qualidade | taxa de aceitação medida em conversas reais autorizadas |
| 05.5 | Modo assistido (humano aprova) e repasse IA↔humano na Caixa | E2E com agente fictício |
| 05.6 | Custos de IA nos custos consolidados; alertas de custo/tempo; CAC completo | indicadores N93 repetidos com a categoria nova |
| 05.7 | Modo limitado por intenção, ampliação gradual, plano de reversão (desligar por flag) | critérios de aceite do responsável |

### Riscos
Resposta errada/promessa indevida; vazamento de dado pessoal ao provedor; custo imprevisível; dependência de fornecedor; paciente confuso sobre estar falando com IA (transparência obrigatória); atribuição distorcida (conversas "resolvidas pela IA" sem venda); regressão do HP Chat.

---
## Ordem recomendada
1. **04.0 já** (abrir App Review — é espera externa) e **05.0** (decisões/jurídico) em paralelo: só papel e contas de teste, sem código.
2. **04.1 → 04.7** (Instagram/Messenger), com flags por canal.
3. **05.1 → 05.4 em sombra no WhatsApp** podem começar assim que 05.0 estiver aprovado; não dependem do 04.
4. **05.5 → 05.7** só após medir custo e qualidade no modo sombra.
5. Antes de cada publicação: backup, preview, migrations uma a uma, flags desligadas.

Fora de escopo agora: qualquer integração real, mensagem real, chave, conta ou contratação.

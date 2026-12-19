# Sprint 05 — OpenBot integrado ao WhatsApp oficial (planejamento aprofundado)

**Somente planejamento.** Nada foi implementado, contratado, instalado ou ligado; **a VPS não foi provisionada**, nenhuma chave de IA foi criada e nenhum agente fala com paciente. Base: código e migrations até a 277 (Dev). Aprofunda a seção "Sprint 05" de `docs/sprint-03/proximas-sprints-04-05-planejamento.md`.

## 0. Decisão de ordem
**OpenBot + WhatsApp oficial vem antes de Instagram Direct/Messenger.** Motivos: o WhatsApp já está em produção (webhook assinado, fila idempotente, envio auditado, custos, orçamento), é o canal onde estão a captação paga (Click-to-WhatsApp) e o agendamento; o ganho de resposta imediata é maior que abrir novos canais; e a Sprint 04 depende de revisão de app da Meta (espera externa) — pode correr em paralelo só no papel. O desenho de agentes já nasce **independente de canal** (campo `channel`), para o Instagram/Messenger entrarem depois sem refazer nada.

## 1. Infraestrutura (decisões e fronteiras)
```
Paciente ── WhatsApp Cloud API ──▶ Edge Function hp-chat (JÁ EXISTE; assina/valida; credenciais da Meta só aqui)
                                          │ chat_events → chat_apply_message  (HP Supabase)
                                          ▼
                              HP Supabase (Postgres, RLS, Realtime, Auth)
              ┌────────────── fila `agent_jobs` + funções `agent_*` (security definer, auditadas)
              │                                   ▲  │
              │ (consulta apenas saída: HTTPS)    │  │ resposta / sugestão / ação proposta
              ▼                                   │  ▼
 VPS Hostinger KVM 4 — DEDICADA ao OpenBot   ◀────┘  Central de Agentes (front do Hub)
   • runtime do OpenBot + workers dos agentes            • aprovar, assumir, pausar, kill switch
   • sem credencial da Meta, sem service_role geral      • custos, qualidade, auditoria
   • chave de IA própria do projeto (cofre do servidor)
```
| Tema | Decisão proposta | Por quê |
|---|---|---|
| Hospedagem | **VPS Hostinger KVM 4 nova e dedicada ao OpenBot** (porte a confirmar no momento da contratação: 4 vCPU/16 GB/NVMe; preço **não verificado**) | isolamento total: o que roda lá só serve ao HP Group |
| **Lumina** | **Nenhum acesso, reuso, configuração ou migração da VPS da Lumina.** Nada do OpenBot do HP toca nela, nem para "aproveitar capacidade" | outro projeto/cliente; regra permanente do HP Hub |
| Banco | **HP Supabase** (o mesmo do Hub; fila, memória, base de conhecimento e auditoria no Postgres, com RLS por organização) | uma fonte da verdade; reaproveita `biz_agents`/`biz_agent_activity` |
| WhatsApp | envio **sempre** pelo caminho existente (`chat_send_*` pela Edge Function `hp-chat`); a VPS **não guarda** token da Meta | se a VPS for invadida, não envia mensagem fora da trilha auditada |
| Direção da rede | a VPS **só faz chamadas de saída** (puxa trabalho de `agent_jobs`); nenhuma porta pública além de SSH por chave/VPN; sem webhook entrando na VPS | superfície mínima |
| Credencial da VPS | papel de banco **restrito** a executar `agent_*` (não é `service_role`), rotacionável e revogável de uma vez | o kill switch inclui revogá-la |
| Observabilidade | log estruturado local + `agent_events` no banco; alerta de falha/atraso no sino (reaproveita as notificações da migration 276) | operação sem planilha |
| Backups | estado do OpenBot reconstruível (config e conhecimento versionados no Git/banco); VPS com snapshot | nada insubstituível na VPS |

## 2. Agentes
Todos começam em **modo simulação** e sobem de degrau **por agente, por organização e por intenção**, sempre reversível.

| Agente | Missão | Pode | Não pode | Repassa a humano quando |
|---|---|---|---|---|
| **Supervisor** | Classificar a conversa (intenção, urgência, estágio) e rotear para o agente certo ou para humano | ler resumo comercial; escolher agente; marcar etiqueta/prioridade | responder paciente diretamente; mudar dados | intenção desconhecida, sentimento negativo, pedido de humano, termo clínico |
| **Primeiro contato** | Responder em segundos a quem chegou por anúncio/site; apresentar a clínica; coletar nome e necessidade | mensagens de abertura aprovadas; perguntas de coleta; registrar nota | preço fora da tabela publicada; promessa de resultado; orientação clínica | qualquer dúvida clínica; paciente pede pessoa; sem resposta útil em N turnos |
| **Qualificação** | Descobrir objetivo, região/unidade, convênio/particular, urgência e disponibilidade | perguntar; atualizar campos do lead **por função auditada**; mudar etapa só para as permitidas | diagnosticar; descartar lead sozinho (apenas sugerir) | dor aguda/sinal de alerta, caso fora do escopo, lead de parceiro/empresa |
| **Agendamento** | Oferecer horários reais e marcar | consultar disponibilidade (só leitura) e **propor** horários; criar o agendamento pela função auditada em modo liberado | reagendar fora das regras, abrir exceção de agenda, mexer em pacote/pagamento | conflito, pedido de exceção, paciente com sessões em andamento, qualquer cobrança |
| **Recuperação de leads** | Retomar quem parou (sem resposta, não agendou) dentro das regras do WhatsApp | mensagem de retomada **somente com modelo aprovado** quando a janela de 24 h fechou; no máx. M tentativas | insistir após "pare"/opt-out; abordar quem já é paciente ativo | resposta negativa, opt-out, qualquer queixa |
| **Confirmação de consultas** | Confirmar, lembrar e registrar remarcação/cancelamento | lembretes com modelo aprovado; registrar confirmação | cancelar/remarcar sozinho fora das regras; falar de saúde ou valores | pedido de remarcação complexo, no-show recorrente, reclamação |

Intenções e fluxos são **versionados** (`agent_flows`) e cada versão precisa de aprovação do responsável antes de ir a produção.

## 3. Modos de operação (degraus)
1. **Simulação**: roda sobre conversas **fictícias ou histórico anonimizado**; nada é enviado, nada é gravado no cadastro real. Mede acerto e custo.
2. **Sombra**: lê conversas reais **autorizadas**, gera a resposta que daria, **não envia**; o painel compara com o que a equipe respondeu.
3. **Aprovação humana**: o agente propõe e **uma pessoa aprova** (ou edita) antes do envio; é o padrão de entrada em produção.
4. **Limitado**: envia sozinho **só** em intenções liberadas (ex.: primeiro contato e confirmação), com limite por conversa/dia, horário e escalonamento automático.
Nenhum degrau libera ação clínica, cobrança ou mudança de preço (§6).

## 4. Repasse (handoff) para humano
Gatilhos objetivos: pedido de humano; sentimento negativo ou reclamação; termo clínico/dor/medicamento; valor ou desconto; falha repetida (N turnos sem avanço); fora do horário configurado; erro do agente; confiança baixa. Ao repassar: a conversa vai para a fila do time certo (`crm_conversations` + atribuição), o agente **para de responder** nela, grava o motivo e entrega **resumo** (quem é, o que quer, o que já foi dito). "Assumir conversa" existe sempre, em um clique, e vale imediatamente (o worker confere o dono da conversa antes de cada envio). Reaproveita `handoff_from_agent_id` e o motivo já modelados na migration 272.

## 5. Conhecimento, memória e permissões
- **Base de conhecimento**: serviços, unidades, horários, política de pagamento e perguntas frequentes — **tabela versionada**, cada item com dono, data e aprovação; o agente só cita o que está aprovado; o que não está → repassa. Valores só os da tabela vigente (nunca calculados pelo agente).
- **Memória contextual**: por conversa/pessoa, **mínima e estruturada** (preferências de horário, unidade, objetivo declarado, etapa), com data e origem; nada de prontuário, diagnóstico ou texto clínico; expira por regra e pode ser **apagada** a pedido (LGPD).
- **Permissões**: o agente é um **papel próprio** (`agent`) por organização/unidade; cada ferramenta é uma função `agent_*` na lista permitida, com RLS; nenhuma ferramenta escreve fora de `crm_*` comercial e `agenda` via função auditada.
- **Dados do paciente**: o que vai ao provedor de IA é o **mínimo** (primeiro nome, mensagem, contexto comercial). Sem prontuário, sem CPF, sem endereço completo, sem dados de saúde estruturados; telefone mascarado. Provedor com contrato de **não treinar com os dados** e retenção mínima; registro de operador na LGPD; **revisão jurídica** antes de modo sombra com dados reais.

## 6. Limites de ação clínica e comercial (regras duras, testadas)
O agente **nunca**: dá diagnóstico, orientação terapêutica, prescrição, interpretação de exame ou aconselhamento de dor; promete cura/resultado; altera preço/desconto; cobra, estorna, cancela venda; acessa prontuário/evolução; envia mídia clínica; fala de outro paciente; se apresenta como pessoa (transparência: "assistente virtual do HP Group" na primeira mensagem). Resposta de saída passa por **filtros** (lista de termos, regex de valores, política) antes de qualquer envio; falha no filtro = repasse.

## 7. Controle de custo, auditoria e parada de emergência
- **Custo**: cada chamada grava tokens × tarifa **versionada** do modelo em `biz_agent_activity` (já existe `cost_micros`); orçamento por agente/dia/mês no padrão de `chat_budget_versions`; **teto duro** (pausa o agente), alerta a 70/90 % no sino; custo de IA vira categoria dos custos consolidados → CAC completo. Medir primeiro no modo sombra; **nenhum valor foi estimado aqui**.
- **Auditoria de decisão**: para cada resposta/ação — entrada resumida, fluxo e versão, ferramentas chamadas, resultado, quem aprovou, custo — imutável (padrão `private.audit_row`). Painel "Por que o agente fez isso?".
- **Kill switch (parada de emergência)**: botão único na Central (administrador) que, **em uma transação**, (1) desliga todos os agentes da organização (`agent_settings.enabled=false`), (2) cancela jobs pendentes, (3) revoga a credencial da VPS, (4) notifica os administradores. O worker confere `enabled` **antes de cada envio**; o gateway recusa job se desligado. Também por agente e por canal. Religar exige confirmação e registra quem.

## 8. Sub-etapas, dependências e custos
| # | Entrega | Depende de | Pronto quando | Custo (fator) |
|---|---|---|---|---|
| 05.0 | Decisões: runtime OpenBot, provedor de IA, política de IA, LGPD, escopo de intenções | responsável + jurídico | documento aprovado | horas de pessoas |
| 05.1 | Modelo de dados: `agent_settings`, `agent_flows`, `agent_jobs`, `agent_knowledge`, `agent_memory`, `agent_events`; funções `agent_*`; papel restrito | 05.0 | SQL de isolamento, idempotência e permissões | dev |
| 05.2 | Guardrails e filtros + suíte adversarial **fictícia** | 05.1 | 100 % dos casos proibidos repassam | dev + tokens de teste |
| 05.3 | Base de conhecimento versionada e aprovada | comercial | revisão do responsável | horas de pessoas |
| 05.4 | **Provisão da VPS KVM 4 dedicada** e hardening (chave SSH, firewall, sem portas públicas, atualizações, snapshot) | 05.0 (autorização de gasto) | checklist de segurança assinado | **mensalidade da VPS (confirmar)** |
| 05.5 | Runtime do OpenBot + worker puxando `agent_jobs`; **modo simulação** | 05.1–05.4 | simulação de ponta a ponta com paciente fictício | tokens de teste |
| 05.6 | **Central de Agentes** (front) + kill switch + custos | 05.1, 05.5 | E2E de assumir/pausar/kill switch | dev |
| 05.7 | **Modo sombra** no WhatsApp com conversas autorizadas | 05.5, 05.6, jurídico | taxa de acerto e custo/conversa medidos | tokens de produção (medir) |
| 05.8 | Primeiro contato e confirmação em **aprovação humana** | 05.7 aprovado | critérios de aceite do responsável | tokens + tempo da equipe |
| 05.9 | Qualificação, Agendamento e Recuperação em aprovação humana; depois **limitado** por intenção | 05.8 | métricas de conversão sem queda de satisfação | idem |
Sem estimativas inventadas: custo mensal = mensalidade da VPS + `Σ tokens × tarifa` (medido no sombra) + tempo da equipe aprovando.

## 9. Riscos e mitigações
Resposta errada ou promessa indevida (filtros + aprovação humana + sombra); vazamento de dado ao provedor (minimização, contrato, revisão jurídica); custo imprevisível (teto duro, alertas, sombra primeiro); dependência de fornecedor (camada fina `agent_*`, provedor trocável); paciente confuso (transparência + "falar com pessoa"); violação das regras do WhatsApp (janela de 24 h e modelos aprovados; opt-out respeitado); VPS comprometida (sem credencial da Meta, papel restrito, revogável); regressão do HP Chat (agente fora do caminho de recebimento: **só consome** `agent_jobs`; recebimento e envio atuais não mudam); atribuição distorcida (conversa "resolvida pela IA" só conta venda com contrato).

## 10. Mockup
`docs/sprint-05/central-de-agentes-mockup.html` (dados **fictícios**, página estática; captura em `central-de-agentes-mockup.png`).

## 11. Fora de escopo agora
Contratar ou configurar a VPS, instalar o OpenBot, criar chave de IA, ler conversa real, enviar mensagem, mexer na VPS da Lumina.

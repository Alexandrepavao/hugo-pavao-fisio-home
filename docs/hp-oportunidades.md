# HP Oportunidades — carteira de créditos e aquisição de oportunidades

Módulo do HP Group Hub (mesmo login, mesma organização, mesmo banco). Parceiros aprovados e alunos da Academy **habilitados** compram créditos e usam o saldo para liberar o contato de pessoas que procuram fisioterapia, acompanhando cada contato no próprio CRM.

> **Estado desta entrega: somente Dev, pagamento em SANDBOX.** Não há provedor de pagamento contratado: o pagamento real está **bloqueado por constraint no banco** (`marketplace_settings.real_payments_enabled = false`) e os benefícios da Academy estão **desligados** (sem função que os aplique). A política comercial está **PENDENTE de validação**. Nada foi para produção.

## 1. O que foi construído (migrations 160–164)

| Migration | Conteúdo |
|---|---|
| `160_oportunidades_base` | Configuração por organização (`marketplace_settings`), permissão financeira específica (`marketplace_permissions`), **preços versionados** (`credit_price_versions`, `credit_packages`, `credit_package_versions`, imutáveis, piso R$ 0,64), benefícios futuros desligados (`credit_benefit_rules`), **habilitação profissional** (`marketplace_enablements` + checklist), elegibilidade (`private.mkt_eligibility`), etapas do CRM do comprador |
| `161_oportunidades_carteira` | `credit_wallets`, **`credit_ledger` imutável**, `credit_payment_orders`, `credit_webhook_events` (idempotência), `credit_chargebacks`, `private.credit_post` (única porta do saldo), webhook (`credit_webhook_ingest`, só `service_role`), sandbox, reembolso, chargeback, ajuste compensatório, reconciliação |
| `162_oportunidades_aquisicao` | `marketplace_opportunities`, contato protegido, autorizações de publicação, destinatários, `opportunity_purchases`, `opportunity_access_grants`, **desbloqueio atômico** (`mkt_opp_unlock`), CRM privado (`marketplace_deals`), revisão/estorno em créditos, fluxo de publicação |
| `163_oportunidades_indicadores` | KPIs do parceiro e da administração (numerador, denominador, período, modo real × sandbox) |
| `164_oportunidades_extrato_pedidos` | leitura do extrato e dos pedidos do próprio comprador |
| `165_oportunidades_indicadores_series_funil` | séries no tempo (dia/semana/mês), funis, ocupação das vagas, ticket médio, aproveitamento dos créditos e pontos de atenção (somente leitura) |

Front: `src/features/oportunidades/` (módulo do comprador, rota **`/academy/oportunidades`**) e `src/pages/admin/oportunidades/` (administração, rota **`/admin/oportunidades`**, no aplicativo *Parceiros*). Edge Function `supabase/functions/credits-webhook/` (webhook assinado).

Entradas: aba **Oportunidades** na barra do portal (Academy/Parceiro), cartão no topo da Academy e do Portal do parceiro, item no menu do Portal do Fisioterapeuta e item “HP Oportunidades” no app Parceiros da gestão.

## 2. Regras centrais (todas no servidor)

**Elegibilidade** (`private.mkt_eligibility`) considera **separadamente** parceria ativa, matrícula vigente e habilitação:
`pode comprar e adquirir = módulo ligado ∧ habilitação aprovada ∧ sem suspensão/bloqueio ∧ (parceria ativa ∨ matrícula vigente)`.

- Matrícula **não** equivale a habilitação: o aluno vê apresentação, checklist e status; não compra nem lista oportunidades até ser aprovado.
- Quem é parceiro **e** aluno tem **uma** pessoa, **uma** habilitação, **uma** carteira por organização.
- Suspensão e matrícula vencida bloqueiam **novas** compras/aquisições; saldo, histórico e contatos já adquiridos são preservados. Suspensão exige motivo **e** canal de resolução (visíveis ao profissional).
- Nada é condicionado à conclusão de cursos; nenhum crédito grátis, bônus ou desconto automático existe.

**Preços (versionados, nunca no front):** 1 crédito = R$ 0,80; pacotes 500/1.000/2.500/5.000 = R$ 400/800/2.000/4.000; custos 150/225/300 créditos (R$ 120/180/240); sem desconto por volume; piso R$ 0,64 por crédito vendido (com bônus) validado por trigger. Versões são imutáveis: pedidos e aquisições guardam o preço da época.

**Recarga:** escolher pacote → revisar → `credit_order_create` (preço/recebedor definidos no servidor) → pagar → **confirmação autenticada** → crédito **uma única vez** (`recharge:<pedido>`) → extrato + evento financeiro + e-mail (fila `notification_queue`, Resend). Retorno do navegador, URL ou estado do front **nunca** creditam.
Webhook (`credits-webhook`): assinatura HMAC-SHA256 com timestamp (tolerância 5 min), *fail closed* sem segredo; idempotência por (provedor, id do evento); reconciliação de pedido, valor, moeda e recebedor; evento repetido → `duplicate`; estorno/chargeback **antes** do pagamento → `held`, aplicado quando o pagamento chega; `failed/expired` depois de pago nunca rebaixam.

**Desbloqueio (`mkt_opp_unlock`) — uma transação:** trava a oportunidade e depois a carteira (ordem fixa, sem deadlock) → valida elegibilidade, audiência, compatibilidade (área, modalidade, cidade), prazo, autorização vigente, limite de compradores e saldo → desconta (extrato) → concede acesso → registra aquisição → cria o item no CRM do comprador. Chave de idempotência por clique; reenvio devolve a aquisição existente sem nova cobrança; a última vaga nunca é vendida duas vezes. Saldo insuficiente abre a recarga mantendo a seleção; depois de pagar, **pede nova confirmação**.

**Contato protegido:** nome, telefone, e-mail e endereço exato vivem numa tabela **sem policy e sem GRANT**; só `mkt_get_contact` (com concessão ativa; consulta registrada) os devolve. A listagem entrega só campos que o paciente autorizou exibir (`publishable`).

**CRM:** cada aquisição cria um item **privado** em `marketplace_deals` (etapas configuráveis em `marketplace_deal_stages`: contato adquirido → tentativa → em conversa → avaliação agendada → avaliação realizada → proposta → convertido/perdido). Nem outros parceiros nem a gestão leem notas e conversas. **Não** cria paciente, pessoa nem oportunidade interna da HP; o fluxo avaliação → paciente pendente → venda → ativação pela 1ª parcela paga continua intacto. Decisão de projeto: o CRM do comprador usa **etapas próprias** (não a tabela `pipelines` interna) porque o CRM da HP lista todos os funis ativos e passaria a expor itens de parceiros.

**Publicação:** captado → em revisão → aprovado → publicado → (esgotado/encerrado/retirado). Publicar exige: custo definido pela administração, revisão registrada, **autorização do paciente** (quem, como, evidência, escopo, limite de parceiros ≥ limite da oportunidade, validade), meio de contato e destinatários (quando “selecionados”). Limite padrão de 3 parceiros; exclusiva = limite 1 (regime visível antes da aquisição). Revogar a autorização retira a oportunidade. Não há selos “verificado/qualificado”.

**Revisão e estornos (separados):** estorno **em créditos** (problema na oportunidade: contato incorreto, duplicada para o mesmo comprador, inexistente/retirada antes da aquisição, divergência relevante) × **reembolso financeiro** da recarga × **chargeback** (débito do que ainda há na carteira, ocorrência registrada, **bloqueio de novas aquisições** até tratamento). Não fechar o atendimento não é motivo. Ajuste manual = lançamento compensatório com motivo e autor, exige a permissão financeira específica (concedida pelo gestor).

**Indicadores (painéis, versão enxuta aprovada em 02/12):** a gestão vê 3 números de destaque (receita recebida, créditos em circulação, contatos liberados, com a comparação com o período anterior em texto discreto), 4 gráficos (receita por período, créditos emitidos × consumidos, funil do cadastro ao contato, aproveitamento das oportunidades) e a lista *Outros indicadores* (ticket médio, aproveitamento dos créditos, ocupação das vagas, tempo até o 1º desbloqueio, revisão, estorno, conversão em avaliação e em paciente, conversão por origem, quem compra, custo de captação). O parceiro vê uma linha de atenção do dia (tarefas atrasadas, contatos parados há 7+ dias, revisões, pagamentos pendentes), 3 números (créditos, contatos adquiridos, conversão em paciente), o funil real do CRM (etapa alcançada; "perdido" não conta como avanço), contatos por período e a lista de outros indicadores. Sem caixas nem ícones por indicador, sem verde, sem animação, com resumo textual dos gráficos para leitor de tela.

**Indicadores (regras):** cada um devolve numerador/denominador/período; sem base → `null` (“—”), nunca zero. Modo **real** (padrão) não lê simulações nem oportunidades de demonstração; modo **sandbox** lê só simulações. Coorte: aquisições do período e seu andamento. Parceiro+aluno contam uma vez. Receita recebida, créditos disponíveis (obrigação com compradores) e consumo (base provável de reconhecimento — regra contábil a validar) são medidas separadas. Margem e custo de captação: `null` (não há custo registrado).

## 3. Roteiro administrativo (Dev)

1. **Política e acessos**: ligar o módulo; ligar “Simular pagamento (teste)” só em homologação; manter a política como *pendente*; conceder a **permissão financeira** a quem vai ajustar saldo/reembolsar.
2. **Habilitações**: conferir registro e identidade (itens do checklist) → *Aprovar* (ou *Pedir ajustes*); *Suspender* exige motivo e canal.
3. **Oportunidades**: *Nova oportunidade* (campos públicos × contato protegido; custo = nível definido pela administração) → *Enviar à revisão* → *Registrar autorização* → *Aprovar* (registrando a revisão) → *Publicar*. *Encerrar/Retirar* quando necessário.
4. **Carteiras e pagamentos**: extrato por comprador, reconciliação (saldo = soma do extrato), pedidos, reembolso da recarga, tratamento de chargeback, ajustes e o registro dos eventos do provedor.
5. **Aquisições e revisões**: decidir solicitações (aprovar estorno em créditos / negar com justificativa).
6. **Pacotes e preços**: nova versão de pacote ou de preços (nunca edita o passado); piso validado.

## 4. Funcional × sandbox × pendente

| Item | Situação |
|---|---|
| Habilitação, elegibilidade, carteira, extrato, desbloqueio atômico, contato protegido, CRM privado, revisão/estorno, suspensão, chargeback, ajustes, KPIs, preços versionados, administração | **Funcional em Dev** (testes SQL N21/N22 e E2E N53) |
| Pagamento | **Só sandbox** (simulado pelo próprio servidor; marcado “teste”; fora dos indicadores reais) |
| Webhook assinado | **Implementado e testado** (assinatura HMAC em Vitest; idempotência, reconciliação e fora de ordem no banco). **Publicada no Dev** (`verify_jwt=false`, segredo `CREDITS_WEBHOOK_SECRET` só no painel do Supabase) e exercitada com chamadas reais em 01/12: sem assinatura → 401; assinatura errada → 401 e saldo intacto; evento assinado → creditado; mesmo evento de novo → `duplicate`, saldo inalterado. O botão de teste da tela usa o caminho sandbox do banco, que passa pelo mesmo núcleo. Em produção, depois do provedor |
| Provedor real (checkout, assinatura do provedor, reconsulta) | **Não existe.** Depende de contratação e homologação |
| E-mail de confirmação | Enfileirado em `notification_queue`; envio pela Resend depende da publicação/agendamento do `notify-dispatch` (já era assim para os lembretes) |
| Benefícios da Academy | Estrutura pronta e **desligada** por constraint |

## 5. Pendências externas (específicas)

1. **Provedor de pagamento** (decisão e contratação do dono): escolher, contratar, cadastrar o recebedor, implementar o adaptador (mapear o formato do provedor para o evento interno da `credits-webhook`) e a reconsulta; só então relaxar a constraint `mkt_real_payments_blocked` por migration revisada. Os testes de assinatura real, eventos fora de ordem do provedor e reconsulta **não foram exercitados** com provedor real.
2. **Política comercial** (jurídico + comercial): validar textos, preços, janela de revisão, regime de compartilhamento e termos de uso dos dados recebidos (LGPD: base legal do compartilhamento de contato, autorização do paciente e política de retenção).
3. **Edge Function `credits-webhook` em produção**: publicar com `verify_jwt=false` e definir o segredo no painel (nunca no Git), só depois do provedor. No Dev já está publicada.
4. **Entrega de e-mail** (publicar/agendar `notify-dispatch`; domínio na Resend) e rastreio de entrega.
5. **Reconhecimento contábil** das recargas (passivo × receita) — regra a definir com a contabilidade.
6. **Conteúdos da Academy** sobre atendimento comercial/avaliação/proposta/acompanhamento: nenhum curso publicado com esse tema foi encontrado; a tela mostra apenas o que existir.
7. **Validação do registro no conselho**: hoje é conferência humana (item do checklist); não há consulta automática ao CREFITO.

## 6. Testes

- SQL (`supabase/tests/novos`): **N21** (70 verificações), **N22** (40) e **N23** (15: séries, funis, atenção, soma da série = indicador, modo real sem dados = null) — habilitação, elegibilidade, preços/piso/imutabilidade, recarga, webhook (valor/moeda/recebedor divergentes, duplicado, fora de ordem), extrato imutável, publicação, contato protegido, desbloqueio, CRM privado, isolamento entre compradores e organizações, revisão/estorno, matrícula vencida, suspensão, chargeback, ajustes e permissão financeira, expiração/retirada, KPIs (sem dado = null; sandbox separado).
- Apresentação dos indicadores (`src/features/oportunidades/kpi.test.ts`, Vitest, 8): período anterior de mesmo tamanho, granularidade, variação sem base, pontos percentuais, duração legível, minigráfico só com série real.
- Webhook (`supabase/tests/functions/credits-webhook.test.ts`, Vitest, 9 verificações): assinatura válida, ausente, segredo errado, corpo adulterado, timestamp fora de 5 minutos, provedor não habilitado, tipo desconhecido.
- E2E (`e2e/novos/N53-oportunidades.spec.ts`): fluxo completo pela interface, **concorrência real** (duas conexões disputando a última vaga; quatro cliques simultâneos com a mesma chave), isolamento, webhook não chamável pelo navegador, administração e mobile 375 px.

## 7. InfinitePay (Fase 2) — estado e passo a passo

> **Pagamento real TRAVADO.** `private.mkt_real_payments_open()` devolve `false`; nenhum pedido real nasce e `real_payments_enabled` não liga. A abertura está em `supabase/pendentes/20261204000181_abrir_pagamento_real.sql`, fora de `supabase/migrations` (o `promover` não a enxerga). **Nenhuma chamada real à InfinitePay foi feita.**

### Contrato (documentação oficial, conferida em 02/12/2026)
`POST https://api.checkout.infinitepay.io/links` com `handle` (**sem o `$`**), `items` (preço em centavos), `order_nsu`, `redirect_url`, `webhook_url`. O **nome do campo da URL na resposta não é documentado** (aceitamos `url`, `checkout_url`, `link`, `payment_url`, `invoice_url`, `checkout_link`, também em `data`, e gravamos os nomes vistos). Webhook **sem assinatura e sem tipo de evento**. `POST /payment_check` com `handle`, `order_nsu`, `transaction_nsu`, `slug`. **Sem sandbox, sem estorno nem cancelamento por API.** Valor mínimo R$ 1,00.

### Como funciona
- **Migration `20261204000180`** (só Dev; nasceu como `20261202000166` e foi renumerada por colidir com `payout_disputes`; é reaplicável). O Dev mantém no histórico o registro antigo e o novo.
- **Edge Function única `credits-infinitepay`** (`/checkout`, `/return`, `/webhook/<segredo>`), `Verify JWT` desligado (os dois primeiros validam o usuário dentro). **Publicada no Dev** (versão 2), sem segredos.
- Crédito só após `payment_check` com `success` e `paid`, `amount` igual ao pedido e `paid_amount` ≥ pedido; credita o **valor do pedido**, uma vez (por `transaction_nsu` e por pedido). Corpo do webhook e parâmetros do redirect nunca provam nada.
- **Telas:** Carteira (aviso e botão *Pagar com InfinitePay* só quando o modo real estiver ligado; *Continuar pagamento* em pedido pendente; comprovante; volta do checkout com *confirmado/ainda não confirmado/indisponível* e endereço limpo); *Política e acessos* → **InfinitePay** (handle); *Carteiras e pagamentos* → **Registrar reembolso** (referência do reembolso feito no app) e valor pago quando difere do pedido.

### Provas
SQL N24 (41, trava aberta só dentro de transação desfeita) · Vitest do adaptador (28, HTTP simulado) · E2E N53, bloco *InfinitePay (HTTP simulado)* (6: sem botão real em teste; checkout só envia pacote e chave; retorno confirmado e pendente; recusa; handle) · fumaça no Dev: sem segredo → 503, sem login → 401, checkout com trava fechada → 403, pedido inexistente → 404, preflight → 200.
**Não exercitado:** resposta real do `/links` (nome do campo), webhook real, `payment_check` real, formato dos parâmetros anexados ao `redirect_url` (que já leva `?aba=carteira`), tempo de resposta do webhook (a documentação pede menos de 1 s; verificamos antes de responder, de propósito).

### Passo manual do dono (segredos — nunca no chat nem no Git)
1. No painel do Supabase **Dev** → Edge Functions → Secrets, criar `CREDITS_INFINITEPAY_WEBHOOK_SECRET` (texto aleatório longo) e `PUBLIC_SITE_URL` (endereço do site daquele ambiente). Para gerar o texto e copiar sem exibir (PowerShell): `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N') | Set-Clipboard`.
2. Em *Política e acessos* → InfinitePay, salvar o handle.

### Antes do teste real de R$ 1,00 (só por ordem expressa do dono)
- Promover o PR (migration 180) e publicar a função em produção com os dois segredos.
- Aplicar a pendente 181 e ligar `real_payments_enabled` **por SQL conferido** (não há botão de propósito).
- **Falta um pacote de R$ 1,00:** o menor pacote é R$ 400 e a tela só cria novas versões de pacotes existentes. Opções: versão temporária de um pacote (1 crédito por R$ 1,00, depois voltar) ou um pacote de teste dedicado criado por SQL e desativado em seguida.
- Fazer backup antes (produção sem backup automático) e, na 1ª chamada, registrar o nome do campo da URL (`checkout_link_keys`) e confirmar o handle sem `$`. Estorno do R$ 1,00 pelo app da InfinitePay e registro na tela.

## 8. Portal único do fisioterapeuta e parceiro (16/12/2026)

- **Parceiro = fisioterapeuta parceiro da HP.** O parceiro (papel `partner`) passa a entrar em `/fisio`; o login e "Voltar ao Portal" levam para lá. A rota `/parceiro` continua, agora com o nome **Indicações** e dentro da mesma casca.
- **Menu único em três grupos:** Atendimento (Início, Pacientes, Agenda, Meu dia, Desempenho, Repasses, Biblioteca, Chamados, Configurações) · Crescer (Oportunidades, Indicações) · Aprender (Academy, Pesquisas, Tutorial). No celular: Início, Pacientes, Agenda, Oportunidades e **Mais**.
- Oportunidades, Indicações, Pesquisas e Tutorial usam a casca do portal (`FisioChrome`) quando a pessoa é fisioterapeuta ou parceiro; paciente e aluno mantêm a casca simples.
- **Parceiro sem papel de fisioterapeuta:** Início próprio com atalhos; Pacientes e Desempenho mostram aviso claro (sem carteira de atendimento) em vez de erro; Desempenho some do menu. A autorização real continua no RLS e nas funções do banco.
- **Elegibilidade (migration 20261216000250):** o papel de fisioterapeuta ativo vale como parceria. A **habilitação com registro no conselho continua obrigatória**; módulo desligado, papel revogado ou habilitação pendente continuam bloqueando. Teste SQL N26; E2E N64.
- Não liga o módulo, o sandbox nem o pagamento real em produção.

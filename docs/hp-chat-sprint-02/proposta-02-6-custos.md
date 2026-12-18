# HP Chat · Sprint 02.6 — Central de Custos, Consumo e Orçamento (PROPOSTA)

**Status: proposta para aprovação. Nada foi implementado nem aplicado em banco algum.** Maquete visual: [`preview-02-6-custos.html`](preview-02-6-custos.html) (dados fictícios; tarifas de exemplo). Depois da 02.6 vem a 02.7 (conciliação com a fatura da Meta). Sem contratação de serviço adicional: usa o mesmo número, a mesma conta da Meta e o mesmo token já configurados.

## 1. O que a documentação oficial da Meta diz (lida em 18/12/2026)
Fontes: [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/), [mensagens sem modelo](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages), [webhook de status](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status), [Analytics](https://developers.facebook.com/documentation/business-messaging/whatsapp/analytics). As páginas não trazem data de atualização; o que está marcado “(a confirmar)” precisa ser conferido no painel da Meta ou na prática.

| Tema | O que a Meta publica |
|---|---|
| Modelo de cobrança | **Por mensagem entregue**, só de empresa para pessoa (mensagem recebida do paciente não é cobrada), desde 01/07/2025. A conversa de 24 h deixou de ser a unidade de cobrança. |
| Categorias | **Marketing**, **utilidade** e **autenticação** (modelos) e **serviço** (mensagem sem modelo, em resposta ao contato, com a janela de 24 h aberta). Há ainda `marketing_lite`, `authentication-international` e o agente de IA da Meta (por token; **não usamos**). |
| **Nem toda mensagem fora de 24 h custa o mesmo** | Fora da janela só sai **modelo aprovado**; o preço depende da **categoria do modelo** (marketing ≠ utilidade ≠ autenticação) e do **país do número** (prefixo). O HP Chat hoje só envia modelos de **utilidade** fora da janela. |
| Mudança de 01/10/2026 | Mensagens de **serviço passam a ser cobradas**, com **franquia de 1.000 mensagens de serviço por mês por número**, sem acumular, zerando à 0h no fuso da conta de mensagens; e **modelo de utilidade dentro da janela aberta** também passa a ser cobrado. (A página ainda usa o futuro; hoje é depois da data, mas a Meta não afirma “em vigor”. **Será confirmado pelos avisos de status reais**, ver item 6.) |
| Janela de entrada gratuita (anúncio “Clique para o WhatsApp”) | Mensagens dentro dela **não são cobradas**. A página diz “até 7 dias”; a pesquisa trouxe “72 h” em outras fontes. **Não vamos fixar prazo**: vale o que o aviso de status informar (`free_entry_point`). |
| País | O preço depende do **prefixo do destinatário** (Brasil = +55, mercado próprio). |
| Faixas de volume | Só **utilidade** e **autenticação**, por mercado-categoria, somando o portfólio da empresa, zeradas todo mês. Limiares e preços do Brasil **não estão** na página. |
| Tarifas | Tabela oficial em **CSV/PDF/XLSX** (BRL e USD). **A página não traz os valores do Brasil no texto**; só um dado solto: **0,68 centavo de dólar** por mensagem de utilidade/autenticação no Brasil. Valores em blogs de terceiros **não serão usados**. Mudam **só no dia 1º de janeiro, abril, julho e outubro**, com aviso mínimo de 1 mês. Existe tabela com vigência **01/01/2027**; **não sabemos se muda o Brasil**. |
| Moeda | Contas novas podem ser em **BRL**, faturadas pela Facebook Brasil; contas em outra moeda devem migrar até **30/06/2027**; a moeda **não pode ser trocada** depois de criada. **Moeda e fuso da nossa conta: a confirmar.** |
| Pagamento | Sem forma de pagamento cadastrada até 30/09/2026, a Meta **para de entregar** mensagens de serviço (item para conferir no Billing Hub). |
| Aviso de status (`pricing`) | Campos: `billable` (será descontinuado), `pricing_model`, **`type`** (`regular`, `free_customer_service`, `free_entry_point`), **`category`**, **`subtype`** (`free_tier`, `paid_exempt`). **Não traz valor nem moeda.** Vem no status `sent` **ou** no `delivered`/`read`. A Meta não diz se é estimativa ou valor final. |
| Análise de preços (`pricing_analytics`) | Custo e volume por dia/meia hora/mês, país, categoria, tipo e faixa; retrospecto de **1 ano**. A própria Meta diz que é **aproximada** e **pode divergir da fatura**. `conversation_analytics` **deixa de existir em 01/11/2026** (não será usada). Atraso, limite de chamadas e permissão específica: **não documentados**. |
| Fatura | **Não há API de fatura/conciliação documentada.** Fica para a 02.7 (importação da fatura do Billing Hub). |

**Achado do nosso lado:** o webhook atual descarta o objeto `pricing` (só guarda `status`, hora e erro). Portanto **ainda não existe dado real de cobrança** guardado, nem das mensagens de homologação. A 02.6 passa a guardá-lo; assim já dá para comprovar na prática o que a Meta cobra do nosso número.

## 2. Princípios
1. **Nunca chamar de “confirmado” o que não veio da Meta.** Quatro níveis visíveis na tela: **estimado** (calculado no envio) → **classificado** (a Meta informou categoria e tipo no aviso de status; o valor é a tarifa oficial × quantidade) → **conferido** (o total do dia bate com a análise de preços da Meta, que é aproximada) → **faturado** (02.7). Valor sem fonte aparece como “indisponível”, nunca como zero.
2. **Nada de tarifa fixa no código.** As tarifas ficam em tabela **versionada por vigência, país e categoria**; cada importação cria nova vigência e **nunca apaga** a anterior (custo passado usa a tarifa da época). A fonte (arquivo, data, hash) é guardada.
3. **Só administradores** (mesma restrição do HP Chat). Não muda permissões existentes, não toca o HP Growth, não liga exclusão automática.
4. **Aviso, não bloqueio** por padrão: bloquear o envio ao paciente por causa de orçamento é decisão do responsável.
5. Sem moeda “mágica”: mostramos na moeda da conta; **sem conversão cambial** presumida.

## 3. Arquitetura (aditiva, em 4 fases)

```text
Envio (hp-chat /send) ──► estimativa (categoria + país + franquia + tarifa vigente) ──► chat_message_cost  [estimado]
Meta ─ webhook status ──► guarda pricing {type, category, subtype, model, billable} ───► chat_message_cost  [classificado]
Meta ─ pricing_analytics ─ 1×/dia ou botão ──► chat_meta_billing_daily ───────────────► comparação por dia [conferido]
Tabela oficial (CSV) ─ importação do administrador ─► chat_rates (vigências) ────────► recalcula classificados
chat_message_cost ──► visões (hoje/semana/mês, categoria, atendente, unidade, lead, atendimento) + projeção + orçamento/alertas
```

### Tabelas novas (todas com RLS só para administradores, escrita só por função, auditoria)
- `chat_rates`: `org_id, currency, market` (prefixo), `category` (utility/service/marketing/marketing_lite/authentication/authentication_international), `tier_from/tier_to`, `unit_price_micros` (inteiro, sem ponto flutuante), `valid_from/valid_to` (sem sobreposição por restrição de banco), `source` (arquivo, hash, data), `imported_by`.
- `chat_message_cost` (uma linha por mensagem enviada): mensagem, conversa, atendente (autor), unidade, número, prefixo do destino, **categoria estimada**, **tipo/subtipo/categoria informados pela Meta**, tarifa usada (`rate_id`), `estimated_micros`, `classified_micros`, moeda, **nível** (estimado/classificado/falhou-não-cobrado), `estimate_basis` (jsonb: por que foi essa categoria, contagem da franquia, janela de entrada gratuita), `delivered_at`.
- `chat_free_tier_usage`: contagem mensal de serviço por número (derivada do livro), usada só para a **estimativa** (a verdade é o `subtype = free_tier` do aviso).
- `chat_budget` (valor mensal, moeda, 100% = só avisar/ bloquear) e `chat_budget_alerts` (um alerta por limite e mês: **50 %, 75 %, 90 %, 100 %**, idempotente).
- `chat_meta_billing_daily`: linhas da análise de preços (dia, país, categoria, tipo, faixa, volume, custo, moeda, hora da coleta, resposta bruta) — base da conferência e **da conciliação da 02.7**.

### Regras de estimativa (mostradas na tela, versionadas)
1. Mensagem recebida: custo zero. Falha de entrega: **não cobrada** (a estimativa é cancelada).
2. **Categoria:** modelo → categoria do modelo (hoje utilidade); sem modelo → **serviço**.
3. **Serviço:** se o número ainda tem franquia no mês → gratuito (estimado, “312/1.000”); senão, tarifa de serviço do país.
4. **Utilidade/autenticação:** tarifa de **lista** da 1ª faixa; a tela avisa que pode ser menor por faixa de volume (a faixa real só vem na análise de preços).
5. **Origem em anúncio:** se a conversa veio de um anúncio, o envio mostra “pode ser gratuita”, mas **o estimado continua normal** até a Meta classificar `free_entry_point`.
6. A tarifa é a vigente **na data da entrega** (a estimativa usa a do envio e é corrigida; atenção na virada de trimestre).

### Telas (ver maquete)
- **Visão geral:** gasto de hoje, semana e mês; gratuitas × tarifadas; custo por categoria; **consumo diário** (cheio = classificado, hachurado = estimado); **projeção de fechamento** com faixa (média por dia da semana dos últimos 14 dias; só aparece com 7+ dias de dados); orçamento com marcas de 50/75/90/100 %.
- **Atendentes e unidades**, **Leads e atendimentos** (custo por lead, por atendimento e as conversas mais caras, só das mensagens; o gasto com anúncios segue no HP Growth, intacto).
- **Tarifas:** vigentes, histórico, **importar tabela oficial (CSV)** com pré-visualização das diferenças, aviso antes de cada virada de trimestre (ex.: 01/01/2027).
- **Orçamento e alertas:** valor mensal configurável; alertas em 50/75/90/100 % no sino do HP Chat (só administradores) e na tela. Sem e-mail/WhatsApp externo nesta sprint.
- **Na hora de enviar:** um aviso discreto **só quando pode ser cobrado** (“custo estimado R$ …”, “sem custo: franquia 312/1.000”, “pode ser gratuita: veio de anúncio”). Quem atende não vê tabela de preços.

### Fases e entregas
1. **02.6.1 Base:** captura do `pricing` nos avisos de status + tarifas + livro de custos + estimativa no envio + aviso no compositor. *Já valida a regra de 01/10 com os envios de homologação.*
2. **02.6.2 Painéis:** visão geral, categorias, atendentes, unidades, lead/atendimento, histórico diário.
3. **02.6.3 Orçamento:** orçamento, projeção e alertas 50/75/90/100 %.
4. **02.6.4 Dados da Meta:** coleta da análise de preços, conferência diária e tabela pronta para a 02.7 (se a permissão do token não permitir, a tela mostra “indisponível”, sem inventar).
Cada fase com teste SQL, Vitest e E2E (desktop e 375 px), rollback documentado, preview e **aprovação antes de produção**, como nas sprints anteriores.

## 4. Segurança e privacidade
Sem dados pessoais novos: o livro guarda identificadores (mensagem, conversa, atendente). Nenhum texto de mensagem é copiado. Só administradores leem; escrita só por funções `security definer` com `search_path` vazio; auditoria em tudo que muda tarifa ou orçamento. A resposta bruta da Meta é guardada sem credenciais.

## 5. Riscos e o que ainda não sabemos
- **Tarifas do Brasil:** precisam vir do **CSV oficial** da Meta; baixar arquivo exige sua autorização (nome, origem e tamanho serão informados). Antes disso a tela mostra “tarifa não cadastrada”, não zero.
- **Se a regra de 01/10/2026 já vale** e **qual é o fuso/moeda da conta:** confirmar na fase 1 com avisos reais e no Billing Hub.
- **Análise de preços é aproximada** e sem atraso/limite documentados: a conferência mostra diferença, não a esconde.
- **Faixas de volume** só se conhecem pela análise de preços; até lá o valor de utilidade é teto (tarifa de lista).

## 6. Decisões que preciso de você
1. Ao atingir 100 % do orçamento: **só avisar** (recomendado) ou **bloquear modelos tarifados** com liberação de administrador?
2. Valor inicial do orçamento mensal (R$) e quem recebe os alertas (todos os administradores?).
3. Autoriza eu baixar a **tabela oficial de tarifas (CSV, BRL)** na fase 1, ou prefere enviar o arquivo?
4. Posso conferir **moeda e fuso da conta** pelo painel da Meta com você presente (ou você me informa)?
5. Aprova começar pela **02.6.1** e apresentar o preview a cada fase?

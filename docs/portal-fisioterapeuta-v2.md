# Portal do Fisioterapeuta v2 (`/fisio/*`) — reformulação

Fase 1: branch `feat/portal-fisio-v2` (PR #45, **em produção desde 29/11/2026**, commit `8bb8a1c6cc1a`). Fase 2: §9 (branch `feat/portal-fisio-v2b`, PR rascunho, só Dev/preview até aprovação). Capturas comparáveis (conta de QA do Dev, dados de teste do próprio Dev — nenhum dado real): `docs/screenshots/fisio-v2/antes` × `docs/screenshots/fisio-v2/depois` (computador 1440, tablet 820, celular 390), geradas por `e2e/tools/shots-fisio.mjs`.

## 1. Estado verificado antes de mexer
- `main` local estava 29 commits atrás; o trabalho foi feito em worktree próprio `D:\Claude\hp-fisio` (junção de `node_modules` para `hp-mkt-dash`, `.env.local` do Dev, Vite próprio na 5191 com `cacheDir` fora do repositório — `vite.fisio.config.ts` não versionado).
- PRs abertos: #44 (rótulo “Área fisio”, só `AppFrame`), #39 (white label, rascunho), #2 (antigo). **Este trabalho não toca `AppFrame.tsx`, `ui.tsx` (global) nem `app.css`** para não conflitar: o CSS novo é `src/styles/fisio.css`, escopado em `.fx`.
- Antes: Início com 4 cartões altos e listas de linhas; Pacientes = lista de 64 nomes + uma página única de ~4.600 px com todos os formulários empilhados; Desempenho já tinha cartões, mas sem gráficos; Agenda/Meu dia/Chamados eram telas da gestão.

## 2. Matriz de auditoria
Legenda: **Impl.** implementado · **Parc.** parcial · **Aus.** ausente · **N/V** não verificado. “Aceite” = teste que prova (N44 = `e2e/novos/N44-fisio-portal-v2.spec.ts`).

| Funcionalidade | Rota | Origem dos dados | Permissão | Estado atual (depois) | Alteração feita / necessária | Aceite |
|---|---|---|---|---|---|---|
| Início: painel do dia | `/fisio` | `prof_home`, `prof_carteira` (nova), `prof_registros_pendentes` (nova), agenda | profissional ativo (RPC → 42501) | **Impl.** | saudação por hora de Brasília, próximo atendimento, 4 indicadores com “Como é calculado”, agenda em cards, atenção agrupada por paciente, “para registrar”, semana, atalhos | N44-1, N44-2, R35 |
| Carteira de pacientes | `/fisio/pacientes` | `prof_carteira` | só vínculo ativo do próprio profissional | **Impl.** | busca sem acento, filtros (todos, ativos, pendentes, sem retorno, plano perto do fim) com contagem, unidade, mostrar mais, URL (`q`, `estado`, `unidade`, `pagina`), homônimos distinguidos | N44-3 |
| Ficha única | `/fisio/pacientes?pessoa=&aba=` | `prof_carteira`, `professional_journey`, `prof_patient_evolution`, formulários existentes | `has_care_relationship` nas RPCs | **Impl.** (seções reaproveitam os formulários antigos; Resumo é novo) | cabeçalho persistente, Resumo (plano, último/próximo, dor, atenção, pendentes, gráfico de dor), 6 seções | N44-3, N36-1, R37, R40 |
| Avaliação guiada (dados, áreas, relato, condições, medidas, plano, notas internas) | `/apresentacao/avaliacao/:id` | `presentation_*`, `physio_conditions_list`, `prof_measurement_add` | vínculo | **Parc.** | etapa/progresso, navegação, resumo lateral (recolhível no celular), pendências para publicar, seletor de áreas pesquisável com chips (multi), aviso de plano inconsistente (não corrige), estado de salvamento real (`dirty/saving/saved/error/conflict`) + aviso ao sair com alteração não salva. **Não feito:** agrupamento das 16 áreas (o catálogo não tem grupos — não inventei), gráfico de medidas (medidas iniciais têm 1 ponto), refazer o editor de condições (mantido) | N44-4, N36-2 (ver §7) |
| Evidências e casos educativos | mesma, etapa 3 | `evidence_*`, `case_*` | vínculo / revisão clínica pela gestão | **Impl.** sem mudança de regra | só moldura | N36-3 (não executou, §7) |
| Apresentação, orçamento e PDF | mesma, etapas 4 e 6 | `deck_*`, `deck_quote_update` | vínculo; desconto conforme papel | **Parc.** | funcional e inalterado; **miniaturas, painel de conteúdo/configurações e novo fluxo de revisão não foram refeitos** | N42 |
| Publicação e acesso do paciente | mesma, etapa 5 | `presentation_publish`, `patient-invite`, `portal_access_state` | vínculo | **Impl.** sem mudança | publicar, convidar, vender e confirmar pagamento continuam ações distintas; ativação só pela 1ª parcela | N36, N42 |
| Apresentação ao vivo | `/fisio/apresentar` | demonstração isolada | `physio` | **Impl.** sem mudança | link de volta aponta para a seção “Apresentação e documentos” | N34 (§7) |
| Agenda | `/fisio/agenda` | `appointments` (RLS), `set_appointment_status`, telas existentes | profissional vê os próprios | **Parc.** | calendário dia/semana/mês dos próprios atendimentos, cartões, gaveta com ações; “Agendar e gerir” mantém agendar/remarcar/pacotes/espera/disponibilidade (regras de conflito, sessões e fuso inalteradas). **Não feito:** novo agendamento em gaveta | N44-5, R35 |
| Meu dia e logística | `/fisio/dia` | `Productivity`, rota | física | **Parc.** | moldura, cabeçalho, ajuda e tutorial novos; conteúdo da tela é o existente | N35 (§7), N33 |
| Desempenho | `/fisio/desempenho` | `prof_kpis`, `prof_carteira`, agenda | próprio profissional; sem ranking | **Parc.** | indicadores por área com fórmula/fonte/período/escopo, gráficos (situação, realizados por semana), “sem base” em vez de zero. **Aus.:** conversão e tempo avaliação→contratação, objetivos alcançados, chamados/tempo de resposta, ocupação ao longo do tempo, adesão por série (ver §4) | N44-6 |
| Repasses | `/fisio/repasses` | `prof_commission_statement` | só os próprios lançamentos | **Impl.** (R$ vêm da regra configurada; `share_cents_snapshot` preserva a regra aplicada) | previsto × pendente × autorizado × pago × ajustes, por competência e por situação, extrato. **Aus.:** data do pagamento no extrato (não há campo exposto) e canal de contestação (não existe no fluxo de chamados) | N44-6, R39 |
| Biblioteca de exercícios | `/fisio/treinos` | `exercise_list/save/archive` | `physio`; contraindicações restritas | **Impl.** | busca, filtros na URL, cards, “Sem mídia”/“Vídeo disponível”, detalhes e cadastro/edição em gaveta, arquivar (preserva prescrições). **Aus.:** miniatura real (vídeo é Bunny, sem miniatura exposta) | N44-7, R40 |
| Prescrição individual | ficha › Plano e exercícios | `prescription_*` | vínculo | **Impl.** sem mudança | só moldura | R40 |
| Chamados | `/fisio/chamados` | `support_queue/ticket` | clínico: fisio vinculado e gestor | **Parc.** | moldura nova; fila existente | R38 |
| Configurações acessíveis ao profissional | menu da conta | — | — | **N/V** | no portal só há o menu da conta (tutorial, tema, instalar, sair); nenhuma tela de configurações do profissional foi encontrada em `/fisio/*` | — |
| Tutorial por área | Ajuda em cada tela | `src/content/ajuda.ts` (fonte única) | por usuário/organização/versão (localStorage) | **Impl.** (Início, Pacientes, Ficha, Avaliação, Agenda, Meu dia, Desempenho, Repasses, Exercícios, Chamados) | pular/fechar/reiniciar, teclado, nunca executa ação | N44-8 |
| White label | cabeçalho/barra lateral | `DEFAULT_BANNER_BRAND` | — | **Parc.** | marca vem do mesmo ponto do banner da gestão (HP = identidade da org HP); a marca por organização depende do PR #39 | — |
| Tema escuro | botão no cabeçalho | `applyTheme` | — | **N/V** visualmente | tokens `--fx-*` têm variante escura; não conferi todas as telas escuras | — |

## 3. Componentes e tokens
`src/fisio/ui.tsx` (reutilizáveis): `StatusPill`, `Section`, `Kpi`/`KpiRow` (com `HowItWorks`), `Avatar`, `AppointmentCard`, `PatientCard`, `AttentionCard`, `ChartCard` (estado vazio + base), `Bars`/`HBars`/`Line`, `Tabs`/`TabPanel`, `FormSection` (recolhível), `ChipGroup`, `SearchBox`, `ActionBar`, `Drawer`, `Note`, `Empty`, `Loading`, `ErrorBox`, `QueryState`, `Meter`. Casca: `src/fisio/FisioShell.tsx` (vidro discreto só em barra lateral, cabeçalho, barra de ações e barra inferior; superfícies de dados e formulários sólidas). Dados: `src/fisio/data.ts`.
Tokens (`src/styles/fisio.css`, escopo `.fx`): navy = `--primary`; `--fx-blue/-soft`, `--fx-amber/-soft`, `--fx-red/-soft`, `--fx-lilac/-soft` (relato do paciente), com variantes escuras. **Sem verde**: “realizado” usa o azul-marinho; componentes reaproveitados que usavam `text-success`/`hp-badge-success` são sobrescritos só dentro de `.fx`. Tipografia: Manrope/Inter oficiais já carregados; logotipo `hp-logo.png`. Movimento: `prefers-reduced-motion` zera transições e shimmer. Alvos de toque ≥ 36–44 px; foco visível; links “Ir para o conteúdo”.

## 4. Catálogo de KPIs (fórmula · fonte · período · fuso · escopo)
Todos: fuso `America/Sao_Paulo`; escopo = só pacientes/atendimentos/lançamentos do próprio profissional; cada cartão tem “Como é calculado” por botão (teclado/toque). `—` = sem base (nunca zero inventado).
| KPI | Fórmula | Fonte | Período |
|---|---|---|---|
| Atendimentos de hoje | atendimentos seus com início hoje, exceto remarcados | agenda | hoje |
| Ainda a realizar | hoje, agendado/confirmado e horário final ainda não passou | agenda | hoje |
| Pacientes ativos (Início) | vínculos ativos com matrícula ativa **ou sem matrícula**; pendentes à parte | `prof_carteira` | hoje (situação atual) |
| Pendências | atendimentos realizados (14 dias) sem registro de sessão + pacientes com ≥1 alerta (cada paciente 1×) | `prof_registros_pendentes` + `prof_home` | hoje / 14 dias |
| Agendados, Realizados, Cancelados, Faltas | contagem por situação | `prof_kpis` | período escolhido |
| Comparecimento | realizados ÷ (realizados + faltas) | `prof_kpis` | período |
| Ocupação / horas livres | minutos marcados ÷ minutos de disponibilidade cadastrada | `prof_kpis` | período (série no tempo: **aus.**) |
| Ativos vinculados / Novos vínculos | vínculos ativos hoje / criados no período | `prof_kpis` | hoje / período |
| Avaliações pendentes de pagamento | matrículas pendentes | `prof_carteira` | hoje |
| Sem retorno marcado | sem consulta futura agendada/confirmada | `prof_carteira` | hoje |
| Planos perto do fim | sessões realizadas ≥ 80% das previstas (aviso, não regra clínica) | `prof_kpis` | hoje |
| Continuidade após reavaliação | continuidade+manutenção ÷ reavaliações decididas | `prof_kpis` | período |
| Variação média de dor | média de (último − primeiro) NPRS em pacientes com ≥2 registros | `prof_kpis` | período (descritivo; não prova eficácia) |
| Adesão registrada | média de (dias com treino ÷ meta) das prescrições ativas, ≤100% | `prof_kpis` | período (falta de registro ≠ não fez) |
| Nota média / NPS | média 0–10 / %9–10 − %0–6, com nº de respostas | `prof_kpis` | período |
| Receita gerada (da clínica) | valor de tabela das sessões atendidas com lançamento | `prof_kpis` | período (**não é repasse**) |
| Previsto / Pendente / Autorizado / Pago / Ajustes | previsto = sessões pagas a atender × repasse da regra; demais = soma por situação; ajustes = ajuste+estorno | `prof_commission_statement` | período (previsto: hoje) |
Cartões **sem base hoje** (mostram “—” com o motivo): conversão das avaliações em contratação, tempo avaliação→contratação, objetivos alcançados, chamados/tempo de resposta por profissional. Sem ranking clínico entre profissionais.
Gráficos: situação dos atendimentos; realizados por semana (8 semanas); semana atual (dias e estados); dor ao longo do tempo (≥2 registros); repasses por competência e por situação (a data de pagamento não está no extrato, por isso não há gráfico “por data paga”). Todos mostram a base (nº de registros).

## 5. Funções novas (Dev; somente leitura; `revoke … from public, anon; grant … to authenticated`)
- `20261128000156_prof_carteira.sql` — carteira do profissional com estado da matrícula (`patient_enrollments` só é legível por função), último/próximo atendimento e plano; mesmo critério de vínculo do `prof_home` (totais reconciliam: N44-2).
- `20261128000157_prof_registros_pendentes.sql` — atendimentos realizados sem `session_notes`. **Em produção desde 29/11/2026** (aplicadas pelo `promover`, com backup); o Dev as tem desde 28/11. As funções da fase 2 estão na §9.

## 6. Preservado
Regras de agenda (disponibilidade, conflito, remarcação, pacotes/sessões, Google Calendar) — usadas pela tela existente dentro de “Agendar e gerir”; vínculo profissional–paciente e revogação (RPCs/RLS); restrições clínicas (nota clínica e contraindicações só do profissional); plano sempre definido pelo profissional; “venda feita” não ativa paciente; publicar/convidar/vender/confirmar pagamento separados; atalho gestão↔fisio (`go-gestao`); PWA; “ver como”. Nenhum valor de repasse fixo no código.

## 7. Testes e resultados (Dev, `--workers=1`, servidor Vite próprio na 5191)
Typecheck e lint: limpos nos arquivos novos/alterados (o único erro de lint do repositório é `e2e/release/R06…` com `any`, **anterior** e fora desta mudança).
- **Passaram:** R35 (6/6), R37 (5/5), R39 (6/6), R40 (5/5), R38 (5/5), R41 (6/6), N36-1, N33 telas (4/4: varre todas as rotas `/fisio/*` no “ver como”), **N44 novo (10/10)**.
- Expectativas ajustadas por mudança **intencional** de interface (não enfraquecidas): R35 (cabeçalho de Desempenho), R39 (extrato agora em Repasses), R37/N34/R40 (seção da ficha via `&aba=`), R40 (cadastro de exercício agora em gaveta), `DemoPresenter` (link de volta).
- **Falhas anteriores, com evidência (não são desta mudança):** N33-1 — o usuário `qa.manager` do Dev **também é profissional** (resto do teste N43; consulta SQL: 1 profissional ativo), então `prof_home` responde 200; N34-2 — colisão `appt_no_overlap_professional` em 16/11 por resto de execução antiga no Dev (fixtures), o que impediu N34-3…; N36-2 — usa o rótulo “A condição é…”, que **não existe mais na `main`** (substituído pelo editor de condições do PR #41; nenhum arquivo do N36 foi tocado aqui). Por serem `serial`, os testes seguintes dessas suítes não executaram; a cobertura do caminho alterado de N34 (`aba=apresentacao`) foi feita no N44-3.
- **N42 (jornada comercial ponta a ponta) 11/11:** lead pelo quiz → avaliação agendada → paciente **pendente** com vínculo correto → avaliação e prévia → rascunho do PDF 16:9 → convite pelo servidor → venda → pagamento parcial **não ativa** → 1ª parcela quitada ativa → informação em cada área → PDF/segurança. A 1ª execução falhou no passo 3 porque o teste ainda usava `selectOption("#pf-unit")` e esse campo virou seletor Radix no PR #40 (falha **anterior**, de manutenção do teste); troquei pelo helper existente `pickUnit` e a jornada passou inteira pela interface nova.
- `npm run typecheck` ✔ · `npm run build` ✔ (`vite build`, 27 s) · `vitest run`: 183 testes ✔ (+1 arquivo `supabase/tests/functions/google-sync-plan.test.mjs` que falha com “process.exit unexpectedly called” — é um teste do `node:test` coletado pelo Vitest; **anterior**, não toquei) · `eslint .`: 0 erros novos (3 erros `no-explicit-any` em `e2e/release/R06…`, **anteriores**).
- Verificações visuais: 1440/820/390 px sem rolagem lateral em todas as telas (`shots-fisio.mjs` e N44); nenhum elemento `.fx` com cor verde (N44-9); foco visível; Esc fecha gavetas e tour.

## 8. Pendências reais e bloqueios
- **Não feito** (escopo pedido): agendamento em gaveta; miniaturas/painel de revisão da apresentação e do orçamento; agrupamento de áreas; redesenho do editor de condições; refazer Meu dia e Chamados por dentro; tela de configurações do profissional; contestação de repasse; KPIs de conversão/objetivos/chamados por profissional; ocupação ao longo do tempo; miniatura real de exercício.
- Integração CRM/venda/pagamento/ativação: **verificada apenas pelas suítes existentes (N36-1, N42)**; não alterei essas regras.
- Revogar o token do Supabase ao final desta rodada.

## 9. Fase 2 (02/12/2026) — o que foi fechado
Branch `feat/portal-fisio-v2b` a partir da `main` que já inclui o redesign glass (#47). **Só Dev/preview**; produção só com aprovação.
| Item aberto na fase 1 | Resultado |
|---|---|
| Novo agendamento em gaveta | **Feito** — `NewAppointment.tsx`: paciente da carteira, serviço, dia, horário livre (`available_slots`), formato; usa `book_appointment` e `appointment_set_mode` (mesmas regras de conflito, sessões e fuso). Aceite: N45-1 (agenda de verdade e cancela o próprio teste). |
| Miniaturas e painel de revisão do orçamento/apresentação | **Feito** — `DeckReview.tsx`: miniaturas (cada uma é o slide real, reduzido), prévia principal sincronizada, painel lateral com o que entra, produto e orçamento, faixa de estado (Rascunho → Revisão → Versão aprovada). Regras comerciais e testids preservados; aceite: N42 (jornada inteira). |
| Agrupamento das 16 áreas | **Feito como PROPOSTA a aprovar** — 6 grupos (`AREA_GROUPS` em `PresentationWorkspace.tsx`), só organização da tela; o catálogo e os dados salvos não mudam. Trocar os grupos é editar a constante. Aceite: N45-4. |
| Meu dia e Chamados por dentro | **Parcial** — as explicações longas (Google Calendar e prazo/privacidade dos chamados) passaram para “Como funciona”, com a frase essencial visível. A estrutura interna dessas telas continua a existente (já recebe o visual glass da casca). Aceite: N45-5, R10 ajustado. |
| Editor de condições | **Não alterado** — já era em cards compactos e envolve decisão clínica; fica como está. |
| Configurações do profissional | **Feito** — `/fisio/configuracoes`: Meus dados (tela de conta existente + “como apareço”, sem inventar credenciais), Preferências (aparência, reiniciar tutoriais, instalar) e atalhos de disponibilidade e Google Agenda. Aceite: N45-2. |
| Contestação de repasse | **Feito** — botão “Contestar” no extrato → gaveta → registro; a gestão vê e responde em Financeiro › Preços e repasses › Contestações. **Não usa `support_tickets`** (aqueles chamados pertencem ao paciente e ele os vê): tabela própria `payout_disputes`, auditada, um pedido aberto por lançamento. Não altera valor, não estorna, não notifica fora. Aceite: N45-6/7. |
| Conversão, objetivos, chamados por profissional | **Feito com base real** — `prof_kpis_extra`: avaliações → contratação (oportunidade ganha no CRM) e → ativação por pagamento (separadas, com tempo médio só das ativadas); objetivos alcançados; chamados clínicos (abertos, resolvidos, 1ª resposta). Sem base = “—”. Aceite: N45-3. |
| Ocupação ao longo do tempo | **Feito** — `prof_occupancy_weekly`: gráfico por semana (8 semanas), semana sem disponibilidade fica de fora. |
| Miniatura real de exercício | **Bloqueado** — o vídeo é Bunny (reprodução por link assinado) e o sistema não guarda nem expõe uma imagem de capa; precisaria de configuração do Bunny e de uma função nova. Os cartões seguem com “Sem mídia”/“Vídeo disponível”. |
| Tema escuro | **Coberto pelo redesign glass (#47)**, que passou a ser o visual padrão dos três ambientes; não repeti a varredura de contraste de todas as telas. |

Funções novas (somente leitura, exceto as de contestação): `20261202000165_prof_kpis_extra.sql` (`prof_kpis_extra`, `prof_occupancy_weekly`) e `20261202000166_payout_disputes.sql` (`payout_disputes` + `prof_payout_dispute_open`, `prof_payout_disputes`, `payout_disputes_admin`, `payout_dispute_resolve`). **Aplicadas só no Dev.**
Testes: novo `N45` (7), N34 (8/8), N33 (5/5), N36 (7/7), `vitest` 183 ✔, lint sem erros. N34/N36/N33/vitest/lint voltaram a passar: eram falhas de dado de teste no Dev (atendimentos de teste antigos colidindo), de rótulo desatualizado (N36-2 agora usa o editor de condições), de premissa de usuário (N33-1) e de coleta (um script do Node no Vitest; erros `any` do R06).

### Antes da publicação (04/12/2026)
- `main` (HP Oportunidades, PR #46) integrada à branch; conflito só no menu do portal (`FisioShell.tsx`): ficaram “Oportunidades” e “Configurações”.
- **Academy no menu do portal** (pedido do responsável): item “Academy” abre os cursos (`/academy`; a administração continua na gestão) e o cabeçalho da Academy ganhou “Portal do fisioterapeuta” para voltar. Não existia nem no portal antigo. Aceite: N45-8.
- Corrigido: depois de respondida, a contestação não podia ser refeita e, com duas no mesmo lançamento, a tela mostraria a mais antiga. Agora vale a mais recente e há “Contestar novamente”. Aceite: N45-7.
- Os 6 grupos de áreas foram publicados como propostos (“pode publicar”); ajustar é editar `AREA_GROUPS`.


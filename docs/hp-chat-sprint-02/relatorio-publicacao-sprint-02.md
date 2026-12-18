# HP Chat · Sprint 02 (02.6.1 → 02.7) — Relatório de publicação em produção

Data: 18/12/2026 · Autorização do responsável: "HP GROUP — AUTORIZAÇÃO DE PUBLICAÇÃO DA SPRINT 02" (todas as condições cumpridas).

## 1. O que foi publicado
| Item | Resultado |
|---|---|
| **Commit publicado** | `cd0c7fd` (merge do PR #87 na `main`) — `https://hpfisioterapia.com.br/version.json`: commit `cd0c7fda29ac`, ambiente `production`, perfil `v1`, banco `wfqkjrpqkaarpavjheoj` (Core) |
| **Deploy Netlify (frontend)** | `6b25525fe51368b33158fc2d` (site `hp-group-hub-producao`) |
| **Função `hp-chat`** | **v12**, ACTIVE, `verify_jwt=false` (webhook assinado como antes); publicada **antes** do frontend |
| **Migrations aplicadas** | 259 `custos`, 260 `central`, 261 `orcamentos`, 262 `meta_oficial`, 263 `conciliacao` — nessa ordem; produção passou de 169 para **174** migrations |
| **Backup antes de aplicar** | `D:\Claude\backups-hp-group\2026-12-18-15-25-producao-core` (108 tabelas, 5.714 linhas, 112 arquivos com SHA-256 conferido contra o manifesto, contagens iguais às do banco ao vivo) + backup automático da ferramenta de migração `…\2026-12-18-15-28-producao-core` |
| **Pilha de PRs** | #87 (base alterada para `main`) mesclado com merge commit; #83 marcado como mesclado pelo GitHub; #84, #85, #86 fechados com comentário (todos os commits estão na `main`; conferido por ancestralidade e `git diff origin/main origin/feat/…` vazio) |

### Verificações antes de publicar (sobre a base consolidada, PR #87 → main)
typecheck ✅ · lint dos 36 arquivos alterados ✅ · build ✅ · SQL de release no Dev **1.781 verificações, 0 falha** ✅ · E2E (N72, N77, N79 e login/rotas) **30 passaram** ✅ · preview publicado e conferido ✅. Diff consolidado: 143 arquivos, só HP Chat (nada de `meta-growth`, DRE ou financeiro existente).
As cinco migrations foram marcadas pela trava "DROP/DELETE"; inspecionei cada ocorrência: são ações de chave estrangeira e gatilhos em **tabelas novas**, `delete` interno de funções sobre tabelas novas (destinatários, dados *simulados*, linhas de rascunho de proposta) e `drop policy if exists` de uma política criada na própria migration. Nenhuma toca dado existente.

## 2. Configuração de produção (conforme autorizado)
- Orçamento mensal inicial **R$ 500,00** (versão criada pela migration; ação ao atingir o limite: **avisar**, nunca bloquear). Alertas internos em 50/75/90/100%.
- **Tarifas oficiais da Meta (BRL, Brasil)** importadas pela própria migration 259 (3 arquivos oficiais, com SHA-256): 28 tarifas, 14 vigentes (01/10/2026) e 14 futuras (01/01/2027, iguais). Marketing R$ 0,3217; utilidade/autenticação/serviço R$ 0,035.
- Conversão em contas a pagar: **desligada**. E-mail de alerta: **desligado**. Sincronização automática da Meta: **desligada**. Rollout: **admins**. Exclusão automática de mídia: **desligada**.
- HP Growth: **intacto** (hash dos dados de gasto, toques e atribuições idêntico antes e depois).

## 3. Consultas de leitura na Meta (conta oficial)
Feitas pelas rotas da função v12, com o token de servidor já existente, **somente leitura** (nenhuma escrita na Meta, nenhum token novo, nenhuma permissão alterada, nenhuma mensagem enviada).

| Item pedido | Resultado real |
|---|---|
| **Moeda** | **BRL — confirmada pela Meta** (tela marca "confirmada pela Meta") |
| **Fuso de faturamento** | A Meta informou `timezone_id` **25**; na lista oficial de IDs da Meta, 25 = `TZ_AMERICA_SAO_PAULO`. Os dias de `pricing_analytics` começam às 03:00 UTC = **00:00 de São Paulo**, coerente. A tela ainda mostra o IANA como "assumida — ainda não confirmada" porque o sistema só marca como confirmado o que a Meta devolve com nome; o equivalente IANA é uma **inferência pelo nome** do ID (a página não diz isso literalmente). Mantido como está até você confirmar. |
| **Identificação da conta** | WABA terminada em `…0076`, 1 número ativo (o mesmo cadastrado), país BR |
| **`pricing_analytics`** | **Disponível**: 1 consulta (19/11 a 18/12), status `ok`, 1 página, 3 linhas, sem erro nem nova tentativa |
| **Permissões** | A leitura funcionou com o token atual; não foi alterada nenhuma permissão. (A lista detalhada de permissões do token não foi consultada — exigiria chamada de depuração de token que não está no escopo.) |
| **Histórico de consumo disponível** | A conta só tem dados a partir de **17/12/2026** (início do uso): 17/12 — 1 mensagem de *utilidade* cobrada, **R$ 0,035** (faixa 0–250.000) e 10 mensagens de *serviço* (`free_customer_service`, R$ 0); 18/12 — 1 mensagem de serviço grátis. Total cobrado até aqui: **R$ 0,035**. Bate com a tarifa oficial importada. |
| **Classificação real das mensagens** | Vem em `pricing_category`/`pricing_type`: utilidade `regular` e serviço `free_customer_service` — exatamente o que o sistema espera. A classificação **por mensagem** (aviso de status com `pricing`) só começa a ser gravada a partir de agora, com a v12; as mensagens antigas ficam sem custo no razão (a Central mostra 0 mensagens e não inventa valor). |
| **Franquia e regras** | Franquia de **1.000 conversas de serviço/mês por número** (regra oficial conferida na Sprint 02); a tela mostra "0/1.000" e a Meta já marca as respostas dentro da janela como gratuitas. |

## 4. Homologação em produção
| Verificação | Resultado |
|---|---|
| Central de Conversas | abre, lista as 8 conversas, status "Ao vivo", compositor com a estimativa antes do envio (nada foi enviado) |
| Webhook | verificação sem token → 403; POST sem assinatura → 401; eventos inalterados (34); função v12 responde |
| Tempo real | `crm_messages` e `crm_conversations` na publicação `supabase_realtime` e indicador "Ao vivo" na tela |
| Central de Custos | abre para o administrador; todas as abas carregam; "Mês anterior: sem registro" (honesto) |
| Tarifas importadas | 14 vigentes + 14 futuras, 3 arquivos oficiais |
| Orçamento | R$ 500,00, saldo R$ 500,00, alerta em 50% |
| Estimativa de mensagens | componente presente no compositor; custos reais de mensagens só passam a existir com o primeiro envio/recebimento real |
| Conciliação financeira | abas carregam; 0 faturas, 0 propostas, 0 conciliações (nada foi criado) |
| Isolamento de permissões | nenhuma tabela nova com acesso direto para `authenticated`/`anon`; todas com RLS; 0 RPCs novas executáveis por `anon`; bucket `chat-finance-docs` privado; HP Chat só para administradores |
| Lançamentos financeiros indevidos | **0** contas a pagar (era 0), categorias iguais (8), nenhuma despesa/fatura/pagamento fictício criado |
| DRE | funções `dre_*` e dados financeiros com hash **idêntico** ao anterior |
| Dados anteriores | mensagens (23), eventos (34), contas (1), conversas (8), pessoas (207), auditoria — iguais |
| Console | apenas o aviso antigo "An unknown error occurred when fetching the script" (já existia antes desta sprint; causa não determinada) |

Capturas da produção (sem dados pessoais): [`img-producao/`](img-producao/) — visão geral, configurações com moeda confirmada, leitura da Meta concluída.

## 5. Efeito da consulta à Meta nos dados de produção
Escritas feitas **somente em tabelas novas do HP Chat**, pelos botões da tela: conta de cobrança (BRL/Meta, id de fuso 25), 1 execução de leitura (`chat_meta_runs`) e 3 linhas reais em `chat_meta_pricing`. Nenhuma linha simulada em produção.

## 6. Pendências restantes
1. **Texto desatualizado na Visão geral**: os cartões "Conciliado" e "Faturado" ainda dizem "Em breve — disponível na Sprint 02.7", mas a 02.7 está no ar. Correção só de texto (PR pequeno, se autorizar).
2. Confirmar o fuso IANA da conta (America/Sao_Paulo) na tela, se concordar com a leitura acima.
3. Com o uso real: conferir, nos primeiros dias, mensagens com custo "classificado" vindas do aviso de status (`pricing`) e a comparação com os dados da Meta.
4. Importar a **primeira fatura real** da Meta quando emitida (a conversão em contas a pagar continua desligada até você decidir).
5. Classificação de DRE da categoria "Tecnologia e comunicação" (nasce sem classificação, só com a primeira proposta).
6. Decidir se liga o e-mail de alerta (exige autorização de envio real) e a sincronização automática da Meta.
7. Pendências antigas que dependem do seu celular: 02.3 (notificação externa), 02.4 (receber mídia real, gravar áudio), 02.5 (citação), arquivar a resposta rápida de teste `/homolog025`.
8. N63 (Meta Growth no Dev): 2 falhas conhecidas por leads reais no Dev — decisão sua.
9. Aviso de console antigo (acima): causa não determinada.
10. **Revogue o token de acesso do Supabase** (e o do Netlify, se não for mais usar) usados nesta rodada.

## 7. Procedimento de reversão
Detalhes em [`rollback/LEIAME.md`](rollback/LEIAME.md) e [`plano-publicacao-sprint-02.md`](plano-publicacao-sprint-02.md) §4.
1. **Preferido (não destrutivo, preserva dados):** `docs/hp-chat-sprint-02/rollback/A1-desativar-operacional.sql` — desliga conversão/sincronização/e-mail, restaura `chat_send_accepted` e `chat_apply_status` às definições anteriores (idênticas às de produção por md5) e revoga a execução das RPCs novas. `A2-reativar-operacional.sql` desfaz.
2. **Frontend:** *Publish deploy* no deploy anterior da produção, `6b24ac8333315953feed7679` (02.5).
3. **Função:** republicar a v11 a partir do commit `c117583`: `git checkout c117583 -- supabase/functions` e `node supabase/tools/chat-publicar-funcao.mjs --producao`.
4. **Destrutivo (só com sua autorização expressa):** `rollback-destrutivo-263 … 259`, nessa ordem; não executado e não necessário.
5. Backup para restauração de dados: `D:\Claude\backups-hp-group\2026-12-18-15-25-producao-core`.

## 8. Roadmap atualizado
| Frente | Estado |
|---|---|
| Sprint 01 (WhatsApp oficial) | ✅ produção (17/12) |
| 02.1 layout/lista/ficha · 02.2 gestão de atendimento · 02.3 tempo real · 02.4 multimídia · 02.5 comunicação | ✅ produção |
| **02.6.1 → 02.7 Central de Custos, orçamento, dados da Meta, conciliação** | ✅ **produção (18/12/2026, `cd0c7fd`, função v12)** — conversão financeira, e-mail e sync automática desligados |
| Estabilização da Sprint 02 | em curso: aguardar mensagens reais para validar custo classificado, 1ª fatura e texto dos cartões |
| **Sprint 03 — Inteligência comercial integrada** | **planejamento consolidado entregue**, aguardando sua aprovação — [`sprint-03-auditoria-e-planejamento.md`](sprint-03-auditoria-e-planejamento.md) e [`maquete-inteligencia-comercial.html`](maquete-inteligencia-comercial.html) |
| Sprints 04/05 (outros canais, OpenBot/agentes, white label) | preparados em documento (`preparacao-futuro.md`), não iniciados |

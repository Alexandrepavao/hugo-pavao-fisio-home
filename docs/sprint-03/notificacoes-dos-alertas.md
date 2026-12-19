# Notificações internas dos alertas comerciais (Sprint 03 — estabilização)

Migration **276** · Dev/preview · **produção não alterada** · nenhum e-mail ou WhatsApp é enviado.

## O que o administrador vê
| Onde | O quê |
|---|---|
| **Sino do cabeçalho** | seção "Alertas comerciais": contagem de não lidas, itens por prioridade (alta → baixa), "Marcar todas como lidas" e "Ver todos os alertas". Clicar num item marca como lido e leva **direto ao indicador** (`?aba=…&alerta=<id>`). O sino soma as pendências de atenção já existentes e as não lidas. |
| **Inteligência comercial → Alertas → Central de notificações** | ocorrências Abertas / Resolvidas / Encerradas / Todas, filtro por regra, **evidência** (números e fórmula), "Ir ao indicador", **Histórico** da ocorrência (aberta, notificada, lida, resolvida, encerrada), "Marcar como lida", "Resolver" com observação e "Reavaliar agora". |
| **Configurações → Alertas** | frequência, prioridade e destinatários por regra (já existiam, agora valem) e a chave **"Registrar avisos na fila de e-mail (preparação)"**, desligada por padrão. |

## Como evita duplicidade
- Cada ocorrência tem uma chave `regra:tipo-da-entidade:id` (índice único parcial por organização). A mesma condição **não gera outra ocorrência** a cada avaliação nem a cada atualização da página: apenas atualiza `last_seen_at`/`seen_count`.
- Uma ocorrência **encerra sozinha** depois de 2 avaliações seguidas sem a condição (`encerrada`); se a condição volta, abre uma nova.
- **Resolvida à mão** continua resolvida enquanto a condição estiver ativa (não reabre sozinha).
- **Frequência** por regra (sempre / diária / semanal): intervalo mínimo desde a última notificação da mesma regra.
- Destinatários = lista configurada da regra ∩ administradores atuais; sem lista, todos os administradores. Cada pessoa tem a própria notificação e a própria leitura.

## Quando as regras são avaliadas
- **Ao abrir o Hub um administrador** (e a cada 10 minutos de sessão): `biz_alert_sync()` com trava de 10 min por organização (advisory lock). "Reavaliar agora" força.
- **Sem agendamento automático** (`pg_cron`) nesta rodada: a função `private.biz_alert_sync_all()` existe, mas **nenhuma tarefa agendada foi criada**. Para avaliar sem ninguém logado, criar o cron **depois da publicação e com autorização** (ver roteiro abaixo).
- Limitação conhecida: os alertas são avaliados **por organização** (a Central de Inteligência já é restrita a administradores da organização); não há recorte por unidade.

## Permissões e isolamento
Só administradores (`private.mkt_admin()`; os demais recebem 42501 e o sino não mostra a seção). RLS: ocorrências/eventos/configuração só para administradores da própria organização; notificações só do próprio usuário; escrita só por função (`SECURITY DEFINER`, `search_path=''`). Nenhuma ação altera campanha, orçamento ou mensagem.

## Preparação do e-mail (Resend) — envio real DESLIGADO
- Tabela `biz_alert_email_outbox` (sem endereço de e-mail: só `recipient_user_id`; o endereço é resolvido no envio). Só recebe linhas se a chave da organização estiver ligada (padrão **desligada**).
- Módulo puro `supabase/functions/_shared/biz-alert-mail.ts` (mesmo padrão do aviso de orçamento do HP Chat): modo `mock` por padrão; `teste` envia só ao destinatário de teste; `real` exige `BIZ_ALERT_MAIL_MODE=real` **e** `BIZ_ALERT_MAIL_CONFIRM=ENVIAR_DE_VERDADE`; chave de idempotência `hpgrowth-alert-<id>`. **Não está ligado a nenhuma rota nem tarefa agendada**: nenhum e-mail pode sair.
- Para ativar no futuro: (1) decisão do responsável, (2) remetente/domínio verificados no Resend, (3) rota que consome a fila, (4) teste só para `jan.darioush@yahoo.com.br`, (5) modo real.

## Testes desta rodada
| Teste | Resultado |
|---|---|
| SQL `N96_biz_s3_notificacoes_alertas` | 43/43 (sem duplicidade, destinatários, leitura por usuário, resolver, encerrar, não reabrir, frequência, fila de e-mail desligada/ligada sem endereços, permissões/isolamento, publicação Realtime, campanhas intactas) |
| SQL `N92` (configuração) / `N88` (regras) | 56/56 e 23/23 (a expectativa de "entrega" do N92 mudou de propósito: agora é interna no Hub) |
| Vitest `bizAlertCenter.novo`, `biz-alert-mail.novo` | 3/3 e 10/10 |
| E2E `N96-alertas-notificacoes` | 5/5: sino avalia ao abrir, leva ao indicador e marca como lida; Central (evidência, reavaliar duas vezes sem duplicar, marcar lida, resolver com observação, histórico, não reabre); comercial não vê nem executa (42501); celular 390 sem rolagem lateral |
| Capturas | `docs/sprint-03/img-04-estabilizacao/01…04` |

# Configuração dos alertas comerciais (Sprint 03 — homologação)

Central de Inteligência Comercial → **Configurações → Alertas**. Só administradores; por organização; Dev/preview (produção não alterada).

## O que é configurável (cada uma das 12 regras)
| Item | Como |
|---|---|
| Ligar/desligar | por regra; desligada some dos alertas e aparece como "Desativada" |
| Percentuais | queda de CTR, alta do CAC, queda da conversão, divergência entre modelos (faixas validadas) |
| Pontos percentuais | alta do no-show |
| Valores em R$ | gasto mínimo (campanha sem conversa; melhor retorno) |
| Amostra mínima | impressões, clientes novos, leads, atendimentos, respondidos, conversas, vendas, base da etapa |
| Tempos | horas sem primeira resposta, horas aguardando retorno, mediana da primeira resposta (minutos) |
| Janela de análise | vazio (período da tela) ou últimos 7/14/30/60/90 dias, por regra |
| Prioridade | alta/média/baixa; ordena a lista de alertas |
| Frequência e destinatários | **valem para as notificações internas do Hub** (sino e Central de notificações, migration 276: ver `notificacoes-dos-alertas.md`); nenhum e-mail ou WhatsApp é enviado |
| Restaurar padrões | por regra ou todas; fica no histórico |

Os **padrões são os limites originais** (migration 271): sem configuração, o resultado é idêntico ao anterior (regressão N88: 23/23).

## Garantias
- Independente por organização (tabela por `org_id`, RLS só administrador, escrita só por função). Histórico com quem/quando/antes/depois (`biz_alert_config_history`, não se apaga).
- Validação no banco: faixas por parâmetro, inteiros onde cabe, prioridade/frequência/janela fechadas, destinatários só administradores da própria organização, campos desconhecidos recusados.
- Nenhuma opção altera campanha, orçamento ou mensagem (`automatic_actions: false`).
- Regras com janelas diferentes são avaliadas cada uma na sua janela; as demais seguem o período escolhido.

## Técnica
Migration 275 (`biz_alert_config`, `biz_alert_config_history`, `biz_alert_config_get/save/reset/history`, `private.biz_alert_cfg/catalog/text`, `private.biz_alerts_eval` = corpo da 271 com limites lidos da configuração; `biz_alerts` e `biz_alert_rules` redefinidas). Testes: SQL `N92_biz_s3_alertas_config.sql` (56) + N88 (regressão). Rollback: `rollback-destrutivo-275.sql` (restaura as definições da 271); A1/A2 incluem as novas funções; ferramenta de rollback: 72 verificações.

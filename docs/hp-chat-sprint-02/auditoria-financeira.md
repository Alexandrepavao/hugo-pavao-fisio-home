# HP Chat · Sprint 02 — Auditoria financeira (homologação final)

Escopo: custos de mensagens, faturas da Meta, conciliação, ajustes, propostas de lançamento e fechamento mensal (02.6.1 → 02.7). Tudo verificado **no Dev** com dados de teste que se desfazem; produção só foi lida (consultas de leitura) e nada foi alterado.

Teste principal: [`supabase/tests/novos/N78_hp_chat_s2_auditoria_financeira.sql`](../../supabase/tests/novos/N78_hp_chat_s2_auditoria_financeira.sql) — **43 OK / 0 falha**. Complementam: N72 (83), N73 (29), N74 (37), N75 (29), N76 (75) e o teste de rollback (121).

## Os 11 pontos

| # | Ponto exigido | Como foi provado | Resultado |
|---|---|---|---|
| 1 | Nenhuma mensagem contada duas vezes | N78 AUD-01: aceite repetido, registro repetido, recálculo, avisos entregue/lida em duplicata e identificador da Meta reaproveitado geram **uma** linha no razão; extrato, resumo e razão somam o mesmo total | ✅ |
| 2 | Dados simulados nunca entram em valores reais | N78 AUD-02: a Meta simulada fica marcada como simulada, a conciliação a ignora (só linha REAL entra) e o razão não muda | ✅ |
| 3 | Custo desconhecido nunca aparece como gratuito | N78 AUD-03: nível `desconhecido`, valor **NULL** (não 0), contado à parte como pendência; a prévia de envio responde "desconhecido". Na tela: selo "N com custo desconhecido" e barra âmbar nos gráficos | ✅ |
| 4 | Mudança de tarifa preserva histórico | N78 AUD-04: tarifa é imutável e versionada por vigência; o custo já gravado não muda; a consulta por data devolve a tarifa da época | ✅ |
| 5 | Fatura duplicada é recusada | N78 AUD-05: mesmo número (inclusive variações de caixa e espaços) recusado; índice único no banco como segunda barreira. E2E N77 confere a mensagem na tela e que o arquivo enviado na tentativa não fica órfão | ✅ |
| 6 | A mesma proposta não cria duas contas a pagar | N78 AUD-06: segunda conversão bloqueada (erro 23505); uma única conta a pagar por proposta | ✅ |
| 7 | Ajustes têm histórico auditável | N78 AUD-07: ajustes só se acrescentam (sem editar/apagar), com autor, motivo e data; cada um gera linha em `audit_log` | ✅ |
| 8 | Fechamento mensal respeita a competência | N78 AUD-08: fronteira 23:30 / 00:30 em America/Sao_Paulo cai no mês certo; mês fechado mantém o retrato (snapshot) mesmo com novas mensagens | ✅ |
| 9 | Conversão financeira continua desligada | N78 AUD-10: a conversão nasce **desligada** e, desligada, nem proposta aprovada vira conta a pagar; ligar é decisão explícita do administrador | ✅ |
| 10 | Nenhum pagamento automático | N78 AUD-11: contas geradas ficam **abertas**, sem `paid_at`, e nenhuma linha de pagamento é criada | ✅ |
| 11 | DRE existente não é alterado | N78 AUD-12: os valores monetários da DRE são idênticos antes e depois (ver nuance abaixo) | ✅ com a nuança |

## Nuança da DRE (documentada, sem alteração de valor)
A DRE do Hub considera "despesas totais" **disponível** assim que a unidade tem *qualquer* conta a pagar. Hoje, em produção, existem **0** contas a pagar; portanto a primeira conta criada pela conversão (que está desligada) faria o indicador "despesas operacionais totais" passar de *n/d* para *R$ 0,00 + o valor lançado*. Nenhum valor existente muda; é a regra da própria DRE.

Medida adotada na homologação: a categoria "Tecnologia e comunicação" é criada **sem classificação de DRE** (`dre_classification` nulo), de modo que criá-la não altera nenhuma linha da DRE. A classificação é decisão do responsável/contador, na tela do plano de contas. Na produção, hoje: 8 categorias, nenhuma com classificação de DRE, 0 contas a pagar.

## Achados corrigidos nesta rodada
1. **Defeito real na migration 263:** o `revoke` final removia a permissão de `private.chat_fin_ok()` concedida no início; o Dev só funcionava por um ajuste manual. A reaplicação 259→263 no teste de rollback expôs a diferença. Corrigido na migration (revoga e reconcede explicitamente) e coberto pelo teste de rollback (esquema idêntico após reaplicar).
2. **Categoria com classificação de DRE por padrão:** removida (acima).

## O que **não** foi provado (depende da produção/Meta)
- Moeda, fuso de cobrança e disponibilidade do `pricing_analytics` da conta real — ver `auditoria-meta-e-resend.md` (reservado para a homologação controlada após o deploy).
- Primeira fatura real importada e conferida contra o razão — só existe depois da publicação e de a Meta emitir a fatura do mês; o razão de produção hoje tem custos **estimados** (função v11 não guarda `pricing`), então o primeiro mês real tende a mostrar parte das mensagens como "desconhecido/estimado" até a função nova entrar no ar.
- A tabela oficial de tarifas precisa ser **importada em produção** (aba Tarifas); sem ela, os custos aparecem como "desconhecido" (e nunca como grátis).

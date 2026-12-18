# Divergência do teste SQL `N63_meta_growth` no Dev (investigação, 18/12/2026)

**Resultado:** o teste falha 2 verificações no Dev (`mesmo lead entra uma vez na fila; id inválido ignorado` e `visão geral traz situação dos leads sem dados pessoais`). **Não é defeito do HP Growth nem do HP Chat**: o teste assume que a organização HP Group começa **sem nenhum lead da Meta**, e o Dev já tem 3 leads reais.

## Evidência (somente leitura; nenhum dado foi alterado ou apagado)
- `select … from public.meta_leads` no Dev: **3 linhas**, todas `status = done`, todas na organização `hp-group`, formulário **“Teste Hub”**, recebidas entre 13/12 e 15/12/2026 (o teste real da integração Meta Growth).
- `N63`, linha 61: depois de enfileirar **1** lead, exige `(select count(*) from public.meta_leads where org_id = v_org) = 1`. Com os 3 leads reais a contagem é **4** → falha.
- `N63`, linha 121: depois de processar 4 leads de teste, exige `leads.done = 4` e `jsonb_array_length(recent_leads) = 5`. A visão geral conta a organização inteira: **3 reais + 4 do teste = 7** `done` (e mais linhas em `recent_leads`) → falha.
- As demais 33 verificações do arquivo passam (`OK=33 FALHA=2`), inclusive todas as de privacidade (a visão geral não traz dados pessoais).

## Causa
Isolamento do teste: ele roda numa transação desfeita, mas **na organização real** (`slug = 'hp-group'`) e compara **totais absolutos**. Funcionava quando o Dev não tinha leads reais; deixou de funcionar quando o teste real da Meta Growth gravou os 3 leads.

## O que não foi feito (de propósito)
- Os 3 leads **não foram apagados** nem alterados, e o teste **não foi editado** para passar.
- Uma tentativa de provar a causa apagando os leads dentro de uma transação desfeita foi barrada pelo controle de segurança da sessão; a conclusão acima se apoia na leitura dos dados e do código do teste.

## Correção proposta (para decidir; não aplicada)
Tornar o `N63` **relativo ao que já existe**: ler `n0 = count(*)` e `d0 = count(*) filter (where status = 'done')` antes de enfileirar e comparar `n0 + 1`, `d0 + 4` e `recent_leads` com `least(n0 + 5, limite)`; ou rodar o teste numa organização criada só para ele (como `N71` já faz). Não muda nenhuma regra do produto.

## Impacto
Nenhum em produção. Só o teste `N63` no Dev. Os demais testes de release e do HP Chat não dependem de leads da Meta.

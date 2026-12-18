# HP Chat · Sprint 02.6.1 — Central de Custos e Consumo

Estado: **implementada e testada no Dev; aguardando preview e autorização para produção** (18/12/2026).
Escopo: fases 1–3 da [proposta](proposta-02-6-custos.md) (base + captura + tarifas + razão + estimativa no envio, painéis, orçamento e avisos).
Fora de escopo (preparado, **não implementado**): fase 4 (análise de preços da Meta / conciliação / fatura → Sprint 02.7), custo por campanha, anúncio, origem do lead, agente OpenBot, IA, custo total por paciente adquirido e integração com financeiro/DRE. **Sprint 02.7 e Sprint 03 não foram iniciadas.**

## O que existe

| Camada | Arquivo | Resumo |
|---|---|---|
| Banco | `supabase/migrations/20261219000259_hp_chat_s2_custos.sql` | tabelas aditivas (conta de cobrança, cotação, fontes e tarifas versionadas, razão por mensagem, ocorrências, orçamento, destinatários, avisos), funções `chat_*` e as duas redefinições abaixo |
| Webhook | `supabase/functions/hp-chat/webhook.ts` | captura o objeto `pricing` (billable, pricing_model, category, type, subtype) dos avisos de status e o destinatário; lista branca de palavras |
| Função | `supabase/functions/hp-chat/handler.ts` | nova rota de administrador `POST /billing/sync` (lê moeda e fuso da conta WhatsApp Business na Meta com o token do servidor) |
| Tela | `src/pages/admin/crm/custos/*` | Central de Custos: CRM → Administração → “Custos do HP Chat” (`/admin/crm/custos`), só `manager`/`ops_admin` |
| Compositor | `conversas/Composer.tsx` | aviso discreto (“Sem custo · franquia mensal 18/1.000”, “Custo estimado R$ 0,3217 · Marketing”) só para administradores, nunca bloqueia o envio |
| Aviso | `custos/BudgetAlertBanner.tsx` | faixa para quem recebe os alertas (Central e página HP Chat) |
| Ferramenta | `supabase/tools/tarifas-meta-para-json.py` | converte a planilha oficial da Meta no JSON de `chat_rates_import` (conferido contra o seed: mesmas 14 tarifas do Brasil e mesmos SHA-256) |

Funções **redefinidas** (únicas alterações em código de sprints anteriores; ambas repetem os `GRANT`/`REVOKE` e partem da definição de produção): `public.chat_send_accepted` (registra o custo estimado; erro de contabilidade nunca derruba o envio) e `private.chat_apply_status` (aplica o `pricing` e reclassifica; idem). Rollback em [`rollback-259.sql`](rollback-259.sql), com as definições de produção copiadas em 18/12/2026.

## Regras de negócio (todas cobertas por teste)

1. **Orçamento** inicial R$ 500,00 por mês, editável; cada alteração vira uma versão imutável (valor, autor, motivo, data). Alertas em **50, 75, 90 e 100 %**, um por mês e limite (índice único), sem apagar alertas já emitidos se o valor subir. **Em 100 % só avisa**: nada interrompe o atendimento (`at_limit = 'avisar'` e nenhuma rota de envio consulta o orçamento). Destinatários configuráveis (administradores/gestores); sem lista própria, todos recebem.
2. **Tarifas** oficiais da Meta em BRL, versionadas por mercado, categoria e vigência. Importação fecha a vigência anterior e **nunca apaga ou altera valores**; o gatilho de proteção impede sobreposição e exclusão. Cada fonte guarda arquivo, URL, data e SHA-256 (mesmo arquivo não entra duas vezes). Tabela de 01/01/2027 já cadastrada (para o Brasil é idêntica à de 01/10/2026: a única mudança publicada é na Colômbia).
3. **Custo congelado**: estimativa (no envio) e classificação (quando a Meta informa a categoria) guardam a tarifa e a vigência usadas e **não são recalculadas** quando uma tabela nova entra. Só linhas “desconhecidas” são reprocessadas (botão em *Conta de cobrança*).
4. **Captura**: uma linha por `wamid` (idempotente, tolera avisos fora de ordem e repetidos, sem cobrança em duplicidade). Distingue enviada, entregue e cobrada (a Meta cobra na entrega), identifica mensagens gratuitas (`free_customer_service`, `free_entry_point`, `free_tier`, `paid_exempt`), controla a **franquia mensal de 1.000 conversas de serviço por número** e usa a **categoria informada pela Meta** quando difere da prevista.
5. **Custo desconhecido, nunca zero**: sem tarifa, sem mercado cadastrado (hoje só `+55`) ou sem categoria, `amount_micros` fica nulo, a mensagem aparece como “custo desconhecido”, fora dos totais, e uma ocorrência é registrada.
6. **Níveis separados**: *estimado*, *classificado pela Meta*, *conciliado* e *faturado*. Os dois últimos aparecem como “indisponível · em breve” até a 02.7.
7. **Moeda e fuso**: painel em reais; guarda a moeda original e, se não for BRL, cotação com fonte e data. Horário operacional = America/Sao_Paulo; o fuso da cobrança é guardado à parte para a conciliação. **A moeda e o fuso reais da conta da Meta ainda não foram lidos** (o navegador do assistente não está logado no Meta Business e credenciais não são digitadas): aparecem como “assumida — ainda não confirmada” até rodar *Consultar a Meta agora* em produção (usa o token do servidor, sem expor segredo).
8. **Segurança**: tudo é `security definer`, `set search_path = ''`, restrito a `private.mkt_admin()`; RLS ligada e sem concessão direta nas tabelas; HP Chat segue restrito a administradores (`rollout = 'admins'`); HP Growth, OpenBot e dados existentes não foram tocados.

## Tarifas oficiais (baixadas em 18/12/2026 com autorização do responsável)

| Arquivo | SHA-256 |
|---|---|
| Taxas de lista em BRL (vigência 01/10/2026) | `cc1391207c66fa1744b139a8e029f7080390d104c86e16897bd479d873a387be` |
| Níveis de volume em BRL (vigência 01/10/2026) | `295bda8d1cc5062be7ce58bad19d8fcd74a32b5e9f4671151029ee5f6cf3ed2a` |
| Tarifas em BRL a partir de 01/01/2027 | `ace80afa9ab9cce6a7f806c275ad357e49531fb437c5d87cc33175984fc3fcd8` |

Brasil: marketing R$ 0,3217 · utilidade, autenticação e serviço R$ 0,035 (serviço com 1.000/mês gratuitos por número). Faixas de volume de utilidade a partir de 250.001 mensagens/mês (R$ 0,0333 → 0,0263) e de autenticação a partir de 500.001. Os arquivos ficam fora do repositório.

## Testes

| Tipo | Arquivo | Resultado (Dev, 18/12/2026) |
|---|---|---|
| SQL | `supabase/tests/novos/N72_hp_chat_s2_custos.sql` | **82 OK / 0 falha** (RLS e privilégios, tarifas, imutabilidade, sobreposição, importação, orçamento e histórico, alertas únicos, razão, fora de ordem, gratuitas/falhas/desconhecidas, congelamento, painéis e isolamento entre organizações) |
| Vitest | `hp-chat-custos.novo.test.ts` (9) · `custos/format.novo.test.ts` (15) | passam; suíte inteira: 417 testes em 33 arquivos |
| E2E | `e2e/novos/N72-custos.spec.ts` | **6/6** (desktop e celular 375 px sem rolagem lateral; permissões; avisos; compositor) |
| Regressão | SQL N57, N64, N66–N71 · E2E N65–N69, N71 · `tsc` · `eslint` (0 erros) · `build` | ver o PR |

Capturas (desktop e celular): [`img-02-6-1/`](img-02-6-1/).

## Publicação (somente com autorização do responsável)

1. Preview (`promover --ate-preview`): site `hp-group-hub`, banco Dev; conferir no desktop e no celular.
2. Produção, nesta ordem: backup (`npm run backup:producao`; o plano Free não tem backup automático) → migration 259 em produção (uma só, aditiva, sem `DROP`/`TRUNCATE`/`DELETE`) → merge → deploy da `main` → `node supabase/tools/chat-publicar-funcao.mjs --producao` (função hp-chat) → conferência no domínio → *Consultar a Meta agora* → acompanhar os primeiros avisos de status com `pricing` reais.
3. Reversão: `rollback-259.sql` (passo 1), deploy anterior no Netlify e função anterior; o passo 2 (remover tabelas) só com autorização expressa.

## Limitações conhecidas (registradas, não escondidas)

- Moeda e fuso da conta Meta: pendentes de confirmação (item 7).
- A Meta não informa **valor** no aviso de status; o custo é “tarifa oficial × categoria informada”, daí o nível *classificado* e não *faturado*. Conciliação com a fatura = 02.7.
- A franquia gratuita é contada pelo HP (por número, mês de São Paulo) e comparada com o que a Meta marca como `free_tier`; divergências aparecem no cartão da franquia.
- A estimativa no compositor cobre mensagens de texto/arquivo na janela de 24 h (serviço); o aviso para modelos fora da janela usa `chat_cost_preview` com o modelo e fica para a revisão da 02.6.2 se o responsável quiser.
- Custo por paciente convertido considera “paciente” a pessoa com cadastro de paciente; custo só do WhatsApp (sem anúncios).

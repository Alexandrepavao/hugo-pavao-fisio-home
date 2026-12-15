# Meta Growth (app “HP Growth”)

Integração do app da Meta **HP Growth** ao HP Group Hub: leads dos formulários de anúncio no CRM, métricas de campanhas em **somente leitura** e painel para administradores em **Marketing › Administração › Meta Growth** (`/admin/marketing/integracoes/meta-growth`).

WhatsApp e Instagram (app “HP Omnichannel”) **não** fazem parte desta integração.

> **Nenhum segredo neste arquivo, no Git ou em chat.** Token e App Secret vão somente em **Supabase → Edge Functions → Secrets**.

## Identificadores confirmados (não são segredos)

| Item | Id |
|---|---|
| Portfólio empresarial HP Fisio | `1403158691798832` |
| Página HP Fisio | `1362681406934919` |
| Conta de anúncios HP Fisio | `1657804912678118` |
| App HP Growth | `993699503505970` |

## Como funciona

```
Meta ──POST assinado──▶ meta-growth/webhook ──▶ meta_leads (fila, id único) ──▶ responde 200
                                                   │ em seguida (e a cada 5 min para o que falhou)
                                                   ▼
                                  Graph API (GET) ──▶ meta_lead_ingest ──▶ people / opportunities / interactions / crm_tasks
Campanhas e métricas: conexão “Meta” já existente do Marketing (marketing-ads), usando o token do servidor.
```

* O webhook confere `X-Hub-Signature-256` (HMAC-SHA256 do corpo com o App Secret) antes de interpretar o conteúdo e só aceita a Página configurada.
* Somente chamadas **GET** à Graph API. Nada cria, edita, pausa ou publica campanhas, e **nenhuma mensagem é enviada**.
* Lead no CRM: origem `Meta Ads`, oportunidade no funil escolhido (padrão: pacientes), tarefa de primeiro contato, etiqueta `Meta: <campanha>` (opcional) e toque de atribuição `lead_ad`. Se e-mail ou telefone já existirem com nome parecido, o lead é ligado à pessoa; com nome diferente, cria um cadastro novo e uma tarefa de conferência.
* Respostas do formulário e caixas de consentimento ficam no histórico. **Nenhum consentimento de marketing é criado automaticamente.** Campos que pareçam documento (CPF, RG…) não são copiados.

## Secrets (Supabase → Edge Functions → Secrets)

| Nome | Obrigatório | Valor |
|---|---|---|
| `META_APP_ID` | sim | `993699503505970` |
| `META_APP_SECRET` | sim | painel do app › Configurações › Básico |
| `META_ACCESS_TOKEN` | sim | o token gerado na Meta |
| `META_AD_ACCOUNT_ID` | sim | `1657804912678118` (o código acrescenta `act_`) |
| `META_PAGE_ID` | para leads | `1362681406934919` |
| `META_WEBHOOK_VERIFY_TOKEN` | para o webhook | valor aleatório **criado por você** (comando abaixo) |
| `META_GRAPH_API_VERSION` | não | padrão `v26.0` (o nome antigo `MKT_META_API_VERSION` também vale) |
| `META_ORG_SLUG` | não | organização dona das credenciais; padrão `hp-group` |

Já usados pelo Marketing e também necessários: `MKT_SYNC_SECRET` (retentativas), `MKT_RETURN_URL` / `MKT_ALLOWED_ORIGINS` (origens aceitas pela tela).

Para gerar o token de verificação no PowerShell (copie o resultado direto para o painel de Secrets):

```powershell
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
```

## Rotas criadas (Edge Function `meta-growth`, publicada **sem** `verify_jwt`)

| Rota | Proteção | Para quê |
|---|---|---|
| `GET /webhook` | token de verificação | verificação inicial da Meta |
| `POST /webhook` | assinatura `X-Hub-Signature-256` | avisos de lead |
| `POST /process` | `x-cron-secret` **ou** administrador | processa a fila |
| `GET /status` | administrador | o que está configurado (sem segredos) e URL do webhook |
| `POST /test` | administrador | “Testar conexão” |
| `POST /sync` `{days}` | administrador | ativa a conta de anúncios e recupera leads dos últimos 1–90 dias |
| `POST /reach` | administrador | alcance único de um período (consulta na hora) |

“Administrador” = papéis `manager` ou `ops_admin` (`mkt_whoami`) **da organização de `META_ORG_SLUG`**.

## Banco (migration `20261213000227_meta_growth.sql`)

* Tabelas novas: `meta_growth_settings`, `meta_growth_state`, `meta_sync_runs`, `meta_leads` (leitura só por administrador, via RLS; escrita só por funções).
* Alterações: `mkt_connections.auth_mode` (`oauth`/`server`), coluna `reach` em `mkt_spend_daily` e `mkt_entity_daily`, `mkt_ingest_metrics` redefinida para gravar o alcance, e a restrição de `mkt_touches.kind` recriada para aceitar `lead_ad`.
* Migration `20261213000231_marketing_metricas_por_anuncio.sql`: corrige um defeito anterior do Marketing (dois anúncios do mesmo conjunto colidiam no mesmo dia e o nível de anúncio não era gravado). Recria o índice único `mkt_entity_daily_uq` e a função `mkt_ingest_metrics`; não apaga dados.
* Funções de servidor (`service_role`): `meta_lead_enqueue`, `meta_leads_claim`, `meta_lead_ingest`, `meta_lead_fail`, `meta_growth_state_save`, `meta_run_start`, `meta_run_finish`, `meta_growth_connect`.
* Funções de administrador: `meta_growth_overview`, `meta_growth_metrics`, `meta_growth_settings_set`, `meta_lead_retry`.
* Agenda `meta-leads-retry` (pg_cron, 5 min), que só chama a função quando há lead vencido. Precisa no Vault de `meta_leads_process_url` e `marketing_sync_secret`.

Retentativas: espera crescente (até 6 h), no máximo 8 tentativas; depois o lead fica “reenvie manualmente” na tela. Limite de requisições da Meta não conta como tentativa.

## Publicar no Dev

**Feito em 13/12/2026** (migrations, funções, Vault, secrets e preview). Para republicar, na ordem branch → PR → preview de [`fluxo-de-publicacao.md`](fluxo-de-publicacao.md):

> **Atenção, leads reais:** o Dev é banco de testes. Com o token real, “Sincronizar agora” importa os leads recentes da Página para o Dev, e o webhook apontado para o Dev faz o mesmo com os novos. No Dev, use “Testar conexão” e leads de teste; o webhook dos leads reais deve apontar para a produção.

1. Aplicar a migration no banco Dev.
2. Publicar **as duas** funções (`marketing-ads` também mudou):

```powershell
node supabase/tools/marketing-publicar-funcao.mjs marketing-ads
```

```powershell
node supabase/tools/marketing-publicar-funcao.mjs meta-growth
```

3. Gravar a URL da retentativa no Vault: `node supabase/tools/marketing-configurar-dev.mjs`.
4. Cadastrar os Secrets da tabela acima.
5. Publicar o preview (`npm run preview:publicar`). Precisa do `.env.local` do Dev na pasta de onde se publica (num worktree ele não existe).

## Produção

**No ar desde 14/12/2026** (PR #66, commit `ccb94bf`). Migrations 227 e 231 aplicadas após backup; funções `marketing-ads` e `meta-growth`, segredos internos, Vault e secrets `META_*` cadastrados; webhook e `leadgen` apontando para a produção; app publicado.

| Conferido na produção em 14/12 | Resultado |
|---|---|
| Testar conexão | 9 de 9 itens |
| Primeira sincronização | 3 campanhas, gasto igual nos três níveis (R$ 1.112,42 de 06/11 a 14/12), 0 leads |
| Sincronização horária de métricas | primeira rodada às 22:07, resposta 200 |
| Lead chegando sozinho pelo webhook | **não testado na produção** (testado no Dev) |

* **Leads** chegam pelo webhook. Não há busca automática agendada: o que o webhook perder só entra por “Sincronizar agora”. No primeiro anúncio com formulário, conferir se o primeiro lead apareceu no CRM.
* O formulário `Teste Hub` é só de teste; não usar em anúncio.
* O Dev não recebe mais o webhook. Ele ainda tem um token real: “Sincronizar agora” no Dev importaria leads reais para o banco de testes.
* Pendência opcional: o token tem `ads_management` (o Hub só lê). Gerar outro sem essa permissão reduz o risco.

### Como publicar de novo

Migration que remove ou recria algo exige autorização explícita. A trava de `migrar-producao.mjs` procura `DROP TABLE/COLUMN/SCHEMA/FUNCTION`, `TRUNCATE` e `DELETE`; **`DROP CONSTRAINT` e `DROP INDEX` passam sem aviso**, então a confirmação precisa ser pedida por quem promove.

1. `node supabase/tools/promover.mjs --pr=<n>` (backup, migrations, merge e deploy do site).
2. Publicar as funções (a promoção **não** publica Edge Functions):

```powershell
node supabase/tools/marketing-publicar-funcao.mjs marketing-ads --producao
```

```powershell
node supabase/tools/marketing-publicar-funcao.mjs meta-growth --producao
```

3. Segredos internos e Vault:

```powershell
node supabase/tools/marketing-configurar-dev.mjs --producao
```

4. Cadastrar os secrets `META_*` da tabela acima no projeto de produção (quem tem acesso à Meta).
5. No painel da Meta, trocar a URL do webhook para a de produção (`https://wfqkjrpqkaarpavjheoj.supabase.co/functions/v1/meta-growth/webhook`), verificar e manter `leadgen` assinado. A inscrição da Página já vale (é do app).
6. O app precisa estar **publicado** (já está).
7. “Testar conexão”, um lead real e a conferência no CRM.

## No painel da Meta (manual; nada disto é automatizado)

**Permissões que o token precisa ter**: `ads_read`, `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` e `pages_manage_ads`. A documentação de leitura de leads da Meta também lista `ads_management`; o Hub não usa escrita e completa campanha/conjunto pelos anúncios já sincronizados. **Só conceda `ads_management` se o teste real mostrar que é necessário.**

1. Recomendado: token de **usuário do sistema** do portfólio, com a Página e a conta de anúncios atribuídas a ele (token pessoal expira). Se o portfólio usa o “Gerenciador de acesso a leads”, libere o acesso para esse usuário e para o app **(confirmar)**.
2. Depois do deploy, copie a **URL do webhook** na tela Meta Growth (formato `https://<ref-do-projeto>.supabase.co/functions/v1/meta-growth/webhook`).
3. No app HP Growth › **Webhooks** › objeto **Page**: informe a URL e o mesmo valor de `META_WEBHOOK_VERIFY_TOKEN`, verifique e **assine o campo `leadgen`**.
4. **Inscreva a Página no app** (passo separado do item 3): `POST /{page-id}/subscribed_apps?subscribed_fields=leadgen` com um token da Página, por exemplo no Explorador da Graph API. O Hub apenas **consulta** se a inscrição existe.
5. Para receber leads de produção, a Meta pode exigir o app **publicado** (modo ativo), **Acesso Avançado** a `leads_retrieval` e verificação da empresa. **O Hub não pede análise nem publica o app.** Confirme no painel o que é exigido para leads da própria empresa.

## Roteiro de teste real

Resultado no Dev em 14/12/2026:

| Item | Resultado |
|---|---|
| Testar conexão | 9 de 9 itens em verde |
| Campanhas e métricas | gasto igual nos três níveis (campanha, conjunto, anúncio) |
| Lead de teste do formulário | entrou no CRM pela busca de “Sincronizar agora” |
| Segundo lead com o mesmo contato | ligado ao mesmo cadastro e à mesma oportunidade (1 pessoa, 1 oportunidade, 1 tarefa, 2 registros no histórico) |
| Webhook | verificação e teste enviado pelo painel da Meta aceitos (200) |
| Lead chegando sozinho | depois de publicar o app: entrou pelo webhook em cerca de 3 s, sem duplicar o cadastro |

Aprendizados do painel da Meta:

* **App não publicado não recebe lead por webhook**, nem os da ferramenta de teste; só os testes disparados em Webhooks. O HP Growth foi publicado em 14/12/2026. Não há busca automática agendada: o que o webhook perder só entra por “Sincronizar agora”.
* Inscrever a Página exige `leads_retrieval` no token usado. Se o Explorador da Graph API não listar a Página no menu, obtenha o token dela com `GET /{page-id}?fields=name,access_token` e use-o no `POST`.

Passos:

1. **Testar conexão**: todos os itens em verde, ou a tela diz o que falta.
2. **Sincronizar agora**: campanhas aparecem em Marketing; compare um dia com o Gerenciador de Anúncios (mesmo fuso).
3. Na ferramenta de teste de Lead Ads da Meta, envie um lead de teste para um formulário da Página: ele deve aparecer em *Leads da Meta no CRM* e no CRM, uma única vez.
4. Sincronize de novo: nenhum lead nem valor duplicado.
5. Confira que nenhuma mensagem saiu.

## O que já está verificado e o que não está

* **Verificado com dados fictícios**: assinatura (válida e inválida), verificação do webhook, fila sem duplicatas, mapeamento para o CRM, paginação, limites e erros, rotas administrativas, ausência de credenciais em respostas e logs, métricas sem duplicar (`supabase/tests/functions/meta-growth.novo.test.ts` e `supabase/tests/novos/N63_meta_growth.sql`).
* **Depende das credenciais**: toda a comunicação real com a Meta.
* **Depende da Meta**: permissões concedidas, publicação/análise do app e inscrição da Página.
* **Não confirmado na documentação** (conferir no teste real): se `campaign_id`, `adset_id` e `platform` vêm na leitura do lead com este token (o código tenta e, se recusado, pede menos campos) e por quanto tempo a Meta guarda os leads — considere que leads antigos podem não ser recuperáveis (**confirmar; referência usual: 90 dias**).

## Contagem de “Leads (Meta)”

Usa a ação `lead` dos relatórios, que já inclui os formulários nativos; somar também `onsite_conversion.lead_grouped` contaria o mesmo lead duas vezes (era o que o conector fazia antes). Dias já importados mudam quando forem reprocessados.

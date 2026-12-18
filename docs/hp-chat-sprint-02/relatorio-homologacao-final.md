# HP Chat · Sprint 02 (02.6.1 → 02.7) — Relatório final de homologação

Data: 18/12/2026 · Escopo: Dev e preview. **Produção não foi alterada** (só leituras: lista de nomes de segredos, funções publicadas, consultas `select`, DNS público). Nenhum WhatsApp nem e-mail real foi enviado.

Preview (banco Dev, login da equipe Netlify): https://preview--hp-group-hub.netlify.app → CRM → Custos do HP Chat.

## 1. Resumo para decisão
| Item | Resultado |
|---|---|
| Rollbacks 259–263 | ✅ testados de ponta a ponta (121 verificações, 0 falha), na ordem inversa e com reaplicação completa; reversão **operacional** sem apagar dados criada |
| Meta (consulta real) | ⏳ **não foi possível antes do deploy** (motivo e plano no §3) |
| Resend | ✅ infraestrutura existente reaproveitada; nenhuma chave nova; envio real segue desligado |
| Auditoria financeira (11 pontos) | ✅ 11/11, 43 verificações novas (N78), 0 falha |
| Auditoria visual | ✅ 13 telas × desktop e celular (26 capturas), sem rolagem lateral, sem "NaN/undefined" |
| Regressão final | ✅ tudo verde (§5); única divergência é a pré-existente do N63 (2 falhas, causa documentada) |
| Preparação da publicação | ✅ plano pronto (`plano-publicacao-sprint-02.md`); aguarda sua autorização |
| Sprint 03 | só auditoria e planejamento (`sprint-03-auditoria-e-planejamento.md`); **nada implementado** |

## 2. Rollbacks (item 1)
- Material: [`rollback/`](rollback/LEIAME.md) — `A1` (desativar sem apagar), `A2` (reativar), `rollback-destrutivo-263…259`, `manifest.json`.
- Teste reproduzível: `node supabase/tools/rollback-teste.mjs` (só Dev, tudo numa transação que é desfeita; compara o estado do Dev antes e depois — **idêntico**).
- Cenário simulado: faturas, custos, orçamentos por escopo, alertas, ajustes, propostas, conciliações, e-mail simulado, Meta simulada, auditoria.
- Resultado: **121 OK / 0 falha** — A1/A2 preservam os dados e restauram `chat_send_accepted`/`chat_apply_status` idênticos aos de produção (md5); a reversão destrutiva 263→259 deixa o banco no esquema original; a reaplicação 259→263 reproduz esquema **idêntico** (funções, colunas, índices, gatilhos, políticas, permissões) e o sistema volta a funcionar.
- **Defeito real encontrado e corrigido** pelo teste: a migration 263 revogava a permissão de `private.chat_fin_ok()` (o Dev só funcionava por ajuste manual). Corrigido.
- Nada destrutivo foi executado em produção.

## 3. Meta real (item 2)
Detalhes em [`auditoria-meta-e-resend.md`](auditoria-meta-e-resend.md).
- Os segredos da Meta existem em produção **apenas como segredos da função** (valores não são legíveis, e não devem ser) e a função publicada (v11) **não tem** as rotas `billing/sync` e `billing/pricing-sync` — que só entram com a publicação, proibida nesta rodada. Logo **moeda, fuso de cobrança, disponibilidade do `pricing_analytics`, permissões, estrutura real da resposta e histórico de consumo não puderam ser confirmados** e continuam **assumidos** (BRL, America/Sao_Paulo) e sinalizados na tela como "moeda a confirmar".
- Evidência indireta já conferida: a conta de produção tem 1 número ativo e 1 WABA; 2 modelos aprovados sincronizados em 17/12 (o token lê o WABA); os 33 avisos de status guardados **não trazem `pricing`** (limitação da v11).
- Pela documentação oficial: a resposta do `pricing_analytics` **não traz moeda** (vem da conta), o fuso do "dia" não está documentado para esse campo (verificar o `start` dos pontos), retenção de 1 ano.
- Plano da homologação controlada (depois do deploy, só leitura, sem novos tokens, sem mexer em permissões): `plano-publicacao-sprint-02.md` §6.

## 4. Resend (item 3)
Já existe: segredos `RESEND_API_KEY`, `EMAIL_FROM`, `SEND_EMAIL_HOOK_SECRET` em produção, função `auth-email-hook` (v24) e domínio com DKIM/SPF/MX/DMARC publicados em DNS. A notificação do HP Chat agora reaproveita `EMAIL_FROM` (sem chave nova; `CHAT_NOTIFY_FROM` opcional). Envio real continua **desligado** (modo simulado; real exige duas variáveis explícitas e o módulo ainda não está ligado a nenhuma rota). Não provado: status "Verified" no painel do Resend (exige a chave). Testes: 11 no Vitest.

## 5. Regressão final (item 6)
| Suíte | Resultado |
|---|---|
| `tsc` | limpo |
| Vitest | 36 arquivos / **465 testes** passam (inclui notify) |
| ESLint | 0 erros; **88 avisos** no projeto todo (78 `react-refresh/only-export-components`, 9 `exhaustive-deps`, 1 outro). **0 deles nos arquivos da 02.6/02.7** (pasta `custos`) nem nos desta rodada; 4 estão em arquivos antigos de Conversas (já publicados) — **não mexi** para não alterar comportamento em produção |
| Build (`npm run build`) | OK |
| SQL Dev (N57, N57_site_heart, N58, N60–N62, N64, N66–N76, N78) | todos 0 falha |
| SQL N63 (Meta Growth) | 33 OK / **2 falha — pré-existente**: leads reais no Dev (não apaguei dado real); ver `n63-divergencia.md` |
| E2E (`--workers=1`) | N65–N68: 26 ✓ · N69+N71 (multimídia e comunicação): 17 ✓ · N72+N77 (custos e conciliação): 21 ✓ · N79 (auditoria visual): 4 ✓ |
| Rollback | 121 OK / 0 falha |

Notas: os E2E regeneram capturas de sprints anteriores; restaurei as versões já aprovadas (`git checkout` apenas desses PNG regenerados). Os E2E criam e desfazem os próprios dados; confirmei que não sobrou linha de teste no Dev (corrigi duas limpezas que deixavam eventos e ajustes órfãos de reconciliação).

## 6. Auditoria visual (item 5)
Capturas em [`img-auditoria/`](img-auditoria/) (gerador: `e2e/novos/N79-auditoria-visual.spec.ts`), com cenário de teste desfeito no fim. Em cada tela: sem rolagem lateral, sem "NaN/undefined/Infinity", sem erro de console; os gráficos têm barras desenhadas (a captura espera a animação terminar).

| # | Tela | Desktop | Celular |
|---|---|---|---|
| 01 | Visão geral | `desktop-01-visao-geral.png` | `mobile-01-visao-geral.png` |
| 02 | Consumo (gráficos) | `desktop-02-consumo-graficos.png` | `mobile-02-…` |
| 03 | Extrato de mensagens | `desktop-03-extrato-de-mensagens.png` | `mobile-03-…` |
| 04 | Atendentes | `desktop-04-atendentes.png` | `mobile-04-…` |
| 05 | Unidades | `desktop-05-unidades.png` | `mobile-05-…` |
| 06 | Tarifas | `desktop-06-tarifas.png` | `mobile-06-…` |
| 07 | Orçamentos | `desktop-07-orcamento.png` | `mobile-07-…` |
| 08 | Configurações / integração | `desktop-08-configuracoes-da-conta.png` | `mobile-08-…` |
| 09 | Conciliação · Fechamento mensal | `desktop-09-…` | `mobile-09-…` |
| 10 | Conciliação · Faturas | `desktop-10-faturas.png` | `mobile-10-…` |
| 11 | Conciliação · Propostas financeiras | `desktop-11-…` | `mobile-11-…` |
| 12 | Conciliação · Dados da Meta (integração Meta) | `desktop-12-integracao-meta.png` | `mobile-12-…` |
| 13 | Conciliação · detalhe do mês | `desktop-13-…` | `mobile-13-…` |

Os valores mostrados são do cenário de teste do Dev (inclusive "Meta simulada", sempre identificada como simulada).

## 7. Auditoria financeira (item 4)
11 de 11 pontos provados; tabela, nuance da DRE e o que depende da produção em [`auditoria-financeira.md`](auditoria-financeira.md).

## 8. Publicação (item 7)
[`plano-publicacao-sprint-02.md`](plano-publicacao-sprint-02.md): validação da pilha de cinco PRs (cadeia linear, sem conflito, `main` não andou), **recomendação de publicar a ponta (#87) como um único PR para a `main`**, ordem **backup → migrations 259–263 → função `hp-chat` v12 → merge/deploy do frontend**, validação pós-publicação, homologação controlada, reversão.

## 9. Pendências para a sua autorização
1. 🔒 **Publicar em produção** (plano acima). Hoje: nada foi publicado.
2. 🔒 Mudar a base do #87 para a `main` e mesclar (feito pelo `promover`; hoje o #87 ainda aponta para o #86). Os commits desta homologação já estão enviados ao #87.
3. Depois do deploy: importar a **tabela oficial de tarifas** na aba Tarifas; confirmar o orçamento mensal.
4. 🔒 Homologação controlada da Meta (moeda, fuso, `pricing_analytics`) e **uma** mensagem real para o seu próprio número, se quiser ver o `pricing`.
5. Decidir sobre **ligar** a conversão financeira e o e-mail de alerta (continuam desligados) e sobre a classificação de DRE da categoria "Tecnologia e comunicação".
6. Pendências antigas que dependem do seu celular: receber mídia real, gravar áudio, notificação externa, citação (02.3–02.5).
7. N63: decisão sobre os leads reais do Dev (divergência pré-existente).
8. Sprint 03: confirmar a definição (ver `sprint-03-auditoria-e-planejamento.md`).

## 10. Lembrete de segurança
Ao final desta rodada: **revogue o token de acesso do Supabase** (e o do Netlify, se não for mais usar) usados nesta sessão.

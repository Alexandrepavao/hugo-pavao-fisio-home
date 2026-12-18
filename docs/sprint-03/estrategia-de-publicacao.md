# Estratégia consolidada de publicação — Sprint 03 (NÃO EXECUTADA)

Estado conferido em 18/12/2026 (somente leitura): produção serve o commit `cd0c7fda29ac`; o banco de produção **não tem nenhum objeto da Sprint 03** (sem `biz_commercial_settings`, sem `private.biz_sale_class`). **Nada foi publicado nesta rodada.**

## 1. Encadeamento das PRs
| PR | Base → Cabeça | Conteúdo | Estado |
|---|---|---|---|
| #89 | `main` ← `fix/sprint-02-encerramento` | Encerramento da Sprint 02 (migration 264) | aberta, mesclável; `main` está contida nela (0 commits de diferença) |
| #90 | `fix/sprint-02-encerramento` ← `feat/sprint-03-inteligencia-comercial` | Sprint 03 inteira (migrations 265–275, funções de borda, Central, docs) | aberta, mesclável; #89 é ancestral confirmado |

Ordem obrigatória: **mesclar #89 → depois mudar a base da #90 para `main` (o GitHub faz isso ao mesclar a #89) → mesclar #90**. Nunca mesclar a #90 antes da #89.

## 2. Passo a passo (cada passo só com a autorização do responsável)
1. **Backup** da produção: `npm run backup:producao` (plano Free, sem backup automático) e guardar o arquivo fora do Git.
2. **Preview** da #90 conferido (`npm run preview:publicar`), com os testes desta rodada verdes.
3. Mesclar #89; aplicar a migration 264 em produção (`npm run migrar:producao -- --aplicar`, uma a uma); `promover` da #89; conferir `version.json`.
4. Mesclar #90; aplicar **265 → 275 uma a uma**, conferindo o projeto (`wfqkjrpqkaarpavjheoj`) antes de cada uma; todas são aditivas (sem `DROP`/`DELETE`/`TRUNCATE` de dados existentes).
   - Migrations que **redefinem funções existentes**: 264 (`public.chat_billing_meta_set`, na #89), 266 (`private.chat_apply_message`) e 273 (`public.chat_events_enqueue`, `private.chat_apply_message`); a 275 redefine `biz_alerts`/`biz_alert_rules` criadas na 271 (ainda não existem em produção). Hashes de produção anotados (somente leitura): `chat_billing_meta_set(text,text)`=cc9eeccd…, `chat_apply_message`=40b9d06d…, `chat_events_enqueue(jsonb)`=177bb2b9… — conferir de novo imediatamente antes de aplicar.
5. `promover` da #90 e conferência no domínio.
6. **Funções de borda**: publicar `hp-chat` (webhook com limpeza do referral) e, só se desejado, `marketing-ads` (sincronização de criativos). Ordem: aplicar a migration 273 **antes** de publicar a nova `hp-chat`.

## 3. Variáveis e chaves — tudo DESLIGADO por padrão
| Variável | Padrão | Efeito se ligada |
|---|---|---|
| `CHAT_CAPTURE_CTWA_ORIGIN` | desligada | permite guardar a origem do anúncio das conversas (também exige a chave por organização) |
| `CHAT_CAPTURE_CTWA_CLID` | desligada | identificador de clique (exige validação jurídica registrada) |
| `MKT_SYNC_CREATIVES` | desligada | sincroniza criativos da Meta (somente leitura) |
A Conversions API continua **desativada** e nenhum dado de paciente é enviado à Meta.

## 4. Reversão
- **Desligar sem perder dados**: `docs/sprint-03/rollback/A1-desativar-operacional.sql` (remove a exposição das funções; religar com `A2`). Testado: ferramenta `supabase/tools/rollback-teste-s03.mjs` (72 verificações, Dev idêntico antes e depois).
- **Destrutivo** (por migration, 264–275): scripts `rollback-destrutivo-*.sql` — **apagam dados**; só com backup e autorização.
- Front: reverter o deploy anterior na Netlify; edge: republicar a versão anterior.

## 5. O que fica de fora / depende de pessoas
Validação do referral com um anúncio de teste real; homologações 02.3–02.5 que dependem do celular do responsável; classificação do DRE "Tecnologia e comunicação"; 84 oportunidades de produção sem atribuição calculada (a Central as mostra como "sem origem", sem inventar); revisão jurídica do identificador de clique.

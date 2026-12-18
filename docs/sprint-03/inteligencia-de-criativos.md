# Inteligência de criativos (Sprint 03 — homologação)

Aba **Biblioteca de criativos** da Central de Inteligência Comercial (CRM → Inteligência). Só administradores. Dev/preview; produção não foi alterada.

## O que foi auditado
- **HP Growth (existente):** `mkt_ads` guardava só `creative_ref` e `creative_name`; a sincronização lia `creative{id,name}` junto com os anúncios. O nível "criativo" do drill-down já agrupava anúncios pelo `creative_ref` (a verba de cada anúncio entra uma vez).
- **Documentação oficial da Meta** (páginas AdCreative, Ad, AdCreativeObjectStorySpec/LinkData/VideoData/PhotoData, AdAssetFeedSpec, AdAccount/adcreatives, Insights breakdowns, AdVideo; leitura em 18/12/2026):
  - `AdCreative` oferece: `id, name, status (ACTIVE|IN_PROCESS|WITH_ISSUES|DELETED), thumbnail_url` (tamanho por `thumbnail_width/height`), `image_url, image_hash, video_id, body, title, call_to_action_type, object_type, object_story_spec, asset_feed_spec, effective_object_story_id, instagram_permalink_url`.
  - **`AdCreative` não tem `created_time`**; o `Ad` tem `created_time`/`updated_time`. Por isso a "data de criação" exibida é a do **anúncio mais antigo** que usa o criativo, e isso está dito na tela.
  - `GET /act_{id}/adcreatives?fields=…` existe para leitura e usa a mesma permissão de leitura de anúncios já usada pelo HP Growth.
  - A documentação **não** diz por quanto tempo vale a `thumbnail_url` nem lista um escopo específico; por isso a tela tem quadro de reserva e a data da última importação.
  - Plataforma/posição (`publisher_platform`, `platform_position`) são detalhamentos do Insights; o HP Growth já os importa **por campanha**, não por criativo. Ficam indisponíveis aqui (declarado na tela).

## O que foi implementado
| Peça | Onde |
|---|---|
| Tabela `mkt_creatives` (miniatura, imagem, referência do vídeo, texto principal, título, descrição, CTA, formato, status, id, data do 1º anúncio, variações de criativo dinâmico), RLS só administrador, escrita só pelo servidor | migration 274 |
| `mkt_creatives_ingest` (service_role): valida id, formato, status, URLs **https de hosts da Meta**, limita tamanhos, tira caracteres de controle | 274 |
| `biz_creatives`: o nível "criativo" do drill-down + metadados ou **o motivo** de não existirem (`nao_sincronizado`, `sem_referencia`) | 274 |
| `biz_creative_detail`: campanhas e conjuntos vinculados com investimento, impressões, CTR, CPC, CPM, leads, conversas, agendamentos, atendimentos, contratos, receita contratada/recebida, CAC e ROAS | 274 |
| Leitura da Meta (`metaCreatives`, só GET, 320×320) e gravação em lotes | `supabase/functions/marketing-ads` (`meta.ts`, `sync.ts`, `index.ts`) |
| UI: grade e tabela, ordenação, detalhe lateral, comparação de até 4 criativos | `Criativos.tsx` |

## Garantias
- **Desligado por padrão:** a sincronização de criativos só roda com `MKT_SYNC_CREATIVES=1` no segredo da função. Nada foi publicado em produção; o comportamento do HP Growth em produção não muda.
- **Sem dupla contagem:** a verba é por **anúncio**; cada anúncio pertence a um criativo, um conjunto e uma campanha. A biblioteca soma por criativo; o detalhe soma por campanha/conjunto e o total fecha com o criativo (teste CRE-14). O mesmo id de criativo em duas contas não duplica linha nem verba (CRE-12). Alcance **não** é somado entre anúncios.
- **Falha não afeta gasto:** erro ao ler criativos vira aviso na execução (`criativos: …`) e o gasto é gravado normalmente.
- **Privacidade:** só campos de criativo; nenhum dado de público, destino de link com parâmetros, hash de imagem ou dado de paciente. Nada é enviado à Meta.
- **Honestidade:** sem metadados, a tela mostra "Não sincronizado" com o motivo; não inventa miniatura nem texto.

## Para ligar (decisão futura)
1. Aplicar a migration 274 em produção (aditiva) junto do pacote da Sprint 03. 2. Publicar a função `marketing-ads`. 3. Definir `MKT_SYNC_CREATIVES=1`. 4. Rodar uma sincronização manual e conferir a cobertura ("Detalhes de X de Y criativos").

## Testes
SQL `N91_biz_s3_criativos.sql` (32) · Vitest `marketing-criativos.novo.test.ts` (7) + `marketing-ads.test.ts` (regressão) · rollback 70 verificações (inclui `mkt_creatives`).

-- Sprint 03 · rollback DESTRUTIVO da migration 274 (inteligência de criativos). Apaga o que ela criou; NÃO altera nenhuma função nem tabela existente.
-- ATENÇÃO: apaga os metadados importados dos criativos (miniatura, texto, título…), que podem ser reimportados pela sincronização. Faça BACKUP antes. Só em Dev/janela autorizada.
begin;
drop function if exists public.biz_creative_detail(p_key text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer);
drop function if exists public.biz_creatives(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer);
drop function if exists public.mkt_creatives_ingest(p_account uuid, p_rows jsonb);
drop function if exists private.biz_meta_url(p_url text);
drop table if exists public.mkt_creatives;
commit;

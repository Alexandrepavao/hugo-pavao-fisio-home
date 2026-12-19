-- Sprint 03 (estabilização) · rollback DESTRUTIVO da migration 277 (estados da biblioteca de criativos). Restaura a ÚNICA função existente que ela redefiniu (public.biz_creatives, definição da migration 274).
-- Não apaga dado nenhum: a 277 não criou tabela. Só remove os campos `delivery` (por linha) e `meta_access` da resposta. Só em Dev/janela autorizada.
begin;
create or replace function public.biz_creatives(p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); d jsonb; rows_j jsonb; n_meta int; n_total int; n_ref int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  d := public.biz_drilldown('creative', null, p_from, p_to, p_model, p_filters, p_window);
  select coalesce(jsonb_agg(r.row || jsonb_build_object(
      'meta', case when c.id is not null then jsonb_build_object('name', c.name, 'status', c.status, 'format', c.format, 'thumbnail_url', c.thumbnail_url, 'image_url', c.image_url, 'video_ref', c.video_ref, 'body', c.body, 'title', c.title,
                  'description', c.description, 'cta_type', c.cta_type, 'object_type', c.object_type, 'instagram_permalink_url', c.instagram_permalink_url, 'story_ref', c.story_ref, 'variants', c.variants, 'ad_created_at', c.ad_created_at, 'fetched_at', c.fetched_at) end,
      'meta_state', case when r.row ->> 'external_id' is null then 'sem_referencia' when c.id is null then 'nao_sincronizado' else 'ok' end,
      'meta_reason', case when r.row ->> 'external_id' is null then 'O anúncio não informa o criativo usado (a Meta não devolveu a referência).'
                          when c.id is null then 'Os detalhes do criativo ainda não foram importados da Meta (sincronização de criativos desligada ou ainda não executada).' end)
      order by r.ord), '[]'::jsonb), count(*) filter (where c.id is not null), count(*), count(*) filter (where r.row ->> 'external_id' is not null)
    into rows_j, n_meta, n_total, n_ref
    from (select e.value as row, e.ordinality ord from jsonb_array_elements(d -> 'rows') with ordinality e(value, ordinality)) r
    left join lateral (select c0.* from public.mkt_creatives c0 where c0.org_id = v_org and c0.external_id = r.row ->> 'external_id' order by c0.fetched_at desc limit 1) c on true;
  return d || jsonb_build_object('rows', rows_j, 'meta_coverage', jsonb_build_object('with_details', n_meta, 'total', n_total, 'with_reference', n_ref),
    'notes', (d -> 'notes') - 2 || jsonb_build_array(
      'Um criativo usado em mais de um anúncio, conjunto ou campanha aparece UMA vez e a verba é somada uma única vez (a verba de cada anúncio entra só no seu criativo).',
      'Indisponível pela API da Meta: data de criação do criativo (usamos a do anúncio mais antigo) e plataforma/posição por criativo (o detalhamento por publicador é por campanha).',
      'O endereço da miniatura é temporário e vem da Meta; se expirar, a tela mostra um quadro no lugar até a próxima sincronização.'));
end $$;
revoke all on function public.biz_creatives(date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_creatives(date, date, text, jsonb, int) to authenticated;
commit;

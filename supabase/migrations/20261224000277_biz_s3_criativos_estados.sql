-- HP Group Hub · Sprint 03 (estabilização) — ESTADOS DA BIBLIOTECA DE CRIATIVOS. ADITIVA; somente leitura; apenas administradores.
-- Redefine biz_creatives (partiu da definição da 274, a mais recente) para informar, sem alterar nada:
--   · delivery: situação de entrega de cada criativo pelos anúncios que o usam (ativo / pausado / inativo / desconhecido) — "criativo pausado" agora é visível;
--   · meta_access: se a última coleta conseguiu ler os criativos (ok / não sincronizado / sem permissão da Meta / falha), a partir do registro da coleta.
-- Nenhuma sincronização é feita aqui; MKT_SYNC_CREATIVES continua desligado.

create or replace function public.biz_creatives(p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); d jsonb; rows_j jsonb; n_meta int; n_total int; n_ref int; v_run record; v_last timestamptz; v_access jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  d := public.biz_drilldown('creative', null, p_from, p_to, p_model, p_filters, p_window);
  select coalesce(jsonb_agg(r.row || jsonb_build_object(
      'meta', case when c.id is not null then jsonb_build_object('name', c.name, 'status', c.status, 'format', c.format, 'thumbnail_url', c.thumbnail_url, 'image_url', c.image_url, 'video_ref', c.video_ref, 'body', c.body, 'title', c.title,
                  'description', c.description, 'cta_type', c.cta_type, 'object_type', c.object_type, 'instagram_permalink_url', c.instagram_permalink_url, 'story_ref', c.story_ref, 'variants', c.variants, 'ad_created_at', c.ad_created_at, 'fetched_at', c.fetched_at) end,
      'delivery', (select jsonb_build_object('ads_total', count(*), 'ads_active', count(*) filter (where upper(coalesce(a.platform_status, '')) = 'ACTIVE'),
          'ads_paused', count(*) filter (where upper(coalesce(a.platform_status, '')) in ('PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED')),
          'state', case when count(*) = 0 then 'desconhecido' when count(*) filter (where upper(coalesce(a.platform_status, '')) = 'ACTIVE') > 0 then 'ativo'
                        when count(*) filter (where upper(coalesce(a.platform_status, '')) in ('PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED')) = count(*) then 'pausado' else 'inativo' end)
        from public.mkt_ads a where a.org_id = v_org and a.id in (select x::uuid from jsonb_array_elements_text(coalesce(r.row -> 'extra' -> 'ad_ids', '[]'::jsonb)) x)),
      'meta_state', case when r.row ->> 'external_id' is null then 'sem_referencia' when c.id is null then 'nao_sincronizado' else 'ok' end,
      'meta_reason', case when r.row ->> 'external_id' is null then 'O anúncio não informa o criativo usado (a Meta não devolveu a referência).'
                          when c.id is null then 'Os detalhes do criativo ainda não foram importados da Meta (sincronização de criativos desligada ou ainda não executada).' end)
      order by r.ord), '[]'::jsonb), count(*) filter (where c.id is not null), count(*), count(*) filter (where r.row ->> 'external_id' is not null)
    into rows_j, n_meta, n_total, n_ref
    from (select e.value as row, e.ordinality ord from jsonb_array_elements(d -> 'rows') with ordinality e(value, ordinality)) r
    left join lateral (select c0.* from public.mkt_creatives c0 where c0.org_id = v_org and c0.external_id = r.row ->> 'external_id' order by c0.fetched_at desc limit 1) c on true;
  -- acesso da Meta aos criativos: lido do registro da última coleta (somente leitura); a mensagem já vem sem segredo
  select r.finished_at, r.status, r.error_code, r.error_message into v_run from public.mkt_sync_runs r join public.mkt_ad_accounts a on a.id = r.account_id and a.platform = 'meta'
    where r.org_id = v_org and r.account_id is not null and r.status in ('ok', 'partial', 'error') and r.finished_at is not null order by r.finished_at desc limit 1;
  select max(c.fetched_at) into v_last from public.mkt_creatives c where c.org_id = v_org;
  v_access := case
    when v_run.error_message ilike 'criativos:%' and v_run.error_message ~* '(permission|permiss|oauth|access token|not authorized|nao autorizad|não autorizad|\(#?(10|200|190|278)\)|code[ =:]*(10|200|190|278))'
      then jsonb_build_object('state', 'sem_permissao', 'at', v_run.finished_at, 'message', left(v_run.error_message, 240))
    when v_run.error_message ilike 'criativos:%' then jsonb_build_object('state', 'falha', 'at', v_run.finished_at, 'message', left(v_run.error_message, 240))
    when v_last is null then jsonb_build_object('state', 'nao_sincronizado', 'at', null, 'message', null)
    else jsonb_build_object('state', 'ok', 'at', v_last, 'message', null) end;
  return d || jsonb_build_object('rows', rows_j, 'meta_coverage', jsonb_build_object('with_details', n_meta, 'total', n_total, 'with_reference', n_ref), 'meta_access', v_access,
    'notes', (d -> 'notes') - 2 || jsonb_build_array(
      'Um criativo usado em mais de um anúncio, conjunto ou campanha aparece UMA vez e a verba é somada uma única vez (a verba de cada anúncio entra só no seu criativo).',
      'Indisponível pela API da Meta: data de criação do criativo (usamos a do anúncio mais antigo) e plataforma/posição por criativo (o detalhamento por publicador é por campanha).',
      'O endereço da miniatura é temporário e vem da Meta; se expirar, a tela mostra um quadro no lugar até a próxima sincronização.'));
end $$;
revoke all on function public.biz_creatives(date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_creatives(date, date, text, jsonb, int) to authenticated;

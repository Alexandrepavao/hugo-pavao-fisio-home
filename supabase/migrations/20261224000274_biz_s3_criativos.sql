-- HP Group Hub · Sprint 03 (homologação) — INTELIGÊNCIA DE CRIATIVOS. Aditiva; não altera nenhuma tabela nem função do HP Growth.
-- • mkt_creatives: metadados do criativo importados da Meta (AdAccount/adcreatives + Ad.created_time), uma linha por (conta, id do criativo). Só leitura para administradores; escrita só pelo servidor.
-- • mkt_creatives_ingest(): gravação interna (service_role) com validação (organização da conta, URLs https de hosts da Meta, tamanhos).
-- • biz_creatives(): a biblioteca (grade/tabela) = o nível "criativo" do drill-down (a verba entra UMA vez, mesmo com o criativo em várias campanhas) + metadados quando existem, ou o MOTIVO de não existirem.
-- • biz_creative_detail(): um criativo — metadados, campanhas e conjuntos vinculados (verba, impressões, alcance, CTR, CPC, CPM e resultados comerciais) sem dupla contagem.
-- Campos conforme a documentação oficial da Meta (AdCreative, Ad, AdCreativeObjectStorySpec/LinkData/VideoData/PhotoData, AdAssetFeedSpec). Campos que a API não oferece (data de criação do criativo, plataforma/posição por criativo) são declarados indisponíveis.

create table public.mkt_creatives (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid not null references public.mkt_ad_accounts(id) on delete cascade,
  external_id text not null check (external_id ~ '^[0-9]{5,25}$'),                          -- id do criativo na plataforma (igual a mkt_ads.creative_ref)
  name text check (name is null or length(name) <= 200),
  status text check (status is null or status in ('ACTIVE','IN_PROCESS','WITH_ISSUES','DELETED')),
  format text not null default 'unknown' check (format in ('image','video','carousel','dynamic','post','unknown')),
  thumbnail_url text check (thumbnail_url is null or (thumbnail_url ~ '^https://' and length(thumbnail_url) <= 1200)),   -- endereço temporário da Meta (a documentação não diz por quanto tempo vale)
  image_url text check (image_url is null or (image_url ~ '^https://' and length(image_url) <= 1200)),
  video_ref text check (video_ref is null or video_ref ~ '^[0-9]{5,25}$'),                  -- só a referência do vídeo; o arquivo não é baixado
  body text check (body is null or length(body) <= 2000),                                   -- texto principal
  title text check (title is null or length(title) <= 300),
  description text check (description is null or length(description) <= 600),
  cta_type text check (cta_type is null or cta_type ~ '^[A-Z0-9_]{2,60}$'),
  object_type text check (object_type is null or object_type ~ '^[A-Z_]{2,40}$'),
  instagram_permalink_url text check (instagram_permalink_url is null or (instagram_permalink_url ~ '^https://' and length(instagram_permalink_url) <= 500)),
  story_ref text check (story_ref is null or length(story_ref) <= 80),                       -- effective_object_story_id
  variants jsonb not null default '{}'::jsonb,                                               -- criativo dinâmico: quantas variações de texto/título/descrição/imagem/vídeo (só contagens)
  ad_created_at timestamptz,                                                                 -- "data de criação" = a do anúncio mais antigo que usa o criativo (AdCreative não tem created_time)
  fetched_at timestamptz not null default now(),
  unique (account_id, external_id)
);
create index mkt_creatives_org on public.mkt_creatives (org_id, external_id);
alter table public.mkt_creatives enable row level security;
create policy mkt_creatives_admin_read on public.mkt_creatives for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.mkt_creatives from anon; revoke insert, update, delete, truncate on public.mkt_creatives from authenticated; grant select on public.mkt_creatives to authenticated;

create or replace function private.biz_meta_url(p_url text) returns text language sql immutable set search_path = '' as $$
  select case when p_url ~* '^https://([a-z0-9-]+\.)*(fbcdn\.net|facebook\.com|fbsbx\.com|cdninstagram\.com|instagram\.com)(:443)?(/|$)' and length(p_url) <= 1200 and p_url !~ '[[:space:]<>"]' then p_url end $$;
revoke all on function private.biz_meta_url(text) from public, anon, authenticated;

-- gravação interna (rotina de sincronização do servidor): p_rows = [{external_id, name, status, format, thumbnail_url, image_url, video_ref, body, title, description, cta_type, object_type, instagram_permalink_url, story_ref, variants, ad_created_at}]
create or replace function public.mkt_creatives_ingest(p_account uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid; x jsonb; n int := 0; v_fmt text;
begin
  select org_id into v_org from public.mkt_ad_accounts where id = p_account;
  if v_org is null then raise exception 'conta de anúncios não encontrada'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'lote inválido'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    if coalesce(x ->> 'external_id', '') !~ '^[0-9]{5,25}$' then continue; end if;
    v_fmt := case when (x ->> 'format') in ('image','video','carousel','dynamic','post') then x ->> 'format' else 'unknown' end;
    insert into public.mkt_creatives as c (org_id, account_id, external_id, name, status, format, thumbnail_url, image_url, video_ref, body, title, description, cta_type, object_type, instagram_permalink_url, story_ref, variants, ad_created_at, fetched_at)
    values (v_org, p_account, x ->> 'external_id', left(nullif(btrim(regexp_replace(coalesce(x ->> 'name', ''), '[[:space:][:cntrl:]]+', ' ', 'g')), ''), 200),
            case when (x ->> 'status') in ('ACTIVE','IN_PROCESS','WITH_ISSUES','DELETED') then x ->> 'status' end, v_fmt,
            private.biz_meta_url(x ->> 'thumbnail_url'), private.biz_meta_url(x ->> 'image_url'), case when (x ->> 'video_ref') ~ '^[0-9]{5,25}$' then x ->> 'video_ref' end,
            left(nullif(btrim(regexp_replace(coalesce(x ->> 'body', ''), '[[:space:][:cntrl:]]+', ' ', 'g')), ''), 2000), left(nullif(btrim(regexp_replace(coalesce(x ->> 'title', ''), '[[:space:][:cntrl:]]+', ' ', 'g')), ''), 300),
            left(nullif(btrim(regexp_replace(coalesce(x ->> 'description', ''), '[[:space:][:cntrl:]]+', ' ', 'g')), ''), 600), case when (x ->> 'cta_type') ~ '^[A-Z0-9_]{2,60}$' then x ->> 'cta_type' end,
            case when (x ->> 'object_type') ~ '^[A-Z_]{2,40}$' then x ->> 'object_type' end, private.biz_meta_url(x ->> 'instagram_permalink_url'), left(nullif(x ->> 'story_ref', ''), 80),
            case when jsonb_typeof(x -> 'variants') = 'object' then (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(x -> 'variants') e(k, v) where k in ('bodies','titles','descriptions','images','videos') and jsonb_typeof(v) = 'number') else '{}'::jsonb end,
            case when (x ->> 'ad_created_at') ~ '^\d{4}-\d{2}-\d{2}' then (x ->> 'ad_created_at')::timestamptz end, now())
    on conflict (account_id, external_id) do update set name = excluded.name, status = excluded.status, format = excluded.format, thumbnail_url = excluded.thumbnail_url, image_url = excluded.image_url,
      video_ref = excluded.video_ref, body = excluded.body, title = excluded.title, description = excluded.description, cta_type = excluded.cta_type, object_type = excluded.object_type,
      instagram_permalink_url = excluded.instagram_permalink_url, story_ref = excluded.story_ref, variants = excluded.variants, ad_created_at = coalesce(excluded.ad_created_at, c.ad_created_at), fetched_at = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'upserted', n);
end $$;
revoke all on function public.mkt_creatives_ingest(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mkt_creatives_ingest(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------- biblioteca: o nível "criativo" do drill-down + metadados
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

-- ---------------------------------------------------------------- um criativo: campanhas e conjuntos vinculados, sem dupla contagem
create or replace function public.biz_creative_detail(p_key text, p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); lib jsonb; me jsonb; ads jsonb; ad_ids uuid[]; camps jsonb; sets jsonb; v_cur text;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if coalesce(p_key, '') = '' or length(p_key) > 80 then raise exception 'criativo inválido'; end if;
  lib := public.biz_creatives(p_from, p_to, p_model, p_filters, p_window);
  select e into me from jsonb_array_elements(lib -> 'rows') e where e ->> 'key' = p_key limit 1;
  if me is null then return jsonb_build_object('found', false); end if;
  v_cur := lib ->> 'currency';
  select array_agg(x::uuid) into ad_ids from jsonb_array_elements_text(me -> 'extra' -> 'ad_ids') x;
  ads := public.biz_drilldown('ad', null, p_from, p_to, p_model, p_filters, p_window);
  -- somente os anúncios deste criativo; cada anúncio pertence a UM conjunto e a UMA campanha, então somar por campanha/conjunto não repete verba nem resultado
  with a as (select e as r, (e ->> 'id')::uuid id from jsonb_array_elements(ads -> 'rows') e where (e ->> 'id')::uuid = any (coalesce(ad_ids, '{}'))),
  agg as (
    select a.id, ad.campaign_id, ad.adset_id, a.r from a join public.mkt_ads ad on ad.id = a.id and ad.org_id = v_org)
  select
    (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'status', c.platform_status, 'ads', g.n_ads, 'spend_micros', g.spend, 'impressions', g.impr, 'link_clicks', g.clk,
        'ctr', case when g.impr > 0 and g.clk is not null then round(g.clk::numeric / g.impr, 4) end, 'cpc_micros', case when g.clk > 0 and g.spend is not null then round(g.spend::numeric / g.clk) end,
        'cpm_micros', case when g.impr > 0 and g.spend is not null then round(g.spend::numeric / g.impr * 1000) end,
        'leads', g.leads, 'conversations', g.conv, 'scheduled', g.sched, 'attended', g.att, 'contracts', g.won, 'new_customers', g.cust, 'contracted_micros', g.contracted, 'received_micros', g.received,
        'cac_micros', case when g.cust > 0 and g.spend is not null then round(g.spend::numeric / g.cust) end,
        'roas_contracted', case when g.spend > 0 and g.sales_n > 0 then round(g.contracted::numeric / g.spend, 2) end, 'roas_received', case when g.spend > 0 and g.sales_n > 0 then round(g.received::numeric / g.spend, 2) end) order by g.spend desc nulls last), '[]'::jsonb)
       from (select agg.campaign_id, count(*)::int n_ads,
               case when bool_or((agg.r ->> 'spend_micros') is not null) then sum((agg.r ->> 'spend_micros')::numeric) end spend, sum((agg.r ->> 'impressions')::numeric) impr, sum((agg.r ->> 'link_clicks')::numeric) clk,
               sum((agg.r ->> 'leads')::int) leads, sum((agg.r ->> 'conversations')::int) conv, sum((agg.r ->> 'scheduled')::int) sched, sum((agg.r ->> 'attended')::int) att, sum((agg.r ->> 'contracts')::int) won,
               sum((agg.r ->> 'new_customers')::int) cust, sum((agg.r ->> 'sales')::int) sales_n, sum((agg.r ->> 'contracted_micros')::numeric) contracted, sum((agg.r ->> 'received_micros')::numeric) received
             from agg group by agg.campaign_id) g join public.mkt_campaigns c on c.id = g.campaign_id),
    (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'campaign_id', s.campaign_id, 'status', s.platform_status, 'ads', g.n_ads, 'spend_micros', g.spend, 'impressions', g.impr, 'link_clicks', g.clk,
        'ctr', case when g.impr > 0 and g.clk is not null then round(g.clk::numeric / g.impr, 4) end, 'leads', g.leads, 'conversations', g.conv, 'scheduled', g.sched, 'attended', g.att, 'contracts', g.won) order by g.spend desc nulls last), '[]'::jsonb)
       from (select agg.adset_id, count(*)::int n_ads, case when bool_or((agg.r ->> 'spend_micros') is not null) then sum((agg.r ->> 'spend_micros')::numeric) end spend, sum((agg.r ->> 'impressions')::numeric) impr, sum((agg.r ->> 'link_clicks')::numeric) clk,
               sum((agg.r ->> 'leads')::int) leads, sum((agg.r ->> 'conversations')::int) conv, sum((agg.r ->> 'scheduled')::int) sched, sum((agg.r ->> 'attended')::int) att, sum((agg.r ->> 'contracts')::int) won
             from agg where agg.adset_id is not null group by agg.adset_id) g join public.mkt_adsets s on s.id = g.adset_id)
    into camps, sets;
  return jsonb_build_object('found', true, 'creative', me, 'campaigns', camps, 'adsets', sets, 'currency', v_cur, 'period', lib -> 'period', 'model', lib ->> 'model',
    'notes', jsonb_build_array('Os totais do criativo são a soma dos seus anúncios; cada anúncio pertence a um único conjunto e a uma única campanha, então nada é contado duas vezes.',
      'O alcance é a soma dos dias e não é aditivo entre anúncios; por isso não é somado por campanha/conjunto.'));
end $$;
revoke all on function public.biz_creative_detail(text, date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_creative_detail(text, date, date, text, jsonb, int) to authenticated;

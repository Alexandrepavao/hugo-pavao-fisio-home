-- NOVO — N97: ESTABILIZAÇÃO — ESTADOS DA BIBLIOTECA DE CRIATIVOS (migration 277). Imagem, vídeo, sem mídia, criativo pausado, usado em várias campanhas (verba contada uma vez), sem investimento,
-- sem conversões, sem referência, não sincronizado e acesso da Meta (ok / sem permissão / falha / não sincronizado). Somente leitura. Organização fictícia (transação desfeita); nada é sincronizado nem enviado.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.row_of(j jsonb, k text) returns jsonb language sql as $$ select x from jsonb_array_elements(j -> 'rows') x where x ->> 'external_id' = k $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; r jsonb; mac uuid; cA uuid; cB uuid; sA uuid; sB uuid;
  ad1 uuid; ad2 uuid; ad3 uuid; ad4 uuid; ad5 uuid; ad6 uuid; pc date := current_date - 5; sum_rows numeric; sum_ads numeric; i int; p uuid; pipe uuid; st uuid; o uuid;
begin
  insert into public.organizations (name, slug) values ('Org N97', 'n97-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N97 outra', 'n97-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N97', 'n97-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n97.local'),(u_ops,'authenticated','authenticated','o@n97.local'),(u_adm2,'authenticated','authenticated','b@n97.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N97'),(u_ops, v_org, null, 'Comercial N97'),(u_adm2, v_org2, null, 'Gestor Outra N97');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N97', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;

  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_9700000001', 'Conta N97', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120970000000001', 'manual', 'Campanha A N97', 'ACTIVE') returning id into cA;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120970000000002', 'manual', 'Campanha B N97', 'ACTIVE') returning id into cB;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cA, '120971000000001', 'Conjunto A N97') returning id into sA;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cB, '120971000000002', 'Conjunto B N97') returning id into sB;
  -- criativo 1 (imagem) usado por 2 anúncios em 2 campanhas (um ativo, outro pausado) · criativo 2 (vídeo, sem miniatura) com todos os anúncios pausados · criativo 3 sem coleta e sem investimento · anúncio sem criativo informado
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name) values
    (v_org, mac, cA, sA, '120972000000001', 'Anúncio 1 N97', 'ACTIVE', '970000000000001', 'Criativo 1 N97') returning id into ad1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name) values
    (v_org, mac, cB, sB, '120972000000002', 'Anúncio 2 N97', 'PAUSED', '970000000000001', 'Criativo 1 N97') returning id into ad2;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name) values
    (v_org, mac, cA, sA, '120972000000003', 'Anúncio 3 N97', 'PAUSED', '970000000000002', 'Criativo 2 N97') returning id into ad3;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name) values
    (v_org, mac, cB, sB, '120972000000004', 'Anúncio 4 N97', 'CAMPAIGN_PAUSED', '970000000000002', 'Criativo 2 N97') returning id into ad4;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name) values
    (v_org, mac, cA, sA, '120972000000005', 'Anúncio 5 N97', 'ACTIVE', '970000000000003', 'Criativo 3 N97') returning id into ad5;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status) values
    (v_org, mac, cA, sA, '120972000000006', 'Anúncio 6 N97 sem criativo', 'ACTIVE') returning id into ad6;
  insert into public.mkt_creatives (org_id, account_id, external_id, name, status, format, thumbnail_url, image_url, body, title, cta_type) values
    (v_org, mac, '970000000000001', 'Criativo 1 N97', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n97/1.jpg', 'https://scontent.xx.fbcdn.net/demo-n97/1-full.jpg', 'Texto 1', 'Título 1', 'LEARN_MORE'),
    (v_org, mac, '970000000000002', 'Criativo 2 N97', 'ACTIVE', 'video', null, null, 'Texto 2', 'Título 2', 'WHATSAPP_MESSAGE');
  update public.mkt_creatives set video_ref = '970000000000009' where external_id = '970000000000002' and org_id = v_org;
  -- investimento (R$): anúncios 1 e 2 (criativo 1) e anúncios 3 e 4 (criativo 2); nenhum para o anúncio 5 (criativo 3) nem para o 6
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values
    (v_org, mac, 'ad', cA, sA, ad1, pc, 'BRL', 100.0000, 4000, 80), (v_org, mac, 'ad', cB, sB, ad2, pc, 'BRL', 40.0000, 1000, 10),
    (v_org, mac, 'ad', cA, sA, ad3, pc, 'BRL', 60.0000, 2000, 20), (v_org, mac, 'ad', cB, sB, ad4, pc, 'BRL', 20.0000, 500, 5);
  -- 4 leads pagos do criativo 1 (último toque no anúncio 1), nenhuma venda; o criativo 2 não tem lead nenhum
  for i in 1..4 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'L' || i || ' N97') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'L' || i, now() - interval '4 days') returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '5 days', 'form', 'form:n97' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, ad1);
  end loop;
  perform private.mkt_attribute_opportunity(id) from public.opportunities where org_id = v_org;

  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_creatives(current_date - 29, current_date);
  reset role;
  -- ===== CRI-01 criativo de imagem usado em várias campanhas e anúncios: UMA linha, verba somada uma vez
  r := pg_temp.row_of(j, '970000000000001');
  rep := rep || pg_temp.chk(r is not null and (r -> 'extra' ->> 'ads')::int = 2 and jsonb_array_length(r -> 'extra' -> 'campaigns') = 2 and (r ->> 'spend_micros')::numeric = 140000000 and r #>> '{meta,format}' = 'image' and r ->> 'meta_state' = 'ok'
    and r #>> '{meta,thumbnail_url}' like 'https://%', 'CRI-01 criativo de imagem usado em 2 anúncios e 2 campanhas aparece UMA vez, com verba somada uma única vez (R$ 140) e miniatura');
  rep := rep || pg_temp.chk(r #>> '{delivery,state}' = 'ativo' and (r #>> '{delivery,ads_total}')::int = 2 and (r #>> '{delivery,ads_active}')::int = 1 and (r #>> '{delivery,ads_paused}')::int = 1, 'CRI-01 entrega "ativo": um anúncio ativo e um pausado');
  rep := rep || pg_temp.chk((r ->> 'leads')::int = 4 and (r ->> 'contracts')::int = 0 and r ->> 'cac_micros' is null and r ->> 'roas_received' is null, 'CRI-01 sem conversões em contrato: contratos 0, CAC e ROAS "sem dado" (nunca zero inventado)');
  -- ===== CRI-02 criativo em vídeo, sem miniatura e pausado
  r := pg_temp.row_of(j, '970000000000002');
  rep := rep || pg_temp.chk(r #>> '{meta,format}' = 'video' and r #>> '{meta,video_ref}' = '970000000000009' and r #>> '{meta,thumbnail_url}' is null and r #>> '{meta,image_url}' is null and r ->> 'meta_state' = 'ok', 'CRI-02 vídeo com referência e SEM mídia disponível (sem miniatura nem imagem): o estado é informado, não escondido');
  rep := rep || pg_temp.chk(r #>> '{delivery,state}' = 'pausado' and (r #>> '{delivery,ads_paused}')::int = 2 and (r ->> 'spend_micros')::numeric = 80000000 and (r ->> 'leads')::int = 0 and (r ->> 'contracts')::int = 0, 'CRI-02 criativo pausado (os 2 anúncios, um deles por campanha pausada), com investimento R$ 80 e nenhum lead');
  -- ===== CRI-03 sem coleta e sem investimento
  r := pg_temp.row_of(j, '970000000000003');
  rep := rep || pg_temp.chk(r ->> 'meta_state' = 'nao_sincronizado' and r ->> 'meta' is null and r ->> 'spend_micros' is null and r ->> 'spend_state' = 'sem_dados' and r #>> '{delivery,state}' = 'ativo', 'CRI-03 sem detalhes importados e sem investimento: "não sincronizado" e investimento "sem dados" (nulo, não zero)');
  -- ===== CRI-04 anúncio sem criativo informado
  select x into r from jsonb_array_elements(j -> 'rows') x where x ->> 'external_id' is null limit 1;
  rep := rep || pg_temp.chk(r is not null and r ->> 'meta_state' = 'sem_referencia' and (r -> 'extra' ->> 'ads')::int = 1 and r #>> '{delivery,state}' = 'ativo', 'CRI-04 anúncio sem criativo informado pela Meta: "sem referência", uma linha própria');
  -- ===== CRI-05 a verba das linhas bate com a dos anúncios (sem dupla contagem)
  select coalesce(sum((x ->> 'spend_micros')::numeric), 0) into sum_rows from jsonb_array_elements(j -> 'rows') x;
  select coalesce(sum(spend), 0) * 1000000 into sum_ads from public.mkt_entity_daily where org_id = v_org and level = 'ad' and day between current_date - 29 and current_date;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 4 and sum_rows = sum_ads and sum_rows = 220000000, 'CRI-05 a soma das linhas (R$ 220) é igual à soma dos anúncios: nenhuma verba contada duas vezes');
  -- ===== CRI-06 acesso da Meta: coleta de criativos nunca rodou / ok / sem permissão / falha
  rep := rep || pg_temp.chk(j #>> '{meta_access,state}' = 'ok' and j #>> '{meta_access,at}' is not null, 'CRI-06 há criativos importados e nenhuma falha registrada: acesso "ok"');
  insert into public.mkt_sync_runs (org_id, account_id, kind, status, started_at, finished_at, error_code, error_message) values (v_org, mac, 'scheduled', 'partial', now() - interval '3 hours', now() - interval '3 hours' + interval '1 minute', 'detail_incomplete', 'criativos: Meta 400: (#200) Requires ads_read permission to read creatives');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_creatives(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{meta_access,state}' = 'sem_permissao' and j #>> '{meta_access,message}' like 'criativos:%' and length(j #>> '{meta_access,message}') <= 240, 'CRI-06 a coleta de criativos foi negada por permissão: acesso "sem permissão da Meta", com a mensagem da coleta');
  insert into public.mkt_sync_runs (org_id, account_id, kind, status, started_at, finished_at, error_code, error_message) values (v_org, mac, 'scheduled', 'partial', now() - interval '2 hours', now() - interval '2 hours' + interval '1 minute', 'detail_incomplete', 'criativos: tempo esgotado ao ler a biblioteca');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_creatives(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{meta_access,state}' = 'falha', 'CRI-06 outra falha de coleta (sem ser permissão): acesso "falha"');
  insert into public.mkt_sync_runs (org_id, account_id, kind, status, started_at, finished_at, rows_written) values (v_org, mac, 'scheduled', 'ok', now() - interval '1 hour', now() - interval '1 hour' + interval '1 minute', 10);
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_creatives(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{meta_access,state}' = 'ok', 'CRI-06 a coleta seguinte sem erro volta o acesso para "ok" (vale a mais recente)');
  delete from public.mkt_creatives where org_id = v_org;
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_creatives(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{meta_access,state}' = 'nao_sincronizado' and (j #>> '{meta_coverage,with_details}')::int = 0 and not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'meta_state' = 'ok'), 'CRI-06 nenhum criativo importado: "não sincronizado", e o desempenho segue válido');
  rep := rep || pg_temp.chk((select sum((x ->> 'spend_micros')::numeric) from jsonb_array_elements(j -> 'rows') x) = 220000000, 'CRI-06 sem permissão/sem coleta, os números de investimento continuam corretos (vêm das métricas, não dos metadados)');
  -- ===== CRI-07 permissões e isolamento (somente leitura)
  set local role authenticated; perform pg_temp.as_user(u_ops);
  rep := rep || pg_temp.chk(pg_temp.err('select public.biz_creatives(current_date - 29, current_date)') like '42501%' and pg_temp.err('select public.biz_creative_detail(''970000000000001'', current_date - 29, current_date)') like '42501%', 'CRI-07 comercial (não administrador) não vê a biblioteca');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_creatives(current_date - 29, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 0 and j #>> '{meta_access,state}' = 'nao_sincronizado', 'CRI-07 administrador de outra organização vê a biblioteca vazia (não vê criativos nem coletas desta)');
  reset role;
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_creatives(date,date,text,jsonb,int)', 'execute') and has_function_privilege('authenticated', 'public.biz_creatives(date,date,text,jsonb,int)', 'execute'), 'CRI-07 anônimo não executa; administradores autenticados sim');

  raise exception 'RELATORIO_N97%', rep;
end $$;

-- NOVO — N83: Sprint 03.2 CONSOLIDAÇÃO DE CUSTOS: mídia + mensagens sem duplicar, moeda estrangeira à parte, "desconhecido" ≠ R$ 0, alocação por campanha que fecha com o total,
-- categorias sem fonte = "não monitorado", só administrador, isolamento por organização. Organização fictícia (transação desfeita).
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.led(p_org uuid, p_unit uuid, p_acc uuid, p_conv uuid, p_day date, p_n int, p_micros bigint, p_level text default 'classificado', p_cur text default 'BRL') returns void language plpgsql as $$
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
    select p_org, p_acc, p_unit, 'wamid.N83' || gen_random_uuid()::text, p_conv, p_level, p_micros, false, p_cur, ((p_day::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, p_n);
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st uuid;
  mac uuid; c1 uuid; c2 uuid; s1 uuid; ad1 uuid; p1 uuid; p2 uuid; o1 uuid; o2 uuid; cv1 uuid; cv2 uuid; cv3 uuid; tt uuid; d0 date := current_date - 10; n_alloc int; tot bigint; sum_alloc bigint; sum_unalloc bigint;
begin
  insert into public.organizations (name, slug) values ('Org N83', 'n83-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N83 outra', 'n83-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N83', 'n83-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n83.local'),(u_ops,'authenticated','authenticated','o@n83.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N83'),(u_ops, v_org, null, 'Comercial N83');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '830000000000083', '930000000000083') returning id into acc;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N83', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;

  -- ===== COS-00 sem nenhuma fonte: nada é inventado
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_costs(d0, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{categories,midia,state}' = 'sem_fonte' and j #>> '{categories,mensagens,state}' = 'sem_fonte' and (j #> '{monitored_total_micros}') = 'null'::jsonb and (j #> '{categories,midia,amount_micros}') = 'null'::jsonb,
    'COS-00 sem gasto nem mensagens: estado "sem fonte" e valores NULOS (nunca zero)');

  -- ===== mídia: conta, campanhas, gasto diário; conjunto/anúncio com a MESMA verba; linha em outra moeda; linha substituída
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8300000001', 'Conta N83', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120300000000001', 'manual', 'Campanha A N83') returning id into c1;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120300000000002', 'manual', 'Campanha B N83') returning id into c2;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values
    (v_org, mac, c1, d0, 'api', 'BRL', 'America/Sao_Paulo', 100.5000), (v_org, mac, c1, d0 + 1, 'api', 'BRL', 'America/Sao_Paulo', 50.2500), (v_org, mac, c2, d0, 'api', 'BRL', 'America/Sao_Paulo', 80.0000),
    (v_org, mac, c2, d0 + 1, 'api', 'EUR', 'America/Sao_Paulo', 999.0000);                                           -- outra moeda: fora da soma, contada à parte
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend, resolution) values (v_org, mac, c1, d0 + 2, 'manual', 'BRL', 'America/Sao_Paulo', 777.0000, 'superseded_by_api');   -- substituída pela API
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c1, '120301000000001', 'Conjunto N83') returning id into s1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c1, s1, '120302000000001', 'Anúncio N83') returning id into ad1;
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, day, currency, spend) values (v_org, mac, 'adset', c1, s1, d0, 'BRL', 100.5000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, s1, ad1, d0, 'BRL', 100.5000);

  -- ===== COS-01 gasto de mídia: soma só campanhas ativas na moeda da conta; sem triplicar
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_costs(d0, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{categories,midia,amount_micros}')::bigint = 230750000, 'COS-01 mídia = R$ 230,75 (100,50 + 50,25 + 80,00): conjunto/anúncio com a mesma verba NÃO somam; a linha substituída e a de outra moeda ficam de fora');
  rep := rep || pg_temp.chk((j #>> '{categories,midia,foreign_currency_rows}')::int = 1 and j #>> '{categories,midia,state}' = 'real', 'COS-01 a linha em outra moeda é CONTADA à parte (1), não convertida em silêncio');

  -- ===== mensagens: conversas ligadas a oportunidades atribuídas (campanha A) e sem atribuição
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N83') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N83') returning id into p2;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p1, pipe, st, 'Opp A N83') returning id into o1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p2, pipe, st, 'Opp B N83') returning id into o2;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp') returning id into cv1;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p2, o2, 'whatsapp') returning id into cv2;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p1, o1, now() - interval '1 day', 'form', 'form:n83', gen_random_uuid(), 'meta', true, 'medium', c1, s1, ad1) returning id into tt;
  perform private.mkt_attribute_opportunity(o1); perform private.mkt_attribute_opportunity(o2);
  perform pg_temp.led(v_org, ua, acc, cv1, d0, 3, 35000, 'classificado');                  -- 3 × R$ 0,035 (campanha A)
  perform pg_temp.led(v_org, ua, acc, cv1, d0 + 1, 2, 60000, 'estimado');                  -- 2 × R$ 0,06 estimado (campanha A)
  perform pg_temp.led(v_org, ua, acc, cv2, d0, 4, 35000, 'classificado');                  -- sem atribuição → "sem campanha"
  perform pg_temp.led(v_org, ua, acc, cv1, d0, 2, null, 'desconhecido');                   -- desconhecidas: contadas, sem valor
  perform pg_temp.led(v_org, ua, acc, cv1, d0, 1, 20000, 'classificado', 'USD');           -- outra moeda: fora
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_costs(d0, current_date); reset role;
  tot := (j #>> '{categories,mensagens,amount_micros}')::bigint;
  rep := rep || pg_temp.chk(tot = 3 * 35000 + 2 * 60000 + 4 * 35000, 'COS-02 mensagens = R$ 0,365 (3×0,035 + 2×0,06 + 4×0,035); desconhecidas e USD fora da soma');
  rep := rep || pg_temp.chk((j #>> '{categories,mensagens,unknown_items}')::int = 2 and (j #>> '{categories,mensagens,estimated_items}')::int = 2 and (j #>> '{categories,mensagens,foreign_currency_rows}')::int = 1 and j #>> '{categories,mensagens,state}' = 'parcial',
    'COS-02 2 desconhecidas e 2 estimadas CONTADAS; estado "parcial" (há mensagem sem custo conhecido); 1 em outra moeda à parte');
  rep := rep || pg_temp.chk((j #>> '{categories,mensagens,allocated_to_campaign_micros}')::bigint = 3 * 35000 + 2 * 60000 and (j #>> '{categories,mensagens,unallocated_micros}')::bigint = 4 * 35000
    and (j #>> '{categories,mensagens,allocated_to_campaign_micros}')::bigint + (j #>> '{categories,mensagens,unallocated_micros}')::bigint = tot, 'COS-03 alocado à campanha + sem campanha = total de mensagens (nada some, nada duplica)');
  select count(*), coalesce(sum(amount_micros), 0) into n_alloc, sum_alloc from private.biz_message_cost_alloc(v_org, d0, current_date) where campaign_id = c1 and adset_id = s1 and ad_id = ad1;
  rep := rep || pg_temp.chk(n_alloc = 1 and sum_alloc = 3 * 35000 + 2 * 60000, 'COS-03 a alocação chega à campanha, ao conjunto e ao anúncio do toque que originou a oportunidade');

  -- ===== COS-04 totais e completude
  rep := rep || pg_temp.chk((j ->> 'monitored_total_micros')::bigint = 230750000 + tot and (j ->> 'complete')::boolean is false, 'COS-04 total monitorado = mídia + mensagens; "completo" é falso enquanto IA e outros custos não são monitorados');
  rep := rep || pg_temp.chk(j #>> '{categories,ia,state}' = 'nao_monitorado' and (j #> '{categories,ia,amount_micros}') = 'null'::jsonb and j #>> '{categories,outros,state}' = 'nao_monitorado', 'COS-04 IA e outros custos comerciais: "não monitorado", valor NULO (nunca R$ 0)');
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'daily') = 2 and (select sum((x ->> 'midia_micros')::bigint) = 230750000 from jsonb_array_elements(j -> 'daily') x), 'COS-04 a série diária fecha com o total de mídia');
  -- período sem dados
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_costs(current_date - 400, current_date - 390); reset role;
  rep := rep || pg_temp.chk(j #>> '{categories,midia,state}' = 'sem_dados_no_periodo' and j #>> '{categories,mensagens,state}' = 'sem_dados_no_periodo' and (j #> '{categories,midia,amount_micros}') = 'null'::jsonb, 'COS-05 período sem dados ≠ zero: estado "sem dados no período", valor NULO');

  -- ===== segurança
  set local role authenticated; perform pg_temp.as_user(u_ops); er := pg_temp.err('select public.biz_costs(current_date - 5, current_date)'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'COS-06 quem não é administrador não vê os custos');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err('select public.biz_costs(current_date, current_date - 5)'); reset role;
  rep := rep || pg_temp.chk(er is not null, 'COS-06 período invertido é recusado');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err('select * from private.biz_cost_daily(''' || v_org || ''', current_date - 5, current_date)'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'COS-06 as funções internas não são chamáveis por usuário');
  rep := rep || pg_temp.chk((select count(*) = 0 from private.biz_cost_daily(v_org2, d0, current_date)), 'COS-07 a outra organização não enxerga nada disto (isolamento)');
  raise exception 'RELATORIO_N83%', rep;
end $$;

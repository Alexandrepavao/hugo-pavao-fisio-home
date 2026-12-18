-- NOVO — N91: HOMOLOGAÇÃO — INTELIGÊNCIA DE CRIATIVOS. Metadados importados da Meta (gravação interna validada), biblioteca (grade/tabela) = nível "criativo" sem dupla contagem, detalhe com campanhas e conjuntos
-- vinculados, motivos de indisponibilidade, só administrador, isolamento. Organização fictícia (transação desfeita); nada vai à Meta.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st_new uuid; st_q uuid;
  mac uuid; c1 uuid; ads1 uuid; ad1 uuid; ad2 uuid; pr1 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; cv1 uuid; cv2 uuid; t1 uuid; t0 uuid; svc uuid; prof uuid; s1 uuid; rc uuid; lr uuid;
  d0 date := current_date - 2; c2 uuid; ads2 uuid; ad3 uuid; ad4 uuid; k text; crow jsonb; n0 int; sp_total bigint; acc2 uuid;
begin
  insert into public.organizations (name, slug) values ('Org N91', 'n91-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N91 outra', 'n91-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N91', 'n91-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n91.local'),(u_ops,'authenticated','authenticated','o@n91.local'),(u_adm2,'authenticated','authenticated','b@n91.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N91'),(u_ops, v_org, null, 'Comercial N91'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '860000000000086', '960000000000086') returning id into acc;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N91', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st_new;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Qualificado', 2, 'open') returning id into st_q;
  insert into public.loss_reasons (org_id, name) values (v_org, 'Preço N91') returning id into lr;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N91', 100000, true) returning id into pr1;

  insert into public.mkt_settings (org_id, qualified_stage_ids) values (v_org, array[st_q]) on conflict (org_id) do update set qualified_stage_ids = excluded.qualified_stage_ids;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8600000001', 'Conta N91', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120600000000001', 'manual', 'Campanha N91') returning id into c1;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c1, '120601000000001', 'Conjunto N91') returning id into ads1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c1, ads1, '120602000000001', 'Anúncio N91') returning id into ad1;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_org, mac, c1, d0, 'api', 'BRL', 'America/Sao_Paulo', 200.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, day, currency, spend) values (v_org, mac, 'adset', c1, ads1, d0, 'BRL', 120.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, ads1, ad1, d0, 'BRL', 120.0000);

  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N91') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N91') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Clara N91') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Davi N91') returning id into p4;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id, first_response_at) values (v_org, ua, p1, pipe, st_q, 'Opp 1', u_ops, null) returning id into o1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p2, pipe, st_q, 'Opp 2') returning id into o2;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p3, pipe, st_new, 'Opp 3 orgânica') returning id into o3;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p4, pipe, st_new, 'Opp 4 perdida') returning id into o4;
  update public.opportunities set status = 'lost', lost_reason_id = lr, closed_at = now() where id = o4;
  update public.opportunities set first_response_at = created_at + interval '1 hour' where id = o1;
  -- toques: Ana teve um toque ORGÂNICO antes e um PAGO depois; Bruno e Davi, pago; Clara, nenhum
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis)
    values (v_org, ua, p1, null, now() - interval '6 days', 'form', 'form:n91-org', gen_random_uuid(), 'meta', false, null) returning id into t0;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p1, null, now() - interval '1 day', 'form', 'form:n91', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1) returning id into t1;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p2, null, now() - interval '1 day', 'form', 'form:n91b', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1),
           (v_org, ua, p4, null, now() - interval '1 day', 'form', 'form:n91d', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1);
  -- conversas (Ana e Bruno) e mensagens: 3 × R$ 0,035 de Ana
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp') returning id into cv1;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p2, o2, 'whatsapp') returning id into cv2;
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
    select v_org, acc, ua, 'wamid.N91' || gen_random_uuid()::text, cv1, 'classificado', 35000, false, 'BRL', ((d0::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, 3);
  -- agenda: Ana compareceu, Bruno faltou
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N91', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N91') returning id into prof;
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p1, svc, o1, tstzrange(now() - interval '1 day', now() - interval '1 day' + interval '1 hour'), 'attended');
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p2, svc, o2, tstzrange(now() - interval '12 hours', now() - interval '11 hours'), 'no_show');
  -- venda de Ana: R$ 1.000 contratada, R$ 600 recebida
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p1, o1, 'pending', 100000, 100000, 1, current_date) returning id into s1;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (v_org, s1, pr1, 'Plano', 1, 100000, 0);
  update public.sales set status = 'confirmed' where id = s1;
  update public.opportunities set status = 'won', closed_at = now() where id = o1;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s1, p1, 1, 1, current_date, date_trunc('month', current_date)::date, 100000, 'partial') returning id into rc;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 60000, now(), 'n91-p1');
  perform private.mkt_attribute_opportunity(o1); perform private.mkt_attribute_opportunity(o2); perform private.mkt_attribute_opportunity(o3); perform private.mkt_attribute_opportunity(o4);

  -- criativo: dois anúncios com o MESMO criativo (a verba do anúncio não pode ser contada duas vezes no criativo)
  update public.mkt_ads set creative_ref = '9100000000000001', creative_name = 'Criativo N91' where id = ad1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, creative_ref, creative_name) values (v_org, mac, c1, ads1, '120602000000002', 'Anúncio N91 B', '9100000000000001', 'Criativo N91') returning id into ad2;
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, ads1, ad2, d0, 'BRL', 30.0000);
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120600000000002', 'manual', 'Campanha N91 B') returning id into c2;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c2, '120601000000002', 'Conjunto N91 B') returning id into ads2;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, creative_ref, creative_name) values (v_org, mac, c2, ads2, '120602000000003', 'Anúncio N91 C', '9100000000000001', 'Criativo N91') returning id into ad3;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c2, ads2, '120602000000004', 'Anúncio N91 D sem criativo') returning id into ad4;
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values (v_org, mac, 'ad', c2, ads2, ad3, d0, 'BRL', 50.0000, 5000, 50), (v_org, mac, 'ad', c2, ads2, ad4, d0, 'BRL', 10.0000, 1000, 5);
  update public.mkt_entity_daily set impressions = 20000, link_clicks = 400 where ad_id = ad1 and level = 'ad';
  update public.mkt_entity_daily set impressions = 10000, link_clicks = 200 where ad_id = ad2 and level = 'ad';

  set local role authenticated; perform pg_temp.as_user(u_adm);
  -- ===== sem metadados importados: o motivo é dito, nada é inventado
  j := public.biz_creatives(d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 2 and (j #>> '{meta_coverage,with_details}')::int = 0 and (j #>> '{meta_coverage,total}')::int = 2 and (j #>> '{meta_coverage,with_reference}')::int = 1, 'CRE-01 sem sincronização: 2 criativos (1 com referência), 0 com detalhes');
  select r into crow from jsonb_array_elements(j -> 'rows') r where r ->> 'external_id' = '9100000000000001';
  rep := rep || pg_temp.chk(crow ->> 'meta_state' = 'nao_sincronizado' and crow ->> 'meta_reason' ilike '%ainda não foram importados%' and crow -> 'meta' = 'null'::jsonb, 'CRE-01 criativo sem detalhes: estado "não sincronizado" com o motivo, sem miniatura nem texto inventados');
  select r into crow from jsonb_array_elements(j -> 'rows') r where r ->> 'external_id' is null;
  rep := rep || pg_temp.chk(crow ->> 'meta_state' = 'sem_referencia' and crow ->> 'meta_reason' ilike '%não informa o criativo%', 'CRE-02 anúncio sem criativo informado: estado "sem referência" e motivo');
  reset role;

  -- ===== gravação interna (rotina do servidor): validação
  rep := rep || pg_temp.chk((public.mkt_creatives_ingest(mac, jsonb_build_array(
      jsonb_build_object('external_id', '9100000000000001', 'name', E'Criativo  N91\tvídeo', 'status', 'ACTIVE', 'format', 'video', 'thumbnail_url', 'https://scontent.xx.fbcdn.net/v/t1/thumb.jpg?stp=dst-jpg_p64x64',
        'image_url', 'http://scontent.fbcdn.net/img.jpg', 'video_ref', '9100000000099', 'body', repeat('a', 2500), 'title', 'Dor no joelho? <b>Avalie</b>', 'description', 'Primeira avaliação', 'cta_type', 'WHATSAPP_MESSAGE', 'object_type', 'VIDEO',
        'instagram_permalink_url', 'https://www.instagram.com/p/AAA/', 'story_ref', '1234_5678', 'variants', jsonb_build_object('bodies', 2, 'titles', 3, 'segredo', 9, 'images', 'x'), 'ad_created_at', '2026-11-02T10:00:00Z'),
      jsonb_build_object('external_id', 'abc', 'name', 'inválido'),
      jsonb_build_object('external_id', '9100000000000009', 'name', 'Outro criativo', 'format', 'qualquer', 'status', 'XYZ', 'thumbnail_url', 'https://evil.example.com/x.jpg', 'cta_type', 'a b c')))) ->> 'upserted' = '2', 'CRE-03 gravação: 2 criativos gravados; o de id inválido é ignorado');
  rep := rep || pg_temp.chk((select name = 'Criativo N91 vídeo' and length(body) = 2000 and image_url is null and thumbnail_url like 'https://scontent.xx.fbcdn.net/%' and video_ref = '9100000000099' and cta_type = 'WHATSAPP_MESSAGE' and variants = '{"bodies":2,"titles":3}'::jsonb
      and instagram_permalink_url = 'https://www.instagram.com/p/AAA/' and ad_created_at = '2026-11-02T10:00:00Z'::timestamptz from public.mkt_creatives where account_id = mac and external_id = '9100000000000001'),
    'CRE-04 higienização: espaços/controles limpos, texto cortado em 2000, endereço http recusado, host da Meta aceito, variações só com chaves e números permitidos');
  rep := rep || pg_temp.chk((select format = 'unknown' and status is null and thumbnail_url is null and cta_type is null from public.mkt_creatives where account_id = mac and external_id = '9100000000000009'), 'CRE-05 formato/estado desconhecidos viram "desconhecido"/nulo; endereço fora da Meta e CTA malformado são descartados');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_creatives_ingest(%L, ''[]''::jsonb)', gen_random_uuid())) like '%conta de anúncios não encontrada%' and pg_temp.err(format('select public.mkt_creatives_ingest(%L, ''{}''::jsonb)', mac)) like '%lote inválido%', 'CRE-06 conta inexistente e lote que não é lista são recusados');
  perform public.mkt_creatives_ingest(mac, jsonb_build_array(jsonb_build_object('external_id', '9100000000000001', 'name', 'Criativo N91 renomeado', 'format', 'video')));
  rep := rep || pg_temp.chk((select count(*) = 1 and max(name) = 'Criativo N91 renomeado' and bool_and(thumbnail_url is null) and bool_and(ad_created_at is not null) from public.mkt_creatives where account_id = mac and external_id = '9100000000000001'), 'CRE-07 reenviar o mesmo criativo atualiza (não duplica) e preserva a data de criação já conhecida');
  perform public.mkt_creatives_ingest(mac, jsonb_build_array(jsonb_build_object('external_id', '9100000000000001', 'name', 'Criativo N91 vídeo', 'status', 'ACTIVE', 'format', 'video', 'thumbnail_url', 'https://scontent.xx.fbcdn.net/v/t1/thumb.jpg', 'body', 'Texto principal', 'title', 'Título', 'cta_type', 'WHATSAPP_MESSAGE')));

  -- ===== biblioteca com metadados: verba continua UMA vez
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_creatives(d0 - 10, current_date);
  select r into crow from jsonb_array_elements(j -> 'rows') r where r ->> 'external_id' = '9100000000000001';
  rep := rep || pg_temp.chk(crow ->> 'meta_state' = 'ok' and crow #>> '{meta,title}' = 'Título' and crow #>> '{meta,format}' = 'video' and crow #>> '{meta,thumbnail_url}' like 'https://%' and (j #>> '{meta_coverage,with_details}')::int = 1, 'CRE-08 criativo com detalhes: miniatura, título e formato presentes; cobertura 1 de 2');
  rep := rep || pg_temp.chk((crow ->> 'spend_micros')::bigint = 200000000 and (crow #>> '{extra,ads}')::int = 3 and jsonb_array_length(crow #> '{extra,campaigns}') = 2, 'CRE-09 o criativo usado em 3 anúncios e 2 campanhas soma R$ 200 uma única vez (120 + 30 + 50)');
  rep := rep || pg_temp.chk((crow ->> 'impressions')::bigint = 35000 and (crow ->> 'link_clicks')::bigint = 650 and (crow ->> 'ctr')::numeric = round(650::numeric / 35000, 4) and (crow ->> 'cpc_micros')::numeric = round(200000000::numeric / 650) and (crow ->> 'cpm_micros')::numeric = round(200000000::numeric / 35000 * 1000),
    'CRE-10 impressões, CTR, CPC e CPM reproduzíveis por conta direta');
  select coalesce(sum((r ->> 'spend_micros')::bigint), 0) into sp_total from jsonb_array_elements(j -> 'rows') r;
  rep := rep || pg_temp.chk(sp_total = 210000000 and sp_total = (select sum((rr ->> 'spend_micros')::bigint) from jsonb_array_elements(public.biz_drilldown('ad', null, d0 - 10, current_date) -> 'rows') rr), 'CRE-11 a soma da biblioteca (R$ 210) fecha com a soma dos anúncios (nível próprio; a campanha tem a verba canônica de R$ 200 à parte)');
  reset role;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_9100000002', 'Conta N91 B', 'BRL', 'America/Sao_Paulo', true) returning id into acc2;
  perform public.mkt_creatives_ingest(acc2, jsonb_build_array(jsonb_build_object('external_id', '9100000000000001', 'name', 'Mesmo criativo em outra conta', 'format', 'image')));
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_creatives(d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 2 and (select count(*) from jsonb_array_elements(j -> 'rows') r where r ->> 'external_id' = '9100000000000001') = 1, 'CRE-12 o mesmo id de criativo em duas contas não duplica linha nem verba');

  -- ===== detalhe
  select r ->> 'key' into k from jsonb_array_elements(j -> 'rows') r where r ->> 'external_id' = '9100000000000001';
  j := public.biz_creative_detail(k, d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'found')::boolean and jsonb_array_length(j -> 'campaigns') = 2 and jsonb_array_length(j -> 'adsets') = 2, 'CRE-13 detalhe: 2 campanhas e 2 conjuntos vinculados');
  rep := rep || pg_temp.chk((select sum((c ->> 'spend_micros')::bigint) from jsonb_array_elements(j -> 'campaigns') c) = (j #>> '{creative,spend_micros}')::bigint and (select sum((c ->> 'spend_micros')::bigint) from jsonb_array_elements(j -> 'adsets') c) = 200000000, 'CRE-14 verba das campanhas e dos conjuntos soma exatamente a do criativo (R$ 200), sem dupla contagem');
  select c into crow from jsonb_array_elements(j -> 'campaigns') c where c ->> 'name' = 'Campanha N91';
  rep := rep || pg_temp.chk((crow ->> 'spend_micros')::bigint = 150000000 and (crow ->> 'ads')::int = 2 and (crow ->> 'impressions')::bigint = 30000 and (crow ->> 'ctr')::numeric = round(600::numeric / 30000, 4), 'CRE-15 campanha vinculada: R$ 150 em 2 anúncios, 30 mil impressões, CTR 2,00%');
  rep := rep || pg_temp.chk((crow ->> 'leads')::int = 3 and (crow ->> 'conversations')::int = 2 and (crow ->> 'attended')::int = 1 and (crow ->> 'contracts')::int = 1 and (crow ->> 'new_customers')::int = 1 and (crow ->> 'cac_micros')::numeric = 150000000
    and (crow ->> 'roas_contracted')::numeric = round(1000000000::numeric / 150000000, 2) and (crow ->> 'roas_received')::numeric = round(600000000::numeric / 150000000, 2), 'CRE-16 resultados comerciais por campanha: leads, conversas, comparecimento, contrato, CAC e ROAS (só mídia)');
  select c into crow from jsonb_array_elements(j -> 'campaigns') c where c ->> 'name' = 'Campanha N91 B';
  rep := rep || pg_temp.chk((crow ->> 'spend_micros')::bigint = 50000000 and (crow ->> 'leads')::int = 0 and (crow -> 'roas_contracted') = 'null'::jsonb and (crow -> 'cac_micros') = 'null'::jsonb, 'CRE-17 campanha sem resultados: verba R$ 50 e indicadores de retorno ausentes (nunca zero inventado)');
  rep := rep || pg_temp.chk(j #>> '{creative,meta,title}' = 'Título' and exists (select 1 from jsonb_array_elements_text(j -> 'notes') n where n ilike '%nada é contado duas vezes%'), 'CRE-18 detalhe traz os metadados e a nota de não duplicação');
  j := public.biz_creative_detail('ad:' || ad4::text, d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'found')::boolean and j #>> '{creative,meta_state}' = 'sem_referencia' and jsonb_array_length(j -> 'campaigns') = 1 and (j #>> '{campaigns,0,spend_micros}')::bigint = 10000000, 'CRE-19 anúncio sem criativo informado abre o próprio detalhe com o motivo');
  j := public.biz_creative_detail('nao-existe', d0 - 10, current_date);
  rep := rep || pg_temp.chk(not (j ->> 'found')::boolean, 'CRE-20 criativo inexistente: "não encontrado"');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_creative_detail(repeat(''x'', 81), %L::date, %L::date)', d0, current_date)) like '%criativo inválido%', 'CRE-21 chave longa demais é recusada');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_creatives(%L::date, %L::date)', current_date, d0)) like '%período inválido%', 'CRE-22 período invertido é recusado');
  reset role;

  -- ===== segurança e isolamento
  set local role authenticated; perform pg_temp.as_user(u_ops);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_creatives(%L::date, %L::date)', d0, current_date)) like '42501%' and pg_temp.err(format('select public.biz_creative_detail(%L, %L::date, %L::date)', k, d0, current_date)) like '42501%', 'CRE-23 usuário sem papel de administrador não vê a biblioteca nem o detalhe');
  select count(*) into n0 from public.mkt_creatives; rep := rep || pg_temp.chk(n0 = 0, 'CRE-24 e a tabela de criativos é ilegível para quem não é administrador (política)');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  select count(*) into n0 from public.mkt_creatives; rep := rep || pg_temp.chk(n0 = 3, 'CRE-25 o administrador lê os criativos da própria organização (3 linhas)');
  rep := rep || pg_temp.chk(pg_temp.err('insert into public.mkt_creatives (org_id, account_id, external_id) select org_id, account_id, ''9100000000000077'' from public.mkt_creatives limit 1') is not null
    and pg_temp.err('update public.mkt_creatives set name = ''x''') is not null and pg_temp.err('delete from public.mkt_creatives') is not null, 'CRE-26 ninguém grava direto na tabela: só a rotina do servidor');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_creatives_ingest(%L, ''[]''::jsonb)', mac)) like '42501%' and pg_temp.err('select private.biz_meta_url(''https://x.fbcdn.net/a'')') is not null, 'CRE-27 a gravação e a rotina de endereço não são executáveis por usuários');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2);
  select count(*) into n0 from public.mkt_creatives; j := public.biz_creatives(d0 - 10, current_date);
  rep := rep || pg_temp.chk(n0 = 0 and jsonb_array_length(j -> 'rows') = 0 and not (public.biz_creative_detail(k, d0 - 10, current_date) ->> 'found')::boolean, 'CRE-28 outra organização não vê criativos, biblioteca nem detalhe');
  reset role;
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_creatives(%L::date, %L::date)', d0, current_date)) like '42501%', 'CRE-29 anônimo não executa');
  reset role;
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.mkt_creatives_ingest(uuid,jsonb)', 'execute') and has_function_privilege('service_role', 'public.mkt_creatives_ingest(uuid,jsonb)', 'execute') and not has_function_privilege('anon', 'public.biz_creative_detail(text,date,date,text,jsonb,int)', 'execute'), 'CRE-30 permissões: ingestão só do servidor; leitura só autenticados');
  rep := rep || pg_temp.chk((select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'mkt_ads' and column_name in ('creative_ref', 'creative_name')), 'CRE-31 o HP Growth não foi alterado (mkt_ads continua só com referência e nome do criativo)');

  raise exception 'RELATORIO_N91%', rep;
end $$;

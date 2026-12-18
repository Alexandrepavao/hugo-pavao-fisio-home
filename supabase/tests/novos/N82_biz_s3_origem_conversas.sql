-- NOVO — N82: Sprint 03.1 ORIGEM DAS CONVERSAS (Click-to-WhatsApp). Organização fictícia (transação desfeita); nada vai à Meta.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
-- mensagem recebida como o processador da fila faz (com ou sem referral)
create or replace function pg_temp.inbound(p_acc uuid, p_wamid text, p_from text, p_ref jsonb default null, p_off int default 5) returns void language plpgsql as $$
declare e public.chat_events; pl jsonb;
begin
  pl := jsonb_build_object('wamid', p_wamid, 'from', p_from, 'ts', (extract(epoch from now())::bigint - p_off)::text, 'type', 'text', 'text', 'Olá, vi o anúncio', 'name', 'Contato Teste')
        || case when p_ref is null then '{}'::jsonb else jsonb_build_object('referral', p_ref) end;
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:' || p_wamid, p_acc, 'message', pl) on conflict (event_key) do update set payload = excluded.payload returning * into e;
  perform private.chat_apply_message(e);
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ua2 uuid; acc uuid; acc2 uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); rep text := ''; r jsonb; er text; pipe uuid; st uuid;
  mac uuid; mcamp uuid; mset uuid; mad uuid; n int; conv uuid; opp uuid; t public.mkt_touches; o public.chat_conversation_origin; a1 public.mkt_attributions; pp uuid;
  ref_ad jsonb := '{"source_type":"ad","source_id":"120210000000001","headline":"Dor no joelho? Avalie com a HP","source_url":"https://fb.me/abc?utm_source=facebook&utm_medium=paid_social&utm_campaign=Joelho%20Jan&x=segredo&fbclid=XXXX"}'::jsonb;
begin
  insert into public.organizations (name, slug) values ('Org N82', 'n82-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N82 outra', 'n82-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N82', 'n82-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade N82b', 'n82-b') returning id into ua2;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n82.local'),(u_ops,'authenticated','authenticated','o@n82.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N82'),(u_ops, v_org, null, 'Comercial N82');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua);
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Pacientes N82', 'patients', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.pipelines (org_id, name, kind, active) values (v_org2, 'Pacientes N82b', 'patients', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org2, pipe, 'Novo', 1, 'open');
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '820000000000082', '920000000000082') returning id into acc;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org2, ua2, '820000000000083', '920000000000083') returning id into acc2;
  insert into public.biz_commercial_settings (org_id) values (v_org), (v_org2) on conflict do nothing;

  -- ===== CTWA-01 DESLIGADO (padrão): a conversa nasce normalmente e NADA da origem é guardado
  rep := rep || pg_temp.chk((select not ctwa_origin_enabled and not ctwa_click_id_enabled from public.biz_commercial_settings where org_id = v_org), 'CTWA-01 padrão: captura da origem e do identificador de clique DESLIGADAS');
  perform pg_temp.inbound(acc, 'wamid.N82A001', '5511988820001', ref_ad);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_messages where provider_message_id = 'wamid.N82A001') and (select count(*) = 0 from public.chat_conversation_origin where org_id = v_org)
    and (select count(*) = 0 from public.mkt_touches where org_id = v_org and kind = 'click_to_whatsapp'), 'CTWA-01 desligado: a mensagem entra, nenhuma origem nem toque é gravado');

  -- ===== CTWA-02 LIGADO: origem do anúncio (não importado) → toque pago do HP Growth, atribuição do motor existente
  update public.biz_commercial_settings set ctwa_origin_enabled = true where org_id = v_org;
  perform pg_temp.inbound(acc, 'wamid.N82A002', '5511988820002', ref_ad);
  select * into o from public.chat_conversation_origin where provider_message_id = 'wamid.N82A002';
  rep := rep || pg_temp.chk(o.source_type = 'ad' and o.source_id = '120210000000001' and o.headline = 'Dor no joelho? Avalie com a HP', 'CTWA-02 guarda tipo, id e título do anúncio');
  rep := rep || pg_temp.chk(o.landing_page = 'fb.me/abc' and o.utm = '{"utm_source":"facebook","utm_medium":"paid_social","utm_campaign":"Joelho Jan"}'::jsonb, 'CTWA-02 página sem query e SÓ as UTMs permitidas (x=segredo e fbclid não são guardados)');
  rep := rep || pg_temp.chk(o.ctwa_clid is null and o.link_basis = 'none' and o.ad_id is null, 'CTWA-02 sem identificador de clique e sem vínculo inventado (anúncio ainda não importado)');
  select * into t from public.mkt_touches where id = o.touch_id;
  rep := rep || pg_temp.chk(t.kind = 'click_to_whatsapp' and t.platform = 'meta' and t.is_paid and t.person_id = o.person_id and t.opportunity_id = o.opportunity_id and t.ext_ad_id = '120210000000001' and t.click_id is null and not t.click_consent, 'CTWA-02 toque pago da Meta, ligado à pessoa e à oportunidade, sem identificador de clique e sem consentimento presumido');
  perform private.mkt_attribute_opportunity(o.opportunity_id);                                                         -- em produção o gatilho adiado calcula no commit; no teste (sem commit) chamamos a mesma rotina
  select * into a1 from public.mkt_attributions where opportunity_id = o.opportunity_id;
  rep := rep || pg_temp.chk(a1.outcome = 'attributed' and a1.touch_id = o.touch_id and a1.model = 'last_paid_touch' and a1.window_days = 30, 'CTWA-02 a oportunidade nova é atribuída pelo motor existente (último toque pago, 30 dias)');
  rep := rep || pg_temp.chk(not exists (select 1 from public.chat_conversation_origin where org_id = v_org and (headline ilike '%segredo%' or landing_page ilike '%fbclid%' or utm::text ilike '%segredo%')), 'CTWA-02 nada do que não é permitido aparece');

  -- ===== CTWA-03 IDEMPOTÊNCIA
  perform pg_temp.inbound(acc, 'wamid.N82A002', '5511988820002', ref_ad);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.chat_conversation_origin where provider_message_id = 'wamid.N82A002') and (select count(*) = 1 from public.mkt_touches where record_id = o.id), 'CTWA-03 reentrega do webhook não duplica origem nem toque');

  -- ===== CTWA-04 VÍNCULO COM ANÚNCIO IMPORTADO (id exato)
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8200000001', 'Conta N82', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120200000000777', 'manual', 'Campanha Joelho N82') returning id into mcamp;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, mcamp, '120201000000888', 'Conjunto N82') returning id into mset;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, creative_ref) values (v_org, mac, mcamp, mset, '120210000000555', 'Anúncio vídeo N82', 'cr_1') returning id into mad;
  perform pg_temp.inbound(acc, 'wamid.N82A003', '5511988820003', '{"source_type":"ad","source_id":"120210000000555","headline":"Vídeo joelho"}'::jsonb);
  select * into o from public.chat_conversation_origin where provider_message_id = 'wamid.N82A003';
  rep := rep || pg_temp.chk(o.link_basis = 'ad_id' and o.ad_id = mad and o.adset_id = mset and o.campaign_id = mcamp, 'CTWA-04 anúncio importado: liga ao anúncio, conjunto e campanha pelo id exato');
  select * into t from public.mkt_touches where id = o.touch_id;
  rep := rep || pg_temp.chk(t.ad_id = mad and t.adset_id = mset and t.campaign_id = mcamp, 'CTWA-04 o toque do HP Growth chega ao anúncio/conjunto/campanha (drill-down da Central)');

  -- ===== CTWA-05 PUBLICAÇÃO (post): toque da Meta, mas NÃO pago → orgânico
  perform pg_temp.inbound(acc, 'wamid.N82A004', '5511988820004', '{"source_type":"post","source_id":"120210000000999","headline":"Post do Instagram"}'::jsonb);
  select * into o from public.chat_conversation_origin where provider_message_id = 'wamid.N82A004';
  select * into t from public.mkt_touches where id = o.touch_id;
  perform private.mkt_attribute_opportunity(o.opportunity_id);
  select * into a1 from public.mkt_attributions where opportunity_id = o.opportunity_id;
  rep := rep || pg_temp.chk(o.source_type = 'post' and t.platform = 'meta' and not t.is_paid and a1.outcome = 'organic', 'CTWA-05 publicação não é tratada como anúncio pago (não sabemos se foi impulsionada): atribuição orgânica');

  -- ===== CTWA-06 identificador de clique (ctwa_clid): só com a segunda chave e validação jurídica
  perform pg_temp.inbound(acc, 'wamid.N82A005', '5511988820005', '{"source_type":"ad","source_id":"120210000000555","ctwa_clid":"AbCdEf1234567890_clid-teste"}'::jsonb);
  rep := rep || pg_temp.chk((select ctwa_clid is null from public.chat_conversation_origin where provider_message_id = 'wamid.N82A005'), 'CTWA-06 mesmo que a Meta envie, o ctwa_clid NÃO é guardado enquanto a chave estiver desligada');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.biz_ctwa_settings_save(true, true, null);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and r ->> 'reason' = 'validacao_juridica', 'CTWA-06 ligar o identificador de clique sem validação jurídica registrada é recusado');
  er := pg_temp.err(format('update public.biz_commercial_settings set ctwa_click_id_enabled = true where org_id = %L', v_org));
  rep := rep || pg_temp.chk(er like '23514%', 'CTWA-06 e o banco também impede ligar por outro caminho (restrição de integridade)');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.biz_ctwa_settings_save(true, true, 'Base legal validada pelo jurídico em 18/12/2026 (teste)');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (select ctwa_click_id_enabled and click_id_legal_validated_at is not null and click_id_legal_validated_by = u_adm from public.biz_commercial_settings where org_id = v_org), 'CTWA-06 com a validação registrada (quem e quando), a chave liga');
  perform pg_temp.inbound(acc, 'wamid.N82A006', '5511988820006', '{"source_type":"ad","source_id":"120210000000555","ctwa_clid":"AbCdEf1234567890_clid-teste"}'::jsonb);
  perform pg_temp.inbound(acc, 'wamid.N82A007', '5511988820007', '{"source_type":"ad","source_id":"120210000000555","ctwa_clid":"curto"}'::jsonb);
  rep := rep || pg_temp.chk((select ctwa_clid = 'AbCdEf1234567890_clid-teste' from public.chat_conversation_origin where provider_message_id = 'wamid.N82A006') and (select ctwa_clid is null from public.chat_conversation_origin where provider_message_id = 'wamid.N82A007'), 'CTWA-06 ligada: guarda o identificador válido e descarta o malformado');
  rep := rep || pg_temp.chk((select click_id is null and not click_consent from public.mkt_touches where record_id = (select id from public.chat_conversation_origin where provider_message_id = 'wamid.N82A006')), 'CTWA-06 o identificador NÃO vai para o toque do HP Growth nem vira consentimento');

  -- ===== CTWA-07 SEGUNDO CLIQUE da mesma pessoa em outro anúncio: histórico novo, origem original preservada
  select person_id, opportunity_id into pp, opp from public.chat_conversation_origin where provider_message_id = 'wamid.N82A003';
  perform private.mkt_attribute_opportunity(opp);
  select touch_id into conv from public.mkt_attributions where opportunity_id = opp;                                  -- (reaproveita a variável: toque atribuído antes)
  perform pg_temp.inbound(acc, 'wamid.N82A008', '5511988820003', '{"source_type":"ad","source_id":"120210000000001","headline":"Outro anúncio"}'::jsonb, 1);
  rep := rep || pg_temp.chk((select count(*) = 2 from public.chat_conversation_origin where person_id = pp), 'CTWA-07 o segundo clique vira uma linha NOVA (histórico completo)');
  rep := rep || pg_temp.chk((select touch_id = conv from public.mkt_attributions where opportunity_id = opp) and (select touch_id = (select touch_id from public.chat_conversation_origin where provider_message_id = 'wamid.N82A003') from public.mkt_person_origin where person_id = pp),
    'CTWA-07 a atribuição da oportunidade e a origem original da pessoa NÃO são sobrescritas pelo clique seguinte');

  -- ===== CTWA-08 entrada malformada nunca derruba a mensagem
  perform pg_temp.inbound(acc, 'wamid.N82A009', '5511988820009', '{"source_type":"ad","source_id":"abc; drop table people","headline":"x<script>"}'::jsonb);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_messages where provider_message_id = 'wamid.N82A009') and (select source_id is null and headline = 'xscript' from public.chat_conversation_origin where provider_message_id = 'wamid.N82A009'), 'CTWA-08 id inválido vira nulo, título é limpo e a mensagem entra');
  perform pg_temp.inbound(acc, 'wamid.N82A010', '5511988820010', '[1,2,3]'::jsonb);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_messages where provider_message_id = 'wamid.N82A010'), 'CTWA-08 referral que não é objeto é ignorado e a mensagem entra');

  -- ===== CTWA-09 PERMISSÕES e ISOLAMENTO
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err('select public.biz_origin_summary(30)');
  rep := rep || pg_temp.chk(er like '42501%' and (select count(*) = 0 from public.chat_conversation_origin) and pg_temp.err('select public.biz_ctwa_settings_save(true, false, null)') like '42501%', 'CTWA-09 quem não é administrador não lê origens, nem o resumo, nem muda a configuração');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.biz_origin_summary(30); n := (select count(*) from public.chat_conversation_origin);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'enabled')::boolean and (r ->> 'total')::int = (select count(*) from public.chat_conversation_origin where org_id = v_org) and (r ->> 'linked_to_imported_ad')::int >= 2 and (r ->> 'not_linked')::int >= 1, 'CTWA-09 o administrador vê o resumo (contagens): vinculadas e não vinculadas a anúncio importado');
  rep := rep || pg_temp.chk(n = (select count(*) from public.chat_conversation_origin where org_id = v_org), 'CTWA-09 o administrador só enxerga a própria organização');
  perform pg_temp.inbound(acc2, 'wamid.N82B001', '5511988820101', ref_ad);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_messages where provider_message_id = 'wamid.N82B001') and (select count(*) = 0 from public.chat_conversation_origin where org_id = v_org2), 'CTWA-09 outra organização, com a captura desligada, não grava nada (as configurações são por organização)');
  er := pg_temp.err('insert into public.chat_conversation_origin (org_id, conversation_id, provider_message_id, occurred_at, source_type) values (gen_random_uuid(), gen_random_uuid(), ''wamid.X12345'', now(), ''ad'')');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err('insert into public.chat_conversation_origin (org_id, conversation_id, provider_message_id, occurred_at, source_type) values (gen_random_uuid(), gen_random_uuid(), ''wamid.X12345'', now(), ''ad'')'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'CTWA-09 nem o administrador escreve direto na tabela (escrita só pela rotina do servidor)');
  set local role anon; er := pg_temp.err('select count(*) from public.chat_conversation_origin'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'CTWA-09 o papel anônimo não lê');
  rep := rep || pg_temp.chk(not has_function_privilege('authenticated', 'private.biz_ctwa_capture(uuid, uuid, uuid, uuid, uuid, text, timestamptz, jsonb)', 'execute'), 'CTWA-09 a captura não é chamável por usuário');

  raise exception 'RELATORIO_N82%', rep;
end $$;

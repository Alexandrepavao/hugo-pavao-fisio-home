-- NOVO — N90: HOMOLOGAÇÃO — PRIVACIDADE DO REFERRAL. Caminho completo (enfileirar → fila → processar → tabelas definitivas) para todas as combinações das configurações da organização
-- (captura geral × identificador de clique × chave jurídica). Dados fictícios; organização própria (transação desfeita); nada vai à Meta.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

create or replace function pg_temp.enq(p_pn text, p_wamid text, p_from text, p_ref jsonb) returns uuid language plpgsql as $$
declare pl jsonb; v_id uuid;
begin
  pl := jsonb_build_object('wamid', p_wamid, 'from', p_from, 'ts', (extract(epoch from now())::bigint - 5)::text, 'type', 'text', 'text', 'Olá, vi o anúncio', 'name', 'Contato Teste')
        || case when p_ref is null then '{}'::jsonb else jsonb_build_object('referral', p_ref) end;
  perform public.chat_events_enqueue(jsonb_build_array(jsonb_build_object('key', 'm:' || p_wamid, 'kind', 'message', 'phone_number_id', p_pn, 'payload', pl)));
  select id into v_id from public.chat_events where event_key = 'm:' || p_wamid; return v_id;
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ua2 uuid; acc uuid; acc2 uuid; u_adm uuid := gen_random_uuid(); rep text := ''; pipe uuid; ev uuid; pl jsonb; t text; n int; o public.chat_conversation_origin; src text; w text;
  ref jsonb := '{"source_type":"ad","source_id":"120210000000090","headline":"Dor no joelho? Avalie com a HP","body":"TEXTO LONGO DO ANUNCIO","image_url":"https://cdn.exemplo/img.jpg","media_type":"image",
    "source_url":"https://usr:senha@fb.me/p/abc?utm_source=facebook&utm_medium=paid_social&fbclid=XXXX&token=segredo&utm_campaign=Joelho%20Jan#fragmento","ctwa_clid":"AbCdEf1234567890_clid"}'::jsonb;
begin
  insert into public.organizations (name, slug) values ('Org N90', 'n90-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N90 outra', 'n90-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N90', 'n90-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade N90b', 'n90-b') returning id into ua2;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n90.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N90');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null);
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Pacientes N90', 'patients', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open');
  insert into public.pipelines (org_id, name, kind, active) values (v_org2, 'Pacientes N90b', 'patients', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org2, pipe, 'Novo', 1, 'open');
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '830000000000090', '930000000000090') returning id into acc;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org2, ua2, '830000000000091', '930000000000091') returning id into acc2;
  insert into public.biz_commercial_settings (org_id) values (v_org), (v_org2) on conflict do nothing;

  -- ===== PRV-01 combinação 1: captura geral DESLIGADA (padrão) — nada do referral entra na fila nem nas tabelas
  ev := pg_temp.enq('830000000000090', 'wamid.N90A001', '5511988900001', ref);
  select payload into pl from public.chat_events where id = ev;
  rep := rep || pg_temp.chk(pl is not null and not (pl ? 'referral') and pl::text !~* '(120210000000090|joelho|fb\.me|fbclid|AbCdEf1234567890|utm_|senha|segredo|TEXTO LONGO|img\.jpg)', 'PRV-01 captura DESLIGADA: o referral NÃO entra na fila (nem id, título, endereço, UTM, identificador, texto ou imagem)');
  perform public.chat_events_drain(200);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_messages where provider_message_id = 'wamid.N90A001') and (select count(*) = 0 from public.chat_conversation_origin where org_id = v_org) and (select count(*) = 0 from public.mkt_touches where org_id = v_org and kind = 'click_to_whatsapp'),
    'PRV-01 a mensagem é recebida normalmente e NADA do referral vai às tabelas definitivas (origem e toque)');
  rep := rep || pg_temp.chk((select status = 'done' and payload is null and last_error is null from public.chat_events where id = ev), 'PRV-01 depois de processar, o conteúdo da fila é apagado (payload nulo) e não há mensagem de erro');

  -- ===== PRV-02 combinação 2: captura geral LIGADA, identificador DESLIGADO — só os campos permitidos, URL reduzida, sem identificador
  update public.biz_commercial_settings set ctwa_origin_enabled = true where org_id = v_org;
  ev := pg_temp.enq('830000000000090', 'wamid.N90A002', '5511988900002', ref);
  select payload -> 'referral' into pl from public.chat_events where id = ev;
  rep := rep || pg_temp.chk(pl ->> 'source_id' = '120210000000090' and pl ->> 'headline' like 'Dor no joelho%' and not (pl ? 'ctwa_clid') and not (pl ? 'body') and not (pl ? 'image_url') and not (pl ? 'media_type'), 'PRV-02 captura LIGADA, identificador desligado: a fila guarda tipo, id e título; NÃO guarda o identificador, o texto nem a imagem do anúncio');
  rep := rep || pg_temp.chk(pl ->> 'source_url' = 'https://fb.me/p/abc?utm_source=facebook&utm_medium=paid_social&utm_campaign=Joelho%20Jan' and (pl ->> 'source_url') !~* '(fbclid|token|senha|usr|fragmento|#)', 'PRV-02 o endereço na fila perde credenciais, fragmento, fbclid e qualquer parâmetro que não seja UTM');
  perform public.chat_events_drain(200);
  select * into o from public.chat_conversation_origin where provider_message_id = 'wamid.N90A002';
  rep := rep || pg_temp.chk(o.id is not null and o.ctwa_clid is null and o.landing_page = 'fb.me/p/abc' and o.utm ->> 'utm_campaign' = 'Joelho Jan' and (select count(*) = 1 from public.mkt_touches where record_id = o.id), 'PRV-02 persistido: origem sem identificador, página sem query, UTMs permitidas, toque criado');
  rep := rep || pg_temp.chk(not exists (select 1 from public.chat_conversation_origin x where x.org_id = v_org and (x.headline ilike '%segredo%' or x.landing_page ilike '%fbclid%' or x.utm::text ilike '%segredo%' or x.utm::text ilike '%fbclid%')), 'PRV-02 nada fora da lista permitida chegou à tabela definitiva');
  rep := rep || pg_temp.chk((select payload is null from public.chat_events where event_key = 'm:wamid.N90A002'), 'PRV-02 a fila é esvaziada depois de processar');

  -- ===== PRV-03 identificador ligado SEM a validação jurídica: o banco recusa; o identificador continua fora
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.biz_commercial_settings set ctwa_click_id_enabled = true where org_id = %L', v_org)) is not null, 'PRV-03 ligar o identificador sem a validação jurídica registrada é recusado pelo banco');
  ev := pg_temp.enq('830000000000090', 'wamid.N90A003', '5511988900003', ref);
  rep := rep || pg_temp.chk(not ((select payload -> 'referral' from public.chat_events where id = ev) ? 'ctwa_clid'), 'PRV-03 sem a chave jurídica o identificador não entra na fila (mesmo que o servidor o repasse)');

  -- ===== PRV-04 combinação 3: captura geral + identificador + validação jurídica
  update public.biz_commercial_settings set ctwa_click_id_enabled = true, click_id_legal_validated_at = now(), click_id_legal_validated_by = u_adm, click_id_legal_note = 'Parecer jurídico fictício N90 registrado para o teste' where org_id = v_org;
  ev := pg_temp.enq('830000000000090', 'wamid.N90A004', '5511988900004', ref);
  rep := rep || pg_temp.chk((select payload -> 'referral' ->> 'ctwa_clid' from public.chat_events where id = ev) = 'AbCdEf1234567890_clid', 'PRV-04 com origem + identificador + validação jurídica: o identificador entra na fila');
  perform public.chat_events_drain(200);
  rep := rep || pg_temp.chk((select ctwa_clid = 'AbCdEf1234567890_clid' from public.chat_conversation_origin where provider_message_id = 'wamid.N90A004') and (select count(*) = 0 from public.mkt_touches tq where tq.org_id = v_org and tq::text ilike '%AbCdEf%'),
    'PRV-04 persistido só na tabela de origem; NÃO vai para o toque do HP Growth');
  ev := pg_temp.enq('830000000000090', 'wamid.N90A005', '5511988900005', ref || '{"ctwa_clid":"curto"}'::jsonb);
  rep := rep || pg_temp.chk(not ((select payload -> 'referral' from public.chat_events where id = ev) ? 'ctwa_clid'), 'PRV-04 identificador malformado é descartado antes da fila');

  -- ===== PRV-05 organização B (captura desligada) com a MESMA mensagem: nada; as configurações são por organização
  ev := pg_temp.enq('830000000000091', 'wamid.N90B001', '5511988900006', ref);
  rep := rep || pg_temp.chk(not ((select payload from public.chat_events where id = ev) ? 'referral') and (select count(*) = 0 from public.chat_conversation_origin where org_id = v_org2), 'PRV-05 outra organização com a captura desligada: nada do referral na fila nem nas tabelas');

  -- ===== PRV-06 outros eventos e referral inválido
  ev := pg_temp.enq('830000000000090', 'wamid.N90A006', '5511988900007', null);
  rep := rep || pg_temp.chk(not ((select payload from public.chat_events where id = ev) ? 'referral'), 'PRV-06 mensagem sem referral segue sem a chave');
  ev := pg_temp.enq('830000000000090', 'wamid.N90A007', '5511988900008', '{"source_type":"ad","source_id":"abc","source_url":"javascript:alert(1)"}'::jsonb);
  rep := rep || pg_temp.chk(not ((select payload from public.chat_events where id = ev) ? 'referral'), 'PRV-06 referral sem nada aproveitável (id inválido, endereço perigoso) é descartado inteiro');
  perform public.chat_events_enqueue(jsonb_build_array(jsonb_build_object('key', 's:wamid.N90S1:sent:1', 'kind', 'status', 'phone_number_id', '830000000000090', 'payload', jsonb_build_object('wamid', 'wamid.N90S1', 'status', 'sent', 'ts', '1766000000'))));
  rep := rep || pg_temp.chk((select payload ->> 'status' = 'sent' from public.chat_events where event_key = 's:wamid.N90S1:sent:1'), 'PRV-06 eventos de status não são afetados');

  -- ===== PRV-07 função auxiliar e mensagens de falha
  rep := rep || pg_temp.chk(private.biz_referral_clean('{"source_type":"ad","source_id":"120210000000090","source_url":"ftp://x.y/z"}'::jsonb, true) = '{"source_type":"ad","source_id":"120210000000090","headline":null,"source_url":null}'::jsonb, 'PRV-07 esquema não-http é descartado');
  rep := rep || pg_temp.chk(private.biz_referral_clean('[1,2]'::jsonb, true) is null and private.biz_referral_clean('{}'::jsonb, true) is null and private.biz_referral_clean('{"source_type":"ad","ctwa_clid":"AbCdEf1234567890_clid"}'::jsonb, true) is null, 'PRV-07 entrada vazia, não-objeto ou só com identificador não gera referral');
  rep := rep || pg_temp.chk((select prosrc ilike '%raise warning ''biz_ctwa_capture: falha %'', sqlstate%' and prosrc not ilike '%biz_ctwa_capture: %'', sqlerrm%' from pg_proc where oid = 'private.chat_apply_message(public.chat_events)'::regprocedure), 'PRV-07 o log do banco registra só o CÓDIGO da falha da captura, nunca o conteúdo (sem sqlerrm)');
  rep := rep || pg_temp.chk((select count(*) = 0 from public.chat_events where payload::text ilike '%fbclid%' or payload::text ilike '%senha%' or last_error ilike '%120210000000090%'), 'PRV-07 nenhum evento da fila (de nenhuma combinação) guarda parâmetros sensíveis ou id do anúncio em mensagem de erro');

  -- ===== PRV-08 permissões
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.chat_events_enqueue(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.chat_events_enqueue(jsonb)', 'execute') and has_function_privilege('service_role', 'public.chat_events_enqueue(jsonb)', 'execute'), 'PRV-08 só o servidor (service_role) enfileira eventos');
  rep := rep || pg_temp.chk(not has_function_privilege('authenticated', 'private.biz_referral_clean(jsonb,boolean)', 'execute') and not has_function_privilege('anon', 'private.biz_referral_clean(jsonb,boolean)', 'execute'), 'PRV-08 a rotina de limpeza é interna');
  rep := rep || pg_temp.chk(not has_function_privilege('authenticated', 'private.chat_apply_message(public.chat_events)', 'execute'), 'PRV-08 chat_apply_message continua interna');

  raise exception 'RELATORIO_N90%', rep;
end $$;

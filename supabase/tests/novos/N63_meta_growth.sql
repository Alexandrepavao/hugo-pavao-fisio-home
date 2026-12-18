-- NOVO — N63: Meta Growth (migration 227). Transação sempre desfeita. Somente Dev/teste. Leads e métricas SIMULADOS (funções chamadas como a Edge Function faria).
--  · fila idempotente; lead vai para o CRM existente com origem "Meta Ads", histórico, tarefa, tag e atribuição à campanha; repetir não duplica
--  · contato igual + nome parecido reaproveita o cadastro; nome diferente vira cadastro novo + revisão; sem consentimento promocional
--  · retentativas com espera, esgotamento e reenvio pelo administrador
--  · conexão com token de servidor: nada gravado em credenciais; métricas repetidas não duplicam; alcance nunca somado
--  · acesso: visitante e papéis não administrativos não leem nem executam; funções de ingestão só a service role
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare
  rep text := ''; v_org uuid; v_org2 uuid; u_mgr uuid := gen_random_uuid(); u_sales uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid();
  n_base int; done_base int; r jsonb; r2 jsonb; t text; n int; v_lead uuid; v_person uuid; v_opp uuid; v_acc uuid; v_run uuid; v_camp uuid; l public.meta_leads; v_pipe uuid;
  v_today date := current_date; lead jsonb; camps jsonb; rows jsonb; v_created timestamptz := now() - interval '2 hours';
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  if not exists (select 1 from public.units where org_id = v_org) then insert into public.units (org_id, name, slug) values (v_org, 'Unidade N63', 'n63'); end if;
  insert into public.organizations (name, slug) values ('Outra organização N63', 'n63-outra') returning id into v_org2;
  insert into auth.users (id, email) values (u_mgr, 'm@n63.local'), (u_sales, 's@n63.local'), (u_mgr2, 'm2@n63.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N63'), (u_sales, v_org, null, 'Comercial N63'), (u_mgr2, v_org2, null, 'Gestor 2 N63');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_sales, 'sales', null), (v_org2, u_mgr2, 'manager', null);

  -- ---------------- conexão com token do servidor e métricas
  v_acc := public.meta_growth_connect(v_org, u_mgr, jsonb_build_object('external_id', 'act_900000000001', 'name', 'Conta N63', 'currency', 'BRL', 'timezone', 'America/Sao_Paulo', 'status', 'ACTIVE'), 'v26.0');
  rep := rep || pg_temp.chk((select status = 'active' and enabled and auth_mode = 'server' from public.mkt_connections where org_id = v_org and platform = 'meta'), 'conexão ativa em modo token do servidor');
  rep := rep || pg_temp.chk((select selected from public.mkt_ad_accounts where id = v_acc) and not exists (select 1 from public.mkt_credentials where org_id = v_org), 'conta configurada acompanhada; nenhuma credencial gravada');
  rep := rep || pg_temp.chk(public.meta_growth_connect(v_org, u_mgr, jsonb_build_object('external_id', 'act_900000000001', 'name', 'Conta N63', 'currency', 'BRL'), 'v26.0') = v_acc and (select count(*) from public.mkt_ad_accounts where org_id = v_org and external_id = 'act_900000000001') = 1, 'repetir a conexão não duplica a conta');

  camps := '[{"external_id":"700001","name":"Campanha Joelho","objective":"OUTCOME_LEADS","status":"ACTIVE"}]';
  rows := jsonb_build_array(jsonb_build_object('campaign_external_id', '700001', 'day', v_today - 1, 'spend', 100, 'impressions', 1000, 'reach', 800, 'link_clicks', 20, 'clicks_all', 30, 'reported_results', 4),
                            jsonb_build_object('campaign_external_id', '700001', 'day', v_today, 'spend', 50, 'impressions', 500, 'reach', 400, 'link_clicks', 10, 'clicks_all', 12, 'reported_results', 1));
  for n in 1..2 loop   -- sincronização repetida
    v_run := public.mkt_run_start(v_org, (select connection_id from public.mkt_ad_accounts where id = v_acc), v_acc, 'manual', v_today - 1, v_today, u_mgr, 'v26.0');
    perform public.mkt_ingest_entities(v_run, camps, '[{"external_id":"800001","campaign_external_id":"700001","name":"Conjunto SP","status":"ACTIVE"}]', '[{"external_id":"600001","campaign_external_id":"700001","adset_external_id":"800001","name":"Anúncio vídeo","status":"PAUSED"},{"external_id":"600002","campaign_external_id":"700001","adset_external_id":"800001","name":"Anúncio foto","status":"ACTIVE"}]');
    perform public.mkt_ingest_metrics(v_run, 'campaign', rows, 'BRL', 'America/Sao_Paulo', '{}');
    perform public.mkt_ingest_metrics(v_run, 'ad', jsonb_build_array(jsonb_build_object('entity_external_id', '600001', 'day', v_today, 'spend', 50, 'impressions', 500, 'reach', 400, 'link_clicks', 10, 'reported_results', 1),
      jsonb_build_object('entity_external_id', '600002', 'day', v_today, 'spend', 7, 'impressions', 70, 'reach', 60, 'link_clicks', 2, 'reported_results', 0)), 'BRL', 'America/Sao_Paulo', '{}');   -- mesmo conjunto, mesmo dia
    perform public.mkt_run_finish(v_run, 'ok', 3, null, null, array[v_today - 1, v_today], '{}');
  end loop;
  select id into v_camp from public.mkt_campaigns where account_id = v_acc and external_id = '700001';
  rep := rep || pg_temp.chk((select count(*) from public.mkt_spend_daily where campaign_id = v_camp) = 2 and (select sum(spend) from public.mkt_spend_daily where campaign_id = v_camp) = 150, 'sincronizar de novo não duplica métricas');

  rep := rep || pg_temp.chk((select count(*) = 2 and sum(e.spend) = 57 from public.mkt_entity_daily e where e.account_id = v_acc and e.level = 'ad' and e.day = v_today), 'dois anúncios do mesmo conjunto no mesmo dia ficam separados (sem duplicar ao repetir)');

  perform pg_temp.as_user(u_mgr); set local role authenticated;
  r := public.meta_growth_metrics(v_today - 1, v_today);
  r2 := public.meta_growth_metrics(v_today, v_today);
  reset role;
  rep := rep || pg_temp.chk((r #>> '{rows,0,spend}')::numeric = 150 and (r #>> '{rows,0,leads}')::numeric = 5 and (r #>> '{rows,0,currency}') = 'BRL' and (r #>> '{rows,0,timezone}') = 'America/Sao_Paulo', 'métricas por campanha com moeda e fuso da conta');
  rep := rep || pg_temp.chk((r #>> '{rows,0,reach}') is null and (r2 #>> '{rows,0,reach}')::int = 400, 'alcance não é somado: só aparece em período de um dia');
  rep := rep || pg_temp.chk((r #>> '{rows,0,ctr}')::numeric = 2 and (r #>> '{rows,0,cpc}')::numeric = 5 and (r #>> '{rows,0,cpm}')::numeric = 100, 'CTR, CPC e CPM calculados pelos totais');
  perform pg_temp.as_user(u_mgr); set local role authenticated;
  r := public.meta_growth_metrics(v_today - 1, v_today, 'ad', v_camp, 'PAUSED');
  r2 := public.meta_growth_metrics(v_today - 1, v_today, 'campaign', null, 'PAUSED');
  reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(r -> 'rows') = 1 and (r #>> '{rows,0,name}') = 'Anúncio vídeo' and jsonb_array_length(r2 -> 'rows') = 0, 'filtros por nível, campanha e situação');

  -- ---------------- fila idempotente
  -- o Dev pode já ter leads REAIS desta organização (teste da integração): as contagens abaixo são RELATIVAS ao estado inicial; nada real é tocado ou apagado
  select count(*), count(*) filter (where status = 'done') into n_base, done_base from public.meta_leads where org_id = v_org;
  r := public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100001","page_id":"555550001","form_id":"444440001","ad_id":"600001","created_time":1700000000},{"leadgen_id":"abc","page_id":"555550001"}]', 'webhook');
  r2 := public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100001","page_id":"555550001"}]', 'backfill');
  rep := rep || pg_temp.chk((r ->> 'new')::int = 1 and (r ->> 'invalid')::int = 1 and (r2 ->> 'duplicates')::int = 1 and (select count(*) from public.meta_leads where org_id = v_org) = n_base + 1, 'mesmo lead entra uma vez na fila; id inválido ignorado');
  rep := rep || pg_temp.chk((select last_webhook_at is not null from public.meta_growth_state where org_id = v_org), 'recebimento do webhook registrado');

  select count(*) into n from public.meta_leads_claim(v_org, 10);
  rep := rep || pg_temp.chk(n = 1 and (select count(*) from public.meta_leads_claim(v_org, 10)) = 0, 'lead reservado não é pego por outro processador');
  select id into v_lead from public.meta_leads where leadgen_id = '1111100001';

  -- ---------------- lead → CRM
  lead := jsonb_build_object('full_name', 'Joana Teste N63', 'email', 'Joana@N63.local', 'phone', '+55 (11) 98888-0001', 'city', 'Santo André', 'state', 'sp', 'form_id', '444440001', 'form_name', 'Avaliação de joelho',
    'ad_id', '600001', 'platform', 'ig', 'is_organic', false, 'created_time', to_char(v_created at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+0000"'),
    'answers', '[{"label":"melhor_horario","value":"manhã"}]'::jsonb, 'consents', '[{"checkbox_key":"aceito_novidades","is_checked":"0"}]'::jsonb);
  r := public.meta_lead_ingest(v_lead, lead);
  v_person := (r ->> 'person_id')::uuid; v_opp := (r ->> 'opportunity_id')::uuid;
  select id into v_pipe from public.pipelines where org_id = v_org and kind = 'patients' and active order by created_at limit 1;
  rep := rep || pg_temp.chk((r ->> 'outcome') = 'created' and (select source = 'Meta Ads' and campaign = 'Campanha Joelho' and pipeline_id = v_pipe and status = 'open' and created_at < now() - interval '1 hour' from public.opportunities where id = v_opp), 'oportunidade no funil de pacientes, origem Meta Ads, campanha descoberta pelo anúncio, data da Meta');
  rep := rep || pg_temp.chk(exists (select 1 from public.person_contacts where person_id = v_person and type = 'email' and normalized = 'joana@n63.local') and exists (select 1 from public.person_contacts where person_id = v_person and type = 'phone' and normalized = '5511988880001') and exists (select 1 from public.person_kinds where person_id = v_person and kind = 'lead'), 'contatos normalizados e tipo lead');
  rep := rep || pg_temp.chk((select summary like '%1111100001%' and summary like '%555550001%' and summary like '%Avaliação de joelho%' and summary like '%Campanha Joelho%' and summary like '%Conjunto SP%' and summary like '%melhor_horario: manhã%' and summary like '%aceito_novidades: não marcada%' from public.interactions where opportunity_id = v_opp), 'histórico com identificadores, origem, respostas e consentimento informado');
  rep := rep || pg_temp.chk((select count(*) from public.crm_tasks where opportunity_id = v_opp and kind = 'first_contact') = 1, 'tarefa de primeiro contato (nenhuma mensagem é enviada)');
  rep := rep || pg_temp.chk(exists (select 1 from public.person_tags pt join public.tags g on g.id = pt.tag_id where pt.person_id = v_person and g.name = 'Meta: Campanha Joelho'), 'tag da campanha');
  rep := rep || pg_temp.chk(not exists (select 1 from public.consents where person_id = v_person), 'nenhum consentimento promocional criado automaticamente');
  set constraints all immediate;   -- a atribuição é calculada no commit
  rep := rep || pg_temp.chk((select a.outcome = 'attributed' and x.campaign_id = v_camp and x.kind = 'lead_ad' from public.mkt_attributions a join public.mkt_touches x on x.id = a.touch_id where a.opportunity_id = v_opp), 'lead atribuído à campanha no funil de Marketing');
  set constraints all deferred;

  r := public.meta_lead_ingest(v_lead, lead);
  rep := rep || pg_temp.chk((r ->> 'duplicate')::boolean and (select count(*) from public.opportunities where person_id = v_person) = 1 and (select count(*) from public.interactions where person_id = v_person) = 1, 'reprocessar o mesmo lead não duplica nada');

  -- mesmo contato, outro lead → mesma pessoa e mesma oportunidade aberta
  perform public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100002","page_id":"555550001"}]', 'webhook');
  r := public.meta_lead_ingest((select id from public.meta_leads where leadgen_id = '1111100002'), jsonb_build_object('full_name', 'Joana Teste N63', 'email', 'joana@n63.local'));
  rep := rep || pg_temp.chk((r ->> 'person_id')::uuid = v_person and (r ->> 'outcome') = 'attached' and (select count(*) from public.opportunities where person_id = v_person) = 1 and (select count(*) from public.interactions where opportunity_id = v_opp) = 2, 'novo envio da mesma pessoa entra no histórico da oportunidade aberta');
  -- contato igual, nome diferente → cadastro separado + revisão
  perform public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100003","page_id":"555550001"}]', 'webhook');
  r := public.meta_lead_ingest((select id from public.meta_leads where leadgen_id = '1111100003'), jsonb_build_object('full_name', 'Carlos Outro', 'email', 'joana@n63.local'));
  rep := rep || pg_temp.chk((r ->> 'person_id')::uuid <> v_person and exists (select 1 from public.crm_tasks where kind = 'dedupe_review' and person_id = (r ->> 'person_id')::uuid), 'nome diferente no mesmo contato vira cadastro novo com revisão');
  -- sem nome nem contato válido
  perform public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100004","page_id":"555550001"}]', 'webhook');
  r := public.meta_lead_ingest((select id from public.meta_leads where leadgen_id = '1111100004'), jsonb_build_object('email', 'invalido', 'phone', '12'));
  rep := rep || pg_temp.chk((select full_name = 'Lead Meta 100004' from public.people where id = (r ->> 'person_id')::uuid) and not exists (select 1 from public.person_contacts where person_id = (r ->> 'person_id')::uuid), 'dados inválidos não são gravados como contato');

  -- ---------------- falhas e retentativas
  perform public.meta_lead_enqueue(v_org, '[{"leadgen_id":"1111100005","page_id":"555550001"}]', 'webhook');
  select id into v_lead from public.meta_leads where leadgen_id = '1111100005';
  perform public.meta_leads_claim(v_org, 10);
  perform public.meta_lead_fail(v_lead, 'provider_error', 'Erro temporário da Meta.');
  select * into l from public.meta_leads where id = v_lead;
  rep := rep || pg_temp.chk(l.status = 'failed' and l.attempts = 1 and l.next_attempt_at > now() and l.last_error_code = 'provider_error', 'falha temporária volta para a fila com espera');
  update public.meta_leads set next_attempt_at = now() - interval '1 minute' where id = v_lead;
  perform public.meta_leads_claim(v_org, 10);
  perform public.meta_lead_fail(v_lead, 'rate_limit', 'Limite', false, true);
  rep := rep || pg_temp.chk((select status = 'pending' and attempts = 1 from public.meta_leads where id = v_lead), 'limite de requisições não conta tentativa');
  update public.meta_leads set attempts = 8, status = 'processing' where id = v_lead;
  perform public.meta_lead_fail(v_lead, 'provider_error', 'x');
  rep := rep || pg_temp.chk((select status = 'dead' from public.meta_leads where id = v_lead), 'depois de 8 tentativas para de insistir');
  perform pg_temp.as_user(u_mgr); set local role authenticated;
  n := public.meta_lead_retry(v_lead);
  r := public.meta_growth_overview();
  perform public.meta_growth_settings_set(jsonb_build_object('tag_campaigns', false));
  reset role;
  rep := rep || pg_temp.chk(n = 1 and (select status = 'pending' and attempts = 0 from public.meta_leads where id = v_lead), 'administrador reenvia');
  rep := rep || pg_temp.chk((r #>> '{leads,done}')::int = done_base + 4 and (select count(*) from jsonb_array_elements(r -> 'recent_leads') x where x ->> 'leadgen_id' like '11111000%') = 5 and not (r::text ilike '%joana%'), 'visão geral traz situação dos leads sem dados pessoais');
  rep := rep || pg_temp.chk((r -> 'connection' ->> 'auth_mode') = 'server' and jsonb_array_length(r -> 'runs') >= 2, 'visão geral traz conexão e histórico de execuções');

  -- ---------------- proteção
  perform pg_temp.as_user(u_sales); set local role authenticated;
  rep := rep || pg_temp.chk(pg_temp.err('select public.meta_growth_overview()') like '42501%' and pg_temp.err('select public.meta_growth_metrics(current_date, current_date)') like '42501%' and pg_temp.err('select public.meta_lead_retry(null)') like '42501%' and pg_temp.err('select public.meta_growth_settings_set(''{}'')') like '42501%', 'comercial (não administrador) não acessa as funções administrativas');
  select count(*) into n from public.meta_leads;
  rep := rep || pg_temp.chk(n = 0, 'comercial não lê a fila de leads');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.meta_lead_ingest(%L, ''{}'')', v_lead)) like '42501%' and pg_temp.err('select public.meta_lead_enqueue(gen_random_uuid(), ''[]'', ''webhook'')') like '42501%' and pg_temp.err('select public.meta_growth_connect(gen_random_uuid(), null, ''{}'', ''v'')') like '42501%' and pg_temp.err('select public.meta_growth_state_save(gen_random_uuid(), ''{}'')') like '42501%', 'funções de ingestão são só da service role');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into public.meta_leads (org_id, leadgen_id, page_id) values (%L, ''999999999'', ''1'')', v_org)) like '42501%', 'sem escrita direta na fila');
  reset role;
  perform pg_temp.as_user(u_mgr2); set local role authenticated;
  r := public.meta_growth_overview();
  select count(*) into n from public.meta_leads;
  reset role;
  rep := rep || pg_temp.chk(n = 0 and jsonb_array_length(r -> 'recent_leads') = 0, 'administrador de outra organização não vê nada');
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err('select public.meta_growth_overview()') like '42501%' and pg_temp.err('select count(*) from public.meta_leads') like '42501%', 'visitante sem login não acessa');
  reset role;

  raise exception 'RELATORIO_N63 %', rep;
end $$;

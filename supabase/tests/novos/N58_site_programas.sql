-- NOVO — N58: programas da HP Performance no formulário do site e do evento (migration 224). Transação sempre desfeita. Somente Dev/teste.
--  · programa escolhido vai para o título, o histórico e as marcações; trocar o programa reprocessa
--  · programa só vale com o interesse em Performance; valor desconhecido é descartado
--  · link de pagamento da condição só aceita endereço https da InfinitePay
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.send(p jsonb) returns text language sql as $$ select pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', p::text)) $$;
do $$
declare
  rep text := ''; v_org uuid; v_mgr uuid; v_c public.site_campaigns; r text; s public.site_submissions; v_tags text[];
  base jsonb; site jsonb;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  select * into v_c from public.site_campaigns where org_id = v_org and slug = 'heart';

  base := jsonb_build_object('campaign', 'heart', 'link', 'qr-principal', 'name', 'Visitante Programa N58', 'phone', '(11) 90000-5801',
    'interests', jsonb_build_array('performance'), 'contact_consent_version', 'site-v1', 'marketing_consent', false, 'origin_path', '/go/heart',
    'utm', jsonb_build_object('utm_source', 'evento', 'utm_medium', 'qr'));
  site := jsonb_build_object('name', 'Visitante Site N58', 'phone', '11900005802', 'city', 'Santo André', 'uf', 'SP',
    'interests', jsonb_build_array('performance'), 'contact_consent_version', 'site-v1', 'origin_path', '/performance',
    'utm', jsonb_build_object('utm_source', 'instagram', 'utm_medium', 'social'), 'details', jsonb_build_object('program', 'reabilitacao'));
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'details', jsonb_build_object('program', 'recovery')));
  rep := rep || pg_temp.chk(r is null, 'envio com programa é aceito ' || coalesce(r, ''));
  perform pg_temp.send(site || jsonb_build_object('request_id', gen_random_uuid()));
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'name', 'Visitante Grupo N58', 'phone', '11900005803',
    'interests', jsonb_build_array('group'), 'details', jsonb_build_object('program', 'recovery')));
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'name', 'Visitante Invalido N58', 'phone', '11900005804',
    'details', jsonb_build_object('program', 'cirurgia')));
  reset role;

  select * into s from public.site_submissions where phone_norm like '%900005801';
  rep := rep || pg_temp.chk(s.crm_status = 'done' and s.details = '{"program":"recovery"}'::jsonb, 'programa gravado no envio');
  select array_agg(t.name) into v_tags from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s.person_id;
  rep := rep || pg_temp.chk(v_tags @> array['evento_heart', 'hp_performance', 'origem_qr', 'interesse_recovery', 'evento:heart', 'interesse:performance'], 'marcações novas e antigas');
  rep := rep || pg_temp.chk(exists (select 1 from public.opportunities o where o.person_id = s.person_id and o.title like '%Programa: Recovery'), 'título da oportunidade mostra o programa');
  rep := rep || pg_temp.chk(exists (select 1 from public.interactions i where i.person_id = s.person_id and i.summary like '%Programa: Recovery%'), 'histórico mostra o programa');

  -- a mesma pessoa volta no mesmo dia e escolhe outro programa
  set local role anon;
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'details', jsonb_build_object('program', 'performance')));
  reset role;
  select * into s from public.site_submissions where phone_norm like '%900005801';
  select array_agg(t.name) into v_tags from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s.person_id;
  rep := rep || pg_temp.chk(s.details ->> 'program' = 'performance' and v_tags @> array['interesse_performance', 'interesse_recovery']
    and (select count(*) from public.opportunities o where o.person_id = s.person_id) = 1, 'troca de programa é registrada sem duplicar a oportunidade');
  rep := rep || pg_temp.chk(exists (select 1 from public.interactions i where i.person_id = s.person_id and i.summary like '%Programa: Performance%'), 'histórico mostra a nova escolha');

  select * into s from public.site_submissions where phone_norm like '%900005802';
  select array_agg(t.name) into v_tags from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s.person_id;
  rep := rep || pg_temp.chk(v_tags @> array['hp_performance', 'interesse_reabilitacao', 'origem:site'] and not v_tags && array['evento_heart', 'origem_qr'], 'pelo site: programa sem marcações de evento ou QR');
  rep := rep || pg_temp.chk(s.utm ->> 'utm_source' = 'instagram', 'UTM do site preservada');

  select * into s from public.site_submissions where phone_norm like '%900005803';
  select array_agg(t.name) into v_tags from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s.person_id;
  rep := rep || pg_temp.chk(s.details = '{}'::jsonb and not v_tags && array['hp_performance', 'interesse_recovery'], 'sem Performance o programa é ignorado');
  select * into s from public.site_submissions where phone_norm like '%900005804';
  rep := rep || pg_temp.chk(s.details = '{}'::jsonb, 'programa desconhecido é descartado');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_url', 'https://pagamentos.exemplo.com/x'))::text));
  rep := rep || pg_temp.chk(r like '%InfinitePay%', 'endereço de outro domínio é recusado');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_url', 'https://infinitepay.io.golpe.com/x'))::text));
  rep := rep || pg_temp.chk(r like '%InfinitePay%', 'domínio parecido é recusado');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_url', 'https://invoice.infinitepay.io/teste/abc'))::text));
  rep := rep || pg_temp.chk(r is null, 'endereço https da InfinitePay é aceito ' || coalesce(r, ''));
  reset role;

  raise exception 'RELATORIO_N58%', rep;
end $$;

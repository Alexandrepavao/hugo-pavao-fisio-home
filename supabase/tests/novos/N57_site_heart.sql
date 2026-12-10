-- NOVO — N57: campanha HEART em /go/heart (migration 222). Transação sempre desfeita. Somente Dev/teste.
--  · origem do QR e UTMs preservadas até o CRM; etiquetas, funil e histórico
--  · interesses "HP Academy" e "conhecer a HP Group"; sem cidade (a não ser HP Care); nada clínico
--  · um envio por pessoa; campo isca; nenhum paciente/aluno criado; /go/heart não vira redirecionamento
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.send(p jsonb) returns text language sql as $$ select pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', p::text)) $$;
do $$
declare
  rep text := ''; v_org uuid; v_mgr uuid; v_c public.site_campaigns; v_srv uuid; v_prod uuid; r text; n int; s public.site_submissions; s2 public.site_submissions;
  base jsonb; v_req uuid := gen_random_uuid(); v_tags text[]; v_sum text;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  select * into v_c from public.site_campaigns where org_id = v_org and slug = 'heart';
  rep := rep || pg_temp.chk(v_c.status = 'published' and v_c.content ->> 'offer_discount' = 'R$ 100' and v_c.content ->> 'offer_sessions' = '10', 'campanha heart publicada com a condição informada');
  rep := rep || pg_temp.chk(exists (select 1 from public.site_campaign_links where campaign_id = v_c.id and code = 'qr-principal' and kind = 'banner'
    and utm_source = 'evento' and utm_medium = 'qr' and utm_content = 'qr_principal'), 'ponto do banner cadastrado');

  base := jsonb_build_object('request_id', v_req, 'campaign', 'heart', 'link', 'qr-principal', 'name', 'Visitante Banner N57', 'phone', '(11) 90000-5701',
    'interests', jsonb_build_array('group'), 'contact_consent_version', 'site-v1', 'marketing_consent', false, 'origin_path', '/go/heart',
    'details', jsonb_build_object('diagnostico', 'segredo', 'sintomas', 'dor'),
    'utm', jsonb_build_object('utm_source', 'evento', 'utm_medium', 'qr', 'utm_campaign', 'heart_saude_em_movimento', 'utm_content', 'qr_principal'));
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := pg_temp.send(base);
  rep := rep || pg_temp.chk(r is null, 'envio sem e-mail e sem cidade é aceito ' || coalesce(r, ''));
  perform pg_temp.send(base);
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid()));
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'phone', '11900005709', 'website', 'robo'));
  r := pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'phone', '11900005702', 'interests', jsonb_build_array('academy')));
  rep := rep || pg_temp.chk(r like '%Informe seu e-mail%', 'HP Academy exige e-mail');
  r := pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'phone', '11900005703', 'interests', jsonb_build_array('care')));
  rep := rep || pg_temp.chk(r like '%Informe cidade e UF%', 'HP Care pede a região');
  -- outra campanha na URL, sem ponto: nada é sobrescrito e não há etiqueta de banner
  perform pg_temp.send(jsonb_build_object('request_id', gen_random_uuid(), 'campaign', 'heart', 'name', 'Visitante Anuncio N57', 'phone', '11900005704',
    'email', 'anuncio@n57.local', 'interests', jsonb_build_array('academy'), 'contact_consent_version', 'site-v1', 'marketing_consent', true,
    'utm', jsonb_build_object('utm_source', 'instagram', 'utm_medium', 'social', 'utm_campaign', 'teste_a', 'utm_content', 'story', 'utm_term', 'termo', 'nome', 'x@y.com')));
  reset role;

  select count(*) into n from public.site_submissions where campaign_id = v_c.id and phone_norm like '%90000570%';
  rep := rep || pg_temp.chk(n = 2, 'reenvios não duplicam e o campo isca não grava (2 envios válidos)');
  select * into s from public.site_submissions where campaign_id = v_c.id and phone_norm like '%900005701';
  rep := rep || pg_temp.chk(s.crm_status = 'done' and s.link_code = 'qr-principal' and s.details = '{}'::jsonb, 'processado, com o ponto do QR e sem dado clínico');
  rep := rep || pg_temp.chk(s.utm @> '{"utm_source":"evento","utm_medium":"qr","utm_campaign":"heart_saude_em_movimento","utm_content":"qr_principal"}'::jsonb, 'origem do QR gravada');
  select array_agg(t.name) into v_tags from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s.person_id;
  rep := rep || pg_temp.chk(v_tags @> array['origem:evento', 'evento:heart', 'canal:qr-banner', 'interesse:group'], 'etiquetas do evento e do canal');
  rep := rep || pg_temp.chk((select count(*) = 1 and min(o.title) = 'HP Group — quer conhecer as frentes' and min(o.source) = 'evento:heart' and min(o.campaign) = 'heart_saude_em_movimento'
    from public.opportunities o where o.person_id = s.person_id), 'uma oportunidade, com origem e campanha');
  select i.summary into v_sum from public.interactions i where i.person_id = s.person_id and i.channel = 'system' limit 1;
  rep := rep || pg_temp.chk(v_sum like '%Evento: HEART%' and v_sum like '%Conhecer a HP Group%' and v_sum like '%(não aplicada): 10 sessões · R$ 100 de desconto%', 'histórico registra o evento e a condição, sem dizer que foi aplicada');
  rep := rep || pg_temp.chk((select array_agg(kind::text) from public.person_kinds where person_id = s.person_id) = array['lead'], 'continua só lead (nem paciente, nem aluno, nem parceiro)');

  select * into s2 from public.site_submissions where campaign_id = v_c.id and phone_norm like '%900005704';
  rep := rep || pg_temp.chk(s2.utm @> '{"utm_source":"instagram","utm_medium":"social","utm_campaign":"teste_a","utm_content":"story","utm_term":"termo"}'::jsonb and not s2.utm ? 'nome' and s2.link_code is null, 'UTMs existentes preservadas');
  rep := rep || pg_temp.chk(not exists (select 1 from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = s2.person_id and t.name = 'canal:qr-banner'), 'quem não veio do banner não recebe a etiqueta do canal');

  -- produto do catálogo ligado à condição aparece no histórico
  insert into public.services (org_id, name) values (v_org, 'Serviço N57') returning id into v_srv;
  insert into public.products (org_id, kind, name, sessions_count, service_id) values (v_org, 'package', 'Pacote N57 10 sessões', 10, v_srv) returning id into v_prod;
  update public.site_campaigns set content = content || jsonb_build_object('offer_product_id', v_prod) where id = v_c.id;
  set local role anon;
  perform pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'name', 'Visitante Produto N57', 'phone', '11900005705'));
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.interactions i join public.site_submissions x on x.person_id = i.person_id
    where x.phone_norm like '%900005705' and i.summary like '%produto: Pacote N57 10 sessões%'), 'produto ligado à condição fica no histórico');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rep := rep || pg_temp.chk(pg_temp.err('select public.site_go_save(''{"code":"heart","label":"xx","destination":"/"}''::jsonb)') like '23514%', '/go/heart não pode virar redirecionamento');
  reset role;

  raise exception 'RELATORIO_N57%', rep;
end $$;

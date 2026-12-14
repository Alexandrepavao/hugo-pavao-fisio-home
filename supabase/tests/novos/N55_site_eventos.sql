-- NOVO — N55: site HP Group, eventos e captação (migration 220). Transação sempre desfeita. Somente Dev/teste.
--  · rascunho invisível ao visitante; publicar exige configuração mínima
--  · um envio com três interesses = um contato, oportunidades por frente, etiquetas, histórico e tarefa
--  · reenvio não duplica; interesse novo completa o mesmo envio; contato existente não é alterado
--  · falha no CRM não perde o lead e pode ser reprocessada
--  · isolamento entre organizações e leitura negada ao visitante; métricas por campanha
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.send(p jsonb) returns text language sql as $$ select pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', p::text)) $$;
do $$
declare
  rep text := ''; v_org uuid; v_unit uuid; v_mgr uuid; v_c uuid; v_other uuid; v_unit2 uuid; r text; v_person uuid; v_person2 uuid; n int; m jsonb;
  base jsonb; v_slug text := 'evento-n55';
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select id into v_unit from public.units where org_id = v_org and active order by created_at limit 1;
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);

  set local role authenticated;
  v_c := public.site_campaign_save(jsonb_build_object('slug', v_slug, 'name', 'Evento N55 (teste)', 'unit_id', v_unit, 'capture_mode', 'interest'));
  r := pg_temp.err(format('select public.site_campaign_set_status(%L, ''published'')', v_c));
  rep := rep || pg_temp.chk(r like '%Falta preencher%', 'publicar sem configurar é recusado');
  perform public.site_campaign_save(jsonb_build_object('id', v_c,
    'content', jsonb_build_object('headline', 'Título', 'cta_label', 'Quero', 'confirmation_text', 'Obrigado'),
    'settings', jsonb_build_object('interests', jsonb_build_array('care','performance','academy_clinica','academy_gestao','parceria'), 'tags', jsonb_build_array('lote-n55'))));
  perform public.site_link_save(jsonb_build_object('campaign_id', v_c, 'code', 'banner', 'label', 'Banner', 'kind', 'banner', 'utm_source', 'banner', 'utm_medium', 'qr'));
  reset role;

  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  rep := rep || pg_temp.chk(public.site_campaign_public(v_slug) ->> 'status' = 'not_found', 'rascunho não aparece para o visitante');
  rep := rep || pg_temp.chk(pg_temp.send(jsonb_build_object('request_id', gen_random_uuid(), 'campaign', v_slug, 'name', 'X Y', 'phone', '11900005500',
    'city', 'Santo André', 'uf', 'SP', 'interests', jsonb_build_array('care'), 'contact_consent_version', 'site-v1')) like '%não está disponível%', 'rascunho não recebe envio');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated; perform public.site_campaign_set_status(v_c, 'published'); reset role;
  perform set_config('request.jwt.claims', '', true);

  base := jsonb_build_object('request_id', gen_random_uuid(), 'campaign', v_slug, 'link', 'banner', 'name', 'Pessoa Teste N55', 'phone', '(11) 90000-5501',
    'email', 'pessoa@n55.local', 'city', 'Santo André', 'uf', 'sp', 'interests', jsonb_build_array('care','performance','academy_gestao'),
    'details', jsonb_build_object('care_for', 'mim', 'modality', 'tenis', 'academy_goal', 'abrir_clinica', 'diagnostico', 'segredo'),
    'contact_consent_version', 'site-v1', 'marketing_consent', false, 'origin_path', '/performance/eventos/' || v_slug,
    'utm', jsonb_build_object('utm_source', 'url-falsa', 'utm_term', 'x', 'org_id', gen_random_uuid()));
  set local role anon;
  r := pg_temp.send(base);
  rep := rep || pg_temp.chk(r is null, 'envio com três interesses é aceito ' || coalesce(r, ''));
  r := pg_temp.err('select count(*) from public.site_submissions');
  rep := rep || pg_temp.chk(r like '42501%', 'visitante não lê os envios');
  reset role;

  select person_id into v_person from public.site_submissions where campaign_id = v_c;
  rep := rep || pg_temp.chk((select crm_status = 'done' and new_contact and org_id = v_org from public.site_submissions where campaign_id = v_c), 'processado no CRM como contato novo, na organização da campanha');
  rep := rep || pg_temp.chk((select utm ->> 'utm_source' = 'banner' and utm ->> 'utm_medium' = 'qr' and utm ->> 'utm_campaign' = v_slug and not utm ? 'org_id' and link_code = 'banner' from public.site_submissions where campaign_id = v_c), 'origem do link cadastrado prevalece sobre a URL; chaves desconhecidas descartadas');
  rep := rep || pg_temp.chk((select details = '{"care_for":"mim","modality":"tenis","academy_goal":"abrir_clinica"}'::jsonb from public.site_submissions where campaign_id = v_c), 'só respostas conhecidas são guardadas');
  rep := rep || pg_temp.chk((select count(*) from public.opportunities where person_id = v_person) = 3, 'três oportunidades (Care, Performance, Academy)');
  rep := rep || pg_temp.chk((select count(*) from public.crm_tasks where person_id = v_person and kind = 'first_contact') = 3, 'uma tarefa de primeiro contato por oportunidade');
  rep := rep || pg_temp.chk((select array_agg(t.name order by t.name) from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = v_person)
    @> array['evento:evento-n55','interesse:academy-gestao','interesse:care','interesse:performance','lote-n55','origem:evento','Potencial Academy'], 'etiquetas padronizadas');
  rep := rep || pg_temp.chk(exists (select 1 from public.interactions where person_id = v_person and summary like '%Comunicações promocionais: não autorizadas%' and summary like '%ponto banner%'), 'histórico com origem e preferências');
  rep := rep || pg_temp.chk(not exists (select 1 from public.consents where person_id = v_person) and not exists (select 1 from public.person_kinds where person_id = v_person and kind <> 'lead'), 'sem consentimento promocional e sem virar paciente/parceiro/aluno');
  rep := rep || pg_temp.chk(exists (select 1 from public.mkt_touches where person_id = v_person and entry_path = '/performance/eventos/' || v_slug), 'toque de marketing registrado');
  rep := rep || pg_temp.chk(exists (select 1 from public.domain_events where type = 'site.lead_submitted' and payload ->> 'person_id' = v_person::text), 'evento para automações futuras, sem dado pessoal');

  set local role anon; r := pg_temp.send(base); reset role;
  rep := rep || pg_temp.chk(r is null and (select count(*) from public.site_submissions where campaign_id = v_c) = 1 and (select count(*) from public.opportunities where person_id = v_person) = 3
    and (select count(*) from public.interactions where person_id = v_person) = 3, 'reenvio idêntico não duplica');
  set local role anon;
  r := pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'interests', jsonb_build_array('parceria'), 'details', jsonb_build_object('partnership_type', 'academia_clube')));
  reset role;
  rep := rep || pg_temp.chk(r is null and (select count(*) from public.site_submissions where campaign_id = v_c) = 1 and (select cardinality(interests) = 4 from public.site_submissions where campaign_id = v_c)
    and (select count(*) from public.opportunities o join public.pipelines p on p.id = o.pipeline_id where o.person_id = v_person and p.kind = 'companies') = 1
    and (select count(*) from public.opportunities where person_id = v_person) = 4, 'interesse novo completa o mesmo envio');

  -- outro nome no mesmo telefone: não funde
  set local role anon;
  r := pg_temp.send(base || jsonb_build_object('request_id', gen_random_uuid(), 'name', 'Outra Gente Qualquer', 'email', null, 'interests', jsonb_build_array('care')));
  reset role;
  select person_id into v_person2 from public.site_submissions where campaign_id = v_c and full_name = 'Outra Gente Qualquer';
  rep := rep || pg_temp.chk(r is null and v_person2 is not null and v_person2 <> v_person
    and exists (select 1 from public.crm_tasks where person_id = v_person2 and kind = 'dedupe_review'), 'telefone compartilhado com nome diferente: cadastro separado e revisão');

  -- contato existente converte de novo pelo site geral: não é alterado
  set local role anon;
  r := pg_temp.send(jsonb_build_object('request_id', gen_random_uuid(), 'name', 'Pessoa Teste N55', 'phone', '11900005501', 'email', 'outro@n55.local', 'city', 'Recife', 'uf', 'PE',
    'interests', jsonb_build_array('care'), 'contact_consent_version', 'site-v1', 'marketing_consent', true, 'origin_path', '/care'));
  reset role;
  rep := rep || pg_temp.chk(r is null and (select person_id = v_person and new_contact = false from public.site_submissions where origin_path = '/care' and phone_norm = '5511900005501'), 'contato existente reconhecido');
  rep := rep || pg_temp.chk((select city = 'Santo André' from public.people where id = v_person) and not exists (select 1 from public.person_contacts where person_id = v_person and normalized = 'outro@n55.local')
    and not exists (select 1 from public.consents where person_id = v_person), 'cadastro e consentimentos existentes não são alterados por visitante');
  rep := rep || pg_temp.chk((select count(*) from public.opportunities where person_id = v_person) = 4, 'interesse repetido reaproveita a oportunidade aberta');

  -- falha temporária do CRM
  update public.pipelines set active = false where org_id = v_org and kind = 'education';
  set local role anon;
  r := pg_temp.send(jsonb_build_object('request_id', gen_random_uuid(), 'campaign', v_slug, 'name', 'Falha Temporaria N55', 'phone', '11900005502', 'email', 'falha@n55.local', 'city', 'Mauá', 'uf', 'SP',
    'interests', jsonb_build_array('academy_clinica'), 'contact_consent_version', 'site-v1'));
  reset role;
  rep := rep || pg_temp.chk(r is null and (select crm_status = 'error' and crm_error like '%education%' and person_id is null from public.site_submissions where phone_norm = '5511900005502')
    and not exists (select 1 from public.people where full_name = 'Falha Temporaria N55'), 'falha no CRM: lead guardado, nada pela metade');
  update public.pipelines set active = true where org_id = v_org and kind = 'education';
  select id into v_other from public.site_submissions where phone_norm = '5511900005502';
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated; r := public.site_submission_retry(v_other); reset role;
  rep := rep || pg_temp.chk(r = 'done' and (select crm_status = 'done' and person_id is not null from public.site_submissions where id = v_other), 'reprocessamento pela administração conclui');

  -- medição e métricas
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  perform public.site_track(v_slug, 'visit', 'sessao-n55-0001', 'banner');
  perform public.site_track(v_slug, 'visit', 'sessao-n55-0001', 'banner');
  perform public.site_track(v_slug, 'form_start', 'sessao-n55-0001', 'banner');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated; m := public.site_campaign_metrics(v_c, now() - interval '1 day', now() + interval '1 day'); reset role;
  rep := rep || pg_temp.chk((m ->> 'visits')::int = 1 and (m ->> 'form_starts')::int = 1 and (m ->> 'submissions')::int = 3 and (m ->> 'new_contacts')::int = 3
    and (m ->> 'pending_crm')::int = 0 and m ->> 'sales_cents' is null, 'métricas: visitas sem repetir sessão, envios, contatos; venda ausente não vira zero em valor ' || m::text);

  -- endereço publicado não muda; depoimento sem autorização não publica; outra organização não acessa
  set local role authenticated;
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c, 'slug', 'outro-endereco')::text)) like '%não muda depois de publicado%', 'endereço publicado é fixo');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_content_save(%L::jsonb)', jsonb_build_object('kind', 'testimonial', 'title', 'Fulano', 'body', 'ótimo', 'published', true)::text)) like '%autorização registrada%', 'depoimento exige autorização');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.site_submissions;
  rep := rep || pg_temp.chk(n = 0 and pg_temp.err(format('select public.site_campaign_metrics(%L, now() - interval ''1 day'', now())', v_c)) like '42501%', 'quem não é da organização não lê envios nem métricas');
  reset role;

  raise exception 'RELATORIO_N55%', rep;
end $$;

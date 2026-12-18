// Dados FICTÍCIOS (marcados "Demo N87") só para as capturas de tela da Central de Inteligência Comercial no Dev. Criados antes e removidos depois do teste.
export const CRIAR_DEMO_N87 = `
do $$
declare v_org uuid; v_unit uuid; v_pipe uuid; v_stage uuid; v_q uuid[]; v_svc uuid; v_prof uuid; v_owner uuid; i int; p uuid; o uuid; a record; v_cv uuid; v_ad record; v_n int := 0;
begin
  select org_id, user_id into v_org, v_owner from public.user_accounts where display_name ilike 'Gestor QA%' limit 1;
  select id into v_unit from public.units where org_id = v_org order by created_at limit 1;
  select id into v_pipe from public.pipelines where org_id = v_org and kind = 'patients' and active limit 1;
  select qualified_stage_ids into v_q from public.mkt_settings where org_id = v_org;
  select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe order by position limit 1;
  select id into v_svc from public.services where org_id = v_org limit 1;
  select id into v_prof from public.professionals where org_id = v_org limit 1;
  for v_ad in select ad.id ad_id, ad.adset_id, ad.campaign_id from public.mkt_ads ad where ad.org_id = v_org order by ad.external_id limit 6 loop
    for i in 1..(4 + v_n) loop
      insert into public.people (org_id, unit_id, full_name) values (v_org, v_unit, 'Demo N87 ' || v_n || '-' || i) returning id into p;
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id, created_at)
        values (v_org, v_unit, p, v_pipe, case when i % 2 = 0 and array_length(v_q, 1) > 0 then v_q[1] else v_stage end, 'Demo N87', case when i % 3 = 0 then null else v_owner end, now() - make_interval(days => (i * 2) % 25, hours => i)) returning id into o;
      update public.opportunities set first_response_at = created_at + make_interval(mins => 3 + i * 4) where id = o and i % 5 <> 0;
      insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
        values (v_org, v_unit, p, now() - make_interval(days => (i * 2) % 25 + 1), 'form', 'demo-n87', gen_random_uuid(), 'meta', true, 'medium', v_ad.campaign_id, v_ad.adset_id, v_ad.ad_id);
      if i % 2 = 1 then insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, v_unit, p, o, 'whatsapp'); end if;
      if i % 3 <> 0 and v_svc is not null and v_prof is not null then
        insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
          values (v_org, v_unit, v_prof, p, v_svc, o, tstzrange(timestamptz '2026-11-22 08:00-03' + make_interval(hours => v_n * 12 + i), timestamptz '2026-11-22 08:50-03' + make_interval(hours => v_n * 12 + i)), case when i % 4 = 0 then 'no_show' when i % 3 = 1 then 'attended' else 'scheduled' end);
      end if;
    end loop;
    v_n := v_n + 1;
  end loop;
end $$;
`;
export const REMOVER_DEMO_N87 = `
delete from public.appointments where person_id in (select id from public.people where full_name like 'Demo N87 %');
delete from public.crm_conversations where person_id in (select id from public.people where full_name like 'Demo N87 %');
delete from public.mkt_touches where source_ref = 'demo-n87';
delete from public.opportunities where person_id in (select id from public.people where full_name like 'Demo N87 %');
delete from public.people where full_name like 'Demo N87 %';
`;

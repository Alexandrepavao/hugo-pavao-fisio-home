-- HP Group Hub — 192: entrada pública de pedidos de parceria B2B (landing partners.hpfisioterapia.com.br).
-- O funil de empresas já existia sem formulário público. Esta função segue as regras do CRM:
--  · uma oportunidade aberta por empresa e por pessoa no funil; novo envio vai para o histórico da existente;
--  · quem está sem login nunca altera cadastro existente: nome de empresa repetido vira cadastro novo + tarefa de revisão
--    (só reaproveita a empresa quando o contato já é representante dela);
--  · consentimento de contato obrigatório, campo isca e limite de envios, como no quiz.
-- Somente adiciona uma função; não altera tabelas nem dados.
create or replace function public.b2b_lead_submit(
  p_name text, p_email text, p_phone text, p_company text, p_segment text, p_contact_consent_version text,
  p_role text default null, p_city text default null, p_uf text default null, p_message text default null,
  p_origin_path text default null, p_referrer text default null, p_utm jsonb default '{}', p_honeypot text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_unit uuid; v_ip text; v_name text; v_email text; v_phone text; v_company text; v_segment text;
  v_role text; v_city text; v_uf text; v_message text;
  v_person uuid; v_sim numeric; v_shared boolean := false; v_review boolean := false;
  v_entity uuid; v_same_name boolean := false;
  v_pipe uuid; v_stage uuid; v_owner uuid; v_opp uuid; v_summary text;
begin
  if p_honeypot is not null and btrim(p_honeypot) <> '' then return jsonb_build_object('status', 'received'); end if;

  v_name := nullif(btrim(coalesce(p_name, '')), '');
  v_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone := private.norm_phone(p_phone);
  v_company := nullif(btrim(coalesce(p_company, '')), '');
  v_role := nullif(left(btrim(coalesce(p_role, '')), 80), '');
  v_city := nullif(left(btrim(coalesce(p_city, '')), 80), '');
  v_uf := nullif(upper(btrim(coalesce(p_uf, ''))), '');
  v_message := nullif(left(btrim(coalesce(p_message, '')), 1000), '');
  v_segment := case p_segment
    when 'tennis' then 'Tênis' when 'beach_tennis' then 'Beach tennis' when 'football' then 'Futebol'
    when 'martial_arts' then 'Jiu-jitsu e artes marciais' when 'gym' then 'Academia' when 'cross_training' then 'Treino funcional e cross'
    when 'running' then 'Corrida e triathlon' when 'studio' then 'Estúdio (pilates, yoga, dança)' when 'swimming' then 'Natação'
    when 'club' then 'Clube esportivo' when 'clinic' then 'Clínica' when 'company' then 'Empresa' when 'other' then 'Outro' end;

  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then raise exception 'Informe seu nome.'; end if;
  if v_email is null or length(v_email) > 160 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido.'; end if;
  if v_phone is null or length(v_phone) not between 10 and 15 then raise exception 'WhatsApp inválido.'; end if;
  if v_company is null or length(v_company) < 2 or length(v_company) > 140 then raise exception 'Informe o nome do seu espaço.'; end if;
  if v_segment is null then raise exception 'Escolha o tipo do seu espaço.'; end if;
  if v_uf is not null and v_uf !~ '^[A-Z]{2}$' then raise exception 'UF inválida.'; end if;
  if p_contact_consent_version is null or btrim(p_contact_consent_version) = '' then raise exception 'Autorização de contato ausente.'; end if;

  select id into v_org from public.organizations where slug = 'hp-group';
  select id into v_unit from public.units where org_id = v_org order by created_at limit 1;
  v_ip := private.client_ip_hash();
  perform private.rate_limit('b2b_lead:' || v_ip, interval '10 minutes', 5);
  perform private.rate_limit('b2b_leadg', interval '1 hour', 100);

  select id into v_pipe from public.pipelines where org_id = v_org and kind = 'companies' limit 1;
  if v_pipe is null then raise exception 'funil de destino não configurado'; end if;

  -- dois envios simultâneos do mesmo contato não podem criar cadastros em dobro
  perform pg_advisory_xact_lock(hashtextextended('b2b_lead:' || v_email, 0));

  -- contato: mesma regra de reaproveitamento do quiz
  select p.id, extensions.similarity(lower(p.full_name), lower(v_name)) into v_person, v_sim
    from public.people p join public.person_contacts c on c.person_id = p.id
   where p.org_id = v_org and p.merged_into_id is null
     and ((c.type = 'email' and c.normalized = v_email) or (c.type in ('phone','whatsapp') and c.normalized = v_phone))
   order by extensions.similarity(lower(p.full_name), lower(v_name)) desc limit 1;
  if v_person is not null and v_sim < 0.5 then v_person := null; v_shared := true; v_review := true; end if;
  if v_person is null then
    insert into public.people (org_id, unit_id, full_name) values (v_org, v_unit, v_name) returning id into v_person;
    insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'email', v_email, true, v_shared);
    insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'phone', left(p_phone, 40), true, v_shared);
  end if;
  insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;

  -- empresa
  select e.id into v_entity from public.legal_entities e
    join public.legal_entity_representatives r on r.legal_entity_id = e.id and r.person_id = v_person
   where e.org_id = v_org and e.merged_into_id is null
     and lower(v_company) in (lower(btrim(e.legal_name)), lower(btrim(coalesce(e.trade_name, ''))))
   limit 1;
  if v_entity is null then
    v_same_name := exists (select 1 from public.legal_entities e where e.org_id = v_org and e.merged_into_id is null
      and lower(v_company) in (lower(btrim(e.legal_name)), lower(btrim(coalesce(e.trade_name, '')))));
    insert into public.legal_entities (org_id, legal_name, trade_name, email_general, phone, city, state_uf, origin)
      values (v_org, v_company, v_company, v_email, left(p_phone, 40), v_city, v_uf, 'Site de parcerias')
      returning id into v_entity;
    insert into public.legal_entity_representatives (legal_entity_id, person_id, role_title, representation_type, is_primary)
      values (v_entity, v_person, v_role, 'contact', true) on conflict do nothing;
    if v_same_name then v_review := true; end if;
  end if;

  v_summary := concat_ws(E'\n',
    'Pedido de parceria pelo site',
    'Espaço: ' || v_company || ' (' || v_segment || ')',
    'Contato: ' || v_name || coalesce(' · ' || v_role, ''),
    case when v_city is not null or v_uf is not null then 'Local: ' || concat_ws('/', v_city, v_uf) end,
    'Mensagem: ' || v_message);

  select o.id, o.owner_user_id into v_opp, v_owner from public.opportunities o
   where o.org_id = v_org and o.pipeline_id = v_pipe and o.status = 'open' and (o.legal_entity_id = v_entity or o.person_id = v_person)
   order by (o.legal_entity_id = v_entity) desc nulls last, o.created_at desc limit 1;

  if v_opp is null then
    select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
    if v_stage is null then raise exception 'funil sem etapas'; end if;
    v_owner := private.pick_owner(v_org, v_unit);
    insert into public.opportunities (org_id, unit_id, person_id, legal_entity_id, pipeline_id, stage_id, owner_user_id, title, source, campaign, utm)
      values (v_org, v_unit, v_person, v_entity, v_pipe, v_stage, v_owner, left('Parceria ' || v_segment || ' — ' || v_company, 200),
              'site:parcerias', left(p_utm ->> 'utm_campaign', 120),
              case when length(coalesce(p_utm, '{}')::text) <= 1500 then coalesce(p_utm, '{}') else '{}'::jsonb end)
      returning id into v_opp;
  elsif exists (select 1 from public.interactions i where i.opportunity_id = v_opp and i.channel = 'system'
                  and starts_with(i.summary, v_summary || E'\nOrigem: ') and i.created_at > now() - interval '24 hours') then
    return jsonb_build_object('status', 'received'); -- reenvio idêntico
  end if;

  insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
    values (v_org, v_person, v_unit, v_opp, 'system', v_summary
      || E'\nOrigem: ' || coalesce(nullif(left(btrim(coalesce(p_origin_path, '')), 200), ''), '/')
      || coalesce(' · veio de ' || nullif(left(btrim(coalesce(p_referrer, '')), 200), ''), '')
      || E'\nAutorização de contato: ' || left(btrim(p_contact_consent_version), 40));

  insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
    values (v_org, v_unit, v_opp, v_person, v_owner, 'first_contact', left('Responder pedido de parceria — ' || v_company, 200),
            now() + interval '1 day', 'b2b:' || v_opp)
    on conflict do nothing;
  if v_review then
    insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, dedupe_key)
      values (v_org, v_unit, v_opp, v_person, v_owner, 'dedupe_review',
              left('Revisar possível duplicidade — ' || v_company, 200), 'dedupe-b2b:' || v_opp)
      on conflict do nothing;
  end if;

  return jsonb_build_object('status', 'received');
end $$;

revoke all on function public.b2b_lead_submit(text,text,text,text,text,text,text,text,text,text,text,text,jsonb,text) from public;
grant execute on function public.b2b_lead_submit(text,text,text,text,text,text,text,text,text,text,text,text,jsonb,text) to anon, authenticated;

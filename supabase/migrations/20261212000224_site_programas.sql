-- HP Group Hub — 224: programas da HP Performance (Reabilitação, Performance, Recovery) no formulário do site e do evento.
-- Só acrescenta: o programa escolhido vai nas respostas do envio, no título da oportunidade, no histórico e em marcações;
-- o link de pagamento da condição (InfinitePay) passa a ser conferido no cadastro da campanha. Nenhum dado de saúde.

create or replace function private.site_detail_label(p_key text, p text) returns text language sql immutable set search_path = '' as $$
  select case p_key
    when 'modality' then case p when 'tenis' then 'Tênis' when 'beach_tennis' then 'Beach tennis' when 'corrida' then 'Corrida' when 'futebol' then 'Futebol'
      when 'musculacao' then 'Musculação' when 'lutas' then 'Lutas' when 'natacao' then 'Natação' when 'ciclismo' then 'Ciclismo' when 'outra' then 'Outra modalidade' end
    when 'academy_goal' then case p when 'atualizacao' then 'Atualização profissional' when 'especializar' then 'Aprofundar uma área de atuação'
      when 'abrir_clinica' then 'Abrir a própria clínica' when 'melhorar_gestao' then 'Melhorar a gestão de uma clínica' end
    when 'partnership_type' then case p when 'fisioterapeuta' then 'Sou fisioterapeuta' when 'academia_clube' then 'Academia ou clube'
      when 'centro_esportivo' then 'Centro esportivo' when 'empresa' then 'Empresa' when 'outra' then 'Outro tipo' end
    when 'program' then case p when 'reabilitacao' then 'Programa: Reabilitação' when 'performance' then 'Programa: Performance' when 'recovery' then 'Programa: Recovery' end
    when 'care_for' then case p when 'mim' then 'Para a própria pessoa' when 'outra_pessoa' then 'Para outra pessoa' end
  end
$$;

create or replace function private.site_process(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.site_submissions; c public.site_campaigns;
  v_person uuid; v_sim numeric; v_shared boolean := false; v_review boolean := false; v_new boolean := false;
  v_origin text; v_pipe uuid; v_stage uuid; v_owner uuid; v_opp uuid; v_created boolean; v_title text; v_kind text;
  v_front text; v_interest text; v_list text[]; v_tag text; v_summary text; v_ref text; v_first_opp uuid; v_utm jsonb;
begin
  select * into s from public.site_submissions where id = p_id for update;
  if s.id is null then raise exception 'envio inexistente'; end if;
  if s.campaign_id is not null then select * into c from public.site_campaigns where id = s.campaign_id and org_id = s.org_id; end if;
  perform pg_advisory_xact_lock(hashtextextended('site_lead:' || s.org_id || ':' || s.phone_norm, 0));

  -- contato: mesma regra de reaproveitamento do quiz/formulários; nunca cruza organizações e nunca altera cadastro existente
  v_person := s.person_id;
  if v_person is not null then select coalesce(p.merged_into_id, p.id) into v_person from public.people p where p.id = v_person and p.org_id = s.org_id; end if;
  if v_person is null then
    select p.id, extensions.similarity(lower(p.full_name), lower(s.full_name)) into v_person, v_sim
      from public.people p join public.person_contacts pc on pc.person_id = p.id
     where p.org_id = s.org_id and p.merged_into_id is null
       and ((s.email is not null and pc.type = 'email' and pc.normalized = s.email) or (pc.type in ('phone','whatsapp') and pc.normalized = s.phone_norm))
     order by extensions.similarity(lower(p.full_name), lower(s.full_name)) desc, p.created_at limit 1;
    if v_person is not null and v_sim < 0.5 then v_person := null; v_shared := true; v_review := true; end if;
    if v_person is null then
      insert into public.people (org_id, unit_id, full_name, city, state_uf) values (s.org_id, s.unit_id, s.full_name, s.city, s.state_uf) returning id into v_person;
      v_new := true;
      insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (s.org_id, v_person, 'phone', s.phone, true, v_shared);
      if s.email is not null then insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (s.org_id, v_person, 'email', s.email, true, v_shared); end if;
      insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;
      if s.marketing_consent then
        insert into public.consents (org_id, person_id, kind, granted, version, text_snapshot, given_by_person)
          select s.org_id, v_person, t.kind, true, t.version, t.body, v_person from public.consent_texts t where t.kind = 'comunicacao_comercial' and t.version = 'site-v1';
      end if;
    end if;
  end if;

  v_origin := case when c.id is not null then 'evento:' || c.slug else 'site:' || coalesce(nullif(s.origin_path, ''), '/') end;
  v_utm := s.utm;
  perform private.site_tag(s.org_id, v_person, case when c.id is not null then 'origem:evento' else 'origem:site' end);
  if c.id is not null then
    perform private.site_tag(s.org_id, v_person, 'evento:' || c.slug);
    for v_tag in select left(btrim(x), 40) from jsonb_array_elements_text(coalesce(c.settings -> 'tags', '[]'::jsonb)) x where btrim(x) <> '' limit 5 loop
      perform private.site_tag(s.org_id, v_person, v_tag);
    end loop;
  end if;

  if c.id is not null and exists (select 1 from public.site_campaign_links l where l.campaign_id = c.id and l.code = s.link_code and l.kind = 'banner') then
    perform private.site_tag(s.org_id, v_person, 'canal:qr-banner');
  end if;

  -- marcações pedidas para filtrar no CRM (as de cima continuam)
  if c.slug = 'heart' then perform private.site_tag(s.org_id, v_person, 'evento_heart'); end if;
  if 'performance' = any (s.interests) then perform private.site_tag(s.org_id, v_person, 'hp_performance'); end if;
  if c.id is not null and (s.utm ->> 'utm_medium' = 'qr'
      or exists (select 1 from public.site_campaign_links l where l.campaign_id = c.id and l.code = s.link_code and l.kind in ('banner', 'qr'))) then
    perform private.site_tag(s.org_id, v_person, 'origem_qr');
  end if;
  if s.details ? 'program' then perform private.site_tag(s.org_id, v_person, 'interesse_' || (s.details ->> 'program')); end if;

  v_owner := null;
  if c.id is not null and c.settings ->> 'owner_user_id' is not null then
    select ua.user_id into v_owner from public.user_accounts ua where ua.user_id::text = c.settings ->> 'owner_user_id' and ua.org_id = s.org_id and ua.status = 'active';
  end if;
  v_owner := coalesce(v_owner, private.pick_owner(s.org_id, s.unit_id));

  foreach v_interest in array s.interests loop
    v_front := case when v_interest like 'academy%' then 'academy' else v_interest end;
    perform private.site_tag(s.org_id, v_person, 'interesse:' || replace(v_interest, '_', '-'));
    if v_front = 'academy' then perform private.site_tag(s.org_id, v_person, 'Potencial Academy'); end if;
  end loop;

  v_ref := 'envio ' || left(s.id::text, 8);
  v_summary := concat_ws(E'\n',
    'Interesse registrado pelo site (' || v_ref || ')',
    case when c.id is not null then 'Evento: ' || c.name end,
    private.site_offer_note(c.org_id, c.content),
    'Interesses: ' || (select string_agg(private.site_interest_label(x), '; ') from unnest(s.interests) x),
    (select string_agg(private.site_detail_label(k, val), ' · ') from jsonb_each_text(s.details) as d(k, val)),
    case when s.city is not null then 'Local: ' || concat_ws('/', s.city, s.state_uf) end,
    'Origem: ' || v_origin || coalesce(' · ponto ' || s.link_code, '') || coalesce(' · veio de ' || s.referrer, ''),
    case when s.first_origin ? 'event' or s.first_origin ? 'entry_path' then 'Primeira origem: ' || concat_ws(' · ', s.first_origin ->> 'event', s.first_origin ->> 'entry_path', s.first_origin -> 'utm' ->> 'utm_source') end,
    'Autorização de contato: ' || s.contact_consent_version || ' · Comunicações promocionais: ' || case when s.marketing_consent then 'aceitas' else 'não autorizadas' end);

  -- uma oportunidade por frente; reaproveita a aberta da mesma frente
  foreach v_front in array array['care','performance','academy','parceria','group'] loop
    v_list := array(select x from unnest(s.interests) x where (case when x like 'academy%' then 'academy' else x end) = v_front);
    if cardinality(v_list) = 0 then continue; end if;
    v_kind := case v_front when 'care' then 'patients' when 'performance' then 'patients' when 'group' then 'patients' when 'academy' then 'education'
      else case when coalesce(s.details ->> 'partnership_type', 'fisioterapeuta') = 'fisioterapeuta' then 'partners' else 'companies' end end;
    select id into v_pipe from public.pipelines where org_id = s.org_id and kind = v_kind and active order by created_at limit 1;
    if v_pipe is null then raise exception 'funil % não configurado', v_kind; end if;

    v_opp := null; v_created := false;
    select o.id into v_opp from public.site_interests i join public.opportunities o on o.id = i.opportunity_id
     where i.org_id = s.org_id and i.person_id = v_person and o.status = 'open' and o.pipeline_id = v_pipe
       and (case when i.interest like 'academy%' then 'academy' else i.interest end) = v_front
     order by i.last_at desc limit 1;
    -- oportunidade aberta que veio de outro caminho (quiz, formulário): reaproveita, exceto se já representa outra frente do site
    if v_opp is null and v_front <> 'performance' then
      select o.id into v_opp from public.opportunities o
       where o.org_id = s.org_id and o.person_id = v_person and o.pipeline_id = v_pipe and o.status = 'open'
         and not exists (select 1 from public.site_interests i where i.opportunity_id = o.id
                          and (case when i.interest like 'academy%' then 'academy' else i.interest end) <> v_front)
       order by o.created_at desc limit 1;
    end if;
    if v_opp is null then
      select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
      if v_stage is null then raise exception 'funil % sem etapas', v_kind; end if;
      v_title := case v_front
        when 'care' then 'HP Care — atendimento domiciliar'
        when 'performance' then 'HP Performance — acompanhamento esportivo' || coalesce(' · ' || private.site_detail_label('modality', s.details ->> 'modality'), '')
          || coalesce(' · ' || private.site_detail_label('program', s.details ->> 'program'), '')
        when 'academy' then 'HP Academy — ' || (select string_agg(case x when 'academy_clinica' then 'formação clínica' when 'academy_gestao' then 'gestão de clínica' else 'quer conhecer as formações' end, ' e ' order by x) from unnest(v_list) x)
        when 'group' then 'HP Group — quer conhecer as frentes'
        else 'Parceria — ' || coalesce(private.site_detail_label('partnership_type', s.details ->> 'partnership_type'), 'a definir') || ' — ' || s.full_name end;
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, owner_user_id, title, source, campaign, utm)
        values (s.org_id, s.unit_id, v_person, v_pipe, v_stage, v_owner, left(v_title, 200), left(v_origin, 120),
                left(coalesce(v_utm ->> 'utm_campaign', c.slug), 120), v_utm)
        returning id into v_opp;
      v_created := true;
      insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
        values (s.org_id, s.unit_id, v_opp, v_person, v_owner, 'first_contact', left('Responder interesse — ' || v_title, 200), now() + interval '1 day', 'site:' || v_opp)
        on conflict do nothing;
    end if;
    v_first_opp := coalesce(v_first_opp, v_opp);

    insert into public.site_submission_opportunities (submission_id, opportunity_id, front, created) values (s.id, v_opp, v_front, v_created)
      on conflict (submission_id, opportunity_id) do nothing;
    foreach v_interest in array v_list loop
      insert into public.site_interests (org_id, person_id, interest, opportunity_id, first_campaign_id)
        values (s.org_id, v_person, v_interest, v_opp, c.id)
        on conflict (org_id, person_id, interest) do update set opportunity_id = excluded.opportunity_id, last_at = now();
    end loop;
    if not exists (select 1 from public.interactions i where i.opportunity_id = v_opp and i.channel = 'system' and i.summary = v_summary) then
      insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
        values (s.org_id, v_person, s.unit_id, v_opp, 'system', v_summary);
    end if;
  end loop;

  v_review := v_review or s.needs_review;
  if v_review then
    insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, dedupe_key)
      values (s.org_id, s.unit_id, v_first_opp, v_person, v_owner, 'dedupe_review', left('Revisar possível duplicidade / contato compartilhado — ' || s.full_name, 200), 'dedupe-site:' || v_person)
      on conflict do nothing;
  end if;

  perform private.mkt_touch_upsert(s.org_id, s.unit_id, v_person, v_first_opp, s.created_at, 'form',
    'site:' || coalesce(c.slug, 'geral'), s.id, s.utm, s.referrer, coalesce(s.entry_path, s.origin_path));

  update public.site_submissions set person_id = v_person, new_contact = coalesce(new_contact, v_new), needs_review = v_review,
    crm_status = 'done', crm_error = null, processed_at = now() where id = s.id;

  -- gancho para cadências e agentes futuros: só identificadores, sem dado pessoal; nada é disparado hoje
  perform private.emit_event(s.org_id, 'site.lead_submitted', 'site_submission', s.id,
    jsonb_build_object('person_id', v_person, 'campaign_id', c.id, 'interests', s.interests, 'marketing_consent', s.marketing_consent), 'site_lead:' || s.id);
end $$;

create or replace function public.site_lead_submit(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_unit uuid; c public.site_campaigns; v_slug text; v_ip text; v_request uuid;
  v_name text; v_email text; v_phone text; v_city text; v_uf text; v_consent text; v_marketing boolean;
  v_interests text[]; v_allowed text[]; v_details jsonb := '{}'; v_key text; v_id uuid; v_old public.site_submissions;
  v_utm jsonb; v_link public.site_campaign_links; v_first jsonb := '{}'; k text; v text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 8000 then raise exception 'Dados inválidos.'; end if;
  if btrim(coalesce(p ->> 'website', '')) <> '' then return jsonb_build_object('status', 'received'); end if;   -- campo isca
  begin v_request := (p ->> 'request_id')::uuid; exception when others then v_request := null; end;
  if v_request is null then raise exception 'Dados inválidos.'; end if;

  -- organização: pela campanha publicada (contexto confiável); sem campanha, a organização do site
  v_slug := nullif(lower(btrim(coalesce(p ->> 'campaign', ''))), '');
  select id into v_org from public.organizations where slug = 'hp-group';
  if v_slug is not null then
    select * into c from public.site_campaigns where org_id = v_org and slug = v_slug and status = 'published';
    if c.id is null or (c.capture_mode = 'registration' and c.ends_on is not null and c.ends_on < (now() at time zone 'America/Sao_Paulo')::date) then
      raise exception 'Este formulário não está disponível.';
    end if;
    v_unit := c.unit_id;
  else
    select id into v_unit from public.units where org_id = v_org and active order by created_at limit 1;
  end if;

  v_name := nullif(regexp_replace(btrim(coalesce(p ->> 'name', '')), '\s+', ' ', 'g'), '');
  v_email := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  v_phone := private.norm_phone(p ->> 'phone');
  v_city := nullif(left(btrim(coalesce(p ->> 'city', '')), 80), '');
  v_uf := nullif(upper(btrim(coalesce(p ->> 'uf', ''))), '');
  v_consent := nullif(left(btrim(coalesce(p ->> 'contact_consent_version', '')), 40), '');
  v_marketing := coalesce(p ->> 'marketing_consent', '') = 'true';

  v_allowed := array['care','performance','academy_clinica','academy_gestao','parceria','academy','group'];
  if c.id is not null and jsonb_typeof(c.settings -> 'interests') = 'array' and jsonb_array_length(c.settings -> 'interests') > 0 then
    v_allowed := array(select x from jsonb_array_elements_text(c.settings -> 'interests') x where x = any (v_allowed));
  end if;
  if jsonb_typeof(p -> 'interests') <> 'array' then raise exception 'Escolha pelo menos um interesse.'; end if;
  v_interests := array(select distinct x from jsonb_array_elements_text(p -> 'interests') x where x = any (v_allowed) order by x);
  if cardinality(v_interests) = 0 then raise exception 'Escolha pelo menos um interesse.'; end if;

  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then raise exception 'Informe seu nome.'; end if;
  if v_phone is null or length(v_phone) not between 12 and 13 then raise exception 'Informe um celular com DDD.'; end if;
  if v_email is not null and (length(v_email) > 160 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'E-mail inválido.'; end if;
  if v_email is null and (v_interests && array['academy','academy_clinica','academy_gestao','parceria'] or coalesce(c.settings ->> 'require_email', '') = 'true') then
    raise exception 'Informe seu e-mail.';
  end if;
  if coalesce(c.settings ->> 'ask_city', 'true') <> 'false' or 'care' = any (v_interests) then
    if v_city is null or v_uf is null then raise exception 'Informe cidade e UF.'; end if;
  end if;
  if v_uf is not null and v_uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then raise exception 'UF inválida.'; end if;
  if v_consent is null then raise exception 'Autorização de contato ausente.'; end if;

  -- respostas condicionais: só chaves e valores conhecidos (sem texto livre, sem dado clínico)
  foreach k in array array['modality','academy_goal','partnership_type','care_for','program'] loop
    v := p -> 'details' ->> k;
    if v is null or private.site_detail_label(k, v) is null then continue; end if;
    if (k = 'modality' and not 'performance' = any (v_interests)) or (k = 'care_for' and not 'care' = any (v_interests))
       or (k = 'program' and not 'performance' = any (v_interests))
       or (k = 'partnership_type' and not 'parceria' = any (v_interests)) or (k = 'academy_goal' and not v_interests && array['academy','academy_clinica','academy_gestao']) then continue; end if;
    v_details := v_details || jsonb_build_object(k, v);
  end loop;

  v_ip := private.client_ip_hash();
  -- no local do evento muita gente divide o mesmo Wi-Fi: o limite por endereço é folgado e o limite por contato é curto
  perform private.rate_limit('site_lead:' || v_ip, interval '10 minutes', case when c.id is not null then 60 else 8 end);
  perform private.rate_limit('site_leadc:' || md5(v_phone), interval '10 minutes', 6);
  perform private.rate_limit('site_leadg', interval '1 hour', 600);

  v_utm := private.mkt_clean_utm(case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' else '{}'::jsonb end);
  if c.id is not null then
    select * into v_link from public.site_campaign_links where campaign_id = c.id and code = lower(btrim(coalesce(p ->> 'link', ''))) and active;
    if v_link.id is not null then   -- o que está cadastrado no link vale mais que o que veio na URL
      v_utm := v_utm || jsonb_strip_nulls(jsonb_build_object('utm_source', v_link.utm_source, 'utm_medium', v_link.utm_medium, 'utm_content', v_link.utm_content, 'utm_campaign', coalesce(v_utm ->> 'utm_campaign', c.slug)));
    end if;
  end if;
  if jsonb_typeof(p -> 'first_origin') = 'object' then
    v_first := jsonb_strip_nulls(jsonb_build_object(
      'utm', private.mkt_clean_utm(case when jsonb_typeof(p -> 'first_origin' -> 'utm') = 'object' then p -> 'first_origin' -> 'utm' else '{}'::jsonb end),
      'entry_path', private.mkt_clean_url(p -> 'first_origin' ->> 'entry_path'),
      'referrer', private.mkt_clean_url(p -> 'first_origin' ->> 'referrer'),
      'event', case when p -> 'first_origin' ->> 'event' ~ '^[a-z0-9-]{3,50}$' then p -> 'first_origin' ->> 'event' end,
      'at', case when p -> 'first_origin' ->> 'at' ~ '^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$' then p -> 'first_origin' ->> 'at' end));
  end if;

  -- reenvio: mesmo pedido (request_id) ou mesma pessoa/contato, campanha e dia → completa o envio existente
  v_key := md5(coalesce(c.id::text, 'site') || '|' || v_phone || '|' || coalesce(v_email, '') || '|' || lower(v_name) || '|' || (now() at time zone 'America/Sao_Paulo')::date::text);
  perform pg_advisory_xact_lock(hashtextextended('site_sub:' || v_org || ':' || v_key, 0));
  select * into v_old from public.site_submissions where org_id = v_org and (request_id = v_request or dedupe_key = v_key) limit 1;
  if v_old.id is not null then
    update public.site_submissions set
        interests = array(select distinct x from unnest(v_old.interests || v_interests) x order by x),
        details = v_old.details || v_details,
        marketing_consent = v_old.marketing_consent or v_marketing,
        marketing_consent_version = coalesce(v_old.marketing_consent_version, case when v_marketing then 'site-v1' end),
        marketing_consent_at = coalesce(v_old.marketing_consent_at, case when v_marketing then now() end),
        resubmissions = v_old.resubmissions + 1, last_submitted_at = now()
      where id = v_old.id;
    if v_old.crm_status <> 'done' or not (v_interests <@ v_old.interests) or (v_marketing and not v_old.marketing_consent)
        or (v_details ? 'program' and v_details ->> 'program' is distinct from v_old.details ->> 'program') then
      perform private.site_try_process(v_old.id);
    end if;
    return jsonb_build_object('status', 'received');
  end if;

  insert into public.site_submissions (org_id, unit_id, campaign_id, request_id, dedupe_key, full_name, email, phone, phone_norm, city, state_uf, interests, details,
      contact_consent_version, marketing_consent, marketing_consent_version, marketing_consent_at, link_code, utm, entry_path, referrer, visited_at, origin_path, first_origin, ip_hash)
    values (v_org, v_unit, c.id, v_request, v_key, v_name, v_email, left(btrim(p ->> 'phone'), 30), v_phone, v_city, v_uf, v_interests, v_details,
      v_consent, v_marketing, case when v_marketing then 'site-v1' end, case when v_marketing then now() end, v_link.code, v_utm,
      private.mkt_clean_url(p ->> 'entry_path'), private.mkt_clean_url(p ->> 'referrer'),
      case when p ->> 'visited_at' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then (p ->> 'visited_at')::timestamptz end,
      private.mkt_clean_url(p ->> 'origin_path'), v_first, v_ip)
    returning id into v_id;
  perform private.site_try_process(v_id);
  return jsonb_build_object('status', 'received');   -- nunca revela se o contato já existia
end $$;

create or replace function public.site_campaign_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.site_campaigns; v_org uuid := private.current_org(); v_unit uuid; v_slug text; v_id uuid; v_content jsonb; v_settings jsonb;
begin
  v_id := nullif(p ->> 'id', '')::uuid;
  if v_id is not null then c := private.site_load_campaign(v_id); end if;
  v_unit := coalesce(nullif(p ->> 'unit_id', '')::uuid, c.unit_id);
  if v_org is null or v_unit is null or not private.can_edit_page_unit(v_unit) or not exists (select 1 from public.units where id = v_unit and org_id = v_org) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  v_slug := lower(btrim(coalesce(p ->> 'slug', c.slug)));
  if c.id is not null and c.published_at is not null and v_slug <> c.slug then raise exception 'O endereço não muda depois de publicado: links e QR codes impressos parariam de funcionar.'; end if;
  v_content := coalesce(p -> 'content', c.content, '{}'::jsonb); v_settings := coalesce(p -> 'settings', c.settings, '{}'::jsonb);
  perform private.site_safe_json(v_content); perform private.site_safe_json(v_settings);
  if coalesce(v_content ->> 'image_url', '') <> '' and v_content ->> 'image_url' !~ '^(https://|/[^/])' then raise exception 'imagem: use um endereço https'; end if;
  if coalesce(v_settings ->> 'whatsapp_phone', '') <> '' and v_settings ->> 'whatsapp_phone' !~ '^[1-9][0-9]{9,14}$' then raise exception 'WhatsApp: informe só números, com código do país (55…)'; end if;
  if coalesce(v_content ->> 'checkout_url', '') <> '' and v_content ->> 'checkout_url' !~ '^https://([a-z0-9-]+\.)*infinitepay\.io/' then
    raise exception 'Link de pagamento: use o endereço https da InfinitePay';
  end if;
  if v_id is null then
    insert into public.site_campaigns (org_id, unit_id, slug, name, capture_mode, starts_on, ends_on, location, channel, partner_name, content, settings, created_by)
      values (v_org, v_unit, v_slug, btrim(p ->> 'name'), coalesce(p ->> 'capture_mode', 'interest'), nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date,
        nullif(btrim(coalesce(p ->> 'location', '')), ''), nullif(btrim(coalesce(p ->> 'channel', '')), ''), nullif(btrim(coalesce(p ->> 'partner_name', '')), ''), v_content, v_settings, (select auth.uid()))
      returning id into v_id;
  else
    update public.site_campaigns set unit_id = v_unit, slug = v_slug, name = btrim(coalesce(p ->> 'name', c.name)),
        capture_mode = coalesce(p ->> 'capture_mode', c.capture_mode),
        starts_on = case when p ? 'starts_on' then nullif(p ->> 'starts_on', '')::date else c.starts_on end,
        ends_on = case when p ? 'ends_on' then nullif(p ->> 'ends_on', '')::date else c.ends_on end,
        location = case when p ? 'location' then nullif(btrim(coalesce(p ->> 'location', '')), '') else c.location end,
        channel = case when p ? 'channel' then nullif(btrim(coalesce(p ->> 'channel', '')), '') else c.channel end,
        partner_name = case when p ? 'partner_name' then nullif(btrim(coalesce(p ->> 'partner_name', '')), '') else c.partner_name end,
        content = v_content, settings = v_settings
      where id = v_id;
  end if;
  return v_id;
end $$;

revoke all on function private.site_detail_label(text, text), private.site_process(uuid) from public, anon, authenticated;
revoke all on function public.site_lead_submit(jsonb) from public, anon, authenticated;
grant execute on function public.site_lead_submit(jsonb) to anon, authenticated;
revoke all on function public.site_campaign_save(jsonb) from public, anon, authenticated;
grant execute on function public.site_campaign_save(jsonb) to authenticated;

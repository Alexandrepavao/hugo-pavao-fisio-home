-- HP Group Hub — 226: pacote misto da oferta HEART (quantas sessões de cada tipo), preço regular/desconto e eventos do funil.
-- Só acrescenta (coluna e tabela novas; funções redefinidas a partir da versão mais recente). Nenhum dado de saúde:
-- a distribuição das sessões é uma preferência inicial, sujeita à avaliação e validação do fisioterapeuta.

alter table public.site_submissions add column package_mix jsonb check (package_mix is null or jsonb_typeof(package_mix) = 'object');
alter table public.site_checkout_orders add column package_mix jsonb check (package_mix is null or jsonb_typeof(package_mix) = 'object');

-- eventos do funil, por envio (sem dado pessoal): lead capturado, checkout iniciado e pagamento confirmado
create table public.site_funnel_events (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  campaign_id uuid not null references public.site_campaigns(id) on delete cascade,
  submission_id uuid not null references public.site_submissions(id) on delete cascade,
  order_id uuid references public.site_checkout_orders(id) on delete set null,
  kind text not null check (kind in ('lead_captured','checkout_started','payment_confirmed')),
  amount_cents integer,
  link_code text,
  utm jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (submission_id, kind)
);
create index site_funnel_events_campaign on public.site_funnel_events (campaign_id, created_at, kind);
alter table public.site_funnel_events enable row level security;
create policy site_funnel_read on public.site_funnel_events for select to authenticated using (exists (select 1 from public.site_campaigns c where c.id = campaign_id));
revoke all on public.site_funnel_events from anon, authenticated;
grant select on public.site_funnel_events to authenticated;

create or replace function private.site_funnel(p_submission uuid, p_kind text, p_order uuid, p_amount integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.site_funnel_events (org_id, campaign_id, submission_id, order_id, kind, amount_cents, link_code, utm)
  select s.org_id, s.campaign_id, s.id, p_order, p_kind, p_amount, s.link_code, s.utm from public.site_submissions s where s.id = p_submission and s.campaign_id is not null
  on conflict (submission_id, kind) do nothing;
$$;

-- texto e marcações do pacote: ordem fixa (Performance, Recovery, Preventive); tipos com zero sessões não aparecem
create or replace function private.site_mix_total(p jsonb) returns integer language sql immutable set search_path = '' as $$
  select coalesce(sum(coalesce((p ->> k)::integer, 0)), 0)::integer from unnest(array['performance','recovery','reabilitacao']) k
$$;
create or replace function private.site_mix_text(p jsonb) returns text language sql immutable set search_path = '' as $$
  select string_agg((p ->> k) || ' ' || case k when 'performance' then 'Performance' when 'recovery' then 'Recovery' else 'Preventive' end, ' + ' order by o)
  from unnest(array['performance','recovery','reabilitacao']) with ordinality as t(k, o) where coalesce((p ->> k)::integer, 0) > 0
$$;
create or replace function private.site_mix_tag(p jsonb) returns text language sql immutable set search_path = '' as $$
  select 'mix_' || string_agg((p ->> k) || '_' || k, '_' order by o)
  from unnest(array['performance','recovery','reabilitacao']) with ordinality as t(k, o) where coalesce((p ->> k)::integer, 0) > 0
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
  -- pacote misto escolhido (preferência inicial): filtros para o CRM
  if s.package_mix is not null then
    perform private.site_tag(s.org_id, v_person, 'pacote_' || private.site_mix_total(s.package_mix) || '_sessoes');
    perform private.site_tag(s.org_id, v_person, private.site_mix_tag(s.package_mix));
  end if;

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
    case when s.package_mix is not null then 'Pacote misto de ' || private.site_mix_total(s.package_mix) || ' sessões, escolhido pela pessoa como preferência inicial (sujeita à avaliação e validação do fisioterapeuta): ' || private.site_mix_text(s.package_mix) end,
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
          || case when s.package_mix is not null then ' · Pacote ' || private.site_mix_total(s.package_mix) || ' sessões (' || private.site_mix_text(s.package_mix) || ')' else '' end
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
  v_utm jsonb; v_link public.site_campaign_links; v_first jsonb := '{}'; k text; v text; v_mix jsonb; v_want integer;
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

  -- pacote misto: quantas sessões de cada tipo (preferência inicial; nunca dado de saúde). Só soma exata da oferta da campanha.
  if jsonb_typeof(p -> 'package_mix') = 'object' and c.id is not null and 'performance' = any (v_interests) and coalesce(c.content ->> 'offer_sessions', '') ~ '^[0-9]{1,2}$' then
    v_want := (c.content ->> 'offer_sessions')::integer; v_mix := '{}'::jsonb;
    foreach k in array array['reabilitacao','performance','recovery'] loop
      if coalesce(p -> 'package_mix' ->> k, '0') !~ '^[0-9]{1,2}$' then raise exception 'Distribua as sessões com números inteiros.'; end if;
      v_mix := v_mix || jsonb_build_object(k, (coalesce(p -> 'package_mix' ->> k, '0'))::integer);
    end loop;
    if private.site_mix_total(v_mix) <> v_want then raise exception 'Distribua exatamente % sessões entre os tipos de atendimento.', v_want; end if;
  end if;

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
  select * into v_old from public.site_submissions where org_id = v_org and (request_id = v_request or dedupe_key = v_key) order by (request_id = v_request) desc limit 1;
  if v_old.id is not null then
    update public.site_submissions set
        interests = array(select distinct x from unnest(v_old.interests || v_interests) x order by x),
        details = v_old.details || v_details,
        marketing_consent = v_old.marketing_consent or v_marketing,
        marketing_consent_version = coalesce(v_old.marketing_consent_version, case when v_marketing then 'site-v1' end),
        marketing_consent_at = coalesce(v_old.marketing_consent_at, case when v_marketing then now() end),
        resubmissions = v_old.resubmissions + 1, last_submitted_at = now(),
        request_id = coalesce(v_request, v_old.request_id),   -- o pagamento é pedido com o identificador do último envio
        package_mix = coalesce(v_mix, v_old.package_mix)
      where id = v_old.id;
    if v_old.crm_status <> 'done' or not (v_interests <@ v_old.interests) or (v_marketing and not v_old.marketing_consent)
        or (v_details ? 'program' and v_details ->> 'program' is distinct from v_old.details ->> 'program')
        or (v_mix is not null and v_mix is distinct from v_old.package_mix) then
      perform private.site_try_process(v_old.id);
    end if;
    return jsonb_build_object('status', 'received');
  end if;

  insert into public.site_submissions (org_id, unit_id, campaign_id, request_id, dedupe_key, full_name, email, phone, phone_norm, city, state_uf, interests, details,
      contact_consent_version, marketing_consent, marketing_consent_version, marketing_consent_at, link_code, utm, entry_path, referrer, visited_at, origin_path, first_origin, ip_hash, package_mix)
    values (v_org, v_unit, c.id, v_request, v_key, v_name, v_email, left(btrim(p ->> 'phone'), 30), v_phone, v_city, v_uf, v_interests, v_details,
      v_consent, v_marketing, case when v_marketing then 'site-v1' end, case when v_marketing then now() end, v_link.code, v_utm,
      private.mkt_clean_url(p ->> 'entry_path'), private.mkt_clean_url(p ->> 'referrer'),
      case when p ->> 'visited_at' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then (p ->> 'visited_at')::timestamptz end,
      private.mkt_clean_url(p ->> 'origin_path'), v_first, v_ip, v_mix)
    returning id into v_id;
  perform private.site_try_process(v_id);
  perform private.site_funnel(v_id, 'lead_captured', null, null);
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
  if coalesce(v_content ->> 'checkout_handle', '') <> '' and v_content ->> 'checkout_handle' !~ '^[a-z0-9][a-z0-9._-]{2,59}$' then
    raise exception 'InfiniteTag: informe o nome da conta, sem o $';
  end if;
  if v_content ? 'checkout_cents' and (jsonb_typeof(v_content -> 'checkout_cents') <> 'number' or (v_content ->> 'checkout_cents') !~ '^[0-9]+$' or (v_content ->> 'checkout_cents')::numeric not between 100 and 2000000) then
    raise exception 'Valor do pagamento online: entre R$ 1,00 e R$ 20.000,00';
  end if;
  -- oferta com preço: regular e desconto em centavos; o valor cobrado é sempre a diferença
  if (v_content ? 'offer_regular_cents' or v_content ? 'offer_discount_cents') then
    if jsonb_typeof(v_content -> 'offer_regular_cents') <> 'number' or jsonb_typeof(v_content -> 'offer_discount_cents') <> 'number'
       or (v_content ->> 'offer_regular_cents') !~ '^[0-9]+$' or (v_content ->> 'offer_discount_cents') !~ '^[0-9]+$'
       or (v_content ->> 'offer_regular_cents')::numeric not between 100 and 2000000 or (v_content ->> 'offer_discount_cents')::numeric >= (v_content ->> 'offer_regular_cents')::numeric then
      raise exception 'Preço regular e desconto: informe valores válidos, com o desconto menor que o preço';
    end if;
    if v_content ? 'checkout_cents' and (v_content ->> 'checkout_cents')::numeric <> (v_content ->> 'offer_regular_cents')::numeric - (v_content ->> 'offer_discount_cents')::numeric then
      raise exception 'O valor cobrado precisa ser o preço regular menos o desconto';
    end if;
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

create or replace function public.site_campaign_metrics(p_campaign uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.site_campaigns; v_window int; v_res jsonb;
begin
  c := private.site_load_campaign(p_campaign);
  select coalesce((select attribution_window_days from public.mkt_settings where org_id = c.org_id), 30) into v_window;
  with subs as (
    select * from public.site_submissions where campaign_id = c.id and created_at >= p_from and created_at < p_to
  ), ev as (
    select * from public.site_metric_events where campaign_id = c.id and at >= p_from and at < p_to
  ), fun as (
    select * from public.site_funnel_events where campaign_id = c.id and created_at >= p_from and created_at < p_to
  ), appts as (
    select distinct a.id from public.appointments a join subs s on s.person_id = a.person_id
     where a.org_id = c.org_id and a.created_at > s.created_at and a.created_at <= s.created_at + make_interval(days => v_window)
       and a.status not in ('cancelled_by_patient','cancelled_by_clinic')
  ), vendas as (
    -- regra: venda confirmada até N dias depois de um envio desta campanha, quando este é o último envio pelo site antes da venda
    select distinct v.id, v.total_cents from public.sales v join subs s on s.person_id = v.person_id
     where v.org_id = c.org_id and v.status = 'confirmed' and coalesce(v.sold_at, v.created_at) > s.created_at
       and coalesce(v.sold_at, v.created_at) <= s.created_at + make_interval(days => v_window)
       and not exists (select 1 from public.site_submissions o where o.person_id = v.person_id and o.campaign_id is distinct from c.id
                        and o.created_at > s.created_at and o.created_at < coalesce(v.sold_at, v.created_at))
  )
  select jsonb_build_object(
    'window_days', v_window,
    'visits', (select count(distinct session_id) from ev where kind = 'visit'),
    'cta_clicks', (select count(distinct session_id) from ev where kind = 'cta_click'),
    'form_starts', (select count(distinct session_id) from ev where kind = 'form_start'),
    'leads_captured', (select count(*) from fun where kind = 'lead_captured'),
    'checkouts_started', (select count(*) from fun where kind = 'checkout_started'),
    'payments_confirmed', (select count(*) from fun where kind = 'payment_confirmed'),
    'paid_cents', (select sum(amount_cents) from fun where kind = 'payment_confirmed'),
    'submissions', (select count(*) from subs),
    'new_contacts', (select count(distinct person_id) from subs where new_contact),
    'returning_contacts', (select count(distinct person_id) from subs where new_contact = false and person_id not in (select person_id from subs where new_contact and person_id is not null)),
    'pending_crm', (select count(*) from subs where crm_status <> 'done'),
    'opportunities', (select count(distinct o.opportunity_id) from public.site_submission_opportunities o join subs s on s.id = o.submission_id),
    'opportunities_new', (select count(distinct o.opportunity_id) from public.site_submission_opportunities o join subs s on s.id = o.submission_id where o.created),
    'appointments', (select count(*) from appts),
    'sales', (select count(*) from vendas),
    'sales_cents', (select sum(total_cents) from vendas),
    'by_interest', (select coalesce(jsonb_agg(jsonb_build_object('interest', i, 'label', private.site_interest_label(i), 'submissions', n) order by n desc, i), '[]'::jsonb)
                      from (select i, count(*) n from subs, unnest(subs.interests) i group by i) x),
    'by_link', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'label', label, 'visits', visits, 'submissions', n) order by n desc, visits desc, label), '[]'::jsonb)
                  from (select l.code, l.label,
                          (select count(distinct session_id) from ev where kind = 'visit' and ev.link_code = l.code) visits,
                          (select count(*) from subs where subs.link_code = l.code) n
                        from public.site_campaign_links l where l.campaign_id = c.id
                        union all
                        select null, 'Sem link identificado',
                          (select count(distinct session_id) from ev where kind = 'visit' and ev.link_code is null),
                          (select count(*) from subs where subs.link_code is null)) y)
  ) into v_res;
  return v_res;
end $$;

create or replace function public.site_checkout_order(p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.site_submissions; c public.site_campaigns; o public.site_checkout_orders; v_cents integer; v_handle text;
begin
  select * into s from public.site_submissions where request_id = p_request and last_submitted_at > now() - interval '2 days';
  if s.id is null or not s.interests && array['performance','care'] then return jsonb_build_object('status', 'not_found'); end if;
  select * into c from public.site_campaigns where id = s.campaign_id and status = 'published';
  if c.id is null then return jsonb_build_object('status', 'not_found'); end if;
  v_handle := c.content ->> 'checkout_handle'; v_cents := nullif(c.content ->> 'checkout_cents', '')::integer;
  if coalesce(v_handle, '') = '' or v_cents is null then return jsonb_build_object('status', 'not_configured'); end if;
  insert into public.site_checkout_orders (org_id, unit_id, campaign_id, submission_id, amount_cents, handle, description, package_mix)
    values (s.org_id, s.unit_id, c.id, s.id, v_cents, v_handle,
      left('HP Performance' || coalesce(' · ' || nullif(c.content ->> 'offer_sessions', '') || ' sessões', '') || coalesce(' · ' || private.site_mix_text(s.package_mix), '') || ' · ' || coalesce(nullif(c.partner_name, ''), c.name), 100), s.package_mix)
    on conflict do nothing;
  select * into o from public.site_checkout_orders where submission_id = s.id and amount_cents = v_cents and handle = v_handle order by (status = 'paid') desc, created_at desc limit 1;
  perform private.site_funnel(s.id, 'checkout_started', o.id, o.amount_cents);   -- só pedir o pagamento; não é pagamento
  return jsonb_build_object('status', o.status, 'order', o.id, 'handle', o.handle, 'amount_cents', o.amount_cents, 'description', o.description, 'checkout_url', o.checkout_url);
end $$;

create or replace function public.site_checkout_confirm(p_order uuid, p_transaction text, p_slug text, p_amount integer, p_paid integer, p_method text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.site_checkout_orders; s public.site_submissions; c public.site_campaigns; v_valor text; v_owner uuid; v_opp uuid;
begin
  select * into o from public.site_checkout_orders where id = p_order for update;
  if o.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if o.status = 'paid' then return jsonb_build_object('status', 'paid'); end if;
  if p_amount is distinct from o.amount_cents or coalesce(p_paid, 0) < o.amount_cents then raise exception 'valor confirmado diferente do pedido'; end if;
  update public.site_checkout_orders set status = 'paid', paid_at = now(), transaction_nsu = left(p_transaction, 100), invoice_slug = left(p_slug, 100),
      capture_method = left(p_method, 30), paid_amount_cents = p_paid
    where id = o.id;
  select * into s from public.site_submissions where id = o.submission_id;
  select * into c from public.site_campaigns where id = o.campaign_id;
  perform private.site_funnel(o.submission_id, 'payment_confirmed', o.id, p_paid);   -- só depois da confirmação da InfinitePay
  if s.person_id is not null then
    v_valor := 'R$ ' || translate(to_char(o.amount_cents / 100.0, 'FM999,990.00'), ',.', '.,');
    select so.opportunity_id into v_opp from public.site_submission_opportunities so where so.submission_id = s.id limit 1;
    v_owner := nullif(c.settings ->> 'owner_user_id', '')::uuid;
    perform private.site_tag(s.org_id, s.person_id, 'pagamento_online');
    insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
      values (s.org_id, s.person_id, s.unit_id, v_opp, 'system',
        'Pagamento confirmado pela InfinitePay: ' || v_valor || case p_method when 'pix' then ' (Pix)' when 'credit_card' then ' (cartão)' else '' end
        || ' · ' || o.description || '. A venda ainda precisa ser registrada pela equipe.');
    insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
      values (s.org_id, s.unit_id, v_opp, s.person_id, v_owner, 'payment', left('Registrar a venda — pagamento online de ' || v_valor || ' · ' || s.full_name, 200), now() + interval '1 day', 'pay:' || o.id)
      on conflict do nothing;
  end if;
  return jsonb_build_object('status', 'paid');
end $$;

revoke all on function private.site_funnel(uuid, text, uuid, integer), private.site_mix_total(jsonb), private.site_mix_text(jsonb), private.site_mix_tag(jsonb),
  private.site_process(uuid) from public, anon, authenticated;
revoke all on function public.site_lead_submit(jsonb) from public, anon, authenticated;
grant execute on function public.site_lead_submit(jsonb) to anon, authenticated;
revoke all on function public.site_campaign_save(jsonb), public.site_campaign_metrics(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.site_campaign_save(jsonb), public.site_campaign_metrics(uuid, timestamptz, timestamptz) to authenticated;
revoke all on function public.site_checkout_order(uuid), public.site_checkout_confirm(uuid, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.site_checkout_order(uuid), public.site_checkout_confirm(uuid, text, text, integer, integer, text) to service_role;

-- oferta HEART informada pela HP: regular R$ 2.000,00, desconto R$ 100,00, total R$ 1.900,00 (só se ainda não houver preço cadastrado)
update public.site_campaigns set content = content || jsonb_build_object('offer_regular_cents', 200000, 'offer_discount_cents', 10000, 'checkout_cents', 190000)
 where slug = 'heart' and org_id = (select id from public.organizations where slug = 'hp-group') and not (content ? 'offer_regular_cents');

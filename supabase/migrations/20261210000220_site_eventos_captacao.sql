-- HP Group Hub — 220: site institucional HP Group — eventos/campanhas, landing, captação com CRM, métricas e prova social.
-- Somente ADICIONA (tabelas, funções, dois endereços reservados). Não altera dados nem tabelas existentes.
-- Regras:
--  · a organização vem da campanha (ou da organização do site); parâmetros de URL nunca definem organização nem permissão;
--  · o envio é gravado primeiro e o CRM é processado em seguida: falha no CRM não perde o lead (fica "erro" e pode ser reprocessado);
--  · visitante não altera cadastro existente, não vira paciente, parceiro nem aluno;
--  · consentimento de contato obrigatório; o promocional é separado e opcional.

-- ---------------------------------------------------------------- endereços reservados (rotas fixas /care e /performance)
create or replace function private.is_reserved_slug(s text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(s) = any (array['admin','login','logout','academy','portal','api','redefinir-senha','primeiro-acesso',
    'confirmar','avaliacao','seja-parceiro','trabalhe-conosco','paciente','parceiro','pesquisas','auth','assets','static',
    'favicon.png','robots.txt','sitemap.xml','netlify','supabase','p','preview','hp','hub','sistema','aluno','privacidade',
    'care','performance'])
$$;

-- ---------------------------------------------------------------- campanhas / eventos
create table public.site_campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid not null references public.units(id) on delete restrict,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 50),
  name text not null check (length(btrim(name)) between 3 and 120),
  status text not null default 'draft' check (status in ('draft','published','closed')),
  capture_mode text not null default 'interest' check (capture_mode in ('registration','interest','follow_up')),
  starts_on date,
  ends_on date check (ends_on is null or starts_on is null or ends_on >= starts_on),
  location text check (location is null or length(location) <= 160),
  channel text check (channel is null or length(channel) <= 60),
  partner_name text check (partner_name is null or length(partner_name) <= 120),
  content jsonb not null default '{}' check (jsonb_typeof(content) = 'object' and length(content::text) <= 20000),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object' and length(settings::text) <= 4000),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, slug),
  unique (id, org_id)
);
create trigger site_campaigns_touch before update on public.site_campaigns for each row execute function private.touch_updated_at();

-- links identificados (um por ponto: banner, apresentação, recepção, impresso, equipe); o QR code é gerado no navegador a partir deles
create table public.site_campaign_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  campaign_id uuid not null references public.site_campaigns(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(code) between 2 and 30),
  label text not null check (length(btrim(label)) between 2 and 80),
  kind text not null default 'other' check (kind in ('banner','presentation','reception','print','team','other')),
  utm_source text check (utm_source is null or length(utm_source) <= 60),
  utm_medium text check (utm_medium is null or length(utm_medium) <= 60),
  utm_content text check (utm_content is null or length(utm_content) <= 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (campaign_id, code)
);

-- eventos de medição (sem dado pessoal): visita, clique no CTA e início do formulário, por sessão do navegador
create table public.site_metric_events (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  campaign_id uuid not null references public.site_campaigns(id) on delete cascade,
  kind text not null check (kind in ('visit','cta_click','form_start')),
  session_id text not null,
  link_code text,
  utm jsonb not null default '{}',
  entry_path text,
  referrer text,
  at timestamptz not null default now()
);
create index site_metric_events_campaign on public.site_metric_events (campaign_id, at, kind);
create index site_metric_events_session on public.site_metric_events (campaign_id, session_id, kind, at desc);

-- ---------------------------------------------------------------- envios do formulário
create table public.site_submissions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid not null references public.units(id) on delete restrict,
  campaign_id uuid references public.site_campaigns(id) on delete set null,
  request_id uuid not null,
  dedupe_key text not null,
  full_name text not null,
  email text,
  phone text not null,
  phone_norm text not null,
  city text,
  state_uf text,
  interests text[] not null,
  details jsonb not null default '{}',
  contact_consent_version text not null,
  contact_consent_at timestamptz not null default now(),
  marketing_consent boolean not null default false,
  marketing_consent_version text,
  marketing_consent_at timestamptz,
  link_code text,
  utm jsonb not null default '{}',
  entry_path text,
  referrer text,
  visited_at timestamptz,
  origin_path text,
  first_origin jsonb not null default '{}',
  person_id uuid references public.people(id) on delete set null,
  new_contact boolean,
  needs_review boolean not null default false,
  crm_status text not null default 'pending' check (crm_status in ('pending','done','error')),
  crm_error text,
  crm_attempts int not null default 0,
  processed_at timestamptz,
  resubmissions int not null default 0,
  last_submitted_at timestamptz not null default now(),
  ip_hash text,
  created_at timestamptz not null default now(),
  unique (org_id, request_id),
  unique (org_id, dedupe_key)
);
create index site_submissions_campaign on public.site_submissions (campaign_id, created_at desc);
create index site_submissions_person on public.site_submissions (person_id, created_at desc);
create index site_submissions_errors on public.site_submissions (org_id, created_at desc) where crm_status <> 'done';

create table public.site_interests (
  org_id uuid not null,
  person_id uuid not null references public.people(id) on delete cascade,
  interest text not null check (interest in ('care','performance','academy_clinica','academy_gestao','parceria')),
  opportunity_id uuid references public.opportunities(id) on delete set null,
  first_campaign_id uuid references public.site_campaigns(id) on delete set null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (org_id, person_id, interest)
);

create table public.site_submission_opportunities (
  submission_id uuid not null references public.site_submissions(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  front text not null check (front in ('care','performance','academy','parceria')),
  created boolean not null default false,
  primary key (submission_id, opportunity_id)
);

-- ---------------------------------------------------------------- prova social administrável (só itens reais aparecem no site)
create table public.site_content (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  kind text not null check (kind in ('bio','testimonial','partner','press')),
  title text not null check (length(btrim(title)) between 2 and 160),
  subtitle text check (subtitle is null or length(subtitle) <= 200),
  body text check (body is null or length(body) <= 2000),
  url text check (url is null or url ~ '^https://'),
  image_url text check (image_url is null or image_url ~ '^(https://|/[^/])'),
  sponsored boolean not null default false,
  authorized boolean not null default false,
  authorization_note text check (authorization_note is null or length(authorization_note) <= 300),
  published boolean not null default false,
  position int not null default 0,
  published_on date,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not published or kind <> 'testimonial' or (authorized and length(btrim(coalesce(authorization_note, ''))) >= 5))
);
create trigger site_content_touch before update on public.site_content for each row execute function private.touch_updated_at();

create trigger audit_site_campaigns after insert or update or delete on public.site_campaigns
  for each row execute function private.audit_row('slug','status','capture_mode','name');
create trigger audit_site_content after insert or update or delete on public.site_content
  for each row execute function private.audit_row('kind','title','published','authorized','sponsored');

-- ---------------------------------------------------------------- RLS: leitura por papel; escrita só por função
alter table public.site_campaigns enable row level security;
alter table public.site_campaign_links enable row level security;
alter table public.site_metric_events enable row level security;
alter table public.site_submissions enable row level security;
alter table public.site_interests enable row level security;
alter table public.site_submission_opportunities enable row level security;
alter table public.site_content enable row level security;
revoke all on public.site_campaigns, public.site_campaign_links, public.site_metric_events, public.site_submissions,
  public.site_interests, public.site_submission_opportunities, public.site_content from anon, authenticated, public;
grant select on public.site_campaigns, public.site_campaign_links, public.site_metric_events, public.site_submissions,
  public.site_interests, public.site_submission_opportunities, public.site_content to authenticated;
create policy site_campaigns_read on public.site_campaigns for select to authenticated using (private.in_org(org_id) and private.can_edit_page_unit(unit_id));
create policy site_links_read on public.site_campaign_links for select to authenticated using (exists (select 1 from public.site_campaigns c where c.id = campaign_id));
create policy site_metrics_read on public.site_metric_events for select to authenticated using (exists (select 1 from public.site_campaigns c where c.id = campaign_id));
create policy site_submissions_read on public.site_submissions for select to authenticated using (private.in_org(org_id) and private.can_edit_page_unit(unit_id));
create policy site_interests_read on public.site_interests for select to authenticated using (private.in_org(org_id) and private.has_any_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[]));
create policy site_subopps_read on public.site_submission_opportunities for select to authenticated using (exists (select 1 from public.site_submissions s where s.id = submission_id));
create policy site_content_read on public.site_content for select to authenticated using (private.in_org(org_id) and private.has_any_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[]));

-- texto do consentimento promocional do site (inativo para o portal do paciente: só serve de registro do que foi aceito no site)
insert into public.consent_texts (kind, version, body, is_draft, active) values
  ('comunicacao_comercial', 'site-v1', 'MINUTA — aguardando revisão jurídica. Quero receber novidades e ofertas do HP Group por WhatsApp e e-mail. É opcional e posso cancelar quando quiser.', true, false)
  on conflict (kind, version) do nothing;

-- ---------------------------------------------------------------- CRM
create or replace function private.site_interest_label(p text) returns text language sql immutable set search_path = '' as $$
  select case p when 'care' then 'Atendimento domiciliar (HP Care)' when 'performance' then 'Acompanhamento esportivo (HP Performance)'
    when 'academy_clinica' then 'Formação em fisioterapia (HP Academy)' when 'academy_gestao' then 'Gestão e abertura de clínica (HP Academy)'
    when 'parceria' then 'Parceria profissional ou institucional' end
$$;

create or replace function private.site_detail_label(p_key text, p text) returns text language sql immutable set search_path = '' as $$
  select case p_key
    when 'modality' then case p when 'tenis' then 'Tênis' when 'beach_tennis' then 'Beach tennis' when 'corrida' then 'Corrida' when 'futebol' then 'Futebol'
      when 'musculacao' then 'Musculação' when 'lutas' then 'Lutas' when 'natacao' then 'Natação' when 'ciclismo' then 'Ciclismo' when 'outra' then 'Outra modalidade' end
    when 'academy_goal' then case p when 'atualizacao' then 'Atualização profissional' when 'especializar' then 'Aprofundar uma área de atuação'
      when 'abrir_clinica' then 'Abrir a própria clínica' when 'melhorar_gestao' then 'Melhorar a gestão de uma clínica' end
    when 'partnership_type' then case p when 'fisioterapeuta' then 'Sou fisioterapeuta' when 'academia_clube' then 'Academia ou clube'
      when 'centro_esportivo' then 'Centro esportivo' when 'empresa' then 'Empresa' when 'outra' then 'Outro tipo' end
    when 'care_for' then case p when 'mim' then 'Para a própria pessoa' when 'outra_pessoa' then 'Para outra pessoa' end
  end
$$;

create or replace function private.site_tag(p_org uuid, p_person uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tag uuid;
begin
  select id into v_tag from public.tags where org_id = p_org and lower(name) = lower(p_name) limit 1;
  if v_tag is null then
    insert into public.tags (org_id, name) values (p_org, p_name) on conflict (org_id, name) do update set name = excluded.name returning id into v_tag;
  end if;
  insert into public.person_tags (person_id, tag_id) values (p_person, v_tag) on conflict do nothing;
end $$;

/** Leva um envio ao CRM. Idempotente: pode rodar de novo (reenvio ou reprocessamento) sem duplicar contato, oportunidade, tarefa ou histórico. */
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
    'Interesses: ' || (select string_agg(private.site_interest_label(x), '; ') from unnest(s.interests) x),
    (select string_agg(private.site_detail_label(k, val), ' · ') from jsonb_each_text(s.details) as d(k, val)),
    case when s.city is not null then 'Local: ' || concat_ws('/', s.city, s.state_uf) end,
    'Origem: ' || v_origin || coalesce(' · ponto ' || s.link_code, '') || coalesce(' · veio de ' || s.referrer, ''),
    case when s.first_origin ? 'event' or s.first_origin ? 'entry_path' then 'Primeira origem: ' || concat_ws(' · ', s.first_origin ->> 'event', s.first_origin ->> 'entry_path', s.first_origin -> 'utm' ->> 'utm_source') end,
    'Autorização de contato: ' || s.contact_consent_version || ' · Comunicações promocionais: ' || case when s.marketing_consent then 'aceitas' else 'não autorizadas' end);

  -- uma oportunidade por frente; reaproveita a aberta da mesma frente
  foreach v_front in array array['care','performance','academy','parceria'] loop
    v_list := array(select x from unnest(s.interests) x where (case when x like 'academy%' then 'academy' else x end) = v_front);
    if cardinality(v_list) = 0 then continue; end if;
    v_kind := case v_front when 'care' then 'patients' when 'performance' then 'patients' when 'academy' then 'education'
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
        when 'academy' then 'HP Academy — ' || (select string_agg(case x when 'academy_clinica' then 'formação clínica' else 'gestão de clínica' end, ' e ' order by x) from unnest(v_list) x)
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

create or replace function private.site_try_process(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.site_process(p_id);
  exception when others then
    -- o bloco desfaz o que o CRM começou; o envio continua gravado para reprocessamento
    update public.site_submissions set crm_status = 'error', crm_error = left(sqlstate || ' ' || sqlerrm, 300), crm_attempts = crm_attempts + 1 where id = p_id;
    return 'error';
  end;
  update public.site_submissions set crm_attempts = crm_attempts + 1 where id = p_id;
  return 'done';
end $$;

-- ---------------------------------------------------------------- funções públicas (visitante)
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

  v_allowed := array['care','performance','academy_clinica','academy_gestao','parceria'];
  if c.id is not null and jsonb_typeof(c.settings -> 'interests') = 'array' and jsonb_array_length(c.settings -> 'interests') > 0 then
    v_allowed := array(select x from jsonb_array_elements_text(c.settings -> 'interests') x where x = any (v_allowed));
  end if;
  if jsonb_typeof(p -> 'interests') <> 'array' then raise exception 'Escolha pelo menos um interesse.'; end if;
  v_interests := array(select distinct x from jsonb_array_elements_text(p -> 'interests') x where x = any (v_allowed) order by x);
  if cardinality(v_interests) = 0 then raise exception 'Escolha pelo menos um interesse.'; end if;

  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then raise exception 'Informe seu nome.'; end if;
  if v_phone is null or length(v_phone) not between 12 and 13 then raise exception 'Informe um celular com DDD.'; end if;
  if v_email is not null and (length(v_email) > 160 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'E-mail inválido.'; end if;
  if v_email is null and (v_interests && array['academy_clinica','academy_gestao','parceria'] or coalesce(c.settings ->> 'require_email', '') = 'true') then
    raise exception 'Informe seu e-mail.';
  end if;
  if coalesce(c.settings ->> 'ask_city', 'true') <> 'false' or 'care' = any (v_interests) then
    if v_city is null or v_uf is null then raise exception 'Informe cidade e UF.'; end if;
  end if;
  if v_uf is not null and v_uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then raise exception 'UF inválida.'; end if;
  if v_consent is null then raise exception 'Autorização de contato ausente.'; end if;

  -- respostas condicionais: só chaves e valores conhecidos (sem texto livre, sem dado clínico)
  foreach k in array array['modality','academy_goal','partnership_type','care_for'] loop
    v := p -> 'details' ->> k;
    if v is null or private.site_detail_label(k, v) is null then continue; end if;
    if (k = 'modality' and not 'performance' = any (v_interests)) or (k = 'care_for' and not 'care' = any (v_interests))
       or (k = 'partnership_type' and not 'parceria' = any (v_interests)) or (k = 'academy_goal' and not v_interests && array['academy_clinica','academy_gestao']) then continue; end if;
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
      v_utm := v_utm || jsonb_strip_nulls(jsonb_build_object('utm_source', v_link.utm_source, 'utm_medium', v_link.utm_medium, 'utm_content', v_link.utm_content, 'utm_campaign', c.slug));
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
    if v_old.crm_status <> 'done' or not (v_interests <@ v_old.interests) or (v_marketing and not v_old.marketing_consent) then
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

create or replace function public.site_campaign_public(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.site_campaigns; v_state text;
begin
  select * into c from public.site_campaigns where slug = lower(btrim(coalesce(p_slug, '')))
    and org_id = (select id from public.organizations where slug = 'hp-group');
  if c.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if c.status = 'draft' then
    if private.current_org() = c.org_id and private.can_edit_page_unit(c.unit_id) then v_state := 'preview';
    else return jsonb_build_object('status', 'not_found'); end if;
  elsif c.status = 'closed' or (c.capture_mode = 'registration' and c.ends_on is not null and c.ends_on < (now() at time zone 'America/Sao_Paulo')::date) then
    return jsonb_build_object('status', 'closed', 'campaign', jsonb_build_object('slug', c.slug, 'name', c.name));
  else v_state := 'published';
  end if;
  return jsonb_build_object('status', v_state, 'campaign', jsonb_build_object(
    'slug', c.slug, 'name', c.name, 'capture_mode', c.capture_mode, 'starts_on', c.starts_on, 'ends_on', c.ends_on,
    'location', c.location, 'partner_name', c.partner_name, 'content', c.content,
    'settings', jsonb_strip_nulls(jsonb_build_object('interests', c.settings -> 'interests', 'require_email', c.settings -> 'require_email',
      'ask_city', c.settings -> 'ask_city', 'whatsapp_phone', c.settings -> 'whatsapp_phone', 'whatsapp_message', c.settings -> 'whatsapp_message'))));
end $$;

create or replace function public.site_track(p_slug text, p_kind text, p_session text, p_link text default null, p_utm jsonb default '{}',
  p_referrer text default null, p_path text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.site_campaigns; v_code text;
begin
  if p_kind not in ('visit','cta_click','form_start') or p_session is null or length(p_session) not between 8 and 64 then return; end if;
  select * into c from public.site_campaigns where slug = lower(coalesce(p_slug, '')) and status = 'published'
    and org_id = (select id from public.organizations where slug = 'hp-group');
  if c.id is null then return; end if;
  perform private.rate_limit('sitem:' || private.client_ip_hash(), interval '10 minutes', 600);
  if exists (select 1 from public.site_metric_events where campaign_id = c.id and session_id = p_session and kind = p_kind and at > now() - interval '30 minutes') then return; end if;
  select code into v_code from public.site_campaign_links where campaign_id = c.id and code = lower(btrim(coalesce(p_link, ''))) and active;
  insert into public.site_metric_events (org_id, campaign_id, kind, session_id, link_code, utm, entry_path, referrer)
    values (c.org_id, c.id, p_kind, p_session, v_code,
      private.mkt_clean_utm(case when jsonb_typeof(p_utm) = 'object' and length(p_utm::text) <= 1500 then p_utm else '{}'::jsonb end),
      private.mkt_clean_url(p_path), private.mkt_clean_url(p_referrer));
end $$;

create or replace function public.site_public_content() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'subtitle', subtitle, 'body', body, 'url', url,
           'image_url', image_url, 'sponsored', sponsored, 'published_on', published_on) order by kind, position, created_at), '[]'::jsonb)
  from public.site_content
  where published and org_id = (select id from public.organizations where slug = 'hp-group')
    and (kind <> 'testimonial' or authorized)
$$;

-- ---------------------------------------------------------------- administração
create or replace function private.site_safe_json(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p::text ~* '(javascript:|vbscript:|data:text/html|<script|<iframe|onerror\s*=|onload\s*=)' then raise exception 'conteúdo contém código não permitido'; end if;
end $$;

create or replace function private.site_load_campaign(p_id uuid) returns public.site_campaigns
language plpgsql stable security definer set search_path = '' as $$
declare c public.site_campaigns;
begin
  select * into c from public.site_campaigns where id = p_id;
  if c.id is null or c.org_id is distinct from private.current_org() or not private.can_edit_page_unit(c.unit_id) then
    raise exception 'sem permissão ou campanha inexistente' using errcode = '42501';
  end if;
  return c;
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

create or replace function public.site_campaign_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.site_campaigns; v_miss text[] := '{}';
begin
  c := private.site_load_campaign(p_id);
  if p_status not in ('draft','published','closed') then raise exception 'situação inválida'; end if;
  if p_status = 'published' then
    if coalesce(btrim(c.content ->> 'headline'), '') = '' then v_miss := v_miss || 'título da abertura'::text; end if;
    if coalesce(btrim(c.content ->> 'cta_label'), '') = '' then v_miss := v_miss || 'texto do botão'::text; end if;
    if coalesce(btrim(c.content ->> 'confirmation_text'), '') = '' then v_miss := v_miss || 'mensagem de confirmação'::text; end if;
    if jsonb_typeof(c.settings -> 'interests') is distinct from 'array' or jsonb_array_length(c.settings -> 'interests') = 0 then v_miss := v_miss || 'interesses do formulário'::text; end if;
    if c.capture_mode = 'registration' then
      if c.starts_on is null then v_miss := v_miss || 'data do evento'::text; end if;
      if c.location is null then v_miss := v_miss || 'local do evento'::text; end if;
    end if;
    if cardinality(v_miss) > 0 then raise exception 'Falta preencher: %', array_to_string(v_miss, ', '); end if;
  end if;
  update public.site_campaigns set status = p_status, published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end where id = p_id;
end $$;

create or replace function public.site_link_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.site_campaigns; l public.site_campaign_links; v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if v_id is not null then
    select * into l from public.site_campaign_links where id = v_id;
    if l.id is null then raise exception 'link inexistente'; end if;
    c := private.site_load_campaign(l.campaign_id);
    update public.site_campaign_links set label = btrim(coalesce(p ->> 'label', l.label)), active = coalesce((p ->> 'active')::boolean, l.active),
      kind = coalesce(p ->> 'kind', l.kind) where id = v_id;
    return v_id;
  end if;
  c := private.site_load_campaign((p ->> 'campaign_id')::uuid);
  insert into public.site_campaign_links (org_id, campaign_id, code, label, kind, utm_source, utm_medium, utm_content)
    values (c.org_id, c.id, lower(btrim(p ->> 'code')), btrim(p ->> 'label'), coalesce(p ->> 'kind', 'other'),
      nullif(btrim(coalesce(p ->> 'utm_source', '')), ''), nullif(btrim(coalesce(p ->> 'utm_medium', '')), ''), nullif(btrim(coalesce(p ->> 'utm_content', '')), ''))
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.site_content_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid := nullif(p ->> 'id', '')::uuid; x public.site_content;
begin
  if v_org is null or not private.has_org_role(array['manager','ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  perform private.site_safe_json(p);
  if v_id is not null then
    select * into x from public.site_content where id = v_id and org_id = v_org;
    if x.id is null then raise exception 'item inexistente'; end if;
  end if;
  x.kind := coalesce(p ->> 'kind', x.kind); x.title := btrim(coalesce(p ->> 'title', x.title));
  x.subtitle := case when p ? 'subtitle' then nullif(btrim(coalesce(p ->> 'subtitle', '')), '') else x.subtitle end;
  x.body := case when p ? 'body' then nullif(btrim(coalesce(p ->> 'body', '')), '') else x.body end;
  x.url := case when p ? 'url' then nullif(btrim(coalesce(p ->> 'url', '')), '') else x.url end;
  x.image_url := case when p ? 'image_url' then nullif(btrim(coalesce(p ->> 'image_url', '')), '') else x.image_url end;
  x.sponsored := coalesce((p ->> 'sponsored')::boolean, x.sponsored, false);
  x.authorized := coalesce((p ->> 'authorized')::boolean, x.authorized, false);
  x.authorization_note := case when p ? 'authorization_note' then nullif(btrim(coalesce(p ->> 'authorization_note', '')), '') else x.authorization_note end;
  x.published := coalesce((p ->> 'published')::boolean, x.published, false);
  x.position := coalesce((p ->> 'position')::int, x.position, 0);
  x.published_on := case when p ? 'published_on' then nullif(p ->> 'published_on', '')::date else x.published_on end;
  if x.published and x.kind = 'testimonial' and not (x.authorized and length(coalesce(x.authorization_note, '')) >= 5) then
    raise exception 'Depoimento só é publicado com autorização registrada (marque e descreva como foi autorizado).';
  end if;
  if v_id is null then
    insert into public.site_content (org_id, kind, title, subtitle, body, url, image_url, sponsored, authorized, authorization_note, published, position, published_on, created_by)
      values (v_org, x.kind, x.title, x.subtitle, x.body, x.url, x.image_url, x.sponsored, x.authorized, x.authorization_note, x.published, x.position, x.published_on, (select auth.uid()))
      returning id into v_id;
  else
    update public.site_content set kind = x.kind, title = x.title, subtitle = x.subtitle, body = x.body, url = x.url, image_url = x.image_url, sponsored = x.sponsored,
      authorized = x.authorized, authorization_note = x.authorization_note, published = x.published, position = x.position, published_on = x.published_on where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.site_submission_retry(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.site_submissions;
begin
  select * into s from public.site_submissions where id = p_id;
  if s.id is null or s.org_id is distinct from private.current_org() or not private.can_edit_page_unit(s.unit_id) then
    raise exception 'sem permissão ou envio inexistente' using errcode = '42501';
  end if;
  return private.site_try_process(p_id);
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

-- ---------------------------------------------------------------- privilégios
revoke all on function private.site_interest_label(text), private.site_detail_label(text, text), private.site_tag(uuid, uuid, text),
  private.site_process(uuid), private.site_try_process(uuid), private.site_safe_json(jsonb), private.site_load_campaign(uuid) from public, anon, authenticated;
revoke all on function public.site_lead_submit(jsonb), public.site_campaign_public(text), public.site_track(text, text, text, text, jsonb, text, text),
  public.site_public_content(), public.site_campaign_save(jsonb), public.site_campaign_set_status(uuid, text), public.site_link_save(jsonb),
  public.site_content_save(jsonb), public.site_submission_retry(uuid), public.site_campaign_metrics(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.site_lead_submit(jsonb), public.site_campaign_public(text), public.site_track(text, text, text, text, jsonb, text, text),
  public.site_public_content() to anon, authenticated;
grant execute on function public.site_campaign_save(jsonb), public.site_campaign_set_status(uuid, text), public.site_link_save(jsonb),
  public.site_content_save(jsonb), public.site_submission_retry(uuid), public.site_campaign_metrics(uuid, timestamptz, timestamptz) to authenticated;

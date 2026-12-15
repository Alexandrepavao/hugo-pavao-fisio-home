-- HP Group Hub — 227: Meta Growth (app "HP Growth"): token de servidor para a sincronização de campanhas, alcance diário, Lead Ads → CRM existente e área administrativa.
-- Ver docs/meta-growth.md.
--  · Nenhuma credencial é gravada no banco: token e segredo do app ficam nos Secrets das Edge Functions.
--  · Leads entram no CRM que já existe (people, person_contacts, opportunities, interactions, crm_tasks, tags, mkt_touches): não há CRM paralelo.
--  · Idempotência: um leadgen_id da Meta = uma linha na fila = no máximo um efeito no CRM.
--  · Nenhuma mensagem é enviada e nenhum consentimento promocional é criado automaticamente.

-- ---------------------------------------------------------------- conexão: como o token é obtido
alter table public.mkt_connections add column auth_mode text not null default 'oauth' check (auth_mode in ('oauth','server'));
comment on column public.mkt_connections.auth_mode is 'oauth = token do fluxo de autorização (criptografado em mkt_credentials); server = META_ACCESS_TOKEN nos Secrets (nada gravado no banco).';

-- ---------------------------------------------------------------- alcance: guardado por dia, NUNCA somado (alcance único diário não é aditivo)
alter table public.mkt_spend_daily add column reach bigint check (reach is null or reach >= 0);
alter table public.mkt_entity_daily add column reach bigint check (reach is null or reach >= 0);

-- mesma função da 106, acrescida do alcance diário
create or replace function public.mkt_ingest_metrics(p_run uuid, p_level text, p_rows jsonb, p_currency text, p_tz text, p_defs jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare r public.mkt_sync_runs; n int := 0;
begin
  select * into r from public.mkt_sync_runs where id = p_run and status = 'running'; if r.id is null or r.account_id is null then raise exception 'execução inválida'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'moeda ausente na resposta da plataforma'; end if;
  if p_level = 'campaign' then
    insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend, impressions, reach, link_clicks, clicks_all, reported_results, reported_actions, metric_defs, api_version, run_id, collected_at)
      select r.org_id, r.account_id, c.id, x.day, 'api', p_currency, p_tz, x.spend, x.impressions, x.reach, x.link_clicks, x.clicks_all, x.reported_results, x.reported_actions, p_defs, r.api_version, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(campaign_external_id text, day date, spend numeric, impressions bigint, reach bigint, link_clicks bigint, clicks_all bigint, reported_results numeric, reported_actions jsonb)
        join public.mkt_campaigns c on c.account_id = r.account_id and c.external_id = x.campaign_external_id
      on conflict (org_id, account_id, campaign_id, day, source) do update set spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach, link_clicks = excluded.link_clicks, clicks_all = excluded.clicks_all,
        reported_results = excluded.reported_results, reported_actions = excluded.reported_actions, metric_defs = excluded.metric_defs, currency = excluded.currency, tz = excluded.tz, api_version = excluded.api_version,
        run_id = excluded.run_id, collected_at = now();
  elsif p_level in ('adset','ad') then
    insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, reach, link_clicks, reported_results, run_id, collected_at)
      select r.org_id, r.account_id, p_level, c.id, case when p_level = 'adset' then s.id else a.adset_id end, case when p_level = 'ad' then a.id end, x.day, p_currency, x.spend, x.impressions, x.reach, x.link_clicks, x.reported_results, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(entity_external_id text, day date, spend numeric, impressions bigint, reach bigint, link_clicks bigint, reported_results numeric)
        left join public.mkt_adsets s on p_level = 'adset' and s.account_id = r.account_id and s.external_id = x.entity_external_id
        left join public.mkt_ads a on p_level = 'ad' and a.account_id = r.account_id and a.external_id = x.entity_external_id
        join public.mkt_campaigns c on c.id = coalesce(s.campaign_id, a.campaign_id)
       where (p_level = 'adset' and s.id is not null) or (p_level = 'ad' and a.id is not null)
      on conflict (account_id, level, coalesce(adset_id, ad_id), day) do update set spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach, link_clicks = excluded.link_clicks,
        reported_results = excluded.reported_results, currency = excluded.currency, run_id = excluded.run_id, collected_at = now();
  elsif p_level = 'breakdown' then
    insert into public.mkt_breakdown_daily (org_id, account_id, campaign_id, day, kind, value, currency, spend, impressions, link_clicks, run_id, collected_at)
      select r.org_id, r.account_id, c.id, x.day, x.kind, left(x.value, 60), p_currency, x.spend, x.impressions, x.link_clicks, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(campaign_external_id text, day date, kind text, value text, spend numeric, impressions bigint, link_clicks bigint)
        join public.mkt_campaigns c on c.account_id = r.account_id and c.external_id = x.campaign_external_id where x.kind in ('publisher_platform','platform_position','device')
      on conflict (account_id, campaign_id, day, kind, value) do update set spend = excluded.spend, impressions = excluded.impressions, link_clicks = excluded.link_clicks, currency = excluded.currency, run_id = excluded.run_id, collected_at = now();
  else raise exception 'nível inválido'; end if;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.mkt_ingest_metrics(uuid,text,jsonb,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.mkt_ingest_metrics(uuid,text,jsonb,text,text,jsonb) to service_role;

-- formulário nativo da Meta como origem de toque (entra no mesmo funil e na mesma atribuição dos formulários do site)
alter table public.mkt_touches drop constraint mkt_touches_kind_check;
alter table public.mkt_touches add constraint mkt_touches_kind_check check (kind in ('form','quiz','lead_ad'));

-- ---------------------------------------------------------------- configuração e estado (sem nenhum segredo)
create table public.meta_growth_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  lead_pipeline_id uuid references public.pipelines(id) on delete set null,   -- nulo = funil de pacientes
  lead_unit_id uuid references public.units(id) on delete set null,           -- nulo = primeira unidade
  tag_campaigns boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now()
);
create table public.meta_growth_state (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  status text not null default 'not_configured' check (status in ('not_configured','connected','auth_error','warnings')),
  app_id text, app_name text, account_id text, account_name text, page_id text, page_name text,
  checks jsonb not null default '[]'::jsonb check (jsonb_typeof(checks) = 'array'),   -- [{key,label,ok,message}] com mensagens já saneadas
  leads_ready boolean not null default false, webhook_subscribed boolean,
  checked_at timestamptz, checked_by uuid references auth.users(id) on delete set null,
  webhook_verified_at timestamptz, last_webhook_at timestamptz
);
create table public.meta_sync_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('connection_test','leads_backfill','leads_process')),
  status text not null default 'running' check (status in ('running','ok','partial','error')),
  found int not null default 0, created int not null default 0, duplicates int not null default 0, failed int not null default 0,
  error_code text, error_message text, requested_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(), finished_at timestamptz
);
create index meta_sync_runs_org on public.meta_sync_runs (org_id, started_at desc);

-- ---------------------------------------------------------------- fila e registro dos leads da Meta
create table public.meta_leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  leadgen_id text not null unique check (leadgen_id ~ '^[0-9]{5,30}$'),         -- identificador original da Meta (chave de idempotência)
  page_id text not null,
  form_id text, form_name text, ad_id text, ad_name text, adset_id text, adset_name text, campaign_id text, campaign_name text,
  platform text, is_organic boolean, lead_created_at timestamptz,
  received_via text not null default 'webhook' check (received_via in ('webhook','backfill')),
  status text not null default 'pending' check (status in ('pending','processing','done','failed','dead')),
  attempts int not null default 0, next_attempt_at timestamptz not null default now(), claimed_at timestamptz,
  last_error_code text, last_error text,
  outcome text check (outcome in ('created','attached')),                     -- oportunidade nova | registrado numa oportunidade aberta
  person_id uuid references public.people(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  consents jsonb not null default '[]'::jsonb,                                 -- caixas do formulário como a Meta informou: [{checkbox_key,is_checked}]
  received_at timestamptz not null default now(), processed_at timestamptz
);
create index meta_leads_queue on public.meta_leads (org_id, next_attempt_at) where status in ('pending','failed','processing');
create index meta_leads_recent on public.meta_leads (org_id, received_at desc);

alter table public.meta_growth_settings enable row level security;
alter table public.meta_growth_state enable row level security;
alter table public.meta_sync_runs enable row level security;
alter table public.meta_leads enable row level security;
create policy meta_growth_settings_admin_read on public.meta_growth_settings for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy meta_growth_state_admin_read on public.meta_growth_state for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy meta_sync_runs_admin_read on public.meta_sync_runs for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy meta_leads_admin_read on public.meta_leads for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.meta_growth_settings, public.meta_growth_state, public.meta_sync_runs, public.meta_leads from anon, authenticated, public;
grant select on public.meta_growth_settings, public.meta_growth_state, public.meta_sync_runs, public.meta_leads to authenticated;   -- quem lê é decidido pela RLS (administrador da organização)

-- ---------------------------------------------------------------- SERVICE ROLE: fila
-- p_rows: [{leadgen_id,page_id,form_id,ad_id,adset_id,created_time(epoch s ou ISO)}]. Repetidos são contados e ignorados.
create or replace function public.meta_lead_enqueue(p_org uuid, p_rows jsonb, p_via text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_new int := 0; v_dup int := 0; v_bad int := 0; v_id text; v_at timestamptz; v_n int;
begin
  if p_via not in ('webhook','backfill') then raise exception 'origem inválida'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'envie até 2000 leads'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := r ->> 'leadgen_id';
    if v_id is null or v_id !~ '^[0-9]{5,30}$' or coalesce(r ->> 'page_id', '') !~ '^[0-9]{5,30}$' then v_bad := v_bad + 1; continue; end if;
    begin
      v_at := case when coalesce(r ->> 'created_time', '') ~ '^[0-9]{9,11}$' then to_timestamp((r ->> 'created_time')::bigint) else nullif(r ->> 'created_time', '')::timestamptz end;
    exception when others then v_at := null; end;
    insert into public.meta_leads (org_id, leadgen_id, page_id, form_id, ad_id, adset_id, lead_created_at, received_via)
      values (p_org, v_id, r ->> 'page_id', left(r ->> 'form_id', 30), left(r ->> 'ad_id', 30), left(r ->> 'adset_id', 30), v_at, p_via)
      on conflict (leadgen_id) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 1 then v_new := v_new + 1; else v_dup := v_dup + 1; end if;
  end loop;
  if p_via = 'webhook' then
    insert into public.meta_growth_state (org_id, last_webhook_at) values (p_org, now()) on conflict (org_id) do update set last_webhook_at = now();
  end if;
  return jsonb_build_object('new', v_new, 'duplicates', v_dup, 'invalid', v_bad);
end $$;

-- reserva um lote (pendentes/falhos vencidos e reservas abandonadas há 10 min); concorrentes pulam linhas já reservadas
create or replace function public.meta_leads_claim(p_org uuid, p_limit int default 20) returns setof public.meta_leads language sql security definer set search_path = '' as $$
  update public.meta_leads m set status = 'processing', claimed_at = now(), attempts = m.attempts + 1
   where m.id in (select x.id from public.meta_leads x
                   where x.org_id = p_org and ((x.status in ('pending','failed') and x.next_attempt_at <= now()) or (x.status = 'processing' and x.claimed_at < now() - interval '10 minutes'))
                   order by x.next_attempt_at, x.received_at limit least(greatest(p_limit, 1), 100) for update skip locked)
  returning m.*
$$;

-- falha: espera exponencial (1, 2, 4 … min, até 6 h); depois de 8 tentativas (ou erro permanente) fica "dead" até o administrador reenviar.
-- p_release = true: devolve à fila sem contar a tentativa (ex.: limite de requisições).
create or replace function public.meta_lead_fail(p_id uuid, p_code text, p_message text, p_permanent boolean default false, p_release boolean default false) returns void language sql security definer set search_path = '' as $$
  update public.meta_leads set
    attempts = case when p_release then greatest(attempts - 1, 0) else attempts end,
    status = case when p_release then 'pending' when p_permanent or attempts >= 8 then 'dead' else 'failed' end,
    next_attempt_at = now() + case when p_release then interval '5 minutes' else make_interval(mins => least(360, power(2, greatest(attempts - 1, 0))::int)) end,
    claimed_at = null, last_error_code = left(p_code, 60), last_error = left(p_message, 300)
   where id = p_id and status <> 'done'
$$;

-- ---------------------------------------------------------------- SERVICE ROLE: lead → CRM existente (uma transação; repetir não cria nada)
-- p_lead: {full_name,email,phone,city,state,answers:[{label,value}],consents:[{checkbox_key,is_checked}],form_id,form_name,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,platform,is_organic,created_time}
create or replace function public.meta_lead_ingest(p_id uuid, p_lead jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.meta_leads; st public.meta_growth_settings; v_org uuid; v_unit uuid; v_pipe uuid; v_stage uuid; v_owner uuid; v_opp uuid; v_person uuid; v_entity record;
  v_name text; v_email text; v_phone text; v_phone_raw text; v_city text; v_uf text; v_sim numeric; v_shared boolean := false; v_review boolean := false; v_new_opp boolean := false;
  v_at timestamptz; v_form_id text; v_form text; v_ad_id text; v_ad text; v_adset_id text; v_adset text; v_camp_id text; v_camp text; v_platform text; v_organic boolean;
  v_answers text; v_consents jsonb; v_consent_text text; v_summary text; v_utm jsonb; v_tag uuid;
begin
  select * into m from public.meta_leads where id = p_id for update;
  if m.id is null then raise exception 'lead não encontrado'; end if;
  if m.status = 'done' then return jsonb_build_object('status', 'done', 'duplicate', true, 'person_id', m.person_id, 'opportunity_id', m.opportunity_id); end if;
  v_org := m.org_id;
  perform private.mkt_seed_defaults(v_org);
  select * into st from public.meta_growth_settings where org_id = v_org;

  v_name := nullif(btrim(regexp_replace(left(coalesce(p_lead ->> 'full_name', ''), 120), '[[:cntrl:]<>]', '', 'g')), '');
  if v_name is not null and length(v_name) < 2 then v_name := null; end if;
  v_email := nullif(lower(btrim(coalesce(p_lead ->> 'email', ''))), '');
  if v_email is not null and (length(v_email) > 160 or v_email !~* '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$') then v_email := null; end if;
  v_phone_raw := nullif(left(btrim(coalesce(p_lead ->> 'phone', '')), 40), '');
  v_phone := private.norm_phone(v_phone_raw);
  if v_phone is not null and length(v_phone) not between 10 and 15 then v_phone := null; v_phone_raw := null; end if;
  v_city := nullif(left(btrim(coalesce(p_lead ->> 'city', '')), 80), '');
  v_uf := upper(btrim(coalesce(p_lead ->> 'state', ''))); if v_uf !~ '^[A-Z]{2}$' then v_uf := null; end if;

  v_form_id := coalesce(nullif(p_lead ->> 'form_id', ''), m.form_id);
  v_form := nullif(left(btrim(coalesce(p_lead ->> 'form_name', '')), 120), '');
  v_ad_id := coalesce(nullif(p_lead ->> 'ad_id', ''), m.ad_id);
  v_ad := nullif(left(btrim(coalesce(p_lead ->> 'ad_name', '')), 120), '');
  v_adset_id := coalesce(nullif(p_lead ->> 'adset_id', ''), m.adset_id);
  v_adset := nullif(left(btrim(coalesce(p_lead ->> 'adset_name', '')), 120), '');
  v_camp_id := nullif(p_lead ->> 'campaign_id', '');
  v_camp := nullif(left(btrim(coalesce(p_lead ->> 'campaign_name', '')), 120), '');
  -- completa campanha/conjunto pelos dados já sincronizados da conta (a Meta só devolve esses campos com permissões extras)
  if v_ad_id is not null and (v_camp_id is null or v_camp is null or v_adset_id is null) then
    select a.name ad_name, s.external_id adset_ext, s.name adset_name, c.external_id camp_ext, c.name camp_name into v_entity
      from public.mkt_ads a join public.mkt_campaigns c on c.id = a.campaign_id left join public.mkt_adsets s on s.id = a.adset_id
     where a.org_id = v_org and a.external_id = v_ad_id limit 1;
    if found then
      v_ad := coalesce(v_ad, v_entity.ad_name); v_adset_id := coalesce(v_adset_id, v_entity.adset_ext); v_adset := coalesce(v_adset, v_entity.adset_name);
      v_camp_id := coalesce(v_camp_id, v_entity.camp_ext); v_camp := coalesce(v_camp, v_entity.camp_name);
    end if;
  end if;
  v_platform := case lower(coalesce(p_lead ->> 'platform', '')) when 'ig' then 'instagram' when 'instagram' then 'instagram' when 'fb' then 'facebook' when 'facebook' then 'facebook' else 'meta' end;
  v_organic := coalesce((p_lead ->> 'is_organic')::boolean, false);
  begin
    v_at := case when coalesce(p_lead ->> 'created_time', '') ~ '^[0-9]{9,11}$' then to_timestamp((p_lead ->> 'created_time')::bigint) else nullif(p_lead ->> 'created_time', '')::timestamptz end;
  exception when others then v_at := null; end;
  v_at := least(coalesce(v_at, m.lead_created_at, m.received_at), now());

  select coalesce(jsonb_agg(jsonb_build_object('checkbox_key', left(c ->> 'checkbox_key', 120), 'is_checked', lower(coalesce(c ->> 'is_checked', '')) in ('true','1'))), '[]') into v_consents
    from jsonb_array_elements(case when jsonb_typeof(p_lead -> 'consents') = 'array' then p_lead -> 'consents' else '[]'::jsonb end) c;
  select string_agg(left(a ->> 'label', 120) || ': ' || left(a ->> 'value', 300), E'\n') into v_answers
    from jsonb_array_elements(case when jsonb_typeof(p_lead -> 'answers') = 'array' then p_lead -> 'answers' else '[]'::jsonb end) a
   where coalesce(a ->> 'value', '') <> '';

  -- contato: mesma regra de reaproveitamento das entradas públicas (contato igual + nome parecido)
  if v_email is not null or v_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended('meta_lead:' || coalesce(v_email, v_phone), 0));
    select p.id, extensions.similarity(lower(p.full_name), lower(coalesce(v_name, p.full_name))) into v_person, v_sim
      from public.people p join public.person_contacts c on c.person_id = p.id
     where p.org_id = v_org and p.merged_into_id is null
       and ((c.type = 'email' and c.normalized = v_email) or (c.type in ('phone','whatsapp') and c.normalized = v_phone))
     order by 2 desc limit 1;
    if v_person is not null and v_sim < 0.5 then v_person := null; v_shared := true; v_review := true; end if;
  end if;

  v_unit := coalesce(st.lead_unit_id, (select id from public.units where org_id = v_org order by created_at limit 1));
  if v_person is null then
    insert into public.people (org_id, unit_id, full_name, city, state_uf) values (v_org, v_unit, coalesce(v_name, 'Lead Meta ' || right(m.leadgen_id, 6)), v_city, v_uf) returning id into v_person;
    if v_email is not null then insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'email', v_email, true, v_shared); end if;
    if v_phone is not null then insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'phone', v_phone_raw, true, v_shared); end if;
  end if;
  insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;

  v_pipe := coalesce((select id from public.pipelines where id = st.lead_pipeline_id and org_id = v_org and active),
                     (select id from public.pipelines where org_id = v_org and kind = 'patients' and active order by created_at limit 1));
  if v_pipe is null then raise exception 'funil de destino não configurado'; end if;

  v_utm := jsonb_strip_nulls(jsonb_build_object('utm_source', v_platform, 'utm_medium', case when v_organic then 'organic' else 'paid_social' end, 'utm_campaign', v_camp,
    'hp_campaign_id', case when not v_organic then v_camp_id end, 'hp_adset_id', case when not v_organic then v_adset_id end, 'hp_ad_id', case when not v_organic then v_ad_id end));

  select o.id, o.owner_user_id into v_opp, v_owner from public.opportunities o
   where o.org_id = v_org and o.pipeline_id = v_pipe and o.status = 'open' and o.person_id = v_person order by o.created_at desc limit 1;
  if v_opp is null then
    select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
    if v_stage is null then raise exception 'funil sem etapas'; end if;
    v_owner := private.pick_owner(v_org, v_unit);
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, owner_user_id, title, source, campaign, utm, created_at)
      values (v_org, v_unit, v_person, v_pipe, v_stage, v_owner, left('Meta Ads — ' || coalesce(v_form, 'formulário') || ' — ' || (select full_name from public.people where id = v_person), 200),
              'Meta Ads', v_camp, v_utm, v_at)
      returning id into v_opp;
    v_new_opp := true;
  end if;

  select string_agg((c ->> 'checkbox_key') || ': ' || case when (c ->> 'is_checked')::boolean then 'marcada' else 'não marcada' end, '; ') into v_consent_text from jsonb_array_elements(v_consents) c;
  v_summary := concat_ws(E'\n',
    'Lead recebido pela Meta (Meta Ads)' || case when v_organic then ' · orgânico' else '' end,
    'Formulário: ' || coalesce(v_form, v_form_id),
    nullif(concat_ws(' · ', 'Campanha: ' || coalesce(v_camp, v_camp_id), 'Conjunto: ' || coalesce(v_adset, v_adset_id), 'Anúncio: ' || coalesce(v_ad, v_ad_id)), ''),
    'Criado na Meta em: ' || to_char(v_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
    'Identificadores: lead ' || m.leadgen_id || ' · Página ' || m.page_id,
    left(v_answers, 2000),
    'Caixas de consentimento do formulário: ' || coalesce(left(v_consent_text, 500), 'nenhuma informada pela Meta') || '. Não autoriza, por si, comunicação promocional.');
  insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary) values (v_org, v_person, v_unit, v_opp, 'system', v_summary);

  if v_new_opp then
    insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
      values (v_org, v_unit, v_opp, v_person, v_owner, 'first_contact', left('Responder lead da Meta — ' || (select full_name from public.people where id = v_person), 200), now() + interval '1 day', 'meta:' || v_opp)
      on conflict do nothing;
  end if;
  if v_review then
    insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, dedupe_key)
      values (v_org, v_unit, v_opp, v_person, v_owner, 'dedupe_review', 'Revisar possível duplicidade — lead da Meta', 'dedupe-meta:' || v_opp)
      on conflict do nothing;
  end if;

  if coalesce(st.tag_campaigns, true) and v_camp is not null then
    insert into public.tags (org_id, name) values (v_org, left('Meta: ' || v_camp, 60)) on conflict (org_id, name) do nothing;
    select id into v_tag from public.tags where org_id = v_org and name = left('Meta: ' || v_camp, 60);
    insert into public.person_tags (person_id, tag_id) values (v_person, v_tag) on conflict do nothing;
  end if;

  -- origem no funil de Marketing (a atribuição da oportunidade nova é calculada no commit, como nos formulários do site)
  perform private.mkt_touch_upsert(v_org, v_unit, v_person, v_opp, v_at, 'lead_ad', 'lead_ad:' || coalesce(v_form_id, 'desconhecido'), m.id, v_utm, null, null);

  update public.meta_leads set status = 'done', processed_at = now(), claimed_at = null, last_error = null, last_error_code = null, outcome = case when v_new_opp then 'created' else 'attached' end,
    person_id = v_person, opportunity_id = v_opp, consents = v_consents, form_id = v_form_id, form_name = v_form, ad_id = v_ad_id, ad_name = v_ad, adset_id = v_adset_id, adset_name = v_adset,
    campaign_id = v_camp_id, campaign_name = v_camp, platform = v_platform, is_organic = v_organic, lead_created_at = v_at where id = m.id;
  return jsonb_build_object('status', 'done', 'duplicate', false, 'person_id', v_person, 'opportunity_id', v_opp, 'outcome', case when v_new_opp then 'created' else 'attached' end);
end $$;

-- ---------------------------------------------------------------- SERVICE ROLE: estado, histórico e conexão com token de servidor
create or replace function public.meta_growth_state_save(p_org uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.meta_growth_state (org_id) values (p_org) on conflict do nothing;
  update public.meta_growth_state set
    status = coalesce(p ->> 'status', status),
    app_id = case when p ? 'app_id' then p ->> 'app_id' else app_id end, app_name = case when p ? 'app_name' then left(p ->> 'app_name', 120) else app_name end,
    account_id = case when p ? 'account_id' then p ->> 'account_id' else account_id end, account_name = case when p ? 'account_name' then left(p ->> 'account_name', 120) else account_name end,
    page_id = case when p ? 'page_id' then p ->> 'page_id' else page_id end, page_name = case when p ? 'page_name' then left(p ->> 'page_name', 120) else page_name end,
    checks = case when p ? 'checks' then p -> 'checks' else checks end,
    leads_ready = case when p ? 'leads_ready' then (p ->> 'leads_ready')::boolean else leads_ready end,
    webhook_subscribed = case when p ? 'webhook_subscribed' then (p ->> 'webhook_subscribed')::boolean else webhook_subscribed end,
    checked_at = case when p ? 'checks' then now() else checked_at end,
    checked_by = case when p ? 'checked_by' then (p ->> 'checked_by')::uuid else checked_by end,
    webhook_verified_at = case when p ? 'webhook_verified' then now() else webhook_verified_at end
   where org_id = p_org;
end $$;

create or replace function public.meta_run_start(p_org uuid, p_kind text, p_user uuid) returns uuid language sql security definer set search_path = '' as $$
  insert into public.meta_sync_runs (org_id, kind, requested_by) values (p_org, p_kind, p_user) returning id
$$;
create or replace function public.meta_run_finish(p_run uuid, p_status text, p_found int, p_created int, p_duplicates int, p_failed int, p_code text, p_message text) returns void language sql security definer set search_path = '' as $$
  update public.meta_sync_runs set status = p_status, found = coalesce(p_found, 0), created = coalesce(p_created, 0), duplicates = coalesce(p_duplicates, 0), failed = coalesce(p_failed, 0),
    error_code = left(p_code, 60), error_message = left(p_message, 400), finished_at = now() where id = p_run
$$;

-- conexão Meta da organização em modo "token do servidor": habilita, registra e passa a acompanhar SOMENTE a conta configurada em META_AD_ACCOUNT_ID
create or replace function public.meta_growth_connect(p_org uuid, p_user uuid, p_account jsonb, p_version text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_conn uuid; v_acc uuid; v_ext text := p_account ->> 'external_id';
begin
  if coalesce(v_ext, '') !~ '^act_[0-9]{5,30}$' then raise exception 'conta de anúncios inválida'; end if;
  perform private.mkt_seed_defaults(p_org);
  update public.mkt_connections set enabled = true, status = 'active', auth_mode = 'server', api_version = p_version, provider_user_label = 'Token do servidor (Meta Growth)', granted_scopes = '{ads_read}',
    token_expires_at = null, last_error = null, last_error_at = null, connected_by = p_user, connected_at = coalesce(connected_at, now()), disconnected_at = null
   where org_id = p_org and platform = 'meta' returning id into v_conn;
  -- o que a Meta não informar desta vez mantém o valor já conhecido (moeda e fuso da conta nunca são apagados)
  perform public.mkt_accounts_upsert(v_conn, jsonb_build_array(
    coalesce((select jsonb_strip_nulls(jsonb_build_object('name', name, 'currency', currency, 'timezone', timezone, 'status', platform_status)) from public.mkt_ad_accounts where org_id = p_org and platform = 'meta' and external_id = v_ext), '{}'::jsonb)
    || jsonb_strip_nulls(p_account)));
  select id into v_acc from public.mkt_ad_accounts where org_id = p_org and platform = 'meta' and external_id = v_ext;
  update public.mkt_ad_accounts set selected = false where connection_id = v_conn and id <> v_acc and selected;
  begin
    update public.mkt_ad_accounts set selected = true, selected_by = p_user, selected_at = coalesce(selected_at, now()) where id = v_acc;
  exception when unique_violation then raise exception 'esta conta de anúncios já está vinculada a outra organização';
  end;
  return v_acc;
end $$;

-- ---------------------------------------------------------------- ADMINISTRADOR: visão geral, preferências, reenvio e métricas
create or replace function public.meta_growth_overview() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  return jsonb_build_object(
    'state', (select to_jsonb(s) - 'org_id' - 'checked_by' from public.meta_growth_state s where org_id = v_org),
    'settings', jsonb_build_object('lead_pipeline_id', (select lead_pipeline_id from public.meta_growth_settings where org_id = v_org),
        'lead_unit_id', (select lead_unit_id from public.meta_growth_settings where org_id = v_org), 'tag_campaigns', coalesce((select tag_campaigns from public.meta_growth_settings where org_id = v_org), true)),
    'pipelines', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind) order by name), '[]') from public.pipelines where org_id = v_org and active),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from public.units where org_id = v_org),
    'connection', (select jsonb_build_object('status', c.status, 'auth_mode', c.auth_mode, 'enabled', c.enabled, 'last_sync_at', c.last_sync_at, 'last_ok_at', c.last_ok_at, 'last_error', c.last_error) from public.mkt_connections c where c.org_id = v_org and c.platform = 'meta'),
    'accounts_selected', (select count(*) from public.mkt_ad_accounts where org_id = v_org and platform = 'meta' and origin = 'api' and selected),
    'metric_days', (select count(*) from public.mkt_day_status d join public.mkt_ad_accounts a on a.id = d.account_id where d.org_id = v_org and a.platform = 'meta' and d.status = 'ok'),
    'leads', (select jsonb_build_object('pending', count(*) filter (where status in ('pending','processing')), 'failed', count(*) filter (where status = 'failed'), 'dead', count(*) filter (where status = 'dead'),
        'done', count(*) filter (where status = 'done'), 'last_received_at', max(received_at)) from public.meta_leads where org_id = v_org),
    'recent_leads', (select coalesce(jsonb_agg(to_jsonb(x) order by x.received_at desc), '[]') from (select id, leadgen_id, form_name, form_id, campaign_name, campaign_id, status, outcome, attempts, received_via,
        last_error_code, last_error, lead_created_at, received_at, person_id, next_attempt_at from public.meta_leads where org_id = v_org order by received_at desc limit 30) x),
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) order by r.started_at desc), '[]') from (
        (select x.id, x.kind, x.status, x.started_at, x.finished_at, x.found, x.created, x.duplicates, x.failed, x.error_message from public.meta_sync_runs x where x.org_id = v_org order by x.started_at desc limit 20)
        union all
        (select s.id, 'ads_' || s.kind, s.status, s.started_at, s.finished_at, s.rows_written, 0, 0, 0, s.error_message from public.mkt_sync_runs s join public.mkt_connections c on c.id = s.connection_id
           where s.org_id = v_org and c.platform = 'meta' order by s.started_at desc limit 20)
        order by started_at desc limit 25) r));
end $$;

create or replace function public.meta_growth_settings_set(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_pipe uuid; v_unit uuid;
begin
  insert into public.meta_growth_settings (org_id) values (v_org) on conflict do nothing;
  if p ? 'lead_pipeline_id' then
    v_pipe := nullif(p ->> 'lead_pipeline_id', '')::uuid;
    if v_pipe is not null and not exists (select 1 from public.pipelines where id = v_pipe and org_id = v_org and active) then raise exception 'funil inválido'; end if;
    update public.meta_growth_settings set lead_pipeline_id = v_pipe where org_id = v_org;
  end if;
  if p ? 'lead_unit_id' then
    v_unit := nullif(p ->> 'lead_unit_id', '')::uuid;
    if v_unit is not null and not exists (select 1 from public.units where id = v_unit and org_id = v_org) then raise exception 'unidade inválida'; end if;
    update public.meta_growth_settings set lead_unit_id = v_unit where org_id = v_org;
  end if;
  if p ? 'tag_campaigns' then update public.meta_growth_settings set tag_campaigns = (p ->> 'tag_campaigns')::boolean where org_id = v_org; end if;
  update public.meta_growth_settings set updated_by = (select auth.uid()), updated_at = now() where org_id = v_org;
end $$;

-- reenvio manual: um lead (p_id) ou todos os falhos/esgotados (nulo)
create or replace function public.meta_lead_retry(p_id uuid default null) returns int language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); n int;
begin
  update public.meta_leads set status = 'pending', attempts = 0, next_attempt_at = now(), claimed_at = null
   where org_id = v_org and status in ('failed','dead') and (p_id is null or id = p_id);
  get diagnostics n = row_count; return n;
end $$;

-- métricas por período, campanha, situação e nível. Somas só dentro da mesma moeda; alcance só quando o período é de UM dia (não é aditivo).
create or replace function public.meta_growth_metrics(p_from date, p_to date, p_level text default 'campaign', p_campaign uuid default null, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_rows jsonb; v_totals jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 540 then raise exception 'período inválido'; end if;
  if p_level not in ('campaign','adset','ad') then raise exception 'nível inválido'; end if;
  with f as (
    select c.id entity_id, c.external_id, c.name, c.name campaign_name, c.id campaign_uuid, c.platform_status status, d.account_id, d.currency, d.day, d.spend, d.impressions, d.reach, d.link_clicks, d.reported_results, d.collected_at
      from public.mkt_spend_daily d join public.mkt_campaigns c on c.id = d.campaign_id
     where p_level = 'campaign' and d.org_id = v_org and d.source = 'api' and d.resolution = 'active' and d.day between p_from and p_to
    union all
    select coalesce(a.id, s.id), coalesce(a.external_id, s.external_id), coalesce(a.name, s.name), c.name, c.id, coalesce(a.platform_status, s.platform_status), d.account_id, d.currency, d.day, d.spend, d.impressions, d.reach, d.link_clicks, d.reported_results, d.collected_at
      from public.mkt_entity_daily d join public.mkt_campaigns c on c.id = d.campaign_id
      left join public.mkt_ads a on p_level = 'ad' and a.id = d.ad_id left join public.mkt_adsets s on p_level = 'adset' and s.id = d.adset_id
     where p_level <> 'campaign' and d.org_id = v_org and d.level = p_level and d.day between p_from and p_to
  ), m as (
    select f.* , ac.name account_name, ac.external_id account_external_id, ac.timezone from f join public.mkt_ad_accounts ac on ac.id = f.account_id
     where ac.platform = 'meta' and (p_campaign is null or f.campaign_uuid = p_campaign) and (p_status is null or p_status = '' or f.status = p_status)
  ), g as (
    select entity_id, external_id, name, campaign_name, status, account_name, account_external_id, timezone, currency,
           sum(spend) spend, sum(impressions) impressions, sum(link_clicks) clicks, sum(reported_results) leads,
           case when p_from = p_to then max(reach) end reach,
           sum(spend) filter (where impressions is not null) spend_i, sum(spend) filter (where link_clicks is not null) spend_c,
           sum(link_clicks) filter (where impressions is not null) clicks_i, max(collected_at) collected_at
      from m group by 1,2,3,4,5,6,7,8,9
  ), t as (
    select currency, sum(spend) spend, sum(impressions) impressions, sum(clicks) clicks, sum(leads) leads, sum(spend_i) spend_i, sum(spend_c) spend_c, sum(clicks_i) clicks_i from g group by currency
  )
  select (select coalesce(jsonb_agg(jsonb_build_object('id', entity_id, 'external_id', external_id, 'name', name, 'campaign', campaign_name, 'status', status, 'account', account_name, 'account_id', account_external_id,
            'timezone', timezone, 'currency', currency, 'spend', spend, 'impressions', impressions, 'reach', reach, 'clicks', clicks, 'leads', leads,
            'ctr', round(clicks_i::numeric * 100 / nullif(impressions, 0), 4), 'cpc', round(spend_c / nullif(clicks, 0), 4), 'cpm', round(spend_i * 1000 / nullif(impressions, 0), 4), 'collected_at', collected_at)
            order by spend desc nulls last, name), '[]') from g),
         (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'spend', spend, 'impressions', impressions, 'clicks', clicks, 'leads', leads,
            'ctr', round(clicks_i::numeric * 100 / nullif(impressions, 0), 4), 'cpc', round(spend_c / nullif(clicks, 0), 4), 'cpm', round(spend_i * 1000 / nullif(impressions, 0), 4)) order by currency), '[]') from t)
    into v_rows, v_totals;
  return jsonb_build_object('level', p_level, 'from', p_from, 'to', p_to, 'rows', v_rows, 'totals', v_totals,
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name), '[]') from public.mkt_campaigns c join public.mkt_ad_accounts a on a.id = c.account_id where c.org_id = v_org and c.origin = 'api' and a.platform = 'meta'),
    'statuses', (select coalesce(jsonb_agg(distinct x.s order by x.s), '[]') from (
        select c.platform_status s from public.mkt_campaigns c join public.mkt_ad_accounts a on a.id = c.account_id where c.org_id = v_org and a.platform = 'meta' and p_level = 'campaign'
        union all select s.platform_status from public.mkt_adsets s where s.org_id = v_org and p_level = 'adset'
        union all select a.platform_status from public.mkt_ads a where a.org_id = v_org and p_level = 'ad') x where x.s is not null),
    'coverage', (select jsonb_build_object('ok_days', count(distinct d.day) filter (where d.status = 'ok'), 'failed_days', count(distinct d.day) filter (where d.status = 'failed'), 'expected_days', p_to - p_from + 1)
        from public.mkt_day_status d join public.mkt_ad_accounts a on a.id = d.account_id where d.org_id = v_org and a.platform = 'meta' and a.selected and d.day between p_from and p_to));
end $$;

-- ---------------------------------------------------------------- privilégios
do $$ declare f text; begin
  foreach f in array array['meta_growth_overview()','meta_growth_settings_set(jsonb)','meta_lead_retry(uuid)','meta_growth_metrics(date,date,text,uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['meta_lead_enqueue(uuid,jsonb,text)','meta_leads_claim(uuid,int)','meta_lead_fail(uuid,text,text,boolean,boolean)','meta_lead_ingest(uuid,jsonb)','meta_growth_state_save(uuid,jsonb)',
    'meta_run_start(uuid,text,uuid)','meta_run_finish(uuid,text,int,int,int,int,text,text)','meta_growth_connect(uuid,uuid,jsonb,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- retentativas: a cada 5 min, só se houver lead vencido e o Vault estiver configurado
create or replace function private.meta_leads_tick() returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.meta_leads where (status in ('pending','failed') and next_attempt_at <= now()) or (status = 'processing' and claimed_at < now() - interval '10 minutes')) then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'meta_leads_process_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'marketing_sync_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', v_secret), body := '{}'::jsonb, timeout_milliseconds := 5000);
end $$;
revoke all on function private.meta_leads_tick() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'meta-leads-retry') then perform cron.unschedule('meta-leads-retry'); end if;
  perform cron.schedule('meta-leads-retry', '*/5 * * * *', 'select private.meta_leads_tick()');
end $$;

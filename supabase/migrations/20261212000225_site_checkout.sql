-- HP Group Hub — 225: checkout automático da InfinitePay para a condição do evento. Só acrescenta.
-- O valor e a InfiniteTag ficam no cadastro da campanha (nunca vêm do navegador); a função `site-checkout` cria o pagamento
-- e só marca como pago depois de a própria InfinitePay confirmar. Não ativa paciente nem registra venda: avisa a equipe.

create table public.site_checkout_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid references public.units(id) on delete restrict,
  campaign_id uuid not null references public.site_campaigns(id) on delete restrict,
  submission_id uuid not null references public.site_submissions(id) on delete restrict,
  amount_cents integer not null check (amount_cents between 100 and 2000000),
  handle text not null,
  description text not null,
  status text not null default 'pending' check (status in ('pending','paid')),
  checkout_url text check (checkout_url ~ '^https://'),
  transaction_nsu text,
  invoice_slug text,
  capture_method text,
  paid_amount_cents integer,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index site_checkout_orders_open on public.site_checkout_orders (submission_id, amount_cents, handle) where status = 'pending';
create index site_checkout_orders_campaign on public.site_checkout_orders (campaign_id, created_at desc);
alter table public.site_checkout_orders enable row level security;
create policy site_checkout_orders_read on public.site_checkout_orders for select to authenticated using (private.in_org(org_id) and private.can_edit_page_unit(unit_id));
revoke all on public.site_checkout_orders from anon, authenticated;
grant select on public.site_checkout_orders to authenticated;
create trigger audit_site_checkout_orders after insert or update or delete on public.site_checkout_orders for each row execute function private.audit_row();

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
  insert into public.site_checkout_orders (org_id, unit_id, campaign_id, submission_id, amount_cents, handle, description)
    values (s.org_id, s.unit_id, c.id, s.id, v_cents, v_handle,
      left('HP' || coalesce(' · ' || nullif(c.content ->> 'offer_sessions', '') || ' sessões', '') || ' · ' || c.name, 100))
    on conflict do nothing;
  select * into o from public.site_checkout_orders where submission_id = s.id and amount_cents = v_cents and handle = v_handle order by (status = 'paid') desc, created_at desc limit 1;
  return jsonb_build_object('status', o.status, 'order', o.id, 'handle', o.handle, 'amount_cents', o.amount_cents, 'description', o.description, 'checkout_url', o.checkout_url);
end $$;

-- dados do pedido para conferir um aviso de pagamento
create or replace function public.site_checkout_context(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('status', o.status, 'handle', o.handle, 'amount_cents', o.amount_cents) from public.site_checkout_orders o where o.id = p_order),
    jsonb_build_object('status', 'not_found'));
$$;

create or replace function public.site_checkout_attach(p_order uuid, p_url text) returns void
language sql security definer set search_path = '' as $$
  update public.site_checkout_orders set checkout_url = p_url where id = p_order and status = 'pending' and p_url ~ '^https://';
$$;

-- chamada só depois de a InfinitePay confirmar (payment_check); repetir o aviso não repete o registro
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
  select * into v_old from public.site_submissions where org_id = v_org and (request_id = v_request or dedupe_key = v_key) order by (request_id = v_request) desc limit 1;
  if v_old.id is not null then
    update public.site_submissions set
        interests = array(select distinct x from unnest(v_old.interests || v_interests) x order by x),
        details = v_old.details || v_details,
        marketing_consent = v_old.marketing_consent or v_marketing,
        marketing_consent_version = coalesce(v_old.marketing_consent_version, case when v_marketing then 'site-v1' end),
        marketing_consent_at = coalesce(v_old.marketing_consent_at, case when v_marketing then now() end),
        resubmissions = v_old.resubmissions + 1, last_submitted_at = now(),
        request_id = coalesce(v_request, v_old.request_id)   -- o pagamento é pedido com o identificador do último envio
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
  if coalesce(v_content ->> 'checkout_handle', '') <> '' and v_content ->> 'checkout_handle' !~ '^[a-z0-9][a-z0-9._-]{2,59}$' then
    raise exception 'InfiniteTag: informe o nome da conta, sem o $';
  end if;
  if v_content ? 'checkout_cents' and (jsonb_typeof(v_content -> 'checkout_cents') <> 'number' or (v_content ->> 'checkout_cents') !~ '^[0-9]+$' or (v_content ->> 'checkout_cents')::numeric not between 100 and 2000000) then
    raise exception 'Valor do pagamento online: entre R$ 1,00 e R$ 20.000,00';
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

revoke all on function public.site_lead_submit(jsonb) from public, anon, authenticated;
grant execute on function public.site_lead_submit(jsonb) to anon, authenticated;
revoke all on function public.site_campaign_save(jsonb) from public, anon, authenticated;
grant execute on function public.site_campaign_save(jsonb) to authenticated;
revoke all on function public.site_checkout_order(uuid), public.site_checkout_context(uuid), public.site_checkout_attach(uuid, text),
  public.site_checkout_confirm(uuid, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.site_checkout_order(uuid), public.site_checkout_context(uuid), public.site_checkout_attach(uuid, text),
  public.site_checkout_confirm(uuid, text, text, integer, integer, text) to service_role;

-- InfiniteTag informada pela HP; o valor é preenchido no Hub
update public.site_campaigns set content = (content - 'checkout_url') || jsonb_build_object('checkout_handle', 'hugo-vinicius-rrm')
  where slug = 'heart' and coalesce(content ->> 'checkout_handle', '') = '';

-- HP Group Hub — 162 HP Oportunidades (3/4): publicação de oportunidades, DESBLOQUEIO ATÔMICO, contato protegido, CRM privado do comprador e solicitações de revisão/estorno em créditos.
-- Princípios:
--   · um lead do CRM NÃO vira oportunidade vendável sozinho: fluxo captado → em revisão → aprovado → publicado (→ esgotado/encerrado/retirado), com origem, autorização, responsável e prazo registrados;
--   · antes da aquisição o comprador só recebe campos SEGUROS (função de listagem); nome, telefone, e-mail e endereço exato ficam numa tabela SEM nenhum GRANT e só saem por `mkt_get_contact` (exige concessão de acesso ativa);
--   · o desbloqueio é uma única transação: valida → trava a oportunidade e a carteira → desconta → concede acesso → registra a aquisição → cria o item no CRM do comprador;
--   · o CRM do comprador (`marketplace_deals`) é PRIVADO por comprador e separado do funil interno da HP (`opportunities`): comprar um contato NÃO cria paciente nem oportunidade interna.

alter table public.marketplace_settings add column review_window_days int not null default 7 check (review_window_days between 1 and 60);

create table public.marketplace_opportunities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  source_opportunity_id uuid references public.opportunities(id) on delete set null,       -- lead do CRM de origem (opcional)
  origin text not null default 'manual' check (origin in ('crm_lead', 'quiz', 'referral', 'manual', 'demo')),
  status text not null default 'captured' check (status in ('captured', 'in_review', 'approved', 'published', 'exhausted', 'closed', 'withdrawn')),
  summary text check (summary is null or length(summary) <= 140),                          -- frase curta e NÃO clínica
  area text not null, modality text not null check (modality in ('presencial', 'domiciliar', 'online')),
  city text not null, state text not null check (state ~ '^[A-Z]{2}$'), region_label text,
  availability_pref text,
  publishable text[] not null default '{}' check (publishable <@ array['summary', 'region', 'availability']),     -- campos que o paciente autorizou exibir antes da aquisição
  requested_at timestamptz not null default now(),
  cost_credits bigint check (cost_credits is null or cost_credits > 0), cost_tier_code text, price_version_id uuid references public.credit_price_versions(id) on delete restrict,
  max_buyers int not null default 3 check (max_buyers between 1 and 10),
  audience text not null default 'all' check (audience in ('all', 'partners', 'academy', 'selected')),
  buyers_count int not null default 0 check (buyers_count >= 0 and buyers_count <= max_buyers),
  expires_at timestamptz, published_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null, reviewed_at timestamptz, review_note text,
  closed_reason text,
  dedupe_key text,                                                                           -- hash do telefone normalizado: evita vender o mesmo contato duas vezes ao mesmo comprador
  is_demo boolean not null default false,                                                    -- dado de demonstração: nunca entra nos indicadores
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index mkt_opp_pub_idx on public.marketplace_opportunities (org_id, status, published_at desc);
create index mkt_opp_dedupe_idx on public.marketplace_opportunities (org_id, dedupe_key) where dedupe_key is not null;
create trigger mkt_opp_touch before update on public.marketplace_opportunities for each row execute function private.touch_updated_at();
create trigger audit_mkt_opp after insert or update or delete on public.marketplace_opportunities for each row execute function private.audit_row('status', 'cost_credits', 'max_buyers', 'audience', 'expires_at', 'reviewed_by');

create table public.marketplace_opportunity_contacts (
  opportunity_id uuid primary key references public.marketplace_opportunities(id) on delete cascade,
  org_id uuid not null,
  contact_name text not null, phone text, email text, address_exact text
);
create table public.opportunity_publication_authorizations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  opportunity_id uuid not null references public.marketplace_opportunities(id) on delete cascade,
  authorized_by_name text not null,
  method text not null check (method in ('form', 'whatsapp', 'email', 'verbal_registered', 'consent_form')),
  evidence_ref text,                                                                           -- onde está a evidência (id do formulário, protocolo, etc.)
  allow_contact_share boolean not null default false,
  max_partners int not null default 3 check (max_partners between 1 and 10),
  authorized_at timestamptz not null default now(), expires_at timestamptz,
  revoked_at timestamptz, revoked_reason text,
  recorded_by uuid references auth.users(id) on delete set null
);
create index mkt_auth_opp_idx on public.opportunity_publication_authorizations (opportunity_id);
create table public.marketplace_opportunity_recipients (
  opportunity_id uuid not null references public.marketplace_opportunities(id) on delete cascade,
  org_id uuid not null, person_id uuid not null references public.people(id) on delete cascade,
  primary key (opportunity_id, person_id)
);

create table public.opportunity_purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  opportunity_id uuid not null references public.marketplace_opportunities(id) on delete restrict,
  buyer_person_id uuid not null references public.people(id) on delete restrict,
  wallet_id uuid not null,
  credits_charged bigint not null check (credits_charged > 0),
  credit_value_cents bigint not null, price_version_id uuid, cost_tier_code text,           -- condições da época
  buyers_before int not null, sharing_regime text not null,
  status text not null default 'completed' check (status in ('completed', 'refunded')),
  ledger_id bigint references public.credit_ledger(id),
  idempotency_key text not null, is_sandbox boolean not null default true,
  created_at timestamptz not null default now(), refunded_at timestamptz,
  unique (opportunity_id, buyer_person_id), unique (org_id, idempotency_key), unique (id, org_id),
  foreign key (wallet_id, org_id) references public.credit_wallets (id, org_id) on delete restrict
);
create index mkt_purchases_buyer_idx on public.opportunity_purchases (buyer_person_id, created_at desc);
create table public.opportunity_access_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, opportunity_id uuid not null references public.marketplace_opportunities(id) on delete restrict,
  buyer_person_id uuid not null references public.people(id) on delete restrict,
  purchase_id uuid not null references public.opportunity_purchases(id) on delete restrict,
  granted_at timestamptz not null default now(), revoked_at timestamptz, revoked_reason text,
  unique (opportunity_id, buyer_person_id)
);
create table public.marketplace_contact_access_log (
  id bigint generated always as identity primary key,
  org_id uuid not null, opportunity_id uuid not null, person_id uuid, user_id uuid, kind text not null default 'buyer_view', created_at timestamptz not null default now()
);

create table public.marketplace_deals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  buyer_person_id uuid not null references public.people(id) on delete restrict,
  purchase_id uuid not null unique references public.opportunity_purchases(id) on delete restrict,
  opportunity_id uuid not null references public.marketplace_opportunities(id) on delete restrict,
  stage_id uuid not null references public.marketplace_deal_stages(id) on delete restrict,
  title text not null,
  next_task_title text, next_task_due_at timestamptz,
  lost_reason text, converted_value_cents bigint check (converted_value_cents is null or converted_value_cents >= 0),
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index mkt_deals_buyer_idx on public.marketplace_deals (buyer_person_id, stage_changed_at desc);
create trigger mkt_deals_touch before update on public.marketplace_deals for each row execute function private.touch_updated_at();
create table public.marketplace_deal_events (
  id bigint generated always as identity primary key,
  org_id uuid not null, deal_id uuid not null references public.marketplace_deals(id) on delete cascade, buyer_person_id uuid not null,
  kind text not null check (kind in ('created', 'stage_changed', 'task_set', 'note', 'refunded')),
  from_stage_key text, to_stage_key text, body text, created_at timestamptz not null default now()
);
create index mkt_deal_events_idx on public.marketplace_deal_events (deal_id, created_at desc);

create table public.opportunity_review_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  purchase_id uuid not null references public.opportunity_purchases(id) on delete restrict,
  buyer_person_id uuid not null references public.people(id) on delete restrict,
  reason_code text not null, description text,
  status text not null default 'open' check (status in ('open', 'approved', 'denied', 'cancelled')),
  resolved_by uuid references auth.users(id) on delete set null, resolved_at timestamptz, resolution_note text,
  refund_ledger_id bigint references public.credit_ledger(id),
  created_at timestamptz not null default now()
);
create unique index mkt_review_open_uq on public.opportunity_review_requests (purchase_id) where status = 'open';
create trigger audit_mkt_review after insert or update on public.opportunity_review_requests for each row execute function private.audit_row('status', 'reason_code');

-- ---------------------------------------------------------------- RLS: comprador só vê o que é SEU; administração vê o da organização; contato: NINGUÉM por consulta direta
alter table public.marketplace_opportunities enable row level security; alter table public.marketplace_opportunity_contacts enable row level security; alter table public.opportunity_publication_authorizations enable row level security;
alter table public.marketplace_opportunity_recipients enable row level security; alter table public.opportunity_purchases enable row level security; alter table public.opportunity_access_grants enable row level security;
alter table public.marketplace_contact_access_log enable row level security; alter table public.marketplace_deals enable row level security; alter table public.marketplace_deal_events enable row level security; alter table public.opportunity_review_requests enable row level security;
revoke all on public.marketplace_opportunities, public.marketplace_opportunity_contacts, public.opportunity_publication_authorizations, public.marketplace_opportunity_recipients, public.opportunity_purchases,
  public.opportunity_access_grants, public.marketplace_contact_access_log, public.marketplace_deals, public.marketplace_deal_events, public.opportunity_review_requests from public, anon, authenticated;
create policy mo_read on public.marketplace_opportunities for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy mpa_read on public.opportunity_publication_authorizations for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy mor_read on public.marketplace_opportunity_recipients for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy op_read on public.opportunity_purchases for select to authenticated using (org_id = private.current_org() and (buyer_person_id = private.current_person() or private.mkt_is_admin()));
create policy oag_read on public.opportunity_access_grants for select to authenticated using (org_id = private.current_org() and (buyer_person_id = private.current_person() or private.mkt_is_admin()));
create policy mcal_read on public.marketplace_contact_access_log for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy md_read on public.marketplace_deals for select to authenticated using (org_id = private.current_org() and buyer_person_id = private.current_person());       -- nem a gestão lê o CRM privado do comprador
create policy mde_read on public.marketplace_deal_events for select to authenticated using (org_id = private.current_org() and buyer_person_id = private.current_person());
create policy orr_read on public.opportunity_review_requests for select to authenticated using (org_id = private.current_org() and (buyer_person_id = private.current_person() or private.mkt_is_admin()));
grant select on public.marketplace_opportunities, public.opportunity_publication_authorizations, public.marketplace_opportunity_recipients, public.opportunity_purchases, public.opportunity_access_grants,
  public.marketplace_contact_access_log, public.marketplace_deals, public.marketplace_deal_events, public.opportunity_review_requests to authenticated;
-- marketplace_opportunity_contacts: SEM policy e SEM grant (somente funções security definer)

-- ---------------------------------------------------------------- compatibilidade e visibilidade
create or replace function private.mkt_compat(o public.marketplace_opportunities, e public.marketplace_enablements) returns boolean language sql immutable set search_path = '' as $$
  select e.id is not null and o.area = any (e.areas) and o.modality = any (e.modalities)
     and (o.modality = 'online' or lower(btrim(o.city)) || '/' || lower(o.state) = any (select lower(btrim(x)) from unnest(e.service_cities) x))
$$;
revoke all on function private.mkt_compat(public.marketplace_opportunities, public.marketplace_enablements) from public, anon, authenticated;

-- devolve NULL quando o comprador pode adquirir, ou o motivo
create or replace function private.mkt_opp_block_reason(o public.marketplace_opportunities, p_person uuid, e public.marketplace_enablements, j jsonb) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not (j ->> 'can_acquire')::boolean then return 'not_eligible'; end if;
  if o.audience = 'partners' and not (j ->> 'partner_active')::boolean then return 'audience'; end if;
  if o.audience = 'academy' and not (j ->> 'enrollment_active')::boolean then return 'audience'; end if;
  if o.audience = 'selected' and not exists (select 1 from public.marketplace_opportunity_recipients r where r.opportunity_id = o.id and r.person_id = p_person) then return 'audience'; end if;
  if not private.mkt_compat(o, e) then return 'incompatible'; end if;
  return null;
end $$;
revoke all on function private.mkt_opp_block_reason(public.marketplace_opportunities, uuid, public.marketplace_enablements, jsonb) from public, anon, authenticated;

create or replace function private.mkt_opp_card(o public.marketplace_opportunities, p_person uuid, e public.marketplace_enablements, j jsonb, v_cv bigint, pu public.opportunity_purchases) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_state text; v_block text;
begin
  v_state := case when pu.id is not null and pu.status = 'completed' then 'acquired'
                  when o.status in ('closed', 'withdrawn') or (o.expires_at is not null and o.expires_at <= now()) then 'closed'
                  when o.status = 'exhausted' or o.buyers_count >= o.max_buyers then 'exhausted' else 'available' end;
  v_block := case when v_state = 'available' then private.mkt_opp_block_reason(o, p_person, e, j) end;
  return jsonb_build_object('id', o.id, 'state', v_state, 'area', o.area, 'modality', o.modality, 'city', o.city, 'state_uf', o.state,
    'summary', case when 'summary' = any (o.publishable) then o.summary end, 'region', case when 'region' = any (o.publishable) then o.region_label end,
    'availability_pref', case when 'availability' = any (o.publishable) then o.availability_pref end,
    'requested_at', o.requested_at, 'cost_credits', o.cost_credits, 'cost_cents', o.cost_credits * v_cv, 'max_buyers', o.max_buyers, 'buyers_count', o.buyers_count,
    'sharing_regime', case when o.max_buyers = 1 then 'exclusive' else 'shared' end, 'expires_at', o.expires_at,
    'compatible', private.mkt_compat(o, e), 'block_reason', v_block, 'purchase_id', pu.id, 'is_demo', o.is_demo);
end $$;
revoke all on function private.mkt_opp_card(public.marketplace_opportunities, uuid, public.marketplace_enablements, jsonb, bigint, public.opportunity_purchases) from public, anon, authenticated;

-- ---------------------------------------------------------------- listagem e detalhe para o comprador (campos seguros; nada de contato)
create or replace function public.mkt_opp_list(p_filters jsonb default '{}') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); e public.marketplace_enablements; j jsonb; v_cv bigint; v_res jsonb;
  f_city text := nullif(lower(btrim(coalesce(p_filters ->> 'city', ''))), ''); f_region text := nullif(lower(btrim(coalesce(p_filters ->> 'region', ''))), ''); f_area text := nullif(p_filters ->> 'area', '');
  f_mod text := nullif(p_filters ->> 'modality', ''); f_av text := nullif(p_filters ->> 'availability', ''); f_state text := nullif(p_filters ->> 'state', ''); f_only_compat boolean := coalesce((p_filters ->> 'only_compatible')::boolean, false);
begin
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p;
  if e.id is null or e.status not in ('approved', 'suspended') then raise exception 'habilitação necessária para ver oportunidades' using errcode = '42501'; end if;
  if not exists (select 1 from public.marketplace_settings where org_id = v_org and module_enabled) then raise exception 'módulo indisponível' using errcode = '42501'; end if;
  j := private.mkt_eligibility(v_p);
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  select coalesce(jsonb_agg(c order by (c ->> 'requested_at') desc), '[]'::jsonb) into v_res from (
    select private.mkt_opp_card(o, v_p, e, j, v_cv, pu) c
      from public.marketplace_opportunities o left join public.opportunity_purchases pu on pu.opportunity_id = o.id and pu.buyer_person_id = v_p
     where o.org_id = v_org
       and (pu.id is not null or (o.status in ('published', 'exhausted') or (o.status in ('closed') and o.published_at > now() - interval '30 days'))
            and (o.audience = 'all' or (o.audience = 'partners' and (j ->> 'partner_active')::boolean) or (o.audience = 'academy' and (j ->> 'enrollment_active')::boolean)
                 or (o.audience = 'selected' and exists (select 1 from public.marketplace_opportunity_recipients r where r.opportunity_id = o.id and r.person_id = v_p))))
       and (f_city is null or lower(o.city) = f_city) and (f_region is null or (lower(coalesce(o.region_label, '')) = f_region and 'region' = any (o.publishable)))
       and (f_area is null or o.area = f_area) and (f_mod is null or o.modality = f_mod)
       and (f_av is null or (o.availability_pref is not null and 'availability' = any (o.publishable) and lower(o.availability_pref) like '%' || lower(f_av) || '%'))
       and (not f_only_compat or private.mkt_compat(o, e))
  ) x where (f_state is null or x.c ->> 'state' = f_state);
  return v_res;
end $$;

-- Antes de confirmar: custo, saldo atual, saldo posterior, regime, quantos já adquiriram e o aviso
create or replace function public.mkt_opp_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); o public.marketplace_opportunities; e public.marketplace_enablements; j jsonb; v_cv bigint; pu public.opportunity_purchases; w public.credit_wallets; v_card jsonb;
begin
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p;
  if e.id is null or e.status not in ('approved', 'suspended') then raise exception 'habilitação necessária' using errcode = '42501'; end if;
  select * into o from public.marketplace_opportunities where id = p_id and org_id = v_org;
  select * into pu from public.opportunity_purchases where opportunity_id = p_id and buyer_person_id = v_p;
  if o.id is null or (o.status not in ('published', 'exhausted', 'closed') and pu.id is null) then raise exception 'oportunidade não encontrada'; end if;
  j := private.mkt_eligibility(v_p);
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  select * into w from public.credit_wallets where org_id = v_org and person_id = v_p;
  v_card := private.mkt_opp_card(o, v_p, e, j, v_cv, pu);
  return v_card || jsonb_build_object('balance_credits', coalesce(w.balance_credits, 0), 'balance_after', coalesce(w.balance_credits, 0) - coalesce(o.cost_credits, 0),
    'enough_balance', coalesce(w.balance_credits, 0) >= coalesce(o.cost_credits, 0), 'notice', 'O acesso ao contato não garante contratação.');
end $$;

-- ---------------------------------------------------------------- DESBLOQUEIO ATÔMICO
create or replace function public.mkt_opp_unlock(p_opportunity uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); o public.marketplace_opportunities; e public.marketplace_enablements; j jsonb; v_reason text; pu public.opportunity_purchases; v_wallet uuid;
  w public.credit_wallets; v_cv bigint; v_led bigint; v_pid uuid := gen_random_uuid(); v_stage uuid; v_deal uuid; v_sandbox boolean;
begin
  if coalesce(btrim(p_key), '') = '' or length(p_key) > 100 then raise exception 'chave de idempotência inválida'; end if;
  -- 1) trava a OPORTUNIDADE (todas as aquisições dela se enfileiram aqui: o limite de compradores nunca é ultrapassado)
  select * into o from public.marketplace_opportunities where id = p_opportunity and org_id = v_org for update;
  if o.id is null then raise exception 'oportunidade não encontrada'; end if;
  -- 2) clique repetido / reenvio: devolve a aquisição que já existe, SEM nova cobrança
  select * into pu from public.opportunity_purchases where opportunity_id = o.id and buyer_person_id = v_p;
  if pu.id is not null then
    if pu.status = 'completed' then
      select balance_credits into v_cv from public.credit_wallets where id = pu.wallet_id;
      return jsonb_build_object('already_done', true, 'purchase_id', pu.id, 'deal_id', (select id from public.marketplace_deals where purchase_id = pu.id), 'credits_charged', pu.credits_charged, 'balance_after', v_cv);
    end if;
    raise exception 'este contato já foi adquirido e estornado: não pode ser comprado de novo';
  end if;
  if exists (select 1 from public.opportunity_purchases where org_id = v_org and idempotency_key = p_key) then raise exception 'chave de idempotência já usada em outra operação'; end if;
  -- 3) elegibilidade, audiência, compatibilidade
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p;
  j := private.mkt_eligibility(v_p);
  v_reason := private.mkt_opp_block_reason(o, v_p, e, j);
  if v_reason = 'not_eligible' then raise exception 'aquisição indisponível: %', j ->> 'reasons' using errcode = '42501'; end if;
  if v_reason = 'audience' then raise exception 'oportunidade não destinada ao seu perfil' using errcode = '42501'; end if;
  if v_reason = 'incompatible' then raise exception 'oportunidade incompatível com a sua habilitação (área, modalidade ou cidade)' using errcode = '42501'; end if;
  -- 4) disponibilidade, autorização vigente, limite de compradores
  if o.status <> 'published' or (o.expires_at is not null and o.expires_at <= now()) then raise exception 'oportunidade encerrada ou indisponível'; end if;
  if o.buyers_count >= o.max_buyers then raise exception 'oportunidade esgotada: o limite de compradores foi atingido'; end if;
  if not exists (select 1 from public.opportunity_publication_authorizations a where a.opportunity_id = o.id and a.allow_contact_share and a.revoked_at is null and (a.expires_at is null or a.expires_at > now()) and a.max_partners >= o.max_buyers) then
    raise exception 'autorização de compartilhamento do contato indisponível';
  end if;
  if o.dedupe_key is not null and exists (select 1 from public.opportunity_purchases x join public.marketplace_opportunities xo on xo.id = x.opportunity_id
       where x.buyer_person_id = v_p and x.status = 'completed' and xo.dedupe_key = o.dedupe_key and xo.org_id = v_org) then
    raise exception 'você já adquiriu este contato em outra oportunidade';
  end if;
  -- 5) saldo (carteira travada) e desconto no extrato
  v_wallet := private.credit_wallet_get(v_org, v_p, true);
  select * into w from public.credit_wallets where id = v_wallet;
  if w.balance_credits - w.reserved_credits < o.cost_credits then raise exception 'saldo insuficiente' using errcode = 'P0001'; end if;
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  select not real_payments_enabled into v_sandbox from public.marketplace_settings where org_id = v_org;
  v_led := private.credit_post(v_wallet, 'consumption', -o.cost_credits, 'unlock:' || o.id || ':' || v_p, 'Acesso à oportunidade ' || left(o.id::text, 8), null, v_pid, null, null, coalesce(v_sandbox, true), o.cost_credits * v_cv);
  -- 6) aquisição + concessão de acesso
  insert into public.opportunity_purchases (id, org_id, opportunity_id, buyer_person_id, wallet_id, credits_charged, credit_value_cents, price_version_id, cost_tier_code, buyers_before, sharing_regime, ledger_id, idempotency_key, is_sandbox)
    values (v_pid, v_org, o.id, v_p, v_wallet, o.cost_credits, v_cv, o.price_version_id, o.cost_tier_code, o.buyers_count, case when o.max_buyers = 1 then 'exclusive' else 'shared' end, v_led, p_key, coalesce(v_sandbox, true));
  insert into public.opportunity_access_grants (org_id, opportunity_id, buyer_person_id, purchase_id) values (v_org, o.id, v_p, v_pid);
  update public.marketplace_opportunities set buyers_count = buyers_count + 1, status = case when buyers_count + 1 >= max_buyers then 'exhausted' else status end where id = o.id;
  -- 7) item privado no CRM do comprador (NÃO cria paciente, pessoa nem oportunidade interna da HP)
  select id into v_stage from public.marketplace_deal_stages where org_id = v_org and key = 'acquired';
  insert into public.marketplace_deals (org_id, buyer_person_id, purchase_id, opportunity_id, stage_id, title, next_task_title, next_task_due_at)
    values (v_org, v_p, v_pid, o.id, v_stage, o.area || ' · ' || o.city || '/' || o.state, 'Fazer o primeiro contato', now() + interval '1 day') returning id into v_deal;
  insert into public.marketplace_deal_events (org_id, deal_id, buyer_person_id, kind, to_stage_key) values (v_org, v_deal, v_p, 'created', 'acquired');
  perform private.emit_event(v_org, 'marketplace.opportunity.unlocked', 'opportunity_purchase', v_pid, jsonb_build_object('purchase_id', v_pid, 'credits', o.cost_credits, 'sandbox', coalesce(v_sandbox, true)), 'mkt.unlock:' || v_pid);
  perform private.credit_notify(v_org, v_p, 'opportunity_unlock', 'Contato liberado — HP Oportunidades', format('Você liberou uma oportunidade (%s · %s/%s) por %s créditos. O contato está em "Minhas oportunidades". O acesso ao contato não garante contratação.', o.area, o.city, o.state, o.cost_credits),
    '/academy/oportunidades?aba=minhas', 'opportunity_unlock:' || v_pid);
  return jsonb_build_object('already_done', false, 'purchase_id', v_pid, 'deal_id', v_deal, 'credits_charged', o.cost_credits, 'balance_after', w.balance_credits - o.cost_credits);
end $$;

-- Contato liberado: só com concessão de acesso ATIVA do próprio comprador; cada consulta fica registrada (sem copiar o dado para o log)
create or replace function public.mkt_get_contact(p_opportunity uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); c public.marketplace_opportunity_contacts;
begin
  if not exists (select 1 from public.opportunity_access_grants g where g.opportunity_id = p_opportunity and g.buyer_person_id = v_p and g.org_id = v_org and g.revoked_at is null) then
    raise exception 'sem acesso a este contato' using errcode = '42501';
  end if;
  select * into c from public.marketplace_opportunity_contacts where opportunity_id = p_opportunity and org_id = v_org;
  insert into public.marketplace_contact_access_log (org_id, opportunity_id, person_id, user_id) values (v_org, p_opportunity, v_p, (select auth.uid()));
  return jsonb_build_object('name', c.contact_name, 'phone', c.phone, 'email', c.email, 'address', c.address_exact);
end $$;

-- ---------------------------------------------------------------- minhas oportunidades (CRM privado) e extrato
create or replace function public.mkt_my_deals() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('deal_id', d.id, 'opportunity_id', d.opportunity_id, 'title', d.title, 'stage_key', s.key, 'stage_name', s.name, 'stage_kind', s.kind, 'stage_position', s.position,
      'acquired_at', pu.created_at, 'credits_charged', pu.credits_charged, 'purchase_id', pu.id, 'purchase_status', pu.status, 'next_task_title', d.next_task_title, 'next_task_due_at', d.next_task_due_at,
      'lost_reason', d.lost_reason, 'converted_value_cents', d.converted_value_cents, 'stage_changed_at', d.stage_changed_at, 'has_access', g.id is not null and g.revoked_at is null,
      'review_status', (select r.status from public.opportunity_review_requests r where r.purchase_id = pu.id order by r.created_at desc limit 1),
      'review_window_ends', pu.created_at + make_interval(days => (select review_window_days from public.marketplace_settings where org_id = v_org))) order by d.stage_changed_at desc)
    from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id join public.opportunity_purchases pu on pu.id = d.purchase_id
    left join public.opportunity_access_grants g on g.purchase_id = pu.id where d.buyer_person_id = v_p and d.org_id = v_org), '[]'::jsonb);
end $$;

create or replace function public.mkt_deal_move(p_deal uuid, p_stage_key text, p_data jsonb default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); d public.marketplace_deals; st public.marketplace_deal_stages; old_s public.marketplace_deal_stages; pu public.opportunity_purchases;
begin
  select * into d from public.marketplace_deals where id = p_deal and buyer_person_id = v_p and org_id = v_org for update;
  if d.id is null then raise exception 'item não encontrado' using errcode = '42501'; end if;
  select * into pu from public.opportunity_purchases where id = d.purchase_id;
  if pu.status <> 'completed' then raise exception 'aquisição estornada: o item está encerrado'; end if;
  select * into st from public.marketplace_deal_stages where org_id = v_org and key = p_stage_key and active;
  if st.id is null then raise exception 'etapa inválida'; end if;
  select * into old_s from public.marketplace_deal_stages where id = d.stage_id;
  if st.kind = 'lost' and coalesce(btrim(p_data ->> 'lost_reason'), '') = '' then raise exception 'informe o motivo da perda'; end if;
  update public.marketplace_deals set stage_id = st.id, stage_changed_at = now(), lost_reason = case when st.kind = 'lost' then left(btrim(p_data ->> 'lost_reason'), 200) end,
    converted_value_cents = case when st.kind = 'won' then nullif(p_data ->> 'value_cents', '')::bigint end where id = d.id;
  insert into public.marketplace_deal_events (org_id, deal_id, buyer_person_id, kind, from_stage_key, to_stage_key, body) values (v_org, d.id, v_p, 'stage_changed', old_s.key, st.key, left(p_data ->> 'lost_reason', 200));
end $$;
create or replace function public.mkt_deal_task_set(p_deal uuid, p_title text, p_due timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me();
begin
  update public.marketplace_deals set next_task_title = nullif(left(btrim(coalesce(p_title, '')), 120), ''), next_task_due_at = case when nullif(btrim(coalesce(p_title, '')), '') is null then null else p_due end
    where id = p_deal and buyer_person_id = v_p and org_id = private.current_org();
  if not found then raise exception 'item não encontrado' using errcode = '42501'; end if;
  insert into public.marketplace_deal_events (org_id, deal_id, buyer_person_id, kind, body) values (private.current_org(), p_deal, v_p, 'task_set', left(p_title, 120));
end $$;
create or replace function public.mkt_deal_note_add(p_deal uuid, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me();
begin
  if coalesce(btrim(p_body), '') = '' then raise exception 'escreva a anotação'; end if;
  if not exists (select 1 from public.marketplace_deals where id = p_deal and buyer_person_id = v_p and org_id = private.current_org()) then raise exception 'item não encontrado' using errcode = '42501'; end if;
  insert into public.marketplace_deal_events (org_id, deal_id, buyer_person_id, kind, body) values (private.current_org(), p_deal, v_p, 'note', left(btrim(p_body), 1000));
end $$;

-- ---------------------------------------------------------------- revisão / estorno EM CRÉDITOS (por problema na oportunidade; ausência de fechamento não é critério)
create or replace function public.mkt_review_request(p_purchase uuid, p_reason_code text, p_description text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); pu public.opportunity_purchases; s public.marketplace_settings; v_id uuid;
begin
  select * into pu from public.opportunity_purchases where id = p_purchase and buyer_person_id = v_p and org_id = v_org;
  if pu.id is null or pu.status <> 'completed' then raise exception 'aquisição não encontrada' using errcode = '42501'; end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  if pu.created_at + make_interval(days => s.review_window_days) < now() then raise exception 'prazo para solicitar revisão encerrado (% dias)', s.review_window_days; end if;
  if not exists (select 1 from jsonb_array_elements(s.review_criteria) c where c ->> 'code' = p_reason_code and coalesce((c ->> 'active')::boolean, false)) then raise exception 'motivo de revisão não previsto na política'; end if;
  if exists (select 1 from public.opportunity_review_requests where purchase_id = pu.id and status in ('open', 'approved')) then raise exception 'já existe uma solicitação para esta aquisição'; end if;
  insert into public.opportunity_review_requests (org_id, purchase_id, buyer_person_id, reason_code, description) values (v_org, pu.id, v_p, p_reason_code, left(btrim(coalesce(p_description, '')), 600)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.mkt_review_resolve(p_review uuid, p_approve boolean, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); r public.opportunity_review_requests; pu public.opportunity_purchases; o public.marketplace_opportunities; v_led bigint; v_stage uuid; v_deal uuid;
begin
  if coalesce(btrim(p_note), '') = '' then raise exception 'informe a justificativa da decisão'; end if;
  select * into r from public.opportunity_review_requests where id = p_review and org_id = v_org for update;
  if r.id is null or r.status <> 'open' then raise exception 'solicitação não encontrada ou já decidida'; end if;
  select * into pu from public.opportunity_purchases where id = r.purchase_id for update;
  if not p_approve then
    update public.opportunity_review_requests set status = 'denied', resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = left(btrim(p_note), 400) where id = r.id;
    return jsonb_build_object('result', 'denied');
  end if;
  select * into o from public.marketplace_opportunities where id = pu.opportunity_id for update;
  v_led := private.credit_post(pu.wallet_id, 'opportunity_refund', pu.credits_charged, 'oprefund:' || pu.id, 'Estorno em créditos: ' || r.reason_code, null, pu.id, r.id, pu.ledger_id, pu.is_sandbox, pu.credits_charged * pu.credit_value_cents);
  update public.opportunity_purchases set status = 'refunded', refunded_at = now() where id = pu.id;
  update public.opportunity_access_grants set revoked_at = now(), revoked_reason = 'estorno: ' || r.reason_code where purchase_id = pu.id and revoked_at is null;
  update public.marketplace_opportunities set buyers_count = greatest(buyers_count - 1, 0),
    status = case when status = 'exhausted' and (expires_at is null or expires_at > now()) then 'published' else status end where id = o.id;
  select id into v_stage from public.marketplace_deal_stages where org_id = v_org and key = 'lost';
  update public.marketplace_deals set stage_id = v_stage, stage_changed_at = now(), lost_reason = 'Estornado em créditos', next_task_title = null, next_task_due_at = null where purchase_id = pu.id returning id into v_deal;
  insert into public.marketplace_deal_events (org_id, deal_id, buyer_person_id, kind, body) values (v_org, v_deal, pu.buyer_person_id, 'refunded', 'Estorno em créditos aprovado');
  update public.opportunity_review_requests set status = 'approved', resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = left(btrim(p_note), 400), refund_ledger_id = v_led where id = r.id;
  return jsonb_build_object('result', 'refunded', 'credits', pu.credits_charged);
end $$;
create or replace function public.mkt_review_cancel(p_review uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.opportunity_review_requests set status = 'cancelled', resolved_at = now() where id = p_review and buyer_person_id = private.mkt_me() and org_id = private.current_org() and status = 'open';
  if not found then raise exception 'solicitação não encontrada'; end if;
end $$;

-- ---------------------------------------------------------------- PUBLICAÇÃO (administração)
create or replace function public.mkt_opp_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); o public.marketplace_opportunities; s public.marketplace_settings; v_id uuid; v_pub text[]; v_cost bigint; v_tier text; v_pv uuid; v_phone text; v_src public.opportunities; v_name text; v_email text; v_ph text;
begin
  select * into s from public.marketplace_settings where org_id = v_org;
  select coalesce(array_agg(x), '{}') into v_pub from jsonb_array_elements_text(coalesce(p -> 'publishable', '[]')) x where x in ('summary', 'region', 'availability');
  if p ? 'cost_tier_code' and p ->> 'cost_tier_code' is not null then
    select pv.id, (t ->> 'credits')::bigint, t ->> 'code' into v_pv, v_cost, v_tier from public.credit_price_versions pv, jsonb_array_elements(pv.cost_tiers) t
     where pv.org_id = v_org and pv.valid_from <= now() and t ->> 'code' = p ->> 'cost_tier_code' order by pv.version desc limit 1;
    if v_cost is null then raise exception 'nível de custo inexistente'; end if;
  end if;
  if p_id is null then
    if p ? 'source_opportunity_id' and nullif(p ->> 'source_opportunity_id', '') is not null then
      select * into v_src from public.opportunities where id = (p ->> 'source_opportunity_id')::uuid and org_id = v_org;
      if v_src.id is null or not private.can_read_person(v_src.person_id) then raise exception 'lead de origem não encontrado' using errcode = '42501'; end if;
      select full_name into v_name from public.people where id = v_src.person_id;
      select value into v_email from public.person_contacts where person_id = v_src.person_id and type = 'email' order by is_primary desc limit 1;
      select value into v_ph from public.person_contacts where person_id = v_src.person_id and type <> 'email' order by is_primary desc limit 1;
    end if;
    insert into public.marketplace_opportunities (org_id, source_opportunity_id, origin, summary, area, modality, city, state, region_label, availability_pref, publishable, requested_at, max_buyers, audience, created_by, is_demo,
        cost_credits, cost_tier_code, price_version_id)
      values (v_org, v_src.id, coalesce(nullif(p ->> 'origin', ''), case when v_src.id is not null then 'crm_lead' else 'manual' end), nullif(left(p ->> 'summary', 140), ''), p ->> 'area', p ->> 'modality', p ->> 'city', upper(p ->> 'state'),
        nullif(p ->> 'region_label', ''), nullif(p ->> 'availability_pref', ''), v_pub, coalesce(nullif(p ->> 'requested_at', '')::timestamptz, now()), coalesce(nullif(p ->> 'max_buyers', '')::int, s.default_max_buyers),
        coalesce(nullif(p ->> 'audience', ''), 'all'), (select auth.uid()), coalesce((p ->> 'is_demo')::boolean, false), v_cost, v_tier, v_pv) returning id into v_id;
    v_phone := regexp_replace(coalesce(nullif(p ->> 'phone', ''), v_ph, ''), '\D', '', 'g');
    insert into public.marketplace_opportunity_contacts (opportunity_id, org_id, contact_name, phone, email, address_exact)
      values (v_id, v_org, coalesce(nullif(btrim(p ->> 'contact_name'), ''), v_name, 'Contato'), nullif(coalesce(nullif(p ->> 'phone', ''), v_ph), ''), nullif(coalesce(nullif(p ->> 'email', ''), v_email), ''), nullif(p ->> 'address_exact', ''));
    update public.marketplace_opportunities set dedupe_key = case when length(v_phone) >= 8 then md5(right(v_phone, 11)) end where id = v_id;
    return v_id;
  end if;
  select * into o from public.marketplace_opportunities where id = p_id and org_id = v_org for update;
  if o.id is null then raise exception 'oportunidade não encontrada'; end if;
  if o.status in ('published', 'exhausted', 'closed', 'withdrawn') then raise exception 'oportunidade já publicada: use encerrar/retirar'; end if;
  update public.marketplace_opportunities set summary = coalesce(nullif(left(p ->> 'summary', 140), ''), summary), area = coalesce(p ->> 'area', area), modality = coalesce(p ->> 'modality', modality), city = coalesce(p ->> 'city', city),
    state = coalesce(upper(p ->> 'state'), state), region_label = coalesce(p ->> 'region_label', region_label), availability_pref = coalesce(p ->> 'availability_pref', availability_pref),
    publishable = case when p ? 'publishable' then v_pub else publishable end, max_buyers = coalesce(nullif(p ->> 'max_buyers', '')::int, max_buyers), audience = coalesce(nullif(p ->> 'audience', ''), audience),
    cost_credits = coalesce(v_cost, cost_credits), cost_tier_code = coalesce(v_tier, cost_tier_code), price_version_id = coalesce(v_pv, price_version_id) where id = o.id;
  if p ? 'phone' or p ? 'email' or p ? 'contact_name' or p ? 'address_exact' then
    update public.marketplace_opportunity_contacts set contact_name = coalesce(nullif(btrim(p ->> 'contact_name'), ''), contact_name), phone = coalesce(nullif(p ->> 'phone', ''), phone), email = coalesce(nullif(p ->> 'email', ''), email),
      address_exact = coalesce(nullif(p ->> 'address_exact', ''), address_exact) where opportunity_id = o.id;
    v_phone := regexp_replace(coalesce((select phone from public.marketplace_opportunity_contacts where opportunity_id = o.id), ''), '\D', '', 'g');
    update public.marketplace_opportunities set dedupe_key = case when length(v_phone) >= 8 then md5(right(v_phone, 11)) end where id = o.id;
  end if;
  return o.id;
end $$;

create or replace function public.mkt_opp_authorization_record(p_opportunity uuid, p_by_name text, p_method text, p_evidence text, p_allow_contact boolean, p_max_partners int, p_expires timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_id uuid;
begin
  if not exists (select 1 from public.marketplace_opportunities where id = p_opportunity and org_id = v_org) then raise exception 'oportunidade não encontrada'; end if;
  if coalesce(btrim(p_by_name), '') = '' or coalesce(btrim(p_evidence), '') = '' then raise exception 'informe quem autorizou e onde está a evidência'; end if;
  insert into public.opportunity_publication_authorizations (org_id, opportunity_id, authorized_by_name, method, evidence_ref, allow_contact_share, max_partners, expires_at, recorded_by)
    values (v_org, p_opportunity, left(btrim(p_by_name), 120), p_method, left(btrim(p_evidence), 200), coalesce(p_allow_contact, false), p_max_partners, p_expires, (select auth.uid())) returning id into v_id;
  return v_id;
end $$;
create or replace function public.mkt_opp_authorization_revoke(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_opp uuid;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'informe o motivo'; end if;
  update public.opportunity_publication_authorizations set revoked_at = now(), revoked_reason = left(btrim(p_reason), 200) where id = p_id and org_id = v_org and revoked_at is null returning opportunity_id into v_opp;
  if v_opp is null then raise exception 'autorização não encontrada'; end if;
  update public.marketplace_opportunities set status = 'withdrawn', closed_reason = 'Autorização revogada' where id = v_opp and status in ('approved', 'published');      -- compras já feitas seguem o fluxo de revisão
end $$;
create or replace function public.mkt_opp_recipients_set(p_opportunity uuid, p_people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  if not exists (select 1 from public.marketplace_opportunities where id = p_opportunity and org_id = v_org) then raise exception 'oportunidade não encontrada'; end if;
  delete from public.marketplace_opportunity_recipients where opportunity_id = p_opportunity;
  insert into public.marketplace_opportunity_recipients (opportunity_id, org_id, person_id) select p_opportunity, v_org, x from unnest(p_people) x where exists (select 1 from public.people pe where pe.id = x and pe.org_id = v_org);
end $$;

-- Fluxo: captured → in_review → approved → published → (closed | withdrawn); exhausted é automático. Publicar exige TODOS os registros.
create or replace function public.mkt_opp_set_status(p_id uuid, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); o public.marketplace_opportunities; s public.marketplace_settings;
begin
  select * into o from public.marketplace_opportunities where id = p_id and org_id = v_org for update;
  if o.id is null then raise exception 'oportunidade não encontrada'; end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  if not ((o.status = 'captured' and p_status = 'in_review') or (o.status = 'in_review' and p_status in ('approved', 'captured')) or (o.status = 'approved' and p_status in ('published', 'in_review', 'withdrawn'))
       or (o.status in ('published', 'exhausted') and p_status in ('closed', 'withdrawn'))) then raise exception 'transição inválida (% → %)', o.status, p_status; end if;
  if p_status = 'approved' then
    if coalesce(btrim(p_note), '') = '' then raise exception 'registre a revisão (responsável e observação)'; end if;
    update public.marketplace_opportunities set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = left(btrim(p_note), 400) where id = o.id; return;
  end if;
  if p_status = 'published' then
    if o.cost_credits is null or o.reviewed_by is null then raise exception 'defina o custo em créditos e a revisão antes de publicar'; end if;
    if not exists (select 1 from public.opportunity_publication_authorizations a where a.opportunity_id = o.id and a.allow_contact_share and a.revoked_at is null and (a.expires_at is null or a.expires_at > now()) and a.max_partners >= o.max_buyers) then
      raise exception 'registre uma autorização vigente de compartilhamento do contato (limite de parceiros ≥ limite da oportunidade)';
    end if;
    if not exists (select 1 from public.marketplace_opportunity_contacts c where c.opportunity_id = o.id and (coalesce(c.phone, '') <> '' or coalesce(c.email, '') <> '')) then raise exception 'cadastre ao menos um meio de contato'; end if;
    if o.audience = 'selected' and not exists (select 1 from public.marketplace_opportunity_recipients r where r.opportunity_id = o.id) then raise exception 'defina os destinatários elegíveis'; end if;
    update public.marketplace_opportunities set status = 'published', published_at = now(), expires_at = coalesce(expires_at, now() + make_interval(days => s.default_validity_days)) where id = o.id; return;
  end if;
  update public.marketplace_opportunities set status = p_status, closed_reason = case when p_status in ('closed', 'withdrawn') then left(coalesce(nullif(btrim(p_note), ''), 'Encerrada pela administração'), 200) else closed_reason end where id = o.id;
end $$;
create or replace function public.mkt_opp_set_expiry(p_id uuid, p_expires timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  update public.marketplace_opportunities set expires_at = p_expires where id = p_id and org_id = v_org and status in ('approved', 'published');
  if not found then raise exception 'oportunidade não encontrada'; end if;
end $$;
-- encerra as vencidas (chamável pela administração ou por agendador com service_role)
create or replace function public.mkt_opp_expire_due() returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if (select auth.role()) <> 'service_role' and not private.mkt_is_admin() then raise exception 'sem permissão' using errcode = '42501'; end if;
  update public.marketplace_opportunities set status = 'closed', closed_reason = 'Prazo encerrado' where status in ('published', 'exhausted') and expires_at is not null and expires_at <= now()
     and (org_id = private.current_org() or (select auth.role()) = 'service_role');
  get diagnostics n = row_count; return n;
end $$;
-- a administração vê o contato (também registrado no log)
create or replace function public.mkt_admin_contact(p_opportunity uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); c public.marketplace_opportunity_contacts;
begin
  select * into c from public.marketplace_opportunity_contacts where opportunity_id = p_opportunity and org_id = v_org;
  if c.opportunity_id is null then raise exception 'oportunidade não encontrada'; end if;
  insert into public.marketplace_contact_access_log (org_id, opportunity_id, user_id, kind) values (v_org, p_opportunity, (select auth.uid()), 'admin_view');
  return jsonb_build_object('name', c.contact_name, 'phone', c.phone, 'email', c.email, 'address', c.address_exact);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.mkt_opp_list(jsonb), public.mkt_opp_detail(uuid), public.mkt_opp_unlock(uuid, text), public.mkt_get_contact(uuid), public.mkt_my_deals(), public.mkt_deal_move(uuid, text, jsonb), public.mkt_deal_task_set(uuid, text, timestamptz),
  public.mkt_deal_note_add(uuid, text), public.mkt_review_request(uuid, text, text), public.mkt_review_resolve(uuid, boolean, text), public.mkt_review_cancel(uuid), public.mkt_opp_save(uuid, jsonb),
  public.mkt_opp_authorization_record(uuid, text, text, text, boolean, int, timestamptz), public.mkt_opp_authorization_revoke(uuid, text), public.mkt_opp_recipients_set(uuid, uuid[]), public.mkt_opp_set_status(uuid, text, text),
  public.mkt_opp_set_expiry(uuid, timestamptz), public.mkt_opp_expire_due(), public.mkt_admin_contact(uuid) from public, anon;
grant execute on function public.mkt_opp_list(jsonb), public.mkt_opp_detail(uuid), public.mkt_opp_unlock(uuid, text), public.mkt_get_contact(uuid), public.mkt_my_deals(), public.mkt_deal_move(uuid, text, jsonb), public.mkt_deal_task_set(uuid, text, timestamptz),
  public.mkt_deal_note_add(uuid, text), public.mkt_review_request(uuid, text, text), public.mkt_review_resolve(uuid, boolean, text), public.mkt_review_cancel(uuid), public.mkt_opp_save(uuid, jsonb),
  public.mkt_opp_authorization_record(uuid, text, text, text, boolean, int, timestamptz), public.mkt_opp_authorization_revoke(uuid, text), public.mkt_opp_recipients_set(uuid, uuid[]), public.mkt_opp_set_status(uuid, text, text),
  public.mkt_opp_set_expiry(uuid, timestamptz), public.mkt_opp_expire_due(), public.mkt_admin_contact(uuid) to authenticated;
grant execute on function public.mkt_opp_expire_due() to service_role;

-- HP Group Hub — 160 HP Oportunidades (1/4): configuração por organização, permissões específicas, preços VERSIONADOS, pacotes e habilitação profissional.
-- Módulo: parceiros e alunos da Academy HABILITADOS compram créditos e usam o saldo para acessar contatos de oportunidades.
-- Regras de arquitetura (valem para as migrations 160–163):
--   · tudo por organização (`org_id` = private.current_org(); nunca vem do navegador) e, dentro da organização, POR COMPRADOR (`person_id` = private.current_person());
--   · escrita SÓ por função security definer (search_path vazio, GRANT/REVOKE repetidos); leitura por RLS ou por RPC que devolve só colunas seguras;
--   · valores em CENTAVOS inteiros e CRÉDITOS inteiros; preço NUNCA é constante no front: vem de `credit_price_versions` / `credit_package_versions`;
--   · pagamento real BLOQUEADO por constraint (`real_payments_enabled = false`) enquanto não houver provedor homologado; só sandbox;
--   · benefícios da Academy: estrutura pronta (`credit_benefit_rules`) mas DESLIGADA e sem nenhuma função que a aplique.

-- ---------------------------------------------------------------- 1. configuração e política comercial (editável; PENDENTE de validação)
create table public.marketplace_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  module_enabled boolean not null default false,
  sandbox_payments_enabled boolean not null default false,        -- liga o "pagar no sandbox" (só para homologação; nunca em produção real)
  real_payments_enabled boolean not null default false,
  academy_benefits_enabled boolean not null default false,
  default_max_buyers int not null default 3 check (default_max_buyers between 1 and 10),
  default_validity_days int not null default 15 check (default_validity_days between 1 and 120),
  chargeback_blocks_acquisition boolean not null default true,
  required_checks jsonb not null default '[
    {"code":"council_registration","label":"Registro profissional conferido no conselho"},
    {"code":"identity","label":"Identidade e dados cadastrais conferidos"},
    {"code":"terms","label":"Termos do módulo aceitos"}]'::jsonb,
  areas jsonb not null default '["Ortopedia","Neurologia","Geriatria","Respiratória","Pélvica","Esportiva","Pediatria","Cardiovascular","Dermatofuncional"]'::jsonb,
  review_criteria jsonb not null default '[
    {"code":"wrong_contact","label":"Contato incorreto","active":true},
    {"code":"duplicate","label":"Oportunidade duplicada para o mesmo comprador","active":true},
    {"code":"withdrawn_before","label":"Solicitação inexistente ou retirada antes da aquisição","active":true},
    {"code":"divergent_info","label":"Divergência relevante das informações publicadas","active":true}]'::jsonb,
  policy_status text not null default 'pending_validation' check (policy_status in ('pending_validation', 'validated')),
  policy_version int not null default 1,
  policy_text text not null default 'Política comercial PENDENTE de validação da HP. Enquanto não validada, só é possível operar em sandbox (sem cobrança real).',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint mkt_real_payments_blocked check (real_payments_enabled = false),                  -- trava dura: relaxar só por migration, após provedor homologado e política validada
  constraint mkt_benefits_off check (academy_benefits_enabled = false),                        -- nenhuma função aplica benefícios ainda
  constraint mkt_checks_array check (jsonb_typeof(required_checks) = 'array' and jsonb_typeof(review_criteria) = 'array' and jsonb_typeof(areas) = 'array')
);

-- Permissão específica (além do papel): só quem recebeu pode ajustar saldo manualmente, estornar recarga e tratar chargeback.
create table public.marketplace_permissions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in ('finance')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index marketplace_permissions_active_uq on public.marketplace_permissions (org_id, user_id, permission) where revoked_at is null;

-- ---------------------------------------------------------------- 2. preços versionados (nunca editar: criar nova versão; transações antigas guardam o que valia)
create table public.credit_price_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  version int not null,
  credit_value_cents bigint not null check (credit_value_cents > 0),        -- 1 crédito = R$ 0,80 → 80
  floor_credit_cents bigint not null check (floor_credit_cents > 0),         -- piso comercial do crédito VENDIDO (considera bônus) → 64
  cost_tiers jsonb not null,                                                 -- [{"code","label","credits"}] — custo por oportunidade definido pelo admin
  volume_discount_enabled boolean not null default false,
  valid_from timestamptz not null default now(),
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, version),
  unique (id, org_id),
  check (floor_credit_cents <= credit_value_cents),
  check (jsonb_typeof(cost_tiers) = 'array' and jsonb_array_length(cost_tiers) between 1 and 12)
);
create table public.credit_packages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  position int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, code),
  unique (id, org_id)
);
create table public.credit_package_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  package_id uuid not null,
  price_version_id uuid not null,
  version int not null,
  credits bigint not null check (credits > 0),
  bonus_credits bigint not null default 0 check (bonus_credits >= 0),
  price_cents bigint not null check (price_cents > 0),
  active boolean not null default true,
  valid_from timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (package_id, version),
  unique (id, org_id),
  foreign key (package_id, org_id) references public.credit_packages (id, org_id) on delete cascade,
  foreign key (price_version_id, org_id) references public.credit_price_versions (id, org_id) on delete restrict
);
create index credit_package_versions_pkg_idx on public.credit_package_versions (package_id, valid_from desc);

-- piso comercial: preço ÷ (créditos + bônus) não pode ficar abaixo do piso da versão de preços (inteiro: price ≥ piso × total)
create or replace function private.credit_pkg_floor_check() returns trigger language plpgsql set search_path = '' as $$
declare v_floor bigint;
begin
  select floor_credit_cents into v_floor from public.credit_price_versions where id = new.price_version_id;
  if new.price_cents < v_floor * (new.credits + new.bonus_credits) then
    raise exception 'preço abaixo do piso comercial do crédito (R$ % por crédito)', to_char(v_floor / 100.0, 'FM990.00');
  end if;
  return new;
end $$;
create trigger credit_package_versions_floor before insert or update on public.credit_package_versions for each row execute function private.credit_pkg_floor_check();

-- versões são imutáveis (só `active` pode ser desligado): preserva preços e condições das transações anteriores
create or replace function private.mkt_immutable_version() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'versões de preço não são apagadas'; end if;
  if tg_table_name = 'credit_package_versions' then
    if (to_jsonb(new) - 'active') is distinct from (to_jsonb(old) - 'active') then raise exception 'versão de pacote é imutável: crie uma nova versão'; end if;
  else
    raise exception 'versão de preços é imutável: crie uma nova versão';
  end if;
  return new;
end $$;
create trigger credit_price_versions_imm before update or delete on public.credit_price_versions for each row execute function private.mkt_immutable_version();
create trigger credit_package_versions_a_imm before update or delete on public.credit_package_versions for each row execute function private.mkt_immutable_version();

-- estrutura de benefícios FUTUROS (Academy): auditável e DESLIGADA. Nada nas migrations 160–163 lê esta tabela para conceder créditos ou desconto.
create table public.credit_benefit_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  kind text not null check (kind in ('bonus_credits', 'discount_percent')),
  audience text not null default 'academy' check (audience in ('academy', 'partners', 'all')),
  params jsonb not null default '{}'::jsonb,
  active boolean not null default false,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, code),
  constraint credit_benefit_rules_off check (active = false)             -- ligar um benefício exige migration + política validada (preserva o piso de R$ 0,64)
);

-- ---------------------------------------------------------------- 3. habilitação profissional (separada de matrícula e de parceria)
create table public.marketplace_enablements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'suspended')),
  council_body text not null default 'CREFITO',
  council_number text,
  council_uf text check (council_uf is null or council_uf ~ '^[A-Z]{2}$'),
  areas text[] not null default '{}',
  service_cities text[] not null default '{}',                              -- "Cidade/UF"
  modalities text[] not null default '{}' check (modalities <@ array['presencial', 'domiciliar', 'online']),
  availability text[] not null default '{}' check (availability <@ array['manha', 'tarde', 'noite', 'fim_de_semana']),
  terms_version int, terms_accepted_at timestamptz,
  submitted_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz, decision_note text,
  suspended_by uuid references auth.users(id) on delete set null, suspended_at timestamptz, suspended_reason text, resolution_channel text,
  acquisition_blocked boolean not null default false,                       -- p.ex. chargeback: bloqueia NOVAS aquisições; saldo e histórico ficam
  block_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, person_id),
  unique (id, org_id)
);
create trigger marketplace_enablements_touch before update on public.marketplace_enablements for each row execute function private.touch_updated_at();
create table public.marketplace_enablement_checks (
  enablement_id uuid not null references public.marketplace_enablements(id) on delete cascade,
  org_id uuid not null,
  code text not null,
  status text not null default 'pending' check (status in ('pending', 'ok', 'rejected')),
  verified_by uuid references auth.users(id) on delete set null, verified_at timestamptz, note text,
  primary key (enablement_id, code)
);
create trigger audit_mkt_enablements after insert or update or delete on public.marketplace_enablements
  for each row execute function private.audit_row('status', 'council_number', 'council_uf', 'acquisition_blocked', 'suspended_reason');
create trigger audit_mkt_settings after update on public.marketplace_settings
  for each row execute function private.audit_row('module_enabled', 'sandbox_payments_enabled', 'policy_status', 'policy_version');
create trigger audit_mkt_perms after insert or update on public.marketplace_permissions
  for each row execute function private.audit_row('user_id', 'permission', 'revoked_at');

-- ---------------------------------------------------------------- 4. segurança: permissões e elegibilidade
create or replace function private.mkt_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(array['manager', 'ops_admin']::public.app_role[])
$$;
create or replace function private.mkt_has_finance() returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(array['manager', 'ops_admin', 'finance']::public.app_role[])
     and exists (select 1 from public.marketplace_permissions mp where mp.org_id = private.current_org() and mp.user_id = (select auth.uid()) and mp.permission = 'finance' and mp.revoked_at is null)
$$;

-- Semente por organização: configuração, preços v1 (R$ 0,80/crédito; piso R$ 0,64; custos 150/225/300), pacotes e etapas do CRM do comprador.
create table public.marketplace_deal_stages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null check (key ~ '^[a-z_]{2,40}$'),
  name text not null,
  position int not null,
  kind text not null default 'open' check (kind in ('open', 'won', 'lost')),
  active boolean not null default true,
  unique (org_id, key), unique (id, org_id)
);
create or replace function private.mkt_seed_org(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_pv uuid; v_pkg uuid; r record;
begin
  insert into public.marketplace_settings (org_id) values (p_org) on conflict do nothing;
  if not exists (select 1 from public.credit_price_versions where org_id = p_org) then
    insert into public.credit_price_versions (org_id, version, credit_value_cents, floor_credit_cents, cost_tiers, note)
      values (p_org, 1, 80, 64, '[{"code":"basic","label":"Básica","credits":150},{"code":"standard","label":"Padrão","credits":225},{"code":"premium","label":"Ampliada","credits":300}]'::jsonb,
              'Preços iniciais (política comercial pendente de validação): 1 crédito = R$ 0,80; piso R$ 0,64; sem desconto por volume.')
      returning id into v_pv;
    for r in select * from (values ('p500', 'Pacote 500', 1, 500, 40000), ('p1000', 'Pacote 1.000', 2, 1000, 80000), ('p2500', 'Pacote 2.500', 3, 2500, 200000), ('p5000', 'Pacote 5.000', 4, 5000, 400000)) v(code, name, pos, credits, price) loop
      insert into public.credit_packages (org_id, code, name, position) values (p_org, r.code, r.name, r.pos) returning id into v_pkg;
      insert into public.credit_package_versions (org_id, package_id, price_version_id, version, credits, price_cents) values (p_org, v_pkg, v_pv, 1, r.credits, r.price);
    end loop;
  end if;
  insert into public.marketplace_deal_stages (org_id, key, name, position, kind)
    select p_org, k, n, p, t from (values ('acquired', 'Contato adquirido', 1, 'open'), ('attempt', 'Tentativa de contato', 2, 'open'), ('conversation', 'Em conversa', 3, 'open'),
      ('eval_scheduled', 'Avaliação agendada', 4, 'open'), ('eval_done', 'Avaliação realizada', 5, 'open'), ('proposal', 'Proposta apresentada', 6, 'open'),
      ('converted', 'Convertido', 7, 'won'), ('lost', 'Perdido', 8, 'lost')) v(k, n, p, t)
    on conflict (org_id, key) do nothing;
end $$;
revoke all on function private.mkt_seed_org(uuid) from public, anon, authenticated;
select private.mkt_seed_org(id) from public.organizations;

-- Elegibilidade (REGRA CENTRAL, só no servidor). Considera SEPARADAMENTE: parceria ativa, matrícula vigente na Academy e habilitação profissional.
--   pode COMPRAR e ADQUIRIR  = módulo ligado ∧ habilitação aprovada ∧ sem suspensão/bloqueio ∧ (parceria ativa ∨ matrícula vigente)
--   nunca confisca saldo: suspensão/matrícula vencida só bloqueiam NOVAS compras e aquisições.
create or replace function private.mkt_eligibility(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.marketplace_enablements; s public.marketplace_settings; v_org uuid; v_partner boolean; v_enrolled boolean; v_enrolled_ever boolean; v_reasons text[] := '{}'; v_ok boolean;
begin
  select org_id into v_org from public.people where id = p_person;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = p_person;
  v_partner := exists (select 1 from public.partner_profiles pp where pp.person_id = p_person and pp.status = 'active');
  v_enrolled := exists (select 1 from public.entitlements en join public.courses c on c.id = en.course_id and c.status = 'published'
                         where en.person_id = p_person and en.revoked_at is null and en.valid_from <= now() and (en.valid_until is null or en.valid_until > now()));
  v_enrolled_ever := exists (select 1 from public.entitlements en where en.person_id = p_person);
  if s.org_id is null or not s.module_enabled then v_reasons := array_append(v_reasons, 'module_disabled'::text); end if;
  if e.id is null then v_reasons := array_append(v_reasons, 'no_enablement'::text);
  elsif e.status in ('draft', 'submitted') then v_reasons := array_append(v_reasons, 'enablement_pending'::text);
  elsif e.status = 'rejected' then v_reasons := array_append(v_reasons, 'enablement_rejected'::text);
  elsif e.status = 'suspended' then v_reasons := array_append(v_reasons, 'suspended'::text); end if;
  if e.acquisition_blocked then v_reasons := array_append(v_reasons, 'acquisition_blocked'::text); end if;
  if not (v_partner or v_enrolled) then v_reasons := array_append(v_reasons, 'no_partnership_or_enrollment'::text); end if;
  v_ok := coalesce(array_length(v_reasons, 1), 0) = 0;
  return jsonb_build_object('person_id', p_person, 'org_id', v_org, 'partner_active', v_partner, 'enrollment_active', v_enrolled, 'enrolled_ever', v_enrolled_ever,
    'enablement_id', e.id, 'enablement_status', coalesce(e.status, 'none'), 'can_buy_credits', v_ok, 'can_acquire', v_ok, 'reasons', to_jsonb(v_reasons),
    'academy_benefit', false);                                    -- benefício educacional: estrutura existe, desligada
end $$;
revoke all on function private.mkt_eligibility(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 5. RLS
alter table public.marketplace_settings enable row level security; alter table public.marketplace_permissions enable row level security;
alter table public.credit_price_versions enable row level security; alter table public.credit_packages enable row level security; alter table public.credit_package_versions enable row level security;
alter table public.credit_benefit_rules enable row level security; alter table public.marketplace_enablements enable row level security; alter table public.marketplace_enablement_checks enable row level security;
alter table public.marketplace_deal_stages enable row level security;
revoke all on public.marketplace_settings, public.marketplace_permissions, public.credit_price_versions, public.credit_packages, public.credit_package_versions, public.credit_benefit_rules,
  public.marketplace_enablements, public.marketplace_enablement_checks, public.marketplace_deal_stages from public, anon, authenticated;
create policy mkt_settings_read on public.marketplace_settings for select to authenticated using (org_id = private.current_org());
create policy mkt_perms_read on public.marketplace_permissions for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy cpv_read on public.credit_price_versions for select to authenticated using (org_id = private.current_org());
create policy cpk_read on public.credit_packages for select to authenticated using (org_id = private.current_org());
create policy cpkv_read on public.credit_package_versions for select to authenticated using (org_id = private.current_org());
create policy cbr_read on public.credit_benefit_rules for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy mkt_enab_read on public.marketplace_enablements for select to authenticated using (org_id = private.current_org() and (person_id = private.current_person() or private.mkt_is_admin()));
create policy mkt_enab_chk_read on public.marketplace_enablement_checks for select to authenticated using (org_id = private.current_org()
  and (private.mkt_is_admin() or exists (select 1 from public.marketplace_enablements e where e.id = enablement_id and e.person_id = private.current_person())));
create policy mkt_stages_read on public.marketplace_deal_stages for select to authenticated using (org_id = private.current_org());
grant select on public.marketplace_settings, public.credit_price_versions, public.credit_packages, public.credit_package_versions, public.marketplace_deal_stages to authenticated;
grant select on public.marketplace_permissions, public.credit_benefit_rules, public.marketplace_enablements, public.marketplace_enablement_checks to authenticated;

-- ---------------------------------------------------------------- 6. habilitação: ações do próprio profissional
create or replace function private.mkt_me() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.current_person();
begin
  if v is null or private.current_org() is null then raise exception 'sem cadastro de pessoa' using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function private.mkt_me() from public, anon, authenticated;

-- Situação do usuário no módulo: elegibilidade, habilitação e checklist (o aluno SEM habilitação vê o que falta e o andamento).
create or replace function public.mkt_my_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); e public.marketplace_enablements; s public.marketplace_settings; j jsonb; v_checks jsonb;
begin
  j := private.mkt_eligibility(v_p);
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p;
  select * into s from public.marketplace_settings where org_id = v_org;
  select coalesce(jsonb_agg(jsonb_build_object('code', c ->> 'code', 'label', c ->> 'label', 'status', coalesce(k.status, 'pending'), 'note', k.note) order by ord), '[]'::jsonb) into v_checks
    from jsonb_array_elements(coalesce(s.required_checks, '[]'::jsonb)) with ordinality as t(c, ord)
    left join public.marketplace_enablement_checks k on k.enablement_id = e.id and k.code = c ->> 'code';
  return j || jsonb_build_object('checklist', v_checks, 'sandbox_only', true, 'policy_status', s.policy_status,
    'enablement', case when e.id is null then null else jsonb_build_object('council_body', e.council_body, 'council_number', e.council_number, 'council_uf', e.council_uf, 'areas', e.areas,
      'service_cities', e.service_cities, 'modalities', e.modalities, 'availability', e.availability, 'submitted_at', e.submitted_at, 'decided_at', e.decided_at, 'decision_note', e.decision_note,
      'suspended_at', e.suspended_at, 'suspended_reason', e.suspended_reason, 'resolution_channel', e.resolution_channel, 'block_reason', e.block_reason) end,
    'areas_catalog', s.areas);
end $$;

create or replace function public.mkt_enablement_save(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); e public.marketplace_enablements; v_areas text[]; v_cities text[]; v_mod text[]; v_av text[]; s public.marketplace_settings; v_uf text;
begin
  if not exists (select 1 from public.marketplace_settings where org_id = v_org and module_enabled) then raise exception 'módulo indisponível' using errcode = '42501'; end if;
  if not (private.has_org_role(array['partner', 'member', 'physio']::public.app_role[]) or exists (select 1 from public.entitlements en where en.person_id = v_p and en.revoked_at is null)) then
    raise exception 'sem acesso ao módulo' using errcode = '42501';
  end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p for update;
  if e.id is not null and e.status in ('submitted', 'approved', 'suspended') then raise exception 'cadastro já enviado: alterações passam pela revisão da HP' using errcode = '42501'; end if;
  select coalesce(array_agg(x), '{}') into v_areas from jsonb_array_elements_text(coalesce(p_data -> 'areas', '[]')) x where x in (select jsonb_array_elements_text(s.areas));
  select coalesce(array_agg(left(btrim(x), 80)), '{}') into v_cities from jsonb_array_elements_text(coalesce(p_data -> 'service_cities', '[]')) x where btrim(x) <> '';
  select coalesce(array_agg(x), '{}') into v_mod from jsonb_array_elements_text(coalesce(p_data -> 'modalities', '[]')) x where x in ('presencial', 'domiciliar', 'online');
  select coalesce(array_agg(x), '{}') into v_av from jsonb_array_elements_text(coalesce(p_data -> 'availability', '[]')) x where x in ('manha', 'tarde', 'noite', 'fim_de_semana');
  v_uf := nullif(upper(btrim(coalesce(p_data ->> 'council_uf', ''))), '');
  if v_uf is not null and v_uf !~ '^[A-Z]{2}$' then raise exception 'UF do conselho inválida'; end if;
  insert into public.marketplace_enablements (org_id, person_id, council_number, council_uf, areas, service_cities, modalities, availability, status)
    values (v_org, v_p, nullif(left(btrim(coalesce(p_data ->> 'council_number', '')), 30), ''), v_uf, v_areas, v_cities, v_mod, v_av, 'draft')
  on conflict (org_id, person_id) do update set council_number = excluded.council_number, council_uf = excluded.council_uf, areas = excluded.areas, service_cities = excluded.service_cities,
    modalities = excluded.modalities, availability = excluded.availability, status = case when public.marketplace_enablements.status = 'rejected' then 'draft' else public.marketplace_enablements.status end
  returning id into e.id;
  return e.id;
end $$;

-- Envio para análise: exige registro, ao menos uma área, cidade e modalidade, e o aceite dos termos (aceite = check "terms").
create or replace function public.mkt_enablement_submit(p_accept_terms boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); e public.marketplace_enablements; s public.marketplace_settings;
begin
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p for update;
  if e.id is null then raise exception 'preencha o cadastro profissional antes de enviar'; end if;
  if e.status not in ('draft', 'rejected') then raise exception 'cadastro já enviado'; end if;
  if coalesce(e.council_number, '') = '' or e.council_uf is null then raise exception 'informe o registro profissional (número e UF)'; end if;
  if cardinality(e.areas) = 0 or cardinality(e.service_cities) = 0 or cardinality(e.modalities) = 0 then raise exception 'informe áreas de atuação, cidades e modalidades de atendimento'; end if;
  if not coalesce(p_accept_terms, false) then raise exception 'é preciso aceitar os termos do módulo'; end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  update public.marketplace_enablements set status = 'submitted', submitted_at = now(), terms_version = s.policy_version, terms_accepted_at = now(), decision_note = null where id = e.id;
  insert into public.marketplace_enablement_checks (enablement_id, org_id, code, status) select e.id, v_org, c ->> 'code', 'pending' from jsonb_array_elements(s.required_checks) c
    on conflict (enablement_id, code) do update set status = case when public.marketplace_enablement_checks.status = 'rejected' then 'pending' else public.marketplace_enablement_checks.status end;
  update public.marketplace_enablement_checks set status = 'ok', verified_at = now(), note = 'Aceite registrado pelo próprio profissional' where enablement_id = e.id and code = 'terms';
end $$;

-- ---------------------------------------------------------------- 7. habilitação: administração (curadoria)
create or replace function private.mkt_require_admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mkt_is_admin() then raise exception 'sem permissão' using errcode = '42501'; end if;
  return private.current_org();
end $$;
revoke all on function private.mkt_require_admin() from public, anon, authenticated;

create or replace function public.mkt_enablement_check_set(p_enablement uuid, p_code text, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  if p_status not in ('pending', 'ok', 'rejected') then raise exception 'status inválido'; end if;
  if p_code = 'terms' then raise exception 'o aceite dos termos é do próprio profissional'; end if;
  if not exists (select 1 from public.marketplace_enablements where id = p_enablement and org_id = v_org) then raise exception 'cadastro não encontrado'; end if;
  insert into public.marketplace_enablement_checks (enablement_id, org_id, code, status, verified_by, verified_at, note)
    values (p_enablement, v_org, p_code, p_status, (select auth.uid()), now(), nullif(left(btrim(coalesce(p_note, '')), 300), ''))
    on conflict (enablement_id, code) do update set status = excluded.status, verified_by = excluded.verified_by, verified_at = excluded.verified_at, note = excluded.note;
end $$;

create or replace function public.mkt_enablement_decide(p_enablement uuid, p_decision text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); e public.marketplace_enablements; s public.marketplace_settings; v_missing text;
begin
  select * into e from public.marketplace_enablements where id = p_enablement and org_id = v_org for update;
  if e.id is null then raise exception 'cadastro não encontrado'; end if;
  if e.status <> 'submitted' then raise exception 'só cadastros enviados podem ser decididos'; end if;
  if p_decision = 'approve' then
    select * into s from public.marketplace_settings where org_id = v_org;
    select string_agg(c ->> 'label', ', ') into v_missing from jsonb_array_elements(s.required_checks) c
      where not exists (select 1 from public.marketplace_enablement_checks k where k.enablement_id = e.id and k.code = c ->> 'code' and k.status = 'ok');
    if v_missing is not null then raise exception 'itens pendentes do checklist: %', v_missing; end if;
    update public.marketplace_enablements set status = 'approved', decided_by = (select auth.uid()), decided_at = now(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 400), '') where id = e.id;
  elsif p_decision = 'reject' then
    if coalesce(btrim(p_note), '') = '' then raise exception 'informe o motivo'; end if;
    update public.marketplace_enablements set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(), decision_note = left(btrim(p_note), 400) where id = e.id;
  else raise exception 'decisão inválida'; end if;
end $$;

-- Suspensão: bloqueia NOVAS compras/aquisições; saldo e histórico ficam intactos; motivo e canal aparecem para o profissional.
create or replace function public.mkt_enablement_suspend(p_enablement uuid, p_reason text, p_channel text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); e public.marketplace_enablements;
begin
  if coalesce(btrim(p_reason), '') = '' or coalesce(btrim(p_channel), '') = '' then raise exception 'informe o motivo e o canal de resolução'; end if;
  select * into e from public.marketplace_enablements where id = p_enablement and org_id = v_org for update;
  if e.id is null or e.status <> 'approved' then raise exception 'só habilitações aprovadas podem ser suspensas'; end if;
  update public.marketplace_enablements set status = 'suspended', suspended_by = (select auth.uid()), suspended_at = now(), suspended_reason = left(btrim(p_reason), 300), resolution_channel = left(btrim(p_channel), 200) where id = e.id;
end $$;
create or replace function public.mkt_enablement_reinstate(p_enablement uuid, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); e public.marketplace_enablements;
begin
  select * into e from public.marketplace_enablements where id = p_enablement and org_id = v_org for update;
  if e.id is null or e.status <> 'suspended' then raise exception 'só habilitações suspensas podem ser reativadas'; end if;
  update public.marketplace_enablements set status = 'approved', suspended_reason = null, resolution_channel = null, decision_note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 400), ''), decision_note) where id = e.id;
end $$;
create or replace function public.mkt_enablement_block(p_enablement uuid, p_blocked boolean, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  if p_blocked and coalesce(btrim(p_reason), '') = '' then raise exception 'informe o motivo'; end if;
  update public.marketplace_enablements set acquisition_blocked = p_blocked, block_reason = case when p_blocked then left(btrim(p_reason), 300) end where id = p_enablement and org_id = v_org;
  if not found then raise exception 'cadastro não encontrado'; end if;
end $$;

-- ---------------------------------------------------------------- 8. configuração (admin)
create or replace function public.mkt_settings_update(p_module_enabled boolean, p_sandbox boolean, p_max_buyers int, p_validity_days int, p_policy_text text, p_policy_validated boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  update public.marketplace_settings set module_enabled = coalesce(p_module_enabled, module_enabled), sandbox_payments_enabled = coalesce(p_sandbox, sandbox_payments_enabled),
    default_max_buyers = coalesce(p_max_buyers, default_max_buyers), default_validity_days = coalesce(p_validity_days, default_validity_days),
    policy_text = coalesce(nullif(btrim(p_policy_text), ''), policy_text), policy_status = case when p_policy_validated is true then 'validated' when p_policy_validated is false then 'pending_validation' else policy_status end,
    policy_version = case when p_policy_text is not null and btrim(p_policy_text) <> policy_text then policy_version + 1 else policy_version end,
    updated_by = (select auth.uid()), updated_at = now()
   where org_id = v_org;
  if not found then perform private.mkt_seed_org(v_org); update public.marketplace_settings set module_enabled = coalesce(p_module_enabled, false) where org_id = v_org; end if;
end $$;

create or replace function public.mkt_permission_set(p_user uuid, p_granted boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  if not private.has_org_role(array['manager']::public.app_role[]) then raise exception 'apenas gestor concede a permissão financeira' using errcode = '42501'; end if;
  if not exists (select 1 from public.user_accounts ua where ua.user_id = p_user and ua.org_id = v_org and ua.status = 'active') then raise exception 'usuário não pertence à organização'; end if;
  if p_granted then
    insert into public.marketplace_permissions (org_id, user_id, permission, granted_by) values (v_org, p_user, 'finance', (select auth.uid())) on conflict do nothing;
  else
    update public.marketplace_permissions set revoked_at = now() where org_id = v_org and user_id = p_user and permission = 'finance' and revoked_at is null;
  end if;
end $$;

-- Preços: NOVA versão (nunca editar). Novas versões de pacote respeitam o piso e valem a partir de agora; transações antigas mantêm a condição que usaram.
create or replace function public.mkt_price_version_create(p_credit_value_cents bigint, p_floor_cents bigint, p_cost_tiers jsonb, p_note text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_ver int; v_id uuid;
begin
  if coalesce(btrim(p_note), '') = '' then raise exception 'informe o motivo da nova versão'; end if;
  if jsonb_typeof(p_cost_tiers) <> 'array' or exists (select 1 from jsonb_array_elements(p_cost_tiers) t where coalesce((t ->> 'credits')::bigint, 0) <= 0 or coalesce(t ->> 'code', '') !~ '^[a-z0-9_]{2,30}$') then raise exception 'níveis de custo inválidos'; end if;
  select coalesce(max(version), 0) + 1 into v_ver from public.credit_price_versions where org_id = v_org;
  insert into public.credit_price_versions (org_id, version, credit_value_cents, floor_credit_cents, cost_tiers, note, created_by) values (v_org, v_ver, p_credit_value_cents, p_floor_cents, p_cost_tiers, left(btrim(p_note), 300), (select auth.uid())) returning id into v_id;
  return v_id;
end $$;
create or replace function public.mkt_package_version_create(p_package uuid, p_credits bigint, p_bonus bigint, p_price_cents bigint) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v_pv uuid; v_ver int; v_id uuid;
begin
  if not exists (select 1 from public.credit_packages where id = p_package and org_id = v_org) then raise exception 'pacote não encontrado'; end if;
  select id into v_pv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_ver from public.credit_package_versions where package_id = p_package;
  insert into public.credit_package_versions (org_id, package_id, price_version_id, version, credits, bonus_credits, price_cents, created_by) values (v_org, p_package, v_pv, v_ver, p_credits, coalesce(p_bonus, 0), p_price_cents, (select auth.uid())) returning id into v_id;
  return v_id;
end $$;
create or replace function public.mkt_package_set_active(p_package uuid, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  update public.credit_packages set active = p_active where id = p_package and org_id = v_org;
  if not found then raise exception 'pacote não encontrado'; end if;
end $$;

-- Catálogo vigente (preço atual de cada pacote), para a tela de recarga e para a administração
create or replace function public.mkt_catalog() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_pv public.credit_price_versions;
begin
  if v_org is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into v_pv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  return jsonb_build_object('credit_value_cents', v_pv.credit_value_cents, 'floor_credit_cents', case when private.mkt_is_admin() then v_pv.floor_credit_cents end, 'price_version', v_pv.version, 'cost_tiers', v_pv.cost_tiers,
    'packages', coalesce((select jsonb_agg(jsonb_build_object('package_id', p.id, 'code', p.code, 'name', p.name, 'version_id', pv.id, 'version', pv.version, 'credits', pv.credits, 'bonus_credits', pv.bonus_credits,
        'price_cents', pv.price_cents, 'active', p.active and pv.active) order by p.position)
      from public.credit_packages p join lateral (select * from public.credit_package_versions x where x.package_id = p.id and x.valid_from <= now() order by x.version desc limit 1) pv on true
      where p.org_id = v_org and (p.active or private.mkt_is_admin())), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- 9. grants
-- (mkt_is_admin / mkt_has_finance ficam executáveis: são usadas dentro de policies RLS, como as demais funções private de autorização)
revoke execute on function private.credit_pkg_floor_check(), private.mkt_immutable_version() from public, anon, authenticated;
revoke all on function public.mkt_my_status(), public.mkt_enablement_save(jsonb), public.mkt_enablement_submit(boolean), public.mkt_enablement_check_set(uuid, text, text, text), public.mkt_enablement_decide(uuid, text, text),
  public.mkt_enablement_suspend(uuid, text, text), public.mkt_enablement_reinstate(uuid, text), public.mkt_enablement_block(uuid, boolean, text), public.mkt_settings_update(boolean, boolean, int, int, text, boolean),
  public.mkt_permission_set(uuid, boolean), public.mkt_price_version_create(bigint, bigint, jsonb, text), public.mkt_package_version_create(uuid, bigint, bigint, bigint), public.mkt_package_set_active(uuid, boolean), public.mkt_catalog() from public, anon;
grant execute on function public.mkt_my_status(), public.mkt_enablement_save(jsonb), public.mkt_enablement_submit(boolean), public.mkt_enablement_check_set(uuid, text, text, text), public.mkt_enablement_decide(uuid, text, text),
  public.mkt_enablement_suspend(uuid, text, text), public.mkt_enablement_reinstate(uuid, text), public.mkt_enablement_block(uuid, boolean, text), public.mkt_settings_update(boolean, boolean, int, int, text, boolean),
  public.mkt_permission_set(uuid, boolean), public.mkt_price_version_create(bigint, bigint, jsonb, text), public.mkt_package_version_create(uuid, bigint, bigint, bigint), public.mkt_package_set_active(uuid, boolean), public.mkt_catalog() to authenticated;

-- HP Chat · Sprint 02.6.1 — Central de Custos, Consumo e Orçamento (migration 259). ADITIVA: nenhuma coluna ou tabela existente é removida; HP Growth (meta_*) não é tocado.
--
-- Regras que o banco garante:
--  * Um custo por mensagem enviada (chave = wamid): eventos repetidos ou fora de ordem se juntam na MESMA linha; nunca há cobrança duplicada.
--  * Quatro níveis, nunca misturados em silêncio: ESTIMADO (calculado no envio) → CLASSIFICADO (a Meta informou categoria/tipo no aviso de status) → conciliado e faturado (02.7, ainda indisponíveis).
--    Sem informação suficiente o custo é DESCONHECIDO (amount_micros nulo), jamais zero. Mensagem que falhou é "não cobrada" (zero explícito, com motivo).
--  * Tarifas versionadas por vigência, país (mercado), categoria e moeda; guardam a fonte (arquivo e hash). Nunca são apagadas nem reescritas; custo já calculado NUNCA é recalculado com tarifa nova.
--  * Valores em "micros" (1 R$ = 1.000.000) inteiros: sem ponto flutuante. Visão operacional em America/Sao_Paulo; franquia mensal na conta de cobrança (fuso configurável, a confirmar com a Meta).
--  * Falha na contabilidade NUNCA derruba o envio nem o status de entrega: o erro vira registro em chat_cost_issues.
--  * Orçamento mensal (R$ 500 inicial, editável, com histórico). Em 100 % só avisa; nada interrompe atendimento. Alertas 50/75/90/100 %, um por mês e limite.
--  * Só administradores (private.mkt_admin). Escrita só por função; leitura só por função.

-- ---------------------------------------------------------------- conta de cobrança (moeda, fuso, franquia)
create table public.chat_billing_account (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  currency_source text not null default 'assumida' check (currency_source in ('assumida','meta','manual')),
  billing_timezone text not null default 'America/Sao_Paulo',
  timezone_source text not null default 'assumida' check (timezone_source in ('assumida','meta','manual')),
  meta_timezone_id text check (meta_timezone_id is null or length(meta_timezone_id) <= 40),
  free_tier_monthly int not null default 1000 check (free_tier_monthly between 0 and 1000000),   -- franquia mensal de mensagens de serviço por número (documentação da Meta, 01/10/2026)
  verified_at timestamptz, verified_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.chat_billing_account (org_id) select id from public.organizations on conflict do nothing;

-- cotação usada quando a moeda de cobrança não é o real (registrada com fonte e data; nada é convertido sem cotação)
create table public.chat_fx_rates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  from_currency text not null check (from_currency ~ '^[A-Z]{3}$'),
  to_currency text not null default 'BRL' check (to_currency ~ '^[A-Z]{3}$'),
  rate numeric(18,8) not null check (rate > 0),
  source text not null check (length(btrim(source)) between 2 and 200),
  quoted_on date not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_currency <> to_currency)
);

-- ---------------------------------------------------------------- tarifas oficiais (globais, versionadas, imutáveis)
create table public.chat_rate_sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lista','faixas','lista_e_faixas')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  file_name text not null check (length(btrim(file_name)) between 3 and 200),
  file_sha256 text not null unique check (file_sha256 ~ '^[0-9a-f]{64}$'),
  origin_url text check (origin_url is null or origin_url ~ '^https://'),
  effective_from date not null,
  retrieved_on date not null,
  note text check (note is null or length(note) <= 400),
  imported_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.chat_rates (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.chat_rate_sources(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  market text not null check (length(btrim(market)) between 2 and 80),                       -- mercado da tabela da Meta (ex.: Brazil)
  category text not null check (category in ('marketing','utility','authentication','authentication_international','service')),
  rate_type text not null check (rate_type in ('list','tier')),
  tier_from bigint not null default 0 check (tier_from >= 0),
  tier_to bigint check (tier_to is null or tier_to >= tier_from),
  unit_price_micros bigint not null check (unit_price_micros >= 0),
  valid_from date not null,
  valid_to date check (valid_to is null or valid_to >= valid_from),
  created_at timestamptz not null default now(),
  unique (currency, market, category, rate_type, tier_from, valid_from)
);
create index chat_rates_lookup_idx on public.chat_rates (currency, market, category, valid_from desc) where rate_type = 'list' and tier_from = 0;

-- sem vigências sobrepostas para a mesma chave; só se pode FECHAR uma vigência aberta (valid_to); nunca apagar nem alterar preço/fonte
create or replace function private.chat_rates_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'tarifas são histórico: não podem ser apagadas' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'valid_to') is distinct from (to_jsonb(old) - 'valid_to') or (old.valid_to is not null and new.valid_to is distinct from old.valid_to) then
      raise exception 'tarifas são imutáveis: só é possível fechar a vigência' using errcode = '42501'; end if;
    if new.valid_to is not null and new.valid_to < new.valid_from then raise exception 'vigência inválida'; end if;
    return new;
  end if;
  if exists (select 1 from public.chat_rates r where r.currency = new.currency and r.market = new.market and r.category = new.category and r.rate_type = new.rate_type and r.tier_from = new.tier_from
               and r.valid_from <= coalesce(new.valid_to, 'infinity'::date) and coalesce(r.valid_to, 'infinity'::date) >= new.valid_from) then
    raise exception 'já existe tarifa vigente nesse período para %/%/%', new.market, new.category, new.tier_from; end if;
  return new;
end $$;
create trigger chat_rates_guard_trg before insert or update or delete on public.chat_rates for each row execute function private.chat_rates_guard();
create trigger audit_chat_rates after insert or update or delete on public.chat_rates for each row execute function private.audit_row('market','category','rate_type','tier_from','unit_price_micros','valid_from','valid_to','currency');
create trigger audit_chat_rate_sources after insert on public.chat_rate_sources for each row execute function private.audit_row('kind','currency','file_name','file_sha256','effective_from');

-- prefixo do telefone → mercado da tabela da Meta (só os mercados com tarifa importada; demais ficam "custo desconhecido")
create table public.chat_calling_codes (prefix text primary key check (prefix ~ '^[0-9]{1,4}$'), market text not null check (length(btrim(market)) between 2 and 80));
insert into public.chat_calling_codes (prefix, market) values ('55', 'Brazil');

-- ---------------------------------------------------------------- livro de custos (uma linha por mensagem enviada)
create table public.chat_message_cost (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid not null references public.chat_accounts(id) on delete restrict,
  unit_id uuid not null references public.units(id) on delete restrict,
  provider_message_id text not null unique check (length(provider_message_id) between 5 and 200),
  message_id uuid references public.crm_messages(id) on delete set null,
  conversation_id uuid references public.crm_conversations(id) on delete set null,
  author_user_id uuid references auth.users(id) on delete set null,
  dest_digits text check (dest_digits is null or dest_digits ~ '^[0-9]{8,15}$'),
  market text,
  -- estimativa (feita no envio; congelada)
  est_category text check (est_category is null or est_category in ('marketing','utility','authentication','authentication_international','service')),
  est_rate_id uuid references public.chat_rates(id) on delete restrict,
  est_micros bigint check (est_micros is null or est_micros >= 0),
  est_free boolean,
  est_basis jsonb,
  est_done_at timestamptz,
  -- o que a Meta informou no aviso de status (objeto pricing)
  meta_category text check (meta_category is null or meta_category ~ '^[a-z_]{1,40}$'),
  meta_type text check (meta_type is null or meta_type ~ '^[a-z_]{1,40}$'),
  meta_subtype text check (meta_subtype is null or meta_subtype ~ '^[a-z_]{1,40}$'),
  meta_model text check (meta_model is null or meta_model ~ '^[A-Za-z_]{1,40}$'),
  meta_billable boolean,
  meta_event text check (meta_event is null or meta_event in ('sent','delivered','read')),
  meta_seen_at timestamptz,
  meta_conflict boolean not null default false,
  -- classificação (tarifa oficial × categoria informada pela Meta; congelada)
  cls_rate_id uuid references public.chat_rates(id) on delete restrict,
  cls_micros bigint check (cls_micros is null or cls_micros >= 0),
  cls_free boolean,
  cls_done_at timestamptz,
  -- resultado
  amount_micros bigint check (amount_micros is null or amount_micros >= 0),          -- nulo = custo desconhecido (nunca zero por omissão)
  is_free boolean not null default false,
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  level text not null default 'desconhecido' check (level in ('estimado','classificado','nao_cobrada','desconhecido')),
  bucket_at timestamptz not null default clock_timestamp(),                          -- quando conta: entrega confirmada, senão o envio (a Meta cobra na entrega); clock_timestamp para ordenar mensagens da mesma transação
  created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp()
);
create index chat_message_cost_org_time_idx on public.chat_message_cost (org_id, bucket_at);
create index chat_message_cost_conv_idx on public.chat_message_cost (conversation_id);
create index chat_message_cost_account_idx on public.chat_message_cost (account_id, bucket_at);
create index chat_message_cost_author_idx on public.chat_message_cost (org_id, author_user_id, bucket_at);

-- falhas da própria contabilidade (nunca bloqueiam envio nem status)
create table public.chat_cost_issues (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  provider_message_id text, stage text not null check (length(stage) <= 40), error text not null check (length(error) <= 400),
  created_at timestamptz not null default now()
);
create index chat_cost_issues_idx on public.chat_cost_issues (org_id, created_at desc);

-- ---------------------------------------------------------------- orçamento, destinatários e alertas
create table public.chat_budget_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  amount_micros bigint not null check (amount_micros > 0 and amount_micros <= 10000000000000),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  at_limit text not null default 'avisar' check (at_limit in ('avisar')),             -- em 100 % só avisa (decisão do responsável); sem bloqueio automático
  note text check (note is null or length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  valid_from timestamptz not null default now()
);
create index chat_budget_versions_idx on public.chat_budget_versions (org_id, valid_from desc);
insert into public.chat_budget_versions (org_id, amount_micros, currency, note) select id, 500000000, 'BRL', 'Orçamento inicial aprovado pelo responsável (18/12/2026).' from public.organizations;

create table public.chat_budget_recipients (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create table public.chat_budget_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  month_key text not null check (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  threshold int not null check (threshold in (50,75,90,100)),
  spent_micros bigint not null, budget_micros bigint not null, percent numeric(8,2) not null,
  reached_at timestamptz not null default now(),
  unique (org_id, month_key, threshold)
);
create table public.chat_budget_alert_reads (
  alert_id uuid not null references public.chat_budget_alerts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);
create trigger audit_chat_budget_versions after insert on public.chat_budget_versions for each row execute function private.audit_row('amount_micros','currency','at_limit','note');
create trigger audit_chat_budget_recipients after insert or delete on public.chat_budget_recipients for each row execute function private.audit_row('user_id');
create trigger audit_chat_billing_account after insert or update on public.chat_billing_account for each row execute function private.audit_row('currency','currency_source','billing_timezone','timezone_source','meta_timezone_id','free_tier_monthly');
create trigger audit_chat_fx_rates after insert on public.chat_fx_rates for each row execute function private.audit_row('from_currency','to_currency','rate','source','quoted_on');

alter table public.chat_billing_account enable row level security; alter table public.chat_fx_rates enable row level security; alter table public.chat_rate_sources enable row level security;
alter table public.chat_rates enable row level security; alter table public.chat_calling_codes enable row level security; alter table public.chat_message_cost enable row level security;
alter table public.chat_cost_issues enable row level security; alter table public.chat_budget_versions enable row level security; alter table public.chat_budget_recipients enable row level security;
alter table public.chat_budget_alerts enable row level security; alter table public.chat_budget_alert_reads enable row level security;
revoke all on public.chat_billing_account, public.chat_fx_rates, public.chat_rate_sources, public.chat_rates, public.chat_calling_codes, public.chat_message_cost, public.chat_cost_issues,
  public.chat_budget_versions, public.chat_budget_recipients, public.chat_budget_alerts, public.chat_budget_alert_reads from anon, authenticated, public;
-- sem policies: tudo passa por funções (security definer) que exigem administrador.

-- ---------------------------------------------------------------- tarifas oficiais da Meta em BRL — Brasil (arquivos baixados em 18/12/2026 com autorização do responsável)
-- Fonte: página oficial de preços (developers.facebook.com/documentation/business-messaging/whatsapp/pricing). Hashes SHA-256 dos arquivos originais abaixo.
-- Mercados ainda não importados NÃO têm tarifa: o custo aparece como "desconhecido" até serem importados (função chat_rates_import).
do $$
declare s_list uuid; s_tier uuid; s_2027 uuid;
begin
  insert into public.chat_rate_sources (kind, currency, file_name, file_sha256, origin_url, effective_from, retrieved_on, note)
    values ('lista','BRL','Taxas de lista em BRL (vigência 01/10/2026)','cc1391207c66fa1744b139a8e029f7080390d104c86e16897bd479d873a387be','https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/', date '2026-10-01', date '2026-12-18',
            'Planilha oficial "Cost per message in BRL on the WhatsApp Business Platform, effective October 1, 2026". Linha Brazil.') returning id into s_list;
  insert into public.chat_rate_sources (kind, currency, file_name, file_sha256, origin_url, effective_from, retrieved_on, note)
    values ('faixas','BRL','Níveis de volume em BRL (vigência 01/10/2026)','295bda8d1cc5062be7ce58bad19d8fcd74a32b5e9f4671151029ee5f6cf3ed2a','https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/', date '2026-10-01', date '2026-12-18',
            'Faixas de volume só para utilidade e autenticação (zeram todo mês). Linha Brazil.') returning id into s_tier;
  insert into public.chat_rate_sources (kind, currency, file_name, file_sha256, origin_url, effective_from, retrieved_on, note)
    values ('lista_e_faixas','BRL','Tarifas em BRL em vigor a partir de 1º de janeiro de 2027','ace80afa9ab9cce6a7f806c275ad357e49531fb437c5d87cc33175984fc3fcd8','https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/', date '2027-01-01', date '2026-12-18',
            'Tabela futura publicada pela Meta. Para o Brasil, os valores de lista e de faixas são IGUAIS aos de 01/10/2026 (a única mudança entre as tabelas é a utilidade/autenticação/serviço da Colômbia).') returning id into s_2027;

  -- lista vigente de 01/10/2026 a 31/12/2026
  insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, tier_to, unit_price_micros, valid_from, valid_to) values
    (s_list,'BRL','Brazil','marketing','list',0,null,321700, date '2026-10-01', date '2026-12-31'),
    (s_list,'BRL','Brazil','utility','list',0,null,35000, date '2026-10-01', date '2026-12-31'),
    (s_list,'BRL','Brazil','authentication','list',0,null,35000, date '2026-10-01', date '2026-12-31'),
    (s_list,'BRL','Brazil','service','list',0,null,35000, date '2026-10-01', date '2026-12-31');
  -- faixas de volume (utilidade e autenticação), mesma vigência
  insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, tier_to, unit_price_micros, valid_from, valid_to) values
    (s_tier,'BRL','Brazil','utility','tier',250001,2000000,33300, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','utility','tier',2000001,17000000,31500, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','utility','tier',17000001,35000000,29800, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','utility','tier',35000001,70000000,28000, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','utility','tier',70000001,null,26300, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','authentication','tier',500001,3000000,33300, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','authentication','tier',3000001,5250000,31500, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','authentication','tier',5250001,10000000,29800, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','authentication','tier',10000001,20000000,28000, date '2026-10-01', date '2026-12-31'),
    (s_tier,'BRL','Brazil','authentication','tier',20000001,null,26300, date '2026-10-01', date '2026-12-31');
  -- tabela de 01/01/2027 (vigência aberta): Brasil sem mudança
  insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, tier_to, unit_price_micros, valid_from, valid_to) values
    (s_2027,'BRL','Brazil','marketing','list',0,null,321700, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','list',0,null,35000, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','list',0,null,35000, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','service','list',0,null,35000, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','tier',250001,2000000,33300, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','tier',2000001,17000000,31500, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','tier',17000001,35000000,29800, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','tier',35000001,70000000,28000, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','utility','tier',70000001,null,26300, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','tier',500001,3000000,33300, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','tier',3000001,5250000,31500, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','tier',5250001,10000000,29800, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','tier',10000001,20000000,28000, date '2027-01-01', null),
    (s_2027,'BRL','Brazil','authentication','tier',20000001,null,26300, date '2027-01-01', null);
end $$;

-- ---------------------------------------------------------------- auxiliares de custo
-- conta de cobrança da organização (valores padrão se a linha não existir)
create or replace function private.chat_billing(p_org uuid) returns table (currency text, tz text, free_limit int) language sql stable security definer set search_path = '' as $$
  select coalesce(b.currency, 'BRL'), coalesce(b.billing_timezone, 'America/Sao_Paulo'), coalesce(b.free_tier_monthly, 1000)
    from (select 1) x left join public.chat_billing_account b on b.org_id = p_org $$;

create or replace function private.chat_market_of(p_digits text) returns text language sql stable security definer set search_path = '' as $$
  select c.market from public.chat_calling_codes c where p_digits is not null and p_digits like c.prefix || '%' order by length(c.prefix) desc limit 1 $$;

-- número de destino de uma conversa (mesma regra do envio)
create or replace function private.chat_dest_digits(p_conv uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(cs.wa_id, (select pc.normalized from public.person_contacts pc where pc.person_id = c.person_id and pc.org_id = c.org_id and pc.type in ('whatsapp','phone')
                              order by (pc.type = 'whatsapp') desc, pc.is_primary desc, pc.created_at limit 1))
    from public.crm_conversations c left join public.chat_contact_state cs on cs.person_id = c.person_id and cs.org_id = c.org_id where c.id = p_conv $$;

-- tarifa de lista vigente na data (faixa 1) para moeda/mercado/categoria
create or replace function private.chat_rate_lookup(p_currency text, p_market text, p_category text, p_on date) returns table (rate_id uuid, micros bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, r.unit_price_micros from public.chat_rates r
   where r.currency = p_currency and r.market = p_market and r.rate_type = 'list' and r.tier_from = 0
     and r.category = case p_category when 'marketing_lite' then 'marketing' else p_category end
     and r.valid_from <= p_on and (r.valid_to is null or r.valid_to >= p_on)
   order by r.valid_from desc limit 1 $$;

-- quantas mensagens de serviço do número já ocupam a franquia no intervalo
create or replace function private.chat_free_used(p_account uuid, p_from timestamptz, p_to timestamptz) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.chat_message_cost c
   where c.account_id = p_account and c.bucket_at >= p_from and c.bucket_at < p_to and c.level <> 'nao_cobrada'
     and coalesce(c.meta_category, c.est_category) = 'service' and coalesce(c.meta_type, '') <> 'free_entry_point' $$;

-- erro de contabilidade vira registro (não derruba o envio)
create or replace function private.chat_cost_issue(p_org uuid, p_wamid text, p_stage text, p_state text, p_msg text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chat_cost_issues (org_id, provider_message_id, stage, error) values (p_org, left(p_wamid, 200), left(p_stage, 40), left(coalesce(p_state, '') || ': ' || coalesce(p_msg, ''), 400));
exception when others then null;
end $$;

-- ---------------------------------------------------------------- orçamento: confere o mês e grava os alertas 50/75/90/100 %
create or replace function private.chat_budget_check(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_budget bigint; v_spent bigint; v_pct numeric; t int; v_from timestamptz; v_key text;
begin
  select b.amount_micros into v_budget from public.chat_budget_versions b where b.org_id = p_org order by b.valid_from desc, b.id desc limit 1;
  if v_budget is null then return; end if;
  v_from := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_key := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  select coalesce(sum(c.amount_micros), 0) into v_spent from public.chat_message_cost c where c.org_id = p_org and c.bucket_at >= v_from and c.level in ('estimado','classificado');
  v_pct := v_spent * 100.0 / v_budget;
  foreach t in array array[50, 75, 90, 100] loop
    if v_pct >= t then
      insert into public.chat_budget_alerts (org_id, month_key, threshold, spent_micros, budget_micros, percent) values (p_org, v_key, t, v_spent, v_budget, round(v_pct, 2)) on conflict do nothing;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- recálculo de UMA mensagem (idempotente; estimativa e classificação ficam congeladas depois de calculadas)
create or replace function private.chat_cost_recompute(p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.chat_message_cost; s public.chat_message_status; b record; v_bucket timestamptz; v_day date; v_failed boolean;
  v_rid uuid; v_micros bigint; v_used int; v_m0 timestamptz; v_m1 timestamptz; v_free boolean;
  n_amount bigint; n_level text; n_free boolean; n_market text;
begin
  select * into c from public.chat_message_cost where provider_message_id = p_wamid for update;
  if c.id is null then return; end if;
  select * into s from public.chat_message_status where provider_message_id = p_wamid;
  select * into b from private.chat_billing(c.org_id);
  v_bucket := coalesce(s.delivered_at, s.read_at, s.sent_at, c.bucket_at);                       -- a Meta cobra na entrega
  v_day := (v_bucket at time zone b.tz)::date;
  n_market := coalesce(c.market, private.chat_market_of(c.dest_digits));
  v_failed := coalesce(s.status = 'failed', false)
              or exists (select 1 from public.crm_messages m where m.provider_message_id = p_wamid and m.direction = 'outbound' and m.status = 'failed');

  if v_failed then
    update public.chat_message_cost set level = 'nao_cobrada', amount_micros = 0, is_free = true, bucket_at = v_bucket, market = n_market, currency = b.currency, updated_at = now()
     where id = c.id and (level <> 'nao_cobrada' or amount_micros is distinct from 0);
    return;
  end if;

  -- classificação pelo que a Meta informou (uma vez)
  if c.meta_category is not null and c.cls_done_at is null then
    v_free := c.meta_billable is false or coalesce(c.meta_type, '') like 'free\_%' or coalesce(c.meta_subtype, '') in ('free_tier','paid_exempt');
    if v_free then
      update public.chat_message_cost set cls_micros = 0, cls_free = true, cls_rate_id = null, cls_done_at = now() where id = c.id;
    elsif c.meta_category in ('marketing','marketing_lite','utility','authentication','authentication_international','service') and n_market is not null then
      select r.rate_id, r.micros into v_rid, v_micros from private.chat_rate_lookup(b.currency, n_market, case when c.meta_category = 'marketing_lite' then 'marketing' else c.meta_category end, v_day) r;   -- a tabela de marketing vale também para o Marketing Messages Lite (planilha oficial)
      if v_micros is not null then update public.chat_message_cost set cls_micros = v_micros, cls_free = (v_micros = 0), cls_rate_id = v_rid, cls_done_at = now() where id = c.id; end if;
    end if;
    select * into c from public.chat_message_cost where id = c.id;
  end if;

  -- estimativa no envio (uma vez)
  if c.est_category is not null and c.est_done_at is null then
    v_rid := null; v_micros := null; v_used := null;
    if c.est_category = 'service' then
      v_m0 := date_trunc('month', v_bucket at time zone b.tz) at time zone b.tz; v_m1 := (date_trunc('month', v_bucket at time zone b.tz) + interval '1 month') at time zone b.tz;
      select count(*)::int into v_used from public.chat_message_cost x
        where x.account_id = c.account_id and x.id <> c.id and x.bucket_at >= v_m0 and x.bucket_at < v_m1 and x.level <> 'nao_cobrada'
          and coalesce(x.meta_category, x.est_category) = 'service' and coalesce(x.meta_type, '') <> 'free_entry_point' and (x.bucket_at, x.id) < (v_bucket, c.id);
      if v_used < b.free_limit then v_micros := 0; end if;
    end if;
    if v_micros is null and n_market is not null then select r.rate_id, r.micros into v_rid, v_micros from private.chat_rate_lookup(b.currency, n_market, c.est_category, v_day) r; end if;
    if v_micros is not null then
      update public.chat_message_cost set est_micros = v_micros, est_free = (v_micros = 0), est_rate_id = v_rid, est_done_at = now(),
        est_basis = jsonb_build_object('category', c.est_category, 'market', n_market, 'currency', b.currency, 'free_tier', case when v_used is null then null else jsonb_build_object('used_before', v_used, 'limit', b.free_limit) end, 'on', v_day) where id = c.id;
    end if;
    select * into c from public.chat_message_cost where id = c.id;
  end if;

  if c.cls_micros is not null then n_level := 'classificado'; n_amount := c.cls_micros; n_free := coalesce(c.cls_free, false);
  elsif c.meta_category is not null then n_level := 'desconhecido'; n_amount := null; n_free := false;                          -- a Meta classificou, mas falta tarifa: não inventa nem usa a estimativa
  elsif c.est_micros is not null then n_level := 'estimado'; n_amount := c.est_micros; n_free := coalesce(c.est_free, false);
  else n_level := 'desconhecido'; n_amount := null; n_free := false; end if;

  if (c.level, c.amount_micros, c.is_free, c.bucket_at, c.market, c.currency) is distinct from (n_level, n_amount, n_free, v_bucket, n_market, b.currency) then
    update public.chat_message_cost set level = n_level, amount_micros = n_amount, is_free = n_free, bucket_at = v_bucket, market = n_market, currency = b.currency, updated_at = now() where id = c.id;
    perform private.chat_budget_check(c.org_id);
  end if;
end $$;

-- cria/atualiza a linha quando a Meta aceita a mensagem (wamid conhecido)
create or replace function private.chat_cost_register(p_message uuid, p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.crm_messages; a public.chat_accounts; v_cat text;
begin
  select * into m from public.crm_messages where id = p_message and direction = 'outbound' and provider = 'whatsapp_cloud';
  if m.id is null then return; end if;
  select * into a from public.chat_accounts where id = m.chat_account_id;
  if a.id is null then return; end if;
  v_cat := case when m.message_type = 'template' then (select lower(t.category) from public.chat_templates t where t.id = m.template_id) else 'service' end;
  if v_cat is null or v_cat not in ('marketing','utility','authentication','authentication_international','service') then v_cat := null; end if;
  insert into public.chat_message_cost as c (org_id, account_id, unit_id, provider_message_id, message_id, conversation_id, author_user_id, dest_digits, est_category)
    values (a.org_id, a.id, a.unit_id, p_wamid, m.id, m.conversation_id, m.author_user_id, nullif(private.chat_dest_digits(m.conversation_id), ''), v_cat)
  on conflict (provider_message_id) do update set message_id = coalesce(c.message_id, excluded.message_id), conversation_id = coalesce(c.conversation_id, excluded.conversation_id),
    author_user_id = coalesce(c.author_user_id, excluded.author_user_id), dest_digits = coalesce(c.dest_digits, excluded.dest_digits), est_category = coalesce(c.est_category, excluded.est_category), updated_at = now();
  perform private.chat_cost_recompute(p_wamid);
end $$;

-- aplica o objeto "pricing" do aviso de status (idempotente; evento fora de ordem cria a linha antes da mensagem)
create or replace function private.chat_cost_apply_pricing(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare pl jsonb := e.payload; pr jsonb := e.payload -> 'pricing'; v_w text := e.payload ->> 'wamid'; a public.chat_accounts; v_ts timestamptz; v_dest text; v_ev text := e.payload ->> 'status';
begin
  if pr is null or jsonb_typeof(pr) <> 'object' or v_w is null then return; end if;
  select * into a from public.chat_accounts where id = e.account_id;
  if a.id is null then return; end if;
  v_ts := least(coalesce(to_timestamp(nullif(pl ->> 'ts', '')::bigint), now()), now());
  v_dest := nullif(pl ->> 'recipient', ''); if v_dest !~ '^[0-9]{8,15}$' then v_dest := null; end if;
  insert into public.chat_message_cost as c (org_id, account_id, unit_id, provider_message_id, dest_digits, meta_category, meta_type, meta_subtype, meta_model, meta_billable, meta_event, meta_seen_at)
    values (a.org_id, a.id, a.unit_id, v_w, v_dest, nullif(pr ->> 'category', ''), nullif(pr ->> 'type', ''), nullif(pr ->> 'subtype', ''), nullif(pr ->> 'pricing_model', ''),
            case jsonb_typeof(pr -> 'billable') when 'boolean' then (pr ->> 'billable')::boolean end, case when v_ev in ('sent','delivered','read') then v_ev end, v_ts)
  on conflict (provider_message_id) do update set
    meta_conflict = c.meta_conflict or (c.meta_category is not null and excluded.meta_category is not null and c.meta_category is distinct from excluded.meta_category)
                                    or (c.meta_type is not null and excluded.meta_type is not null and c.meta_type is distinct from excluded.meta_type),
    meta_category = coalesce(c.meta_category, excluded.meta_category), meta_type = coalesce(c.meta_type, excluded.meta_type), meta_subtype = coalesce(c.meta_subtype, excluded.meta_subtype),
    meta_model = coalesce(c.meta_model, excluded.meta_model), meta_billable = coalesce(c.meta_billable, excluded.meta_billable),
    meta_event = coalesce(c.meta_event, excluded.meta_event), meta_seen_at = coalesce(c.meta_seen_at, excluded.meta_seen_at), dest_digits = coalesce(c.dest_digits, excluded.dest_digits), updated_at = now();
end $$;

-- ---------------------------------------------------------------- redefinições (partindo das definições mais recentes: 252)
create or replace function public.chat_send_accepted(p_message uuid, p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_wamid is null or length(p_wamid) not between 5 and 200 then raise exception 'identificador da Meta inválido'; end if;
  update public.crm_messages set status = 'accepted', status_at = now(), provider_message_id = p_wamid where id = p_message and status = 'sending';
  get diagnostics n = row_count;
  perform private.chat_sync_message_status(p_wamid);      -- o status pode ter chegado ANTES de este registro
  if n = 1 then
    begin perform private.chat_cost_register(p_message, p_wamid);
    exception when others then perform private.chat_cost_issue((select org_id from public.crm_messages where id = p_message), p_wamid, 'registro', sqlstate, sqlerrm); end;
  end if;
end $$;

create or replace function private.chat_apply_status(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare pl jsonb := e.payload; v_w text := pl ->> 'wamid'; v_st text := pl ->> 'status'; v_rank int; v_at timestamptz; v_code text; v_msg text;
begin
  if v_w is null or length(v_w) > 200 or v_st not in ('sent','delivered','read','failed') then return; end if;     -- outros estados (ex.: deleted) não interessam
  v_rank := private.chat_status_rank(v_st);
  v_at := least(coalesce(to_timestamp(nullif(pl ->> 'ts', '')::bigint), now()), now());
  v_code := nullif(left(coalesce(pl ->> 'error_code', ''), 20), '');
  v_msg := nullif(left(regexp_replace(coalesce(pl ->> 'error_title', ''), '[[:cntrl:]]', ' ', 'g'), 300), '');
  insert into public.chat_message_status as s (provider_message_id, status, rank, sent_at, delivered_at, read_at, failed_at, error_code, error_message)
    values (v_w, v_st, v_rank, case when v_st = 'sent' then v_at end, case when v_st = 'delivered' then v_at end, case when v_st = 'read' then v_at end,
            case when v_st = 'failed' then v_at end, case when v_st = 'failed' then v_code end, case when v_st = 'failed' then v_msg end)
  on conflict (provider_message_id) do update set
    status = case when excluded.rank > s.rank then excluded.status else s.status end, rank = greatest(s.rank, excluded.rank),
    sent_at = coalesce(s.sent_at, excluded.sent_at), delivered_at = coalesce(s.delivered_at, excluded.delivered_at), read_at = coalesce(s.read_at, excluded.read_at),
    failed_at = coalesce(s.failed_at, excluded.failed_at), error_code = coalesce(s.error_code, excluded.error_code), error_message = coalesce(s.error_message, excluded.error_message),
    updated_at = now();
  perform private.chat_sync_message_status(v_w);
  -- custos: nunca atrapalha o status; o erro fica em chat_cost_issues
  begin
    perform private.chat_cost_apply_pricing(e);
    perform private.chat_cost_recompute(v_w);
  exception when others then
    perform private.chat_cost_issue((select a.org_id from public.chat_accounts a where a.id = e.account_id), v_w, 'status', sqlstate, sqlerrm);
  end;
end $$;

-- ---------------------------------------------------------------- permissões internas
revoke all on function private.chat_billing(uuid), private.chat_market_of(text), private.chat_dest_digits(uuid), private.chat_rate_lookup(text, text, text, date), private.chat_free_used(uuid, timestamptz, timestamptz),
  private.chat_cost_issue(uuid, text, text, text, text), private.chat_budget_check(uuid), private.chat_cost_recompute(text), private.chat_cost_register(uuid, text), private.chat_cost_apply_pricing(public.chat_events),
  private.chat_apply_status(public.chat_events), private.chat_rates_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------- LEITURA: central de custos (somente administradores)
create or replace function private.chat_cost_sum(p_org uuid, p_from date, p_to date, p_unit uuid, p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('micros', coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0),
    'free', count(*) filter (where c.level in ('estimado','classificado') and c.amount_micros = 0 and c.level <> 'nao_cobrada'),
    'charged', count(*) filter (where c.level in ('estimado','classificado') and c.amount_micros > 0),
    'unknown', count(*) filter (where c.level = 'desconhecido'), 'not_charged', count(*) filter (where c.level = 'nao_cobrada'), 'total', count(*))
    from public.chat_message_cost c
   where c.org_id = p_org and c.bucket_at >= (p_from::timestamp at time zone 'America/Sao_Paulo') and c.bucket_at < ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user) $$;
revoke all on function private.chat_cost_sum(uuid, date, date, uuid, uuid) from public, anon, authenticated;

create or replace function public.chat_costs_overview(p_from date default null, p_to date default null, p_unit uuid default null, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_tz constant text := 'America/Sao_Paulo'; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_from date; v_to date; v_t0 timestamptz; v_t1 timestamptz; v_mon0 date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date; v_prev0 date; v_elapsed int;
  b record; v_budget bigint; v_spent bigint; v_today_spent bigint; v_first date; v_n int; v_avg numeric; v_p25 numeric; v_p75 numeric; v_left int; v_proj jsonb := null;
  v_bm0 timestamptz; v_bm1 timestamptz; v_res jsonb; v_week0 date := date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  v_from := coalesce(p_from, v_mon0); v_to := coalesce(p_to, v_today);
  if v_from > v_to or v_to - v_from > 400 then raise exception 'período inválido'; end if;
  v_t0 := v_from::timestamp at time zone v_tz; v_t1 := (v_to + 1)::timestamp at time zone v_tz;
  select * into b from private.chat_billing(v_org);
  v_prev0 := (v_mon0 - interval '1 month')::date; v_elapsed := v_today - v_mon0;

  -- orçamento e projeção (da organização inteira: o orçamento não muda com o filtro)
  select amount_micros into v_budget from public.chat_budget_versions where org_id = v_org order by valid_from desc, id desc limit 1;
  select coalesce((private.chat_cost_sum(v_org, v_mon0, v_today, null, null) ->> 'micros')::bigint, 0) into v_spent;
  select coalesce((private.chat_cost_sum(v_org, v_today, v_today, null, null) ->> 'micros')::bigint, 0) into v_today_spent;
  select min((c.bucket_at at time zone v_tz)::date) into v_first from public.chat_message_cost c where c.org_id = v_org;
  if v_first is not null then
    select count(*), avg(d.m), percentile_cont(0.25) within group (order by d.m), percentile_cont(0.75) within group (order by d.m) into v_n, v_avg, v_p25, v_p75
      from (select g::date dia, coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0) m
              from generate_series(greatest(v_today - 14, v_first)::timestamp, (v_today - 1)::timestamp, interval '1 day') g
              left join public.chat_message_cost c on c.org_id = v_org and c.bucket_at >= (g::date::timestamp at time zone v_tz) and c.bucket_at < ((g::date + 1)::timestamp at time zone v_tz)
             group by g) d;
    v_left := (date_trunc('month', v_today::timestamp) + interval '1 month - 1 day')::date - v_today;
    if v_n >= 7 then
      v_proj := jsonb_build_object('days_used', v_n, 'expected', round(v_spent + greatest(v_avg - v_today_spent, 0) + v_avg * v_left),
        'low', round(v_spent + greatest(v_p25 - v_today_spent, 0) + v_p25 * v_left), 'high', round(v_spent + greatest(v_p75 - v_today_spent, 0) + v_p75 * v_left));
    else v_proj := jsonb_build_object('days_used', v_n, 'expected', null); end if;
  end if;

  v_bm0 := date_trunc('month', now() at time zone b.tz) at time zone b.tz; v_bm1 := (date_trunc('month', now() at time zone b.tz) + interval '1 month') at time zone b.tz;

  v_res := jsonb_build_object(
    'timezone', v_tz, 'currency', b.currency, 'period', jsonb_build_object('from', v_from, 'to', v_to), 'today', v_today,
    'billing', (select jsonb_build_object('currency', x.currency, 'currency_source', x.currency_source, 'timezone', x.billing_timezone, 'timezone_source', x.timezone_source, 'meta_timezone_id', x.meta_timezone_id, 'verified_at', x.verified_at)
                  from public.chat_billing_account x where x.org_id = v_org),
    'kpi', jsonb_build_object('today', private.chat_cost_sum(v_org, v_today, v_today, p_unit, p_user), 'yesterday', private.chat_cost_sum(v_org, v_today - 1, v_today - 1, p_unit, p_user),
        'week', private.chat_cost_sum(v_org, v_week0, v_today, p_unit, p_user), 'month', private.chat_cost_sum(v_org, v_mon0, v_today, p_unit, p_user),
        'prev_month_same_days', private.chat_cost_sum(v_org, v_prev0, least(v_prev0 + v_elapsed, v_mon0 - 1), p_unit, p_user), 'prev_month', private.chat_cost_sum(v_org, v_prev0, v_mon0 - 1, p_unit, p_user)),
    'budget', case when v_budget is null then null else jsonb_build_object('amount_micros', v_budget, 'spent_micros', v_spent, 'balance_micros', v_budget - v_spent, 'percent', round(v_spent * 100.0 / v_budget, 1),
        'at_limit', 'avisar', 'alerts', coalesce((select jsonb_agg(jsonb_build_object('threshold', a.threshold, 'reached_at', a.reached_at, 'percent', a.percent) order by a.threshold)
                                                  from public.chat_budget_alerts a where a.org_id = v_org and a.month_key = to_char(now() at time zone v_tz, 'YYYY-MM')), '[]'::jsonb)) end,
    'projection', v_proj,
    'free_tier', coalesce((select jsonb_agg(jsonb_build_object('account_id', a.id, 'label', a.label, 'phone', a.display_phone, 'unit', u.name, 'limit', b.free_limit, 'used', private.chat_free_used(a.id, v_bm0, v_bm1),
          'meta_free', (select count(*) from public.chat_message_cost c where c.account_id = a.id and c.bucket_at >= v_bm0 and c.bucket_at < v_bm1 and c.meta_subtype = 'free_tier'),
          'month', to_char(now() at time zone b.tz, 'YYYY-MM')) order by a.created_at)
          from public.chat_accounts a join public.units u on u.id = a.unit_id where a.org_id = v_org and a.active), '[]'::jsonb),
    'period_totals', private.chat_cost_sum(v_org, v_from, v_to, p_unit, p_user),
    'by_level', (select jsonb_build_object(
        'estimado', jsonb_build_object('n', count(*) filter (where c.level = 'estimado'), 'micros', coalesce(sum(c.amount_micros) filter (where c.level = 'estimado'), 0)),
        'classificado', jsonb_build_object('n', count(*) filter (where c.level = 'classificado'), 'micros', coalesce(sum(c.amount_micros) filter (where c.level = 'classificado'), 0)),
        'desconhecido', jsonb_build_object('n', count(*) filter (where c.level = 'desconhecido')),
        'nao_cobrada', jsonb_build_object('n', count(*) filter (where c.level = 'nao_cobrada')),
        'conciliado', jsonb_build_object('available', false), 'faturado', jsonb_build_object('available', false))
        from public.chat_message_cost c where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user)),
    'by_category', coalesce((select jsonb_agg(x order by (x ->> 'micros')::bigint desc) from (
        select jsonb_build_object('category', coalesce(c.meta_category, c.est_category, 'desconhecida'), 'n', count(*), 'micros', coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0),
               'free', count(*) filter (where c.level in ('estimado','classificado') and c.amount_micros = 0), 'unknown', count(*) filter (where c.level = 'desconhecido')) x
          from public.chat_message_cost c where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user)
         group by coalesce(c.meta_category, c.est_category, 'desconhecida')) q), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d.dia, 'classificado', d.cls, 'estimado', d.est, 'free', d.fr, 'charged', d.ch, 'unknown', d.un) order by d.dia) from (
        select g::date dia, coalesce(sum(c.amount_micros) filter (where c.level = 'classificado'), 0) cls, coalesce(sum(c.amount_micros) filter (where c.level = 'estimado'), 0) est,
               count(c.id) filter (where c.level in ('estimado','classificado') and c.amount_micros = 0) fr, count(c.id) filter (where c.level in ('estimado','classificado') and c.amount_micros > 0) ch,
               count(c.id) filter (where c.level = 'desconhecido') un
          from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') g
          left join public.chat_message_cost c on c.org_id = v_org and c.bucket_at >= (g::date::timestamp at time zone v_tz) and c.bucket_at < ((g::date + 1)::timestamp at time zone v_tz)
               and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user)
         group by g) d), '[]'::jsonb),
    'averages', (select jsonb_build_object(
        'conversations', count(distinct c.conversation_id) filter (where c.level in ('estimado','classificado')),
        'per_conversation', case when count(distinct c.conversation_id) filter (where c.level in ('estimado','classificado')) > 0
              then round(coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0)::numeric / count(distinct c.conversation_id) filter (where c.level in ('estimado','classificado'))) end,
        'leads', count(distinct cv.person_id) filter (where c.level in ('estimado','classificado')),
        'per_lead', case when count(distinct cv.person_id) filter (where c.level in ('estimado','classificado')) > 0
              then round(coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0)::numeric / count(distinct cv.person_id) filter (where c.level in ('estimado','classificado'))) end,
        'patients', count(distinct cv.person_id) filter (where c.level in ('estimado','classificado') and pk.person_id is not null),
        'per_patient', case when count(distinct cv.person_id) filter (where c.level in ('estimado','classificado') and pk.person_id is not null) > 0
              then round(coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado') and pk.person_id is not null), 0)::numeric
                         / count(distinct cv.person_id) filter (where c.level in ('estimado','classificado') and pk.person_id is not null)) end)
        from public.chat_message_cost c left join public.crm_conversations cv on cv.id = c.conversation_id
        left join public.person_kinds pk on pk.person_id = cv.person_id and pk.kind = 'patient'
       where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user)),
    'issues', (select count(*) from public.chat_cost_issues i where i.org_id = v_org and i.created_at > now() - interval '30 days'),
    'filters', jsonb_build_object(
        'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name) from public.units u where u.org_id = v_org and u.active), '[]'::jsonb),
        'attendants', coalesce((select jsonb_agg(jsonb_build_object('id', x.uid, 'name', x.nm) order by x.nm) from (
            select distinct c.author_user_id uid, coalesce(ua.display_name, 'Sem nome') nm from public.chat_message_cost c left join public.user_accounts ua on ua.user_id = c.author_user_id
             where c.org_id = v_org and c.author_user_id is not null) x), '[]'::jsonb)));
  return v_res;
end $$;

create or replace function public.chat_costs_breakdown(p_dim text, p_from date default null, p_to date default null, p_unit uuid default null, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_tz constant text := 'America/Sao_Paulo'; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_from date; v_to date; v_t0 timestamptz; v_t1 timestamptz;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_dim not in ('attendant','unit','conversation','lead') then raise exception 'dimensão inválida'; end if;
  v_from := coalesce(p_from, date_trunc('month', v_today::timestamp)::date); v_to := coalesce(p_to, v_today);
  if v_from > v_to or v_to - v_from > 400 then raise exception 'período inválido'; end if;
  v_t0 := v_from::timestamp at time zone v_tz; v_t1 := (v_to + 1)::timestamp at time zone v_tz;
  return coalesce((select jsonb_agg(r order by (r ->> 'micros')::bigint desc, r ->> 'label') from (
    select jsonb_build_object('key', k, 'label', coalesce(l, 'Sem informação'), 'n', n, 'free', fr, 'charged', ch, 'unknown', un, 'micros', m, 'conversations', cvs) r from (
      select case p_dim when 'attendant' then c.author_user_id::text when 'unit' then c.unit_id::text when 'conversation' then c.conversation_id::text else cv.person_id::text end k,
             case p_dim when 'attendant' then coalesce(ua.display_name, 'Sem atendente') when 'unit' then u.name when 'conversation' then pe.full_name || ' · ' || coalesce(u2.name, '') else pe.full_name end l,
             count(*) n, count(*) filter (where c.level in ('estimado','classificado') and c.amount_micros = 0) fr, count(*) filter (where c.level in ('estimado','classificado') and c.amount_micros > 0) ch,
             count(*) filter (where c.level = 'desconhecido') un, coalesce(sum(c.amount_micros) filter (where c.level in ('estimado','classificado')), 0) m, count(distinct c.conversation_id) cvs
        from public.chat_message_cost c
        left join public.crm_conversations cv on cv.id = c.conversation_id
        left join public.people pe on pe.id = cv.person_id
        left join public.units u on u.id = c.unit_id left join public.units u2 on u2.id = cv.unit_id
        left join public.user_accounts ua on ua.user_id = c.author_user_id
       where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and (p_unit is null or c.unit_id = p_unit) and (p_user is null or c.author_user_id = p_user)
       group by 1, 2 order by 7 desc nulls last limit 50) g) q), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- tarifas (leitura e importação futura)
create or replace function public.chat_rates_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object('today', v_today,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'currency', s.currency, 'file_name', s.file_name, 'sha256', s.file_sha256, 'origin_url', s.origin_url, 'effective_from', s.effective_from, 'retrieved_on', s.retrieved_on, 'note', s.note) order by s.effective_from desc, s.created_at) from public.chat_rate_sources s), '[]'::jsonb),
    'rates', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'source_id', r.source_id, 'currency', r.currency, 'market', r.market, 'category', r.category, 'rate_type', r.rate_type, 'tier_from', r.tier_from, 'tier_to', r.tier_to,
        'price_micros', r.unit_price_micros, 'valid_from', r.valid_from, 'valid_to', r.valid_to, 'current', (r.valid_from <= v_today and (r.valid_to is null or r.valid_to >= v_today)), 'future', r.valid_from > v_today)
        order by r.market, r.valid_from desc, r.category, r.tier_from) from public.chat_rates r), '[]'::jsonb),
    'markets', coalesce((select jsonb_agg(jsonb_build_object('prefix', c.prefix, 'market', c.market) order by c.prefix) from public.chat_calling_codes c), '[]'::jsonb));
end $$;

-- importação de uma nova tabela oficial (arquivo já convertido pelo script supabase/tools/tarifas-meta-para-json.py): fecha as vigências abertas anteriores e NUNCA apaga histórico
create or replace function public.chat_rates_import(p_source jsonb, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_sid uuid; r jsonb; v_from date; v_n int := 0; v_closed int := 0; k int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 3000 then raise exception 'lista de tarifas inválida'; end if;
  v_from := (p_source ->> 'effective_from')::date;
  insert into public.chat_rate_sources (kind, currency, file_name, file_sha256, origin_url, effective_from, retrieved_on, note, imported_by)
    values (p_source ->> 'kind', p_source ->> 'currency', p_source ->> 'file_name', p_source ->> 'file_sha256', p_source ->> 'origin_url', v_from, coalesce((p_source ->> 'retrieved_on')::date, (now() at time zone 'America/Sao_Paulo')::date), left(p_source ->> 'note', 400), v_me)
    returning id into v_sid;                                                                                                              -- o hash é único: o mesmo arquivo não entra duas vezes
  for r in select * from jsonb_array_elements(p_rows) loop
    update public.chat_rates set valid_to = v_from - 1 where currency = r ->> 'currency' and market = r ->> 'market' and category = r ->> 'category' and rate_type = r ->> 'rate_type'
       and tier_from = coalesce((r ->> 'tier_from')::bigint, 0) and valid_to is null and valid_from < v_from;
    get diagnostics k = row_count; v_closed := v_closed + k;
    insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, tier_to, unit_price_micros, valid_from, valid_to)
      values (v_sid, r ->> 'currency', r ->> 'market', r ->> 'category', r ->> 'rate_type', coalesce((r ->> 'tier_from')::bigint, 0), (r ->> 'tier_to')::bigint, (r ->> 'unit_price_micros')::bigint, v_from, (r ->> 'valid_to')::date);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'source_id', v_sid, 'inserted', v_n, 'closed_previous', v_closed);
end $$;

-- ---------------------------------------------------------------- conta de cobrança e cotação
create or replace function public.chat_billing_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object('account', (select to_jsonb(x) - 'org_id' from public.chat_billing_account x where x.org_id = v_org),
    'fx', (select to_jsonb(f) - 'org_id' from public.chat_fx_rates f where f.org_id = v_org order by f.quoted_on desc, f.created_at desc limit 1));
end $$;

create or replace function public.chat_billing_save(p_currency text, p_timezone text, p_meta_timezone_id text default null, p_source text default 'manual') returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then return jsonb_build_object('ok', false, 'reason', 'moeda', 'message', 'Informe a moeda com 3 letras (ex.: BRL).'); end if;
  if p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = p_timezone) then return jsonb_build_object('ok', false, 'reason', 'fuso', 'message', 'Fuso horário inválido (ex.: America/Sao_Paulo).'); end if;
  if p_source not in ('manual','meta') then return jsonb_build_object('ok', false, 'reason', 'fonte', 'message', 'Origem inválida.'); end if;
  insert into public.chat_billing_account (org_id, currency, currency_source, billing_timezone, timezone_source, meta_timezone_id, verified_at, verified_by)
    values (v_org, p_currency, p_source, p_timezone, p_source, left(p_meta_timezone_id, 40), now(), v_me)
  on conflict (org_id) do update set currency = excluded.currency, currency_source = excluded.currency_source, billing_timezone = excluded.billing_timezone, timezone_source = excluded.timezone_source,
    meta_timezone_id = coalesce(excluded.meta_timezone_id, public.chat_billing_account.meta_timezone_id), verified_at = now(), verified_by = v_me, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- leitura direta da conta na Meta (feita pela função hp-chat com o token do servidor): grava a moeda confirmada e o id de fuso informado; o fuso IANA continua "a confirmar" até alguém indicar
create or replace function public.chat_billing_meta_set(p_currency text, p_meta_timezone_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then return jsonb_build_object('ok', false, 'reason', 'moeda'); end if;
  insert into public.chat_billing_account (org_id, currency, currency_source, meta_timezone_id, verified_at, verified_by) values (v_org, p_currency, 'meta', left(p_meta_timezone_id, 40), now(), v_me)
  on conflict (org_id) do update set currency = excluded.currency, currency_source = 'meta', meta_timezone_id = coalesce(excluded.meta_timezone_id, public.chat_billing_account.meta_timezone_id), verified_at = now(), verified_by = v_me, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_fx_save(p_from text, p_rate numeric, p_source text, p_quoted_on date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_from !~ '^[A-Z]{3}$' or p_from = 'BRL' then return jsonb_build_object('ok', false, 'reason', 'moeda', 'message', 'Informe a moeda de cobrança (diferente de BRL).'); end if;
  if p_rate is null or p_rate <= 0 or p_rate > 1000000 then return jsonb_build_object('ok', false, 'reason', 'cotacao', 'message', 'Cotação inválida.'); end if;
  if p_source is null or length(btrim(p_source)) < 2 then return jsonb_build_object('ok', false, 'reason', 'fonte', 'message', 'Informe a fonte da cotação.'); end if;
  if p_quoted_on is null or p_quoted_on > (now() at time zone 'America/Sao_Paulo')::date then return jsonb_build_object('ok', false, 'reason', 'data', 'message', 'Informe a data da cotação.'); end if;
  insert into public.chat_fx_rates (org_id, from_currency, to_currency, rate, source, quoted_on, created_by) values (v_org, p_from, 'BRL', p_rate, left(btrim(p_source), 200), p_quoted_on, v_me);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- orçamento: leitura, alteração (com histórico), destinatários, alertas
create or replace function private.chat_budget_recipient_ids(p_org uuid) returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  select r.user_id from public.chat_budget_recipients r where r.org_id = p_org
  union
  select ra.user_id from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id and ua.status = 'active'
   where ra.org_id = p_org and ra.role in ('manager','ops_admin') and ra.unit_id is null and ra.revoked_at is null and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())
     and not exists (select 1 from public.chat_budget_recipients x where x.org_id = p_org) $$;
revoke all on function private.chat_budget_recipient_ids(uuid) from public, anon, authenticated;

create or replace function public.chat_budget_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'current', (select jsonb_build_object('amount_micros', b.amount_micros, 'currency', b.currency, 'at_limit', b.at_limit, 'since', b.valid_from) from public.chat_budget_versions b where b.org_id = v_org order by b.valid_from desc, b.id desc limit 1),
    'history', coalesce((select jsonb_agg(jsonb_build_object('amount_micros', h.amount_micros, 'currency', h.currency, 'note', h.note, 'at', h.valid_from, 'by', ua.display_name) order by h.valid_from desc, h.id desc)
                           from (select * from public.chat_budget_versions where org_id = v_org order by valid_from desc, id desc limit 30) h left join public.user_accounts ua on ua.user_id = h.created_by), '[]'::jsonb),
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', coalesce(ua.display_name, 'Sem nome'))) from private.chat_budget_recipient_ids(v_org) x left join public.user_accounts ua on ua.user_id = x.user_id), '[]'::jsonb),
    'recipients_default', not exists (select 1 from public.chat_budget_recipients where org_id = v_org),
    'candidates', coalesce((select jsonb_agg(distinct jsonb_build_object('user_id', ra.user_id, 'name', coalesce(ua.display_name, 'Sem nome'))) from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id and ua.status = 'active'
                               where ra.org_id = v_org and ra.role in ('manager','ops_admin') and ra.unit_id is null and ra.revoked_at is null and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'month', a.month_key, 'threshold', a.threshold, 'percent', a.percent, 'spent_micros', a.spent_micros, 'budget_micros', a.budget_micros, 'reached_at', a.reached_at,
                          'read', exists (select 1 from public.chat_budget_alert_reads rd where rd.alert_id = a.id and rd.user_id = (select auth.uid()))) order by a.reached_at desc)
                           from (select * from public.chat_budget_alerts where org_id = v_org order by reached_at desc limit 30) a), '[]'::jsonb));
end $$;

create or replace function public.chat_budget_save(p_amount numeric, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_micros bigint;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'Informe um valor mensal entre R$ 0,01 e R$ 10.000.000,00.'); end if;
  v_micros := round(p_amount * 1000000);
  insert into public.chat_budget_versions (org_id, amount_micros, currency, note, created_by) values (v_org, v_micros, (select currency from private.chat_billing(v_org)), nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_me);
  perform private.chat_budget_check(v_org);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_budget_recipients_save(p_users uuid[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); u uuid;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_users is null or cardinality(p_users) > 50 then return jsonb_build_object('ok', false, 'reason', 'lista', 'message', 'Lista de destinatários inválida.'); end if;
  foreach u in array p_users loop
    if not exists (select 1 from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id and ua.status = 'active' where ra.user_id = u and ra.org_id = v_org and ra.role in ('manager','ops_admin') and ra.unit_id is null and ra.revoked_at is null and (ra.valid_until is null or ra.valid_until > now())) then
      return jsonb_build_object('ok', false, 'reason', 'papel', 'message', 'Só administradores e gestores podem receber os alertas.'); end if;
  end loop;
  delete from public.chat_budget_recipients where org_id = v_org and not (user_id = any (p_users));
  insert into public.chat_budget_recipients (org_id, user_id, added_by) select v_org, x, v_me from unnest(p_users) x on conflict do nothing;
  return jsonb_build_object('ok', true, 'default', cardinality(p_users) = 0);
end $$;

create or replace function public.chat_budget_alerts_pending() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from private.chat_budget_recipient_ids(v_org) x where x.user_id = v_me) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'threshold', a.threshold, 'percent', a.percent, 'spent_micros', a.spent_micros, 'budget_micros', a.budget_micros, 'reached_at', a.reached_at, 'month', a.month_key) order by a.threshold desc)
                     from public.chat_budget_alerts a where a.org_id = v_org and a.month_key = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')
                      and not exists (select 1 from public.chat_budget_alert_reads rd where rd.alert_id = a.id and rd.user_id = v_me)), '[]'::jsonb);
end $$;

create or replace function public.chat_budget_alert_read(p_alert uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from public.chat_budget_alerts where id = p_alert and org_id = v_org) then raise exception 'alerta não encontrado'; end if;
  insert into public.chat_budget_alert_reads (alert_id, user_id) values (p_alert, v_me) on conflict do nothing;
end $$;

-- ---------------------------------------------------------------- estimativa ANTES do envio (aviso discreto no compositor)
create or replace function public.chat_cost_preview(p_conversation uuid, p_kind text default 'text', p_template uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid()); c public.crm_conversations; a public.chat_accounts; b record; v_cat text; v_dest text; v_market text; v_rid uuid; v_micros bigint; v_used int; v_m0 timestamptz; v_m1 timestamptz; v_today date;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.conv_can_reply(c.id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'nao_configurado'); end if;
  select * into b from private.chat_billing(c.org_id);
  v_cat := case when p_kind = 'template' then (select lower(t.category) from public.chat_templates t where t.id = p_template and t.account_id = a.id) else 'service' end;
  if v_cat is null or v_cat not in ('marketing','utility','authentication','authentication_international','service') then return jsonb_build_object('ok', true, 'charge', 'unknown', 'reason', 'categoria'); end if;
  v_dest := private.chat_dest_digits(c.id); v_market := private.chat_market_of(v_dest); v_today := (now() at time zone b.tz)::date;
  if v_cat = 'service' then
    v_m0 := date_trunc('month', now() at time zone b.tz) at time zone b.tz; v_m1 := (date_trunc('month', now() at time zone b.tz) + interval '1 month') at time zone b.tz;
    v_used := private.chat_free_used(a.id, v_m0, v_m1);
    if v_used < b.free_limit then return jsonb_build_object('ok', true, 'charge', 'free', 'category', v_cat, 'micros', 0, 'currency', b.currency, 'free_tier', jsonb_build_object('used', v_used, 'limit', b.free_limit), 'level', 'estimado'); end if;
  end if;
  if v_market is null then return jsonb_build_object('ok', true, 'charge', 'unknown', 'reason', 'mercado', 'category', v_cat); end if;
  select r.rate_id, r.micros into v_rid, v_micros from private.chat_rate_lookup(b.currency, v_market, v_cat, v_today) r;
  if v_micros is null then return jsonb_build_object('ok', true, 'charge', 'unknown', 'reason', 'tarifa', 'category', v_cat); end if;
  return jsonb_build_object('ok', true, 'charge', case when v_micros = 0 then 'free' else 'charged' end, 'category', v_cat, 'micros', v_micros, 'currency', b.currency, 'level', 'estimado',
    'free_tier', case when v_cat = 'service' then jsonb_build_object('used', v_used, 'limit', b.free_limit) end);
end $$;

-- tenta de novo SÓ os custos desconhecidos (ex.: depois de importar uma tarifa); custo já conhecido nunca é recalculado
create or replace function public.chat_cost_reprocess_unknown() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); w text; n int := 0; v_before int; v_after int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select count(*) into v_before from public.chat_message_cost where org_id = v_org and level = 'desconhecido';
  for w in select provider_message_id from public.chat_message_cost where org_id = v_org and level = 'desconhecido' order by bucket_at limit 1000 loop
    begin perform private.chat_cost_recompute(w); n := n + 1; exception when others then perform private.chat_cost_issue(v_org, w, 'reprocesso', sqlstate, sqlerrm); end;
  end loop;
  select count(*) into v_after from public.chat_message_cost where org_id = v_org and level = 'desconhecido';
  return jsonb_build_object('ok', true, 'tried', n, 'resolved', greatest(v_before - v_after, 0), 'still_unknown', v_after);
end $$;

-- ---------------------------------------------------------------- permissões (repetidas ao redefinir)
revoke all on function public.chat_costs_overview(date, date, uuid, uuid), public.chat_costs_breakdown(text, date, date, uuid, uuid), public.chat_rates_overview(), public.chat_rates_import(jsonb, jsonb),
  public.chat_billing_get(), public.chat_billing_save(text, text, text, text), public.chat_billing_meta_set(text, text), public.chat_fx_save(text, numeric, text, date),
  public.chat_budget_get(), public.chat_budget_save(numeric, text), public.chat_budget_recipients_save(uuid[]), public.chat_budget_alerts_pending(), public.chat_budget_alert_read(uuid),
  public.chat_cost_preview(uuid, text, uuid), public.chat_cost_reprocess_unknown() from public, anon;
grant execute on function public.chat_costs_overview(date, date, uuid, uuid), public.chat_costs_breakdown(text, date, date, uuid, uuid), public.chat_rates_overview(), public.chat_rates_import(jsonb, jsonb),
  public.chat_billing_get(), public.chat_billing_save(text, text, text, text), public.chat_billing_meta_set(text, text), public.chat_fx_save(text, numeric, text, date),
  public.chat_budget_get(), public.chat_budget_save(numeric, text), public.chat_budget_recipients_save(uuid[]), public.chat_budget_alerts_pending(), public.chat_budget_alert_read(uuid),
  public.chat_cost_preview(uuid, text, uuid), public.chat_cost_reprocess_unknown() to authenticated;
-- chat_send_accepted continua só para o servidor (service role), como antes
revoke all on function public.chat_send_accepted(uuid, text) from public, anon, authenticated;
grant execute on function public.chat_send_accepted(uuid, text) to service_role;

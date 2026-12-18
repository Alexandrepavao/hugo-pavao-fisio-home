-- HP Chat · Sprint 02.6.4 — Dados oficiais da Meta (pricing_analytics): armazenamento idempotente, histórico de sincronização e comparação com o razão interno.
-- Somente leitura na Meta. Aditiva (nenhuma tabela existente é alterada). Valores em "micros" (R$ 1 = 1.000.000), inteiros.
-- Dados SIMULADOS (só para testar a tela) ficam sempre marcados (simulated = true) e nunca entram na conciliação real da 02.7.
-- Aplicar no Dev (fsvtzowcwhvwtluwrhnb). Reversão: rollback-262.sql.

create table public.chat_meta_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null default 'pricing_analytics' check (kind = 'pricing_analytics'),
  mode text not null check (mode in ('real','simulado')),
  trigger text not null default 'manual' check (trigger in ('manual','automatica')),
  period_from date not null, period_to date not null, granularity text not null default 'DAILY' check (granularity in ('DAILY','HALF_HOUR','MONTHLY')),
  status text not null default 'em_andamento' check (status in ('em_andamento','ok','parcial','erro')),
  pages int not null default 0 check (pages >= 0), rows_count int not null default 0 check (rows_count >= 0), retries int not null default 0 check (retries >= 0),
  http_status int, error_code text check (error_code is null or length(error_code) <= 40), error_message text check (error_message is null or length(error_message) <= 300),
  requested_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
  check (period_from <= period_to)
);
create index chat_meta_runs_idx on public.chat_meta_runs (org_id, started_at desc);

create table public.chat_meta_pricing (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  waba_id text check (waba_id is null or waba_id ~ '^[0-9]{5,30}$'),
  run_id uuid references public.chat_meta_runs(id) on delete set null,
  simulated boolean not null default false,
  granularity text not null default 'DAILY',
  start_at timestamptz not null, end_at timestamptz not null,
  country text check (country is null or country ~ '^[A-Za-z]{2}$'),
  category text check (category is null or category ~ '^[a-z_]{1,40}$'),
  pricing_type text check (pricing_type is null or pricing_type ~ '^[a-z_]{1,40}$'),
  tier text check (tier is null or length(tier) <= 40),
  phone text check (phone is null or phone ~ '^[0-9+]{5,20}$'),
  volume bigint not null default 0 check (volume >= 0),
  cost_micros bigint check (cost_micros is null or cost_micros >= 0),            -- nulo = a Meta não informou custo (nunca zero por omissão)
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  fetched_at timestamptz not null default now()
);
-- idempotência: a mesma fatia (período × país × categoria × tipo × faixa × número) tem UMA linha; reprocessar atualiza, não duplica
create unique index chat_meta_pricing_key on public.chat_meta_pricing (org_id, simulated, granularity, start_at, coalesce(country, ''), coalesce(category, ''), coalesce(pricing_type, ''), coalesce(tier, ''), coalesce(phone, ''));
create index chat_meta_pricing_time on public.chat_meta_pricing (org_id, start_at);

create table public.chat_meta_sync_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  auto_enabled boolean not null default false,                 -- estrutura pronta; nenhum agendador está ligado
  auto_interval_hours int not null default 24 check (auto_interval_hours between 1 and 168),
  tolerance_pct numeric(6,3) not null default 1.000 check (tolerance_pct between 0 and 100),
  tolerance_abs_micros bigint not null default 10000 check (tolerance_abs_micros between 0 and 100000000),   -- R$ 0,01
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now()
);

create trigger audit_chat_meta_sync_settings after insert or update on public.chat_meta_sync_settings for each row execute function private.audit_row('auto_enabled','auto_interval_hours','tolerance_pct','tolerance_abs_micros');
alter table public.chat_meta_runs enable row level security; alter table public.chat_meta_pricing enable row level security; alter table public.chat_meta_sync_settings enable row level security;
revoke all on public.chat_meta_runs, public.chat_meta_pricing, public.chat_meta_sync_settings from anon, authenticated, public;

-- ---------------------------------------------------------------- gravação (chamada pela função hp-chat com o JWT do administrador que pediu a sincronização)
create or replace function public.chat_meta_run_start(p_from date, p_to date, p_granularity text default 'DAILY', p_trigger text default 'manual') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'período inválido (máximo de 1 ano)'; end if;
  if p_granularity not in ('DAILY','HALF_HOUR','MONTHLY') then raise exception 'granularidade inválida'; end if;
  insert into public.chat_meta_runs (org_id, mode, trigger, period_from, period_to, granularity, requested_by) values (v_org, 'real', case when p_trigger = 'automatica' then 'automatica' else 'manual' end, p_from, p_to, p_granularity, (select auth.uid())) returning id into v_id;
  return v_id;
end $$;

create or replace function public.chat_meta_ingest(p_run uuid, p_waba text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); r public.chat_meta_runs; n int := 0; x jsonb; v_cur text;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select * into r from public.chat_meta_runs where id = p_run and org_id = v_org and mode = 'real' and status = 'em_andamento';
  if r.id is null then raise exception 'execução não encontrada ou já encerrada'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'lote inválido'; end if;
  select currency into v_cur from private.chat_billing(v_org);
  for x in select * from jsonb_array_elements(p_rows) loop
    insert into public.chat_meta_pricing as m (org_id, waba_id, run_id, simulated, granularity, start_at, end_at, country, category, pricing_type, tier, phone, volume, cost_micros, currency)
      values (v_org, nullif(p_waba, ''), p_run, false, r.granularity, (x ->> 'start')::timestamptz, (x ->> 'end')::timestamptz, upper(nullif(x ->> 'country', '')), lower(replace(nullif(x ->> 'category', ''), '-', '_')), lower(nullif(x ->> 'type', '')), nullif(x ->> 'tier', ''), nullif(x ->> 'phone', ''),
              greatest(coalesce((x ->> 'volume')::bigint, 0), 0), (x ->> 'cost_micros')::bigint, v_cur)
    on conflict (org_id, simulated, granularity, start_at, coalesce(country, ''), coalesce(category, ''), coalesce(pricing_type, ''), coalesce(tier, ''), coalesce(phone, ''))
    do update set volume = excluded.volume, cost_micros = excluded.cost_micros, end_at = excluded.end_at, run_id = excluded.run_id, fetched_at = now(), currency = excluded.currency;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'upserted', n);
end $$;

create or replace function public.chat_meta_run_finish(p_run uuid, p_status text, p_pages int, p_rows int, p_http int, p_code text, p_message text, p_retries int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_status not in ('ok','parcial','erro') then raise exception 'estado inválido'; end if;
  update public.chat_meta_runs set status = p_status, pages = greatest(coalesce(p_pages, 0), 0), rows_count = greatest(coalesce(p_rows, 0), 0), retries = greatest(coalesce(p_retries, 0), 0), http_status = p_http,
         error_code = left(nullif(p_code, ''), 40), error_message = left(nullif(regexp_replace(coalesce(p_message, ''), '[[:cntrl:]]', ' ', 'g'), ''), 300), finished_at = now()
   where id = p_run and org_id = v_org and status = 'em_andamento';
end $$;

-- ---------------------------------------------------------------- leitura: estado da conexão, histórico, configuração
create or replace function public.chat_meta_sync_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); last_real record; st record;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select * into last_real from public.chat_meta_runs where org_id = v_org and mode = 'real' order by started_at desc limit 1;
  select * into st from public.chat_meta_sync_settings where org_id = v_org;
  return jsonb_build_object(
    'connection', case when last_real.id is null then 'nunca_sincronizado' when last_real.status = 'erro' then 'erro' when last_real.status = 'em_andamento' then 'sincronizando' else 'ok' end,
    'last_ok_at', (select max(finished_at) from public.chat_meta_runs where org_id = v_org and mode = 'real' and status in ('ok','parcial')),
    'last_run', case when last_real.id is null then null else jsonb_build_object('status', last_real.status, 'at', last_real.started_at, 'error_code', last_real.error_code, 'error_message', last_real.error_message, 'http_status', last_real.http_status) end,
    'rows', jsonb_build_object('real', (select count(*) from public.chat_meta_pricing where org_id = v_org and not simulated), 'simulated', (select count(*) from public.chat_meta_pricing where org_id = v_org and simulated)),
    'coverage', (select jsonb_build_object('from', min(start_at), 'to', max(end_at)) from public.chat_meta_pricing where org_id = v_org and not simulated),
    'settings', jsonb_build_object('auto_enabled', coalesce(st.auto_enabled, false), 'auto_interval_hours', coalesce(st.auto_interval_hours, 24), 'tolerance_pct', coalesce(st.tolerance_pct, 1.000), 'tolerance_abs_micros', coalesce(st.tolerance_abs_micros, 10000)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'mode', h.mode, 'trigger', h.trigger, 'from', h.period_from, 'to', h.period_to, 'status', h.status, 'pages', h.pages, 'rows', h.rows_count, 'retries', h.retries, 'http_status', h.http_status,
        'error_code', h.error_code, 'error_message', h.error_message, 'started_at', h.started_at, 'finished_at', h.finished_at, 'by', ua.display_name) order by h.started_at desc)
        from (select * from public.chat_meta_runs where org_id = v_org order by started_at desc limit 20) h left join public.user_accounts ua on ua.user_id = h.requested_by), '[]'::jsonb),
    'permission_note', 'A leitura usa o token do servidor (WhatsApp) com acesso de leitura à conta do WhatsApp Business. O HP Chat não altera permissões da Meta. Se a Meta recusar, o erro aparece no histórico e os dados simulados permanecem identificados.');
end $$;

create or replace function public.chat_meta_settings_save(p_auto boolean, p_interval int, p_tolerance_pct numeric, p_tolerance_abs_micros bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_interval is null or p_interval < 1 or p_interval > 168 or p_tolerance_pct is null or p_tolerance_pct < 0 or p_tolerance_pct > 100 or p_tolerance_abs_micros is null or p_tolerance_abs_micros < 0 or p_tolerance_abs_micros > 100000000 then
    return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'Confira o intervalo (1 a 168 horas) e as tolerâncias.'); end if;
  insert into public.chat_meta_sync_settings (org_id, auto_enabled, auto_interval_hours, tolerance_pct, tolerance_abs_micros, updated_by) values (v_org, coalesce(p_auto, false), p_interval, p_tolerance_pct, p_tolerance_abs_micros, v_me)
    on conflict (org_id) do update set auto_enabled = excluded.auto_enabled, auto_interval_hours = excluded.auto_interval_hours, tolerance_pct = excluded.tolerance_pct, tolerance_abs_micros = excluded.tolerance_abs_micros, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true, 'note', case when coalesce(p_auto, false) then 'Sincronização automática registrada, mas nenhum agendador está ligado nesta etapa: só a manual roda.' end);
end $$;

-- ---------------------------------------------------------------- comparação: estimativa do HP × classificação pelo webhook × agregados da Meta (dia × categoria)
create or replace function public.chat_meta_compare(p_from date, p_to date, p_source text default 'real') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_tz text; v_t0 timestamptz; v_t1 timestamptz; st record; v_sim boolean := (p_source = 'simulado'); v_rows jsonb; v_tol_pct numeric; v_tol_abs bigint; v_tot jsonb; v_has boolean;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_source not in ('real','simulado') then raise exception 'origem inválida'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'período inválido'; end if;
  select tz into v_tz from private.chat_billing(v_org);
  select tolerance_pct, tolerance_abs_micros into v_tol_pct, v_tol_abs from public.chat_meta_sync_settings where org_id = v_org;
  v_tol_pct := coalesce(v_tol_pct, 1.0); v_tol_abs := coalesce(v_tol_abs, 10000);
  v_t0 := p_from::timestamp at time zone v_tz; v_t1 := (p_to + 1)::timestamp at time zone v_tz;
  select exists (select 1 from public.chat_meta_pricing where org_id = v_org and simulated = v_sim and start_at >= v_t0 and start_at < v_t1) into v_has;
  with led as (
    select (c.bucket_at at time zone v_tz)::date d, coalesce(c.meta_category, c.est_category, 'desconhecida') cat, count(*) n,
           coalesce(sum(c.est_micros) filter (where c.est_done_at is not null), 0) est, count(*) filter (where c.est_done_at is not null) est_n,
           coalesce(sum(c.cls_micros) filter (where c.cls_done_at is not null), 0) cls, count(*) filter (where c.cls_done_at is not null) cls_n
      from public.chat_message_cost c where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and c.level <> 'nao_cobrada' group by 1, 2),
  met as (
    select (m.start_at at time zone v_tz)::date d, coalesce(m.category, 'desconhecida') cat, sum(m.volume) vol, case when bool_or(m.cost_micros is null) then null else sum(m.cost_micros) end cost
      from public.chat_meta_pricing m where m.org_id = v_org and m.simulated = v_sim and m.start_at >= v_t0 and m.start_at < v_t1 group by 1, 2),
  j as (
    select coalesce(l.d, m.d) d, coalesce(l.cat, m.cat) cat, coalesce(l.n, 0) n, coalesce(l.est, 0) est, coalesce(l.cls, 0) cls, coalesce(l.cls_n, 0) cls_n, m.vol, m.cost, (m.d is not null) has_meta, (l.d is not null) has_led from led l full join met m on m.d = l.d and m.cat = l.cat),
  k as (
    select j.*, j.est - j.cost est_diff, j.cls - j.cost cls_diff,
           case when j.cost > 0 then round((j.est - j.cost) * 100.0 / j.cost, 2) end est_pct, case when j.cost > 0 then round((j.cls - j.cost) * 100.0 / j.cost, 2) end cls_pct,
           case when not j.has_meta then 'sem_meta' when not j.has_led then 'sem_interno' when j.cost is null then 'sem_custo_meta'
                when abs(j.est - j.cost) <= v_tol_abs or (j.cost > 0 and abs(j.est - j.cost) * 100.0 / j.cost <= v_tol_pct) then 'ok' else 'divergente' end status
      from j)
  select coalesce(jsonb_agg(jsonb_build_object('day', d, 'category', cat, 'internal_messages', n, 'meta_volume', vol, 'estimate_micros', est, 'webhook_micros', case when cls_n = n and n > 0 then cls else null end, 'webhook_coverage', case when n > 0 then round(cls_n * 100.0 / n, 1) end,
        'meta_micros', cost, 'estimate_diff_micros', est_diff, 'estimate_diff_pct', est_pct, 'webhook_diff_micros', case when cls_n = n and n > 0 then cls_diff end, 'webhook_diff_pct', case when cls_n = n and n > 0 then cls_pct end, 'status', status) order by d desc, cat), '[]'::jsonb),
    jsonb_build_object('estimate_micros', coalesce(sum(est), 0), 'webhook_micros', coalesce(sum(cls), 0), 'meta_micros', sum(cost), 'meta_volume', sum(vol), 'internal_messages', coalesce(sum(n), 0),
        'divergent', count(*) filter (where status = 'divergente'), 'without_meta', count(*) filter (where status = 'sem_meta'), 'without_internal', count(*) filter (where status = 'sem_interno'), 'ok', count(*) filter (where status = 'ok'),
        'estimate_diff_micros', case when bool_and(cost is not null and has_meta) then coalesce(sum(est), 0) - sum(cost) end)
    into v_rows, v_tot from k;
  return jsonb_build_object('source', p_source, 'simulated', v_sim, 'has_meta', v_has, 'period', jsonb_build_object('from', p_from, 'to', p_to), 'timezone', v_tz, 'tolerance', jsonb_build_object('pct', v_tol_pct, 'abs_micros', v_tol_abs), 'totals', v_tot, 'rows', v_rows);
end $$;

-- ---------------------------------------------------------------- dados SIMULADOS (só para ver a tela funcionando; sempre marcados; nunca entram na conciliação real)
create or replace function public.chat_meta_simulate(p_confirm text, p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_tz text; v_cur text; v_run uuid; n int; v_t0 timestamptz; v_t1 timestamptz;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_confirm is distinct from 'SIMULAR' then return jsonb_build_object('ok', false, 'reason', 'confirmacao', 'message', 'Digite SIMULAR para gerar dados de teste. Eles são sempre identificados como simulados.'); end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'período inválido'; end if;
  select tz, currency into v_tz, v_cur from private.chat_billing(v_org);
  v_t0 := p_from::timestamp at time zone v_tz; v_t1 := (p_to + 1)::timestamp at time zone v_tz;
  insert into public.chat_meta_runs (org_id, mode, period_from, period_to, status, requested_by, finished_at, error_message) values (v_org, 'simulado', p_from, p_to, 'ok', (select auth.uid()), now(), 'Dados SIMULADOS para teste da tela; não vêm da Meta.') returning id into v_run;
  -- a "Meta" simulada repete o volume do HP, com variações previsíveis: a cada 4º grupo +3 % de custo, a cada 7º volume +1, e um grupo sem custo informado
  insert into public.chat_meta_pricing (org_id, run_id, simulated, granularity, start_at, end_at, country, category, pricing_type, tier, volume, cost_micros, currency)
    select v_org, v_run, true, 'DAILY', (g.d::timestamp at time zone v_tz), ((g.d + 1)::timestamp at time zone v_tz), 'BR', g.cat, case when g.free then 'free_customer_service' else 'regular' end, '0:MAX',
           g.n + case when g.rn % 7 = 0 then 1 else 0 end,
           case when g.rn % 11 = 0 then null when g.rn % 4 = 0 then round(g.cls * 1.03) else g.cls end, v_cur
      from (select x.d, x.cat, x.n, x.cls, x.free, row_number() over (order by x.d, x.cat) rn from (
              select (c.bucket_at at time zone v_tz)::date d, coalesce(c.meta_category, c.est_category, 'desconhecida') cat, count(*) n,
                     coalesce(sum(coalesce(c.cls_micros, c.est_micros, c.amount_micros)), 0) cls, bool_and(coalesce(c.is_free, false)) free
                from public.chat_message_cost c where c.org_id = v_org and c.bucket_at >= v_t0 and c.bucket_at < v_t1 and c.level <> 'nao_cobrada' group by 1, 2) x) g
    on conflict (org_id, simulated, granularity, start_at, coalesce(country, ''), coalesce(category, ''), coalesce(pricing_type, ''), coalesce(tier, ''), coalesce(phone, '')) do update set volume = excluded.volume, cost_micros = excluded.cost_micros, fetched_at = now();
  get diagnostics n = row_count;
  update public.chat_meta_runs set rows_count = n where id = v_run;
  return jsonb_build_object('ok', true, 'rows', n, 'simulated', true);
end $$;

create or replace function public.chat_meta_simulate_clear(p_confirm text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); n int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_confirm is distinct from 'LIMPAR' then return jsonb_build_object('ok', false, 'reason', 'confirmacao', 'message', 'Digite LIMPAR para remover só os dados simulados.'); end if;
  delete from public.chat_meta_pricing where org_id = v_org and simulated;                -- só dados simulados; dados reais da Meta nunca são apagados por aqui
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end $$;

revoke all on function public.chat_meta_run_start(date, date, text, text), public.chat_meta_ingest(uuid, text, jsonb), public.chat_meta_run_finish(uuid, text, int, int, int, text, text, int), public.chat_meta_sync_overview(),
  public.chat_meta_settings_save(boolean, int, numeric, bigint), public.chat_meta_compare(date, date, text), public.chat_meta_simulate(text, date, date), public.chat_meta_simulate_clear(text) from public, anon;
grant execute on function public.chat_meta_run_start(date, date, text, text), public.chat_meta_ingest(uuid, text, jsonb), public.chat_meta_run_finish(uuid, text, int, int, int, text, text, int), public.chat_meta_sync_overview(),
  public.chat_meta_settings_save(boolean, int, numeric, bigint), public.chat_meta_compare(date, date, text), public.chat_meta_simulate(text, date, date), public.chat_meta_simulate_clear(text) to authenticated;

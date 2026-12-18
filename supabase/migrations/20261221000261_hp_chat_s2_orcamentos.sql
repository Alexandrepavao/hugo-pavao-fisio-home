-- HP Chat · Sprint 02.6.3 — Orçamento e alertas: orçamentos por unidade e por número, rótulos dos avisos, projeção inteligente e fila de e-mail (SOMENTE simulada).
-- Aditiva: nenhuma tabela da 259 é alterada. O orçamento da organização (R$ 500,00) continua como está. Em 100 % só avisa; nada é interrompido.
-- E-mail: a fila guarda assunto e texto (sem endereço de e-mail). Nenhum e-mail real é enviado por esta migration; o envio real depende de configuração fora do banco (ver docs).
-- Aplicar no Dev (fsvtzowcwhvwtluwrhnb). Reversão: rollback-261.sql.

-- ---------------------------------------------------------------- orçamentos por unidade / por número (versionados; o histórico nunca é apagado)
create table public.chat_budget_scopes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  scope_type text not null check (scope_type in ('unit','account')),
  unit_id uuid references public.units(id) on delete cascade,
  account_id uuid references public.chat_accounts(id) on delete cascade,
  amount_micros bigint check (amount_micros is null or (amount_micros > 0 and amount_micros <= 10000000000000)),
  removed boolean not null default false,
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  note text check (note is null or length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  valid_from timestamptz not null default clock_timestamp(),
  check ((scope_type = 'unit' and unit_id is not null and account_id is null) or (scope_type = 'account' and account_id is not null and unit_id is null)),
  check ((removed and amount_micros is null) or (not removed and amount_micros is not null))
);
create index chat_budget_scopes_idx on public.chat_budget_scopes (org_id, scope_type, coalesce(unit_id, account_id), valid_from desc);

create table public.chat_budget_scope_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  month_key text not null check (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  scope_type text not null check (scope_type in ('unit','account')),
  scope_id uuid not null,
  threshold int not null check (threshold in (50,75,90,100)),
  spent_micros bigint not null, budget_micros bigint not null, percent numeric(8,2) not null,
  reached_at timestamptz not null default now(),
  unique (org_id, month_key, scope_type, scope_id, threshold)
);
create table public.chat_budget_scope_alert_reads (
  alert_id uuid not null references public.chat_budget_scope_alerts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);

-- ---------------------------------------------------------------- e-mail: configuração e fila (nunca guarda endereço; o envio real resolve o endereço na hora, fora do banco)
create table public.chat_notify_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  email_enabled boolean not null default false,        -- desligado por padrão: só o aviso dentro do Hub
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.chat_notify_outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null default 'budget_alert' check (kind = 'budget_alert'),
  alert_scope text not null check (alert_scope in ('org','unit','account')),
  alert_id uuid not null,
  month_key text not null,
  threshold int not null,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null default 'email' check (channel = 'email'),
  status text not null default 'pendente' check (status in ('pendente','simulado','enviado','falha','ignorado')),
  subject text not null, body text not null,
  created_at timestamptz not null default now(), processed_at timestamptz, error text check (error is null or length(error) <= 300),
  unique (channel, kind, alert_scope, alert_id, recipient_user_id)          -- o mesmo aviso nunca entra duas vezes na fila para a mesma pessoa
);
create index chat_notify_outbox_idx on public.chat_notify_outbox (org_id, created_at desc);
create index chat_notify_outbox_pending_idx on public.chat_notify_outbox (status) where status = 'pendente';

create trigger audit_chat_budget_scopes after insert on public.chat_budget_scopes for each row execute function private.audit_row('scope_type','amount_micros','removed','currency','note');
create trigger audit_chat_notify_settings after insert or update on public.chat_notify_settings for each row execute function private.audit_row('email_enabled');
alter table public.chat_budget_scopes enable row level security; alter table public.chat_budget_scope_alerts enable row level security; alter table public.chat_budget_scope_alert_reads enable row level security;
alter table public.chat_notify_settings enable row level security; alter table public.chat_notify_outbox enable row level security;
revoke all on public.chat_budget_scopes, public.chat_budget_scope_alerts, public.chat_budget_scope_alert_reads, public.chat_notify_settings, public.chat_notify_outbox from anon, authenticated, public;

-- ---------------------------------------------------------------- rótulos dos avisos
create or replace function private.chat_alert_label(p_threshold int) returns text language sql immutable set search_path = '' as $$
  select case p_threshold when 50 then 'acompanhamento' when 75 then 'atenção' when 90 then 'crítico' when 100 then 'atingido' end $$;
revoke all on function private.chat_alert_label(int) from public, anon, authenticated;

-- orçamento vigente de cada unidade/número (a versão mais recente, desde que não tenha sido removido)
create or replace function private.chat_budget_scope_current(p_org uuid) returns table (scope_type text, scope_id uuid, amount_micros bigint, currency text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.scope_type, x.sid, x.amount_micros, x.currency, x.valid_from from (
    select distinct on (s.scope_type, coalesce(s.unit_id, s.account_id)) s.scope_type, coalesce(s.unit_id, s.account_id) sid, s.amount_micros, s.currency, s.valid_from, s.removed
      from public.chat_budget_scopes s where s.org_id = p_org order by s.scope_type, coalesce(s.unit_id, s.account_id), s.valid_from desc, s.id desc) x where not x.removed $$;
revoke all on function private.chat_budget_scope_current(uuid) from public, anon, authenticated;

-- aviso na fila de e-mail (só se o e-mail estiver ligado para a organização); assunto e texto sem dado pessoal
create or replace function private.chat_notify_enqueue(p_org uuid, p_scope text, p_alert uuid, p_month text, p_threshold int, p_label text, p_spent bigint, p_budget bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_on boolean; v_subject text; v_body text; v_cur text; v_sym text;
  v_fmt constant text := 'FM999G999G990D00';
begin
  select email_enabled into v_on from public.chat_notify_settings where org_id = p_org;
  if not coalesce(v_on, false) then return; end if;
  select currency into v_cur from private.chat_billing(p_org);
  v_subject := format('HP Chat: orçamento de WhatsApp em %s %% (%s)%s', p_threshold, private.chat_alert_label(p_threshold), case when p_label is null then '' else ' — ' || p_label end);
  v_sym := case when coalesce(v_cur, 'BRL') = 'BRL' then 'R$ ' else coalesce(v_cur, 'BRL') || ' ' end;
  v_body := format(E'O gasto com o WhatsApp oficial do HP Chat chegou a %s de um orçamento de %s em %s%s (%s %%, nível %s).\nEste aviso é informativo: nenhum atendimento é interrompido.\nAbra CRM → HP Chat → Custos → Orçamentos para ver o detalhe.',
    v_sym || translate(to_char(p_spent / 1000000.0, v_fmt), ',.', '.,'), v_sym || translate(to_char(p_budget / 1000000.0, v_fmt), ',.', '.,'), p_month, case when p_label is null then '' else ' (' || p_label || ')' end, p_threshold, private.chat_alert_label(p_threshold));
  insert into public.chat_notify_outbox (org_id, alert_scope, alert_id, month_key, threshold, recipient_user_id, subject, body)
    select p_org, p_scope, p_alert, p_month, p_threshold, r.user_id, v_subject, v_body from private.chat_budget_recipient_ids(p_org) r on conflict do nothing;
end $$;
revoke all on function private.chat_notify_enqueue(uuid, text, uuid, text, int, text, bigint, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- verificação de orçamento (organização + unidades + números). Partiu da definição da 259 (a mais recente).
create or replace function private.chat_budget_check(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_budget bigint; v_spent bigint; v_pct numeric; t int; v_from timestamptz; v_key text; v_id uuid; sc record; v_name text;
begin
  v_from := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_key := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  select b.amount_micros into v_budget from public.chat_budget_versions b where b.org_id = p_org order by b.valid_from desc, b.id desc limit 1;
  if v_budget is not null then
    select coalesce(sum(c.amount_micros), 0) into v_spent from public.chat_message_cost c where c.org_id = p_org and c.bucket_at >= v_from and c.level in ('estimado','classificado');
    v_pct := v_spent * 100.0 / v_budget;
    foreach t in array array[50, 75, 90, 100] loop
      if v_pct >= t then
        v_id := null;
        insert into public.chat_budget_alerts (org_id, month_key, threshold, spent_micros, budget_micros, percent) values (p_org, v_key, t, v_spent, v_budget, round(v_pct, 2)) on conflict do nothing returning id into v_id;
        if v_id is not null then perform private.chat_notify_enqueue(p_org, 'org', v_id, v_key, t, null, v_spent, v_budget); end if;
      end if;
    end loop;
  end if;
  for sc in select * from private.chat_budget_scope_current(p_org) loop
    select coalesce(sum(c.amount_micros), 0) into v_spent from public.chat_message_cost c
     where c.org_id = p_org and c.bucket_at >= v_from and c.level in ('estimado','classificado') and ((sc.scope_type = 'unit' and c.unit_id = sc.scope_id) or (sc.scope_type = 'account' and c.account_id = sc.scope_id));
    v_pct := v_spent * 100.0 / sc.amount_micros;
    v_name := case sc.scope_type when 'unit' then (select u.name from public.units u where u.id = sc.scope_id) else (select coalesce(nullif(a.label, ''), a.display_phone, 'número') from public.chat_accounts a where a.id = sc.scope_id) end;
    foreach t in array array[50, 75, 90, 100] loop
      if v_pct >= t then
        v_id := null;
        insert into public.chat_budget_scope_alerts (org_id, month_key, scope_type, scope_id, threshold, spent_micros, budget_micros, percent) values (p_org, v_key, sc.scope_type, sc.scope_id, t, v_spent, sc.amount_micros, round(v_pct, 2))
          on conflict do nothing returning id into v_id;
        if v_id is not null then perform private.chat_notify_enqueue(p_org, sc.scope_type, v_id, v_key, t, v_name, v_spent, sc.amount_micros); end if;
      end if;
    end loop;
  end loop;
end $$;
revoke all on function private.chat_budget_check(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- orçamentos por unidade/número: leitura e gravação (somente administradores)
create or replace function public.chat_budget_scopes_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_from timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'; v_key text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', v_key,
    'scopes', coalesce((select jsonb_agg(jsonb_build_object('scope_type', c.scope_type, 'scope_id', c.scope_id, 'name', case c.scope_type when 'unit' then (select u.name from public.units u where u.id = c.scope_id) else (select coalesce(nullif(a.label, ''), a.display_phone, 'Número') from public.chat_accounts a where a.id = c.scope_id) end,
        'amount_micros', c.amount_micros, 'since', c.since,
        'spent_micros', coalesce((select sum(m.amount_micros) from public.chat_message_cost m where m.org_id = v_org and m.bucket_at >= v_from and m.level in ('estimado','classificado') and ((c.scope_type = 'unit' and m.unit_id = c.scope_id) or (c.scope_type = 'account' and m.account_id = c.scope_id))), 0),
        'alerts', coalesce((select jsonb_agg(jsonb_build_object('threshold', a.threshold, 'label', private.chat_alert_label(a.threshold), 'reached_at', a.reached_at, 'percent', a.percent) order by a.threshold) from public.chat_budget_scope_alerts a
                              where a.org_id = v_org and a.month_key = v_key and a.scope_type = c.scope_type and a.scope_id = c.scope_id), '[]'::jsonb)) order by c.scope_type, c.since)
        from private.chat_budget_scope_current(v_org) c), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('scope_type', h.scope_type, 'scope_id', coalesce(h.unit_id, h.account_id), 'removed', h.removed, 'amount_micros', h.amount_micros, 'note', h.note, 'at', h.valid_from, 'by', ua.display_name,
        'name', case h.scope_type when 'unit' then (select u.name from public.units u where u.id = h.unit_id) else (select coalesce(nullif(a.label, ''), a.display_phone, 'Número') from public.chat_accounts a where a.id = h.account_id) end) order by h.valid_from desc, h.id desc)
        from (select * from public.chat_budget_scopes where org_id = v_org order by valid_from desc, id desc limit 30) h left join public.user_accounts ua on ua.user_id = h.created_by), '[]'::jsonb),
    'options', jsonb_build_object(
        'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name) from public.units u where u.org_id = v_org and u.active), '[]'::jsonb),
        'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', coalesce(nullif(a.label, ''), a.display_phone, 'Número')) order by a.created_at) from public.chat_accounts a where a.org_id = v_org), '[]'::jsonb)));
end $$;

create or replace function public.chat_budget_scope_save(p_type text, p_scope uuid, p_amount numeric, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_type not in ('unit','account') then return jsonb_build_object('ok', false, 'reason', 'tipo', 'message', 'Escolha unidade ou número.'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'Informe um valor mensal entre R$ 0,01 e R$ 10.000.000,00.'); end if;
  if (p_type = 'unit' and not exists (select 1 from public.units where id = p_scope and org_id = v_org)) or (p_type = 'account' and not exists (select 1 from public.chat_accounts where id = p_scope and org_id = v_org)) then
    return jsonb_build_object('ok', false, 'reason', 'escopo', 'message', 'Unidade ou número não encontrado.'); end if;
  insert into public.chat_budget_scopes (org_id, scope_type, unit_id, account_id, amount_micros, currency, note, created_by)
    values (v_org, p_type, case when p_type = 'unit' then p_scope end, case when p_type = 'account' then p_scope end, round(p_amount * 1000000), (select currency from private.chat_billing(v_org)), nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_me);
  perform private.chat_budget_check(v_org);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_budget_scope_remove(p_type text, p_scope uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from private.chat_budget_scope_current(v_org) c where c.scope_type = p_type and c.scope_id = p_scope) then return jsonb_build_object('ok', false, 'reason', 'escopo', 'message', 'Não há orçamento ativo para este item.'); end if;
  insert into public.chat_budget_scopes (org_id, scope_type, unit_id, account_id, amount_micros, removed, currency, note, created_by)
    values (v_org, p_type, case when p_type = 'unit' then p_scope end, case when p_type = 'account' then p_scope end, null, true, (select currency from private.chat_billing(v_org)), nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_me);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- avisos pendentes (organização + unidades + números) e leitura
create or replace function public.chat_budget_alerts_pending() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_key text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from private.chat_budget_recipient_ids(v_org) x where x.user_id = v_me) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by (x ->> 'threshold')::int desc, x ->> 'reached_at' desc) from (
      select jsonb_build_object('id', a.id, 'threshold', a.threshold, 'label', private.chat_alert_label(a.threshold), 'percent', a.percent, 'spent_micros', a.spent_micros, 'budget_micros', a.budget_micros, 'reached_at', a.reached_at, 'month', a.month_key, 'scope', 'org', 'scope_name', null) x
        from public.chat_budget_alerts a where a.org_id = v_org and a.month_key = v_key and not exists (select 1 from public.chat_budget_alert_reads rd where rd.alert_id = a.id and rd.user_id = v_me)
      union all
      select jsonb_build_object('id', a.id, 'threshold', a.threshold, 'label', private.chat_alert_label(a.threshold), 'percent', a.percent, 'spent_micros', a.spent_micros, 'budget_micros', a.budget_micros, 'reached_at', a.reached_at, 'month', a.month_key, 'scope', a.scope_type,
             'scope_name', case a.scope_type when 'unit' then (select u.name from public.units u where u.id = a.scope_id) else (select coalesce(nullif(c.label, ''), c.display_phone, 'Número') from public.chat_accounts c where c.id = a.scope_id) end)
        from public.chat_budget_scope_alerts a where a.org_id = v_org and a.month_key = v_key and not exists (select 1 from public.chat_budget_scope_alert_reads rd where rd.alert_id = a.id and rd.user_id = v_me)) q), '[]'::jsonb);
end $$;

create or replace function public.chat_budget_alert_read(p_alert uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if exists (select 1 from public.chat_budget_alerts where id = p_alert and org_id = v_org) then insert into public.chat_budget_alert_reads (alert_id, user_id) values (p_alert, v_me) on conflict do nothing;
  elsif exists (select 1 from public.chat_budget_scope_alerts where id = p_alert and org_id = v_org) then insert into public.chat_budget_scope_alert_reads (alert_id, user_id) values (p_alert, v_me) on conflict do nothing;
  else raise exception 'alerta não encontrado'; end if;
end $$;

-- ---------------------------------------------------------------- projeção inteligente do mês (organização)
create or replace function public.chat_budget_projection() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_tz constant text := 'America/Sao_Paulo'; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_mon0 date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_end date; v_dim int; v_elapsed int; v_left int; v_budget bigint; v_spent bigint; v_today_spent bigint; v_before bigint; v_first date; v_hist int; v_recent numeric; v_mtd numeric;
  v_proj_recent numeric; v_proj_mtd numeric; v_exh date; v_risk text; v_prev_same bigint; v_prev_total bigint; v_prev0 date; v_ratio numeric; v_remaining bigint; v_win0 date;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  v_end := (v_mon0 + interval '1 month - 1 day')::date; v_dim := v_end - v_mon0 + 1; v_elapsed := v_today - v_mon0 + 1; v_left := v_end - v_today;
  select amount_micros into v_budget from public.chat_budget_versions where org_id = v_org order by valid_from desc, id desc limit 1;
  v_spent := coalesce((private.chat_cost_sum(v_org, v_mon0, v_today, null, null) ->> 'micros')::bigint, 0);
  v_today_spent := coalesce((private.chat_cost_sum(v_org, v_today, v_today, null, null) ->> 'micros')::bigint, 0);
  v_before := v_spent - v_today_spent;
  select min((c.bucket_at at time zone v_tz)::date) into v_first from public.chat_message_cost c where c.org_id = v_org;
  v_hist := case when v_first is null then 0 else greatest(v_today - v_first, 0) end;                           -- dias completos com histórico
  v_win0 := greatest(v_today - 7, coalesce(v_first, v_today));
  select coalesce(sum(m), 0) / greatest(v_today - v_win0, 1) into v_recent from (select coalesce((private.chat_cost_sum(v_org, d::date, d::date, null, null) ->> 'micros')::bigint, 0) m from generate_series(v_win0::timestamp, (v_today - 1)::timestamp, interval '1 day') g(d)) z;
  v_mtd := case when v_elapsed > 1 then v_before::numeric / (v_elapsed - 1) else null end;
  v_prev0 := (v_mon0 - interval '1 month')::date;
  v_prev_total := coalesce((private.chat_cost_sum(v_org, v_prev0, v_mon0 - 1, null, null) ->> 'micros')::bigint, 0);
  v_prev_same := coalesce((private.chat_cost_sum(v_org, v_prev0, least(v_prev0 + (v_today - v_mon0), v_mon0 - 1), null, null) ->> 'micros')::bigint, 0);
  if v_hist < 7 then
    return jsonb_build_object('month', to_char(v_mon0, 'YYYY-MM'), 'budget_micros', v_budget, 'spent_micros', v_spent, 'insufficient_history', true, 'history_days', v_hist, 'days_left', v_left,
      'balance_micros', case when v_budget is null then null else v_budget - v_spent end, 'message', format('Histórico insuficiente: há %s de 7 dias de dados para projetar o mês. Enquanto isso, acompanhe o gasto e o saldo.', v_hist),
      'previous', jsonb_build_object('same_days_micros', v_prev_same, 'month_micros', v_prev_total));
  end if;
  v_proj_recent := v_spent + greatest(v_recent - v_today_spent, 0) + v_recent * v_left;
  v_proj_mtd := case when v_mtd is null then null else v_spent + greatest(v_mtd - v_today_spent, 0) + v_mtd * v_left end;
  v_remaining := case when v_budget is null then null else v_budget - v_spent end;
  if v_budget is not null then
    if v_remaining <= 0 then v_exh := v_today; v_risk := 'estourado';
    else
      if v_recent > 0 then v_exh := v_today + ceil(v_remaining / v_recent)::int; if v_exh > v_end then v_exh := null; end if; end if;
      v_ratio := v_proj_recent / v_budget; v_risk := case when v_ratio >= 1 then 'alto' when v_ratio >= 0.85 then 'medio' else 'baixo' end;
    end if;
  end if;
  return jsonb_build_object('month', to_char(v_mon0, 'YYYY-MM'), 'budget_micros', v_budget, 'spent_micros', v_spent, 'insufficient_history', false, 'history_days', v_hist, 'days_elapsed', v_elapsed, 'days_left', v_left,
    'balance_micros', v_remaining, 'daily_balance_micros', case when v_remaining is null then null when v_left > 0 then round(greatest(v_remaining, 0)::numeric / v_left) else greatest(v_remaining, 0) end,
    'pace_recent_micros', round(v_recent), 'pace_month_micros', case when v_mtd is null then null else round(v_mtd) end,
    'projected_close_micros', round(v_proj_recent), 'projected_close_month_pace_micros', case when v_proj_mtd is null then null else round(v_proj_mtd) end,
    'exhaustion_date', v_exh, 'exhausts_this_month', v_exh is not null, 'risk', v_risk,
    'previous', jsonb_build_object('same_days_micros', v_prev_same, 'month_micros', v_prev_total, 'change_pct', case when v_prev_same > 0 then round((v_spent - v_prev_same) * 100.0 / v_prev_same, 1) end));
end $$;

-- ---------------------------------------------------------------- e-mail: configuração, fila e simulação (NENHUM e-mail real sai daqui)
create or replace function public.chat_notify_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object('email_enabled', coalesce((select email_enabled from public.chat_notify_settings where org_id = v_org), false),
    'delivery', 'simulada', 'delivery_note', 'Nesta etapa os e-mails são apenas simulados (nenhum e-mail real é enviado). O envio real exige configuração do provedor (Resend) fora do banco e a publicação da função em produção.',
    'counts', (select jsonb_object_agg(s, n) from (select status s, count(*) n from public.chat_notify_outbox where org_id = v_org group by status) q),
    'outbox', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'status', o.status, 'subject', o.subject, 'body', o.body, 'created_at', o.created_at, 'processed_at', o.processed_at, 'threshold', o.threshold, 'label', private.chat_alert_label(o.threshold), 'scope', o.alert_scope,
         'recipient', coalesce(ua.display_name, 'Sem nome')) order by o.created_at desc) from (select * from public.chat_notify_outbox where org_id = v_org order by created_at desc limit 30) o left join public.user_accounts ua on ua.user_id = o.recipient_user_id), '[]'::jsonb));
end $$;

create or replace function public.chat_notify_save(p_email_enabled boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  insert into public.chat_notify_settings (org_id, email_enabled, updated_by) values (v_org, coalesce(p_email_enabled, false), v_me)
    on conflict (org_id) do update set email_enabled = excluded.email_enabled, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- processa a fila em modo simulado: marca como "simulado" (sem enviar nada). O envio real é outra etapa, com chave e destinatários de teste controlados.
create or replace function public.chat_notify_simulate() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); n int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  update public.chat_notify_outbox set status = 'simulado', processed_at = now() where org_id = v_org and status = 'pendente';
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'simulated', n);
end $$;

revoke all on function public.chat_budget_scopes_get(), public.chat_budget_scope_save(text, uuid, numeric, text), public.chat_budget_scope_remove(text, uuid, text), public.chat_budget_alerts_pending(), public.chat_budget_alert_read(uuid),
  public.chat_budget_projection(), public.chat_notify_get(), public.chat_notify_save(boolean), public.chat_notify_simulate() from public, anon;
grant execute on function public.chat_budget_scopes_get(), public.chat_budget_scope_save(text, uuid, numeric, text), public.chat_budget_scope_remove(text, uuid, text), public.chat_budget_alerts_pending(), public.chat_budget_alert_read(uuid),
  public.chat_budget_projection(), public.chat_notify_get(), public.chat_notify_save(boolean), public.chat_notify_simulate() to authenticated;

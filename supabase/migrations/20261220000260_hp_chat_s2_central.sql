-- HP Chat · Sprint 02.6.2 — Central de Custos completa: consumo, extrato de mensagens (sem texto), filtros ampliados e trilha de exportação.
-- Somente leitura sobre o razão de custos da 259 (nada é recalculado, nada é apagado). Aditiva: não altera tabelas existentes. Somente administradores (private.mkt_admin).
-- Aplicar no Dev (fsvtzowcwhvwtluwrhnb) com supabase/tools/aplicar-dev.mjs. Reversão: rollback-260.sql (apenas dropa as funções novas).

-- ---------------------------------------------------------------- filtro único do razão (usado pelo consumo, pelo extrato e pelo CSV)
-- Chaves de p (todas opcionais, exceto from/to): from, to (datas), unit, user, account (uuid), category (marketing|utility|authentication|authentication_international|service|marketing_lite|desconhecida),
-- charge (free|charged|unknown|not_charged), status (queued|sent|delivered|read|failed), origin (people.origin, ou "__sem" para sem origem), level (estimado|classificado).
create or replace function private.chat_cost_rows(p_org uuid, p jsonb) returns setof public.chat_message_cost language sql stable security definer set search_path = '' as $$
  select c.* from public.chat_message_cost c
   where c.org_id = p_org
     and c.bucket_at >= ((p ->> 'from')::date::timestamp at time zone 'America/Sao_Paulo')
     and c.bucket_at < (((p ->> 'to')::date + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (nullif(p ->> 'unit', '') is null or c.unit_id = (p ->> 'unit')::uuid)
     and (nullif(p ->> 'user', '') is null or c.author_user_id = (p ->> 'user')::uuid)
     and (nullif(p ->> 'account', '') is null or c.account_id = (p ->> 'account')::uuid)
     and (nullif(p ->> 'level', '') is null or c.level = p ->> 'level')
     and (nullif(p ->> 'category', '') is null or coalesce(c.meta_category, c.est_category, 'desconhecida') = p ->> 'category')
     and (nullif(p ->> 'charge', '') is null
          or (p ->> 'charge' = 'free' and c.level in ('estimado','classificado') and c.amount_micros = 0)
          or (p ->> 'charge' = 'charged' and c.level in ('estimado','classificado') and c.amount_micros > 0)
          or (p ->> 'charge' = 'unknown' and c.level = 'desconhecido')
          or (p ->> 'charge' = 'not_charged' and c.level = 'nao_cobrada'))
     and (nullif(p ->> 'status', '') is null
          or coalesce((select s.status from public.chat_message_status s where s.provider_message_id = c.provider_message_id),
                      (select m.status from public.crm_messages m where m.id = c.message_id)) = p ->> 'status')
     and (nullif(p ->> 'origin', '') is null
          or exists (select 1 from public.crm_conversations cv join public.people pe on pe.id = cv.person_id
                      where cv.id = c.conversation_id and (case when p ->> 'origin' = '__sem' then pe.origin is null else pe.origin = p ->> 'origin' end))) $$;
revoke all on function private.chat_cost_rows(uuid, jsonb) from public, anon, authenticated;

-- estado de entrega de uma linha do razão (o mais avançado entre o aviso da Meta e a mensagem)
create or replace function private.chat_cost_delivery(p_wamid text, p_message uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select s.status from public.chat_message_status s where s.provider_message_id = p_wamid), (select m.status from public.crm_messages m where m.id = p_message), 'sent') $$;
revoke all on function private.chat_cost_delivery(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- filtros disponíveis (números, origens, categorias)
create or replace function public.chat_costs_filters() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name) from public.units u where u.org_id = v_org and u.active), '[]'::jsonb),
    'attendants', coalesce((select jsonb_agg(jsonb_build_object('id', x.uid, 'name', x.nm) order by x.nm) from (
        select distinct c.author_user_id uid, coalesce(ua.display_name, 'Sem nome') nm from public.chat_message_cost c left join public.user_accounts ua on ua.user_id = c.author_user_id
         where c.org_id = v_org and c.author_user_id is not null) x), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', coalesce(nullif(a.label, ''), a.display_phone, 'Número'), 'phone', a.display_phone, 'unit_id', a.unit_id) order by a.created_at)
        from public.chat_accounts a where a.org_id = v_org), '[]'::jsonb),
    'origins', coalesce((select jsonb_agg(o order by o) from (select distinct pe.origin o from public.chat_message_cost c join public.crm_conversations cv on cv.id = c.conversation_id join public.people pe on pe.id = cv.person_id
         where c.org_id = v_org and pe.origin is not null and length(pe.origin) <= 80) q), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- consumo (visões analíticas sobre os mesmos filtros)
create or replace function public.chat_costs_consumption(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_tz constant text := 'America/Sao_Paulo'; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_from date; v_to date; v_len int; v_pfrom date; v_pto date; v_mon0 date; v_mend date; v_budget bigint; v_dim int; v_spent_today bigint;
  v_cur jsonb; v_prev jsonb; v_kpi jsonb; q jsonb; v_cum jsonb; v_hour jsonb; v_wd jsonb; v_cat jsonb; v_chg jsonb; v_daily jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  v_from := coalesce(nullif(p ->> 'from', '')::date, date_trunc('month', v_today::timestamp)::date); v_to := coalesce(nullif(p ->> 'to', '')::date, v_today);
  if v_from > v_to or v_to - v_from > 400 then raise exception 'período inválido'; end if;
  v_len := v_to - v_from + 1; v_pto := v_from - 1; v_pfrom := v_pto - (v_len - 1);
  q := coalesce(p, '{}'::jsonb) || jsonb_build_object('from', v_from, 'to', v_to);

  -- totais do período e do período anterior de mesmo tamanho (mesmos filtros)
  select jsonb_build_object('micros', coalesce(sum(r.amount_micros) filter (where r.level in ('estimado','classificado')), 0), 'total', count(*),
      'free', count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros = 0), 'charged', count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros > 0),
      'unknown', count(*) filter (where r.level = 'desconhecido'), 'not_charged', count(*) filter (where r.level = 'nao_cobrada'),
      'delivered', count(*) filter (where private.chat_cost_delivery(r.provider_message_id, r.message_id) in ('delivered','read') or r.meta_event in ('delivered','read')),
      'read', count(*) filter (where private.chat_cost_delivery(r.provider_message_id, r.message_id) = 'read'),
      'failed', count(*) filter (where private.chat_cost_delivery(r.provider_message_id, r.message_id) = 'failed'),
      'conversations', count(distinct r.conversation_id) filter (where r.level in ('estimado','classificado')),
      'leads', count(distinct cv.person_id) filter (where r.level in ('estimado','classificado')),
      'patients', count(distinct cv.person_id) filter (where r.level in ('estimado','classificado') and pk.person_id is not null),
      'patients_micros', coalesce(sum(r.amount_micros) filter (where r.level in ('estimado','classificado') and pk.person_id is not null), 0))
    into v_cur
    from private.chat_cost_rows(v_org, q) r left join public.crm_conversations cv on cv.id = r.conversation_id left join public.person_kinds pk on pk.person_id = cv.person_id and pk.kind = 'patient';
  select jsonb_build_object('micros', coalesce(sum(r.amount_micros) filter (where r.level in ('estimado','classificado')), 0), 'total', count(*),
      'charged', count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros > 0), 'conversations', count(distinct r.conversation_id) filter (where r.level in ('estimado','classificado')))
    into v_prev from private.chat_cost_rows(v_org, q || jsonb_build_object('from', v_pfrom, 'to', v_pto)) r;

  -- indicadores de calendário (mesmos filtros, exceto o período)
  v_mon0 := date_trunc('month', v_today::timestamp)::date;
  select jsonb_build_object(
      'today', private.chat_cost_amt(v_org, q, v_today, v_today), 'yesterday', private.chat_cost_amt(v_org, q, v_today - 1, v_today - 1),
      'd7', private.chat_cost_amt(v_org, q, v_today - 6, v_today), 'd30', private.chat_cost_amt(v_org, q, v_today - 29, v_today),
      'month', private.chat_cost_amt(v_org, q, v_mon0, v_today),
      'prev_month', private.chat_cost_amt(v_org, q, (v_mon0 - interval '1 month')::date, v_mon0 - 1),
      'prev_month_same_days', private.chat_cost_amt(v_org, q, (v_mon0 - interval '1 month')::date, least(((v_mon0 - interval '1 month')::date + (v_today - v_mon0)), v_mon0 - 1))) into v_kpi;

  -- evolução diária e acumulado do mês do fim do período, contra o ritmo do orçamento
  select amount_micros into v_budget from public.chat_budget_versions where org_id = v_org order by valid_from desc, id desc limit 1;
  v_mon0 := date_trunc('month', v_to::timestamp)::date; v_mend := (v_mon0 + interval '1 month - 1 day')::date; v_dim := v_mend - v_mon0 + 1;
  select coalesce(jsonb_agg(jsonb_build_object('day', d.dia, 'micros', d.m, 'cumulative', d.acc, 'pace', case when v_budget is null then null else round(v_budget::numeric * (d.dia - v_mon0 + 1) / v_dim) end) order by d.dia), '[]'::jsonb) into v_cum
    from (select g.dia, g.m, sum(g.m) over (order by g.dia) acc from (
            select gd::date dia, coalesce(a.m, 0) m from generate_series(v_mon0::timestamp, least(v_mend, v_today)::timestamp, interval '1 day') gd
              left join (select (r.bucket_at at time zone v_tz)::date dia, sum(r.amount_micros) filter (where r.level in ('estimado','classificado')) m
                           from private.chat_cost_rows(v_org, (q - 'from' - 'to') || jsonb_build_object('from', v_mon0, 'to', least(v_mend, v_today))) r group by 1) a on a.dia = gd::date) g) d;
  select coalesce(jsonb_agg(jsonb_build_object('day', d.dia, 'micros', d.m, 'n', d.n, 'charged', d.ch) order by d.dia), '[]'::jsonb) into v_daily from (
    select gd::date dia, coalesce(a.m, 0) m, coalesce(a.n, 0) n, coalesce(a.ch, 0) ch from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') gd
      left join (select (r.bucket_at at time zone v_tz)::date dia, sum(r.amount_micros) filter (where r.level in ('estimado','classificado')) m, count(*) n,
                        count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros > 0) ch from private.chat_cost_rows(v_org, q) r group by 1) a on a.dia = gd::date) d;

  -- por hora do dia e por dia da semana (fuso America/Sao_Paulo)
  select coalesce(jsonb_agg(jsonb_build_object('hour', h.hh, 'micros', coalesce(a.m, 0), 'n', coalesce(a.n, 0)) order by h.hh), '[]'::jsonb) into v_hour
    from generate_series(0, 23) h(hh) left join (select extract(hour from r.bucket_at at time zone v_tz)::int hh, sum(r.amount_micros) filter (where r.level in ('estimado','classificado')) m, count(*) n
                                                  from private.chat_cost_rows(v_org, q) r group by 1) a on a.hh = h.hh;
  select coalesce(jsonb_agg(jsonb_build_object('dow', w.d, 'micros', coalesce(a.m, 0), 'n', coalesce(a.n, 0)) order by w.d), '[]'::jsonb) into v_wd
    from generate_series(0, 6) w(d) left join (select extract(dow from r.bucket_at at time zone v_tz)::int d, sum(r.amount_micros) filter (where r.level in ('estimado','classificado')) m, count(*) n
                                                from private.chat_cost_rows(v_org, q) r group by 1) a on a.d = w.d;
  select coalesce(jsonb_agg(x order by (x ->> 'micros')::bigint desc), '[]'::jsonb) into v_cat from (
    select jsonb_build_object('category', coalesce(r.meta_category, r.est_category, 'desconhecida'), 'n', count(*), 'micros', coalesce(sum(r.amount_micros) filter (where r.level in ('estimado','classificado')), 0),
           'free', count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros = 0), 'unknown', count(*) filter (where r.level = 'desconhecido')) x
      from private.chat_cost_rows(v_org, q) r group by coalesce(r.meta_category, r.est_category, 'desconhecida')) z;

  return jsonb_build_object('timezone', v_tz, 'period', jsonb_build_object('from', v_from, 'to', v_to, 'days', v_len), 'previous', jsonb_build_object('from', v_pfrom, 'to', v_pto),
    'current', v_cur, 'prev', v_prev, 'kpi', v_kpi, 'daily', v_daily, 'month_cumulative', jsonb_build_object('month', to_char(v_mon0, 'YYYY-MM'), 'days_in_month', v_dim, 'budget_micros', v_budget, 'series', v_cum),
    'by_hour', v_hour, 'by_weekday', v_wd, 'by_category', v_cat,
    'average_per_day', case when v_len > 0 then round(((v_cur ->> 'micros')::numeric) / least(v_len, greatest(v_today - v_from + 1, 1))) end,
    'average_per_charged', case when (v_cur ->> 'charged')::int > 0 then round(((v_cur ->> 'micros')::numeric) / (v_cur ->> 'charged')::int) end,
    'average_per_conversation', case when (v_cur ->> 'conversations')::int > 0 then round(((v_cur ->> 'micros')::numeric) / (v_cur ->> 'conversations')::int) end,
    'average_per_lead', case when (v_cur ->> 'leads')::int > 0 then round(((v_cur ->> 'micros')::numeric) / (v_cur ->> 'leads')::int) end,
    'average_per_patient', case when (v_cur ->> 'patients')::int > 0 then round(((v_cur ->> 'patients_micros')::numeric) / (v_cur ->> 'patients')::int) end);
end $$;

-- valor (micros) de um intervalo com os mesmos filtros (auxiliar dos indicadores de calendário)
create or replace function private.chat_cost_amt(p_org uuid, p jsonb, p_from date, p_to date) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('micros', coalesce(sum(r.amount_micros) filter (where r.level in ('estimado','classificado')), 0), 'total', count(*),
         'charged', count(*) filter (where r.level in ('estimado','classificado') and r.amount_micros > 0), 'unknown', count(*) filter (where r.level = 'desconhecido'))
    from private.chat_cost_rows(p_org, p || jsonb_build_object('from', p_from, 'to', p_to)) r $$;
revoke all on function private.chat_cost_amt(uuid, jsonb, date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------- extrato de mensagens (SEM texto de mensagem; contato mínimo)
create or replace function public.chat_costs_statement(p jsonb, p_limit int default 100, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_from date; v_to date; v_today date := (now() at time zone 'America/Sao_Paulo')::date; q jsonb; v_lim int := greatest(1, least(coalesce(p_limit, 100), 20000)); v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  v_from := coalesce(nullif(p ->> 'from', '')::date, date_trunc('month', v_today::timestamp)::date); v_to := coalesce(nullif(p ->> 'to', '')::date, v_today);
  if v_from > v_to or v_to - v_from > 400 then raise exception 'período inválido'; end if;
  q := coalesce(p, '{}'::jsonb) || jsonb_build_object('from', v_from, 'to', v_to);
  return jsonb_build_object('period', jsonb_build_object('from', v_from, 'to', v_to),
    'total', (select count(*) from private.chat_cost_rows(v_org, q)),
    'rows', coalesce((select jsonb_agg(x order by (x ->> 'at') desc, x ->> 'id') from (
      select jsonb_build_object('id', r.id, 'at', r.bucket_at, 'wamid', r.provider_message_id,
        'contact', case when pe.full_name is null then null else split_part(pe.full_name, ' ', 1) || case when position(' ' in btrim(pe.full_name)) > 0 then ' ' || left(regexp_replace(btrim(pe.full_name), '^.*\s', ''), 1) || '.' else '' end end
                   || case when r.dest_digits is not null then ' · …' || right(r.dest_digits, 4) else '' end,
        'conversation_id', r.conversation_id, 'attendant', coalesce(ua.display_name, 'Sem atendente'), 'unit', u.name,
        'category', coalesce(r.meta_category, r.est_category, 'desconhecida'), 'category_source', case when r.meta_category is not null then 'meta' else 'estimativa' end,
        'charge', case when r.level = 'nao_cobrada' then 'nao_cobrada' when r.level = 'desconhecido' then 'desconhecida' when r.amount_micros = 0 then 'gratuita' else 'tarifada' end,
        'free_reason', case when r.meta_subtype = 'free_tier' then 'franquia mensal' when r.meta_type = 'free_entry_point' then 'ponto de entrada gratuito' when r.meta_type like 'free\_%' then 'janela de atendimento' when r.is_free and r.level <> 'nao_cobrada' then 'franquia mensal (estimada)' end,
        'status', private.chat_cost_delivery(r.provider_message_id, r.message_id), 'level', r.level, 'market', r.market,
        'rate_micros', coalesce(r.cls_micros, r.est_micros), 'rate_valid_from', rt.valid_from, 'rate_source', rs.file_name, 'rate_source_kind', rs.kind,
        'amount_micros', r.amount_micros, 'currency', r.currency, 'billing_currency', b.currency,
        'info_source', case when r.cls_done_at is not null then 'webhook da Meta (pricing)' when r.est_done_at is not null then 'estimativa no envio' else 'sem informação' end,
        'reconciliation', 'nao_conciliado') x
        from private.chat_cost_rows(v_org, q) r
        left join public.crm_conversations cv on cv.id = r.conversation_id left join public.people pe on pe.id = cv.person_id
        left join public.user_accounts ua on ua.user_id = r.author_user_id left join public.units u on u.id = r.unit_id
        left join public.chat_rates rt on rt.id = coalesce(r.cls_rate_id, r.est_rate_id) left join public.chat_rate_sources rs on rs.id = rt.source_id
        cross join lateral (select currency from private.chat_billing(v_org)) b
       order by r.bucket_at desc, r.id limit v_lim offset v_off) s), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- trilha de exportação (quem exportou, quando, com quais filtros e quantas linhas; nunca o conteúdo)
create or replace function public.chat_costs_export_log(p jsonb, p_rows int) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  insert into public.audit_log (org_id, actor_user_id, action, entity_type, entity_id, new_values)
    values (v_org, auth.uid(), 'export', 'chat_costs_statement', null,
            jsonb_build_object('rows', greatest(coalesce(p_rows, 0), 0), 'filters', (coalesce(p, '{}'::jsonb) - 'contact') - 'q'));
end $$;

revoke all on function public.chat_costs_filters(), public.chat_costs_consumption(jsonb), public.chat_costs_statement(jsonb, int, int), public.chat_costs_export_log(jsonb, int) from public, anon;
grant execute on function public.chat_costs_filters(), public.chat_costs_consumption(jsonb), public.chat_costs_statement(jsonb, int, int), public.chat_costs_export_log(jsonb, int) to authenticated;

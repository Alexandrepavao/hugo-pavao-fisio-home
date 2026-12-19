-- HP Group Hub · Sprint 03 (estabilização) — NOTIFICAÇÕES INTERNAS DOS ALERTAS COMERCIAIS. ADITIVA; apenas administradores.
-- O que faz: transforma o resultado das 12 regras (biz_alerts) em OCORRÊNCIAS persistentes, sem duplicar, e as entrega como notificações dentro do Hub (sino do cabeçalho + Central).
--   · ocorrência = uma situação (regra + campanha/anúncio/organização). A mesma situação NUNCA vira uma ocorrência nova a cada atualização da página: ela só é atualizada (última vez vista, contagem, evidência).
--   · some sozinha (encerrada) quando a condição deixa de aparecer em 2 avaliações seguidas; se a pessoa a resolver à mão e a condição continuar, ela NÃO reabre até a condição sumir ao menos uma vez.
--   · frequência da regra = intervalo mínimo entre notificações da MESMA regra (sempre / 1 por dia / 1 por semana); as ocorrências ficam registradas mesmo quando a notificação espera.
--   · destinatários = os configurados na regra (só administradores atuais) ou, se vazio, todos os administradores da organização.
--   · e-mail: PREPARADO (fila + configuração, desligado por padrão); a fila nunca guarda endereço e nenhum e-mail é enviado por esta migration. Nada é enviado por WhatsApp.
-- Nada aqui altera campanhas, orçamentos, cadastros ou mensagens. O envio real de e-mail depende de uma etapa futura (módulo biz-alert-mail + Resend) e de autorização.

-- ---------------------------------------------------------------- configuração por organização
create table public.biz_alert_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  email_enabled boolean not null default false,                       -- desligado: só o aviso dentro do Hub; ligado só enfileira (simulação)
  updated_by uuid, updated_at timestamptz not null default now()
);
create table public.biz_alert_sync_state (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  last_run_at timestamptz not null default now(), last_actor uuid, last_result jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------- ocorrências, notificações, eventos e fila de e-mail
create table public.biz_alert_occurrences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule text not null check (rule in ('campanha_sem_conversa','muitos_leads_poucas_vendas','queda_criativo','pico_cac','queda_conversao','alta_no_show','leads_sem_atendimento','resposta_lenta','conversas_sem_retorno','melhor_retorno','gargalo_funil','divergencia_atribuicao')),
  dedupe_key text not null check (length(dedupe_key) <= 200),
  entity jsonb not null default '{}'::jsonb,
  title text not null, severity text not null check (severity in ('atencao','positivo','info')), priority text not null check (priority in ('alta','media','baixa')),
  indicator text, tab text not null,
  alert jsonb not null,                                                -- última versão completa do alerta: evidência, valores, período, amostra e ação sugerida
  status text not null default 'aberta' check (status in ('aberta','resolvida','encerrada')),
  condition_active boolean not null default true, misses smallint not null default 0,
  first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(), seen_count int not null default 1,
  notified_at timestamptz,
  resolved_at timestamptz, resolved_by uuid, resolved_note text check (resolved_note is null or length(resolved_note) <= 500),
  closed_at timestamptz
);
-- no máximo UMA ocorrência "viva" por situação: aberta, ou resolvida à mão com a condição ainda presente
create unique index biz_alert_occ_live on public.biz_alert_occurrences (org_id, dedupe_key) where status = 'aberta' or (status = 'resolvida' and condition_active);
create index biz_alert_occ_org_status on public.biz_alert_occurrences (org_id, status, last_seen_at desc);
create index biz_alert_occ_org_rule on public.biz_alert_occurrences (org_id, rule, first_seen_at desc);

create table public.biz_alert_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  occurrence_id uuid not null references public.biz_alert_occurrences(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), read_at timestamptz,
  unique (occurrence_id, user_id)                                      -- a mesma ocorrência nunca notifica a mesma pessoa duas vezes
);
create index biz_alert_notif_user on public.biz_alert_notifications (user_id, read_at, created_at desc);

create table public.biz_alert_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  occurrence_id uuid not null references public.biz_alert_occurrences(id) on delete cascade,
  at timestamptz not null default now(), kind text not null check (kind in ('aberta','notificada','lida','resolvida','encerrada')),
  user_id uuid, note text check (note is null or length(note) <= 500)
);
create index biz_alert_events_occ on public.biz_alert_events (occurrence_id, at);

create table public.biz_alert_email_outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  occurrence_id uuid not null references public.biz_alert_occurrences(id) on delete cascade,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null default 'email' check (channel = 'email'),
  status text not null default 'pendente' check (status in ('pendente','simulado','enviado','falha','ignorado')),
  subject text not null, body text not null,
  created_at timestamptz not null default now(), processed_at timestamptz, error text check (error is null or length(error) <= 300),
  unique (occurrence_id, recipient_user_id, channel)                   -- nunca duas vezes na fila para a mesma pessoa
);
create index biz_alert_outbox_pending on public.biz_alert_email_outbox (status) where status = 'pendente';

create trigger audit_biz_alert_occ after insert or update of status on public.biz_alert_occurrences for each row execute function private.audit_row('rule','status','priority');
create trigger audit_biz_alert_settings after insert or update on public.biz_alert_settings for each row execute function private.audit_row('email_enabled');

alter table public.biz_alert_settings enable row level security; alter table public.biz_alert_sync_state enable row level security; alter table public.biz_alert_occurrences enable row level security;
alter table public.biz_alert_notifications enable row level security; alter table public.biz_alert_events enable row level security; alter table public.biz_alert_email_outbox enable row level security;
create policy biz_alert_occ_admin_read on public.biz_alert_occurrences for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy biz_alert_notif_own_read on public.biz_alert_notifications for select to authenticated using (user_id = (select auth.uid()) and org_id = private.current_org() and private.mkt_admin());
create policy biz_alert_events_admin_read on public.biz_alert_events for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy biz_alert_settings_admin_read on public.biz_alert_settings for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.biz_alert_settings, public.biz_alert_sync_state, public.biz_alert_occurrences, public.biz_alert_notifications, public.biz_alert_events, public.biz_alert_email_outbox from anon, authenticated, public;
grant select on public.biz_alert_occurrences, public.biz_alert_notifications, public.biz_alert_events, public.biz_alert_settings to authenticated;   -- escrita só por função

-- tempo real do sino (o Realtime respeita o RLS: cada administrador recebe só as próprias notificações) e das tarefas da ficha do contato (RLS da tabela)
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then raise exception 'publicação supabase_realtime não existe neste banco'; end if;
  foreach t in array array['biz_alert_notifications', 'crm_tasks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- auxiliares
-- para onde o indicador leva (aba da Central de Inteligência)
create or replace function private.biz_alert_tab(p_rule text, p_entity_type text) returns text language sql immutable set search_path = '' as $$
  select case p_rule
    when 'campanha_sem_conversa' then 'campanhas' when 'muitos_leads_poucas_vendas' then 'campanhas' when 'melhor_retorno' then 'campanhas' when 'pico_cac' then 'campanhas' when 'divergencia_atribuicao' then 'campanhas'
    when 'queda_criativo' then case when p_entity_type = 'ad' then 'anuncios' else 'criativos' end
    when 'queda_conversao' then 'funil' when 'gargalo_funil' then 'funil'
    when 'alta_no_show' then 'agendamentos'
    when 'leads_sem_atendimento' then 'atendimento' when 'resposta_lenta' then 'atendimento' when 'conversas_sem_retorno' then 'atendimento'
    else 'alertas' end $$;
revoke all on function private.biz_alert_tab(text, text) from public, anon, authenticated;

create or replace function private.biz_alert_event(p_occ uuid, p_org uuid, p_kind text, p_user uuid default null, p_note text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.biz_alert_events (org_id, occurrence_id, kind, user_id, note) values (p_org, p_occ, p_kind, p_user, left(p_note, 500)) $$;
revoke all on function private.biz_alert_event(uuid, uuid, text, uuid, text) from public, anon, authenticated;

create or replace function private.biz_alert_occ_json(o public.biz_alert_occurrences, p_me uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'rule', o.rule, 'title', o.title, 'severity', o.severity, 'priority', o.priority, 'entity', o.entity, 'indicator', o.indicator, 'tab', o.tab, 'status', o.status,
    'evidence', coalesce(o.alert -> 'evidence', '[]'::jsonb), 'action', o.alert ->> 'action', 'period', o.alert -> 'period', 'comparison_period', o.alert -> 'comparison_period',
    'current', o.alert -> 'current', 'previous', o.alert -> 'previous', 'unit', o.alert ->> 'unit', 'sample', o.alert -> 'sample', 'min_sample', o.alert -> 'min_sample',
    'first_seen_at', o.first_seen_at, 'last_seen_at', o.last_seen_at, 'seen_count', o.seen_count, 'notified_at', o.notified_at, 'condition_active', o.condition_active,
    'resolved_at', o.resolved_at, 'resolved_note', o.resolved_note, 'closed_at', o.closed_at,
    'resolved_by', (select ua.display_name from public.user_accounts ua where ua.user_id = o.resolved_by and ua.org_id = o.org_id),
    'recipient', exists (select 1 from public.biz_alert_notifications n where n.occurrence_id = o.id and n.user_id = p_me),
    'read_at', (select n.read_at from public.biz_alert_notifications n where n.occurrence_id = o.id and n.user_id = p_me)) $$;
revoke all on function private.biz_alert_occ_json(public.biz_alert_occurrences, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- sincronização (avalia as regras e atualiza ocorrências/notificações) — só chamada por funções
-- p_actor: administrador cuja identidade avalia as regras (sessão do usuário ou, num agendamento futuro, um administrador da organização).
create or replace function private.biz_alert_sync_org(p_org uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cfg jsonb; res jsonb; a jsonb; o public.biz_alert_occurrences; v_key text; v_opened int := 0; v_updated int := 0; v_closed int := 0; v_notified int := 0; v_notifs int := 0; v_mail int := 0;
  v_seen text[] := '{}'; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_prio text; v_tab text; v_email boolean; r record; rcp uuid[]; u uuid; v_interval interval; v_last timestamptz; rule_ok jsonb := '{}'::jsonb;
  v_subject text; v_body text; n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('biz_alert_sync:' || p_org::text, 0));
  perform set_config('request.jwt.claims', json_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if private.current_org() is distinct from p_org or not private.mkt_admin() then raise exception 'ator sem permissão nesta organização' using errcode = '42501'; end if;
  cfg := private.biz_alert_cfg(p_org);
  res := public.biz_alerts(v_today - 29, v_today, 'last_paid_touch', '{}'::jsonb);

  -- 1) ocorrências: atualiza a existente (viva) ou abre uma nova
  for a in select x from jsonb_array_elements(res -> 'alerts') x loop
    v_key := (a ->> 'rule') || ':' || coalesce(a #>> '{entity,type}', 'org') || ':' || coalesce(a #>> '{entity,id}', '-');
    v_seen := v_seen || v_key;
    v_prio := coalesce(a ->> 'priority', cfg -> (a ->> 'rule') ->> 'priority', 'media');
    v_tab := private.biz_alert_tab(a ->> 'rule', a #>> '{entity,type}');
    select * into o from public.biz_alert_occurrences x where x.org_id = p_org and x.dedupe_key = v_key and (x.status = 'aberta' or (x.status = 'resolvida' and x.condition_active)) for update;
    if found then
      update public.biz_alert_occurrences set last_seen_at = now(), seen_count = seen_count + 1, misses = 0, condition_active = true, alert = a, title = a ->> 'title', priority = v_prio, severity = a ->> 'severity', indicator = a ->> 'indicator',
        entity = coalesce(a -> 'entity', '{}'::jsonb), tab = v_tab where id = o.id;
      v_updated := v_updated + 1;
    else
      insert into public.biz_alert_occurrences (org_id, rule, dedupe_key, entity, title, severity, priority, indicator, tab, alert)
        values (p_org, a ->> 'rule', v_key, coalesce(a -> 'entity', '{}'::jsonb), a ->> 'title', a ->> 'severity', v_prio, a ->> 'indicator', v_tab, a) returning * into o;
      perform private.biz_alert_event(o.id, p_org, 'aberta');
      v_opened := v_opened + 1;
    end if;
  end loop;

  -- 2) o que não apareceu: conta uma falta; na segunda falta seguida a ocorrência aberta é encerrada (e a resolvida à mão volta a poder reabrir se a condição voltar)
  for o in select x.* from public.biz_alert_occurrences x where x.org_id = p_org and (x.status = 'aberta' or (x.status = 'resolvida' and x.condition_active)) and not (x.dedupe_key = any (v_seen)) for update loop
    if o.status = 'resolvida' then
      update public.biz_alert_occurrences set condition_active = false where id = o.id;
    elsif o.misses + 1 >= 2 then
      update public.biz_alert_occurrences set status = 'encerrada', closed_at = now(), condition_active = false, misses = o.misses + 1 where id = o.id;
      perform private.biz_alert_event(o.id, p_org, 'encerrada', null, 'a condição deixou de aparecer');
      v_closed := v_closed + 1;
    else
      update public.biz_alert_occurrences set misses = o.misses + 1 where id = o.id;
    end if;
  end loop;

  -- 3) notificações: por regra, respeita a frequência (intervalo mínimo desde a última notificação da MESMA regra, antes desta rodada)
  select coalesce(email_enabled, false) into v_email from (select 1) d left join public.biz_alert_settings s on s.org_id = p_org;
  for r in select distinct x.rule from public.biz_alert_occurrences x where x.org_id = p_org and x.status = 'aberta' and x.notified_at is null loop
    v_interval := case cfg -> r.rule ->> 'frequency' when 'diaria' then interval '1 day' when 'semanal' then interval '7 days' else interval '0' end;
    select max(x.notified_at) into v_last from public.biz_alert_occurrences x where x.org_id = p_org and x.rule = r.rule and x.notified_at is not null;
    rule_ok := rule_ok || jsonb_build_object(r.rule, v_last is null or v_last <= now() - v_interval);
  end loop;
  for o in select x.* from public.biz_alert_occurrences x where x.org_id = p_org and x.status = 'aberta' and x.notified_at is null
             and coalesce((rule_ok ->> x.rule)::boolean, false) order by case x.priority when 'alta' then 1 when 'media' then 2 else 3 end, x.first_seen_at loop
    -- destinatários: os da regra que ainda são administradores; vazio = todos os administradores
    select coalesce(array_agg(distinct ua.user_id), '{}') into rcp from public.user_accounts ua
      where ua.org_id = p_org and exists (select 1 from public.role_assignments ra where ra.org_id = p_org and ra.user_id = ua.user_id and ra.role in ('manager', 'ops_admin'))
        and (jsonb_array_length(coalesce(cfg -> o.rule -> 'recipients', '[]'::jsonb)) = 0 or (cfg -> o.rule -> 'recipients') @> to_jsonb(ua.user_id::text));
    if coalesce(array_length(rcp, 1), 0) = 0 then
      select coalesce(array_agg(distinct ua.user_id), '{}') into rcp from public.user_accounts ua
        where ua.org_id = p_org and exists (select 1 from public.role_assignments ra where ra.org_id = p_org and ra.user_id = ua.user_id and ra.role in ('manager', 'ops_admin'));
    end if;
    foreach u in array rcp loop
      insert into public.biz_alert_notifications (org_id, occurrence_id, user_id) values (p_org, o.id, u) on conflict do nothing;
      get diagnostics n = row_count; v_notifs := v_notifs + n;
      if v_email then
        v_subject := format('HP Growth: %s (prioridade %s)', o.title, o.priority);
        v_body := format(E'%s\n\n%s\n\nAção sugerida: %s\n\nAbra CRM → Inteligência comercial → Alertas para ver a evidência e resolver. Este aviso é informativo: nada foi alterado automaticamente.',
          o.title, coalesce((select string_agg('• ' || e, E'\n') from jsonb_array_elements_text(o.alert -> 'evidence') e), ''), coalesce(o.alert ->> 'action', ''));
        insert into public.biz_alert_email_outbox (org_id, occurrence_id, recipient_user_id, subject, body) values (p_org, o.id, u, left(v_subject, 200), v_body) on conflict do nothing;
        get diagnostics n = row_count; v_mail := v_mail + n;
      end if;
    end loop;
    update public.biz_alert_occurrences set notified_at = now() where id = o.id;
    perform private.biz_alert_event(o.id, p_org, 'notificada');
    v_notified := v_notified + 1;
  end loop;

  return jsonb_build_object('ran', true, 'evaluated', jsonb_array_length(res -> 'alerts'), 'opened', v_opened, 'updated', v_updated, 'closed', v_closed, 'notified', v_notified, 'notifications', v_notifs, 'email_queued', v_mail);
end $$;
revoke all on function private.biz_alert_sync_org(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- RPCs (apenas administradores)
create or replace function public.biz_alert_sync(p_force boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); st public.biz_alert_sync_state; res jsonb;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  insert into public.biz_alert_sync_state (org_id, last_run_at, last_actor, last_result) values (v_org, 'epoch', null, '{}'::jsonb) on conflict (org_id) do nothing;
  select * into st from public.biz_alert_sync_state where org_id = v_org for update;                     -- serializa: duas telas abertas não avaliam ao mesmo tempo
  if not coalesce(p_force, false) and st.last_run_at > now() - interval '10 minutes' then
    return jsonb_build_object('ran', false, 'last_run_at', st.last_run_at, 'reason', 'avaliado há menos de 10 minutos');
  end if;
  res := private.biz_alert_sync_org(v_org, v_me);
  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);
  update public.biz_alert_sync_state set last_run_at = now(), last_actor = v_me, last_result = res where org_id = v_org;
  return res || jsonb_build_object('last_run_at', now());
end $$;

create or replace function public.biz_alert_inbox(p_limit int default 8) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unread', (select count(*) from public.biz_alert_notifications n join public.biz_alert_occurrences o on o.id = n.occurrence_id where n.user_id = v_me and n.org_id = v_org and n.read_at is null and o.status = 'aberta'),
    'open', (select count(*) from public.biz_alert_occurrences o where o.org_id = v_org and o.status = 'aberta'),
    'items', coalesce((select jsonb_agg(private.biz_alert_occ_json(x.o, v_me) order by x.rk, x.created_at desc) from (
       select o, case o.priority when 'alta' then 1 when 'media' then 2 else 3 end rk, n.created_at from public.biz_alert_notifications n join public.biz_alert_occurrences o on o.id = n.occurrence_id
        where n.user_id = v_me and n.org_id = v_org and n.read_at is null and o.status = 'aberta' order by 2, n.created_at desc limit greatest(1, least(coalesce(p_limit, 8), 50))) x), '[]'::jsonb));
end $$;

create or replace function public.biz_alert_occurrences(p_status text default 'abertas', p_rule text default null, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_total int;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_status not in ('abertas', 'resolvidas', 'encerradas', 'todas') then raise exception 'situação inválida' using errcode = '22023'; end if;
  if p_rule is not null and not exists (select 1 from jsonb_array_elements(private.biz_alert_catalog()) e where e ->> 'rule' = p_rule) then raise exception 'regra inválida' using errcode = '22023'; end if;
  select count(*) into v_total from public.biz_alert_occurrences o where o.org_id = v_org and (p_rule is null or o.rule = p_rule)
    and (p_status = 'todas' or o.status = case p_status when 'abertas' then 'aberta' when 'resolvidas' then 'resolvida' else 'encerrada' end);
  return jsonb_build_object('total', v_total, 'items', coalesce((select jsonb_agg(private.biz_alert_occ_json(x.o, v_me) order by x.rk, x.last_seen_at desc, x.id) from (
      select o, o.id, o.last_seen_at, case when o.status = 'aberta' then case o.priority when 'alta' then 1 when 'media' then 2 else 3 end else 4 end rk
        from public.biz_alert_occurrences o where o.org_id = v_org and (p_rule is null or o.rule = p_rule)
         and (p_status = 'todas' or o.status = case p_status when 'abertas' then 'aberta' when 'resolvidas' then 'resolvida' else 'encerrada' end)
       order by rk, o.last_seen_at desc, o.id limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) x), '[]'::jsonb));
end $$;

create or replace function public.biz_alert_occurrence(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); o public.biz_alert_occurrences;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select * into o from public.biz_alert_occurrences where id = p_id and org_id = v_org;
  if not found then raise exception 'ocorrência não encontrada' using errcode = '02000'; end if;
  return private.biz_alert_occ_json(o, v_me) || jsonb_build_object('events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'note', e.note,
      'by', (select ua.display_name from public.user_accounts ua where ua.user_id = e.user_id and ua.org_id = e.org_id)) order by e.at, e.id) from public.biz_alert_events e where e.occurrence_id = o.id), '[]'::jsonb));
end $$;

create or replace function public.biz_alert_mark_read(p_ids uuid[] default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); n int := 0; r record;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  for r in update public.biz_alert_notifications set read_at = now() where user_id = v_me and org_id = v_org and read_at is null and (p_ids is null or occurrence_id = any (p_ids)) returning occurrence_id loop
    perform private.biz_alert_event(r.occurrence_id, v_org, 'lida', v_me); n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'marked', n);
end $$;

create or replace function public.biz_alert_resolve(p_occurrence uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); o public.biz_alert_occurrences;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_note is not null and length(p_note) > 500 then raise exception 'a observação aceita até 500 caracteres' using errcode = '22023'; end if;
  select * into o from public.biz_alert_occurrences where id = p_occurrence and org_id = v_org for update;
  if not found then raise exception 'ocorrência não encontrada' using errcode = '02000'; end if;
  if o.status <> 'aberta' then raise exception 'esta ocorrência já está %', case o.status when 'resolvida' then 'resolvida' else 'encerrada' end using errcode = '22023'; end if;
  update public.biz_alert_occurrences set status = 'resolvida', resolved_at = now(), resolved_by = v_me, resolved_note = nullif(btrim(p_note), '') where id = o.id;
  update public.biz_alert_notifications set read_at = coalesce(read_at, now()) where occurrence_id = o.id and user_id = v_me;
  perform private.biz_alert_event(o.id, v_org, 'resolvida', v_me, nullif(btrim(p_note), ''));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.biz_alert_email_set(p_enabled boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_enabled is null then raise exception 'informe verdadeiro ou falso' using errcode = '22023'; end if;
  insert into public.biz_alert_settings (org_id, email_enabled, updated_by, updated_at) values (v_org, p_enabled, v_me, now())
    on conflict (org_id) do update set email_enabled = excluded.email_enabled, updated_by = v_me, updated_at = now();
  return jsonb_build_object('ok', true, 'email_enabled', p_enabled);
end $$;

revoke all on function public.biz_alert_sync(boolean), public.biz_alert_inbox(int), public.biz_alert_occurrences(text, text, int, int), public.biz_alert_occurrence(uuid), public.biz_alert_mark_read(uuid[]), public.biz_alert_resolve(uuid, text), public.biz_alert_email_set(boolean) from public, anon;
grant execute on function public.biz_alert_sync(boolean), public.biz_alert_inbox(int), public.biz_alert_occurrences(text, text, int, int), public.biz_alert_occurrence(uuid), public.biz_alert_mark_read(uuid[]), public.biz_alert_resolve(uuid, text), public.biz_alert_email_set(boolean) to authenticated;

-- agendamento futuro (NÃO criado aqui): avalia todas as organizações com um administrador de cada uma. Ficam definidas, sem cron, para a etapa de publicação decidir.
create or replace function private.biz_alert_sync_all() returns jsonb language plpgsql security definer set search_path = '' as $$
declare o record; v_actor uuid; out jsonb := '{}'::jsonb;
begin
  for o in select org_id from (select distinct ra.org_id from public.role_assignments ra where ra.role in ('manager', 'ops_admin')) x loop
    select ra.user_id into v_actor from public.role_assignments ra where ra.org_id = o.org_id and ra.role in ('manager', 'ops_admin') order by ra.user_id limit 1;
    begin out := out || jsonb_build_object(o.org_id::text, private.biz_alert_sync_org(o.org_id, v_actor));
    exception when others then out := out || jsonb_build_object(o.org_id::text, jsonb_build_object('ran', false, 'error', left(sqlerrm, 200))); end;
  end loop;
  return out;
end $$;
revoke all on function private.biz_alert_sync_all() from public, anon, authenticated;

-- ---------------------------------------------------------------- configuração: o canal "Hub" agora está ativo (e-mail preparado, desligado). Partiu da definição da 275 (a mais recente).
create or replace function public.biz_alert_config_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); cfg jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  cfg := private.biz_alert_cfg(v_org);
  return jsonb_build_object(
    'rules', (select jsonb_agg(jsonb_build_object('rule', x ->> 'rule', 'name', x ->> 'name', 'severity', x ->> 'severity', 'default_priority', x ->> 'priority',
        'when', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[1], 'min_sample', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[2],
        'enabled', (cfg -> (x ->> 'rule') ->> 'enabled')::boolean, 'priority', cfg -> (x ->> 'rule') ->> 'priority', 'frequency', cfg -> (x ->> 'rule') ->> 'frequency', 'window_days', cfg -> (x ->> 'rule') -> 'window_days',
        'recipients', cfg -> (x ->> 'rule') -> 'recipients', 'is_default', (cfg -> (x ->> 'rule') ->> 'is_default')::boolean,
        'params', (select jsonb_agg(p || jsonb_build_object('value', cfg -> (x ->> 'rule') -> 'params' -> (p ->> 'key')) order by q) from jsonb_array_elements(x -> 'params') with ordinality u(p, q)),
        'updated_at', (select c.updated_at from public.biz_alert_config c where c.org_id = v_org and c.rule = x ->> 'rule'),
        'updated_by', (select ua.display_name from public.biz_alert_config c join public.user_accounts ua on ua.user_id = c.updated_by and ua.org_id = c.org_id where c.org_id = v_org and c.rule = x ->> 'rule')) order by o)
      from jsonb_array_elements(private.biz_alert_catalog()) with ordinality t(x, o)),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('id', ua.user_id, 'name', ua.display_name) order by ua.display_name), '[]'::jsonb) from public.user_accounts ua
                where ua.org_id = v_org and exists (select 1 from public.role_assignments ra where ra.org_id = v_org and ra.user_id = ua.user_id and ra.role in ('manager', 'ops_admin'))),
    'windows', jsonb_build_array(7, 14, 30, 60, 90),
    'delivery', jsonb_build_object('active', true, 'channel', 'hub', 'email_enabled', coalesce((select st.email_enabled from public.biz_alert_settings st where st.org_id = v_org), false), 'email_live', false,
      'note', 'Os avisos chegam dentro do Hub (sino do cabeçalho e aba Alertas). A frequência é o intervalo mínimo entre avisos da mesma regra. O envio de e-mail está preparado, mas desligado: nenhum e-mail ou WhatsApp é enviado.'),
    'note', 'Mudar um limite muda só o que a Central mostra. Nenhuma campanha é pausada, nenhum orçamento é alterado e nenhuma mensagem é enviada.');
end $$;
revoke all on function public.biz_alert_config_get() from public, anon;
grant execute on function public.biz_alert_config_get() to authenticated;

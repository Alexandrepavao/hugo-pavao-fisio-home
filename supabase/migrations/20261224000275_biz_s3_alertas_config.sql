-- HP Group Hub · Sprint 03 (homologação) — CONFIGURAÇÃO DOS ALERTAS COMERCIAIS. Aditiva; apenas administradores; por organização; com histórico.
-- • As 12 regras de 271 continuam EXATAMENTE como eram quando nada é configurado (padrões = limites originais).
-- • A organização pode: ligar/desligar cada regra, ajustar percentuais, valores em reais, amostra mínima, horas/minutos, janela de análise, prioridade, frequência e destinatários, e restaurar os padrões.
-- • Cada alteração fica registrada (quem, quando, valor antigo e novo). Nenhuma configuração altera campanha, orçamento ou mensagem: o resultado continua sendo só texto para a pessoa decidir.
-- • Frequência e destinatários ficam SALVOS, mas o envio de avisos (e-mail/WhatsApp) ainda NÃO existe: hoje os alertas aparecem na Central. Isso é dito na tela.
-- Redefine public.biz_alerts e public.biz_alert_rules (definições mais recentes: migration 271), mantendo grants.

-- ---------------------------------------------------------------- catálogo (nomes, severidade, prioridade padrão e parâmetros com limites)
create or replace function private.biz_alert_catalog() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_array(
    jsonb_build_object('rule', 'campanha_sem_conversa', 'name', 'Campanha com gasto e sem conversa', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'spend_min_brl', 'label', 'Gasto mínimo da campanha (R$)', 'unit', 'brl', 'min', 1, 'max', 100000, 'def', 50))),
    jsonb_build_object('rule', 'muitos_leads_poucas_vendas', 'name', 'Muitos leads e nenhuma venda', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_leads', 'label', 'Leads mínimos da campanha', 'unit', 'n', 'min', 1, 'max', 1000, 'def', 20))),
    jsonb_build_object('rule', 'queda_criativo', 'name', 'Queda de desempenho do anúncio', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_impressions', 'label', 'Impressões mínimas em cada período', 'unit', 'n', 'min', 100, 'max', 1000000, 'def', 1000),
      jsonb_build_object('key', 'ctr_drop_pct', 'label', 'Queda relativa do CTR (%)', 'unit', 'pct', 'min', 5, 'max', 95, 'def', 30))),
    jsonb_build_object('rule', 'pico_cac', 'name', 'Aumento do CAC de mídia', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_customers', 'label', 'Clientes novos mínimos em cada período', 'unit', 'n', 'min', 1, 'max', 1000, 'def', 5),
      jsonb_build_object('key', 'cac_rise_pct', 'label', 'Alta relativa do CAC (%)', 'unit', 'pct', 'min', 5, 'max', 500, 'def', 30))),
    jsonb_build_object('rule', 'queda_conversao', 'name', 'Queda da conversão lead → contrato', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_leads', 'label', 'Leads mínimos em cada período', 'unit', 'n', 'min', 5, 'max', 10000, 'def', 30),
      jsonb_build_object('key', 'conv_drop_pct', 'label', 'Queda relativa da conversão (%)', 'unit', 'pct', 'min', 5, 'max', 95, 'def', 25))),
    jsonb_build_object('rule', 'alta_no_show', 'name', 'Aumento de faltas (no-show)', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_appointments', 'label', 'Atendimentos/faltas mínimos em cada período', 'unit', 'n', 'min', 5, 'max', 10000, 'def', 20),
      jsonb_build_object('key', 'noshow_rise_pp', 'label', 'Alta do no-show (pontos percentuais)', 'unit', 'pp', 'min', 1, 'max', 50, 'def', 10))),
    jsonb_build_object('rule', 'leads_sem_atendimento', 'name', 'Leads sem atendimento', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_leads', 'label', 'Leads mínimos', 'unit', 'n', 'min', 1, 'max', 1000, 'def', 3),
      jsonb_build_object('key', 'hours_without_reply', 'label', 'Horas sem primeira resposta', 'unit', 'h', 'min', 1, 'max', 720, 'def', 24))),
    jsonb_build_object('rule', 'resposta_lenta', 'name', 'Primeira resposta lenta', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'median_minutes', 'label', 'Mediana acima de (minutos)', 'unit', 'min', 'min', 5, 'max', 1440, 'def', 60),
      jsonb_build_object('key', 'min_responded', 'label', 'Leads respondidos mínimos', 'unit', 'n', 'min', 3, 'max', 10000, 'def', 10))),
    jsonb_build_object('rule', 'conversas_sem_retorno', 'name', 'Conversas sem retorno', 'severity', 'atencao', 'priority', 'alta', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_conversations', 'label', 'Conversas mínimas', 'unit', 'n', 'min', 1, 'max', 1000, 'def', 1),
      jsonb_build_object('key', 'hours_waiting', 'label', 'Horas aguardando resposta', 'unit', 'h', 'min', 1, 'max', 720, 'def', 24))),
    jsonb_build_object('rule', 'melhor_retorno', 'name', 'Campanha com melhor retorno', 'severity', 'positivo', 'priority', 'baixa', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_sales', 'label', 'Vendas creditáveis mínimas', 'unit', 'n', 'min', 1, 'max', 1000, 'def', 3),
      jsonb_build_object('key', 'spend_min_brl', 'label', 'Gasto mínimo da campanha (R$)', 'unit', 'brl', 'min', 1, 'max', 100000, 'def', 100))),
    jsonb_build_object('rule', 'gargalo_funil', 'name', 'Maior gargalo do funil', 'severity', 'info', 'priority', 'baixa', 'params', jsonb_build_array(
      jsonb_build_object('key', 'min_origin', 'label', 'Mínimo na etapa de origem', 'unit', 'n', 'min', 5, 'max', 10000, 'def', 20))),
    jsonb_build_object('rule', 'divergencia_atribuicao', 'name', 'Divergência entre modelos de atribuição', 'severity', 'info', 'priority', 'baixa', 'params', jsonb_build_array(
      jsonb_build_object('key', 'divergence_pct', 'label', 'Leads que mudam de campanha (%)', 'unit', 'pct', 'min', 5, 'max', 100, 'def', 15),
      jsonb_build_object('key', 'min_leads', 'label', 'Leads pagos mínimos', 'unit', 'n', 'min', 5, 'max', 10000, 'def', 20)))
  ) $$;

-- ---------------------------------------------------------------- configuração por organização (só linhas alteradas; ausência = padrão) e histórico
create table public.biz_alert_config (
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule text not null check (rule in ('campanha_sem_conversa','muitos_leads_poucas_vendas','queda_criativo','pico_cac','queda_conversao','alta_no_show','leads_sem_atendimento','resposta_lenta','conversas_sem_retorno','melhor_retorno','gargalo_funil','divergencia_atribuicao')),
  enabled boolean not null default true,
  priority text not null default 'media' check (priority in ('alta','media','baixa')),
  frequency text not null default 'sempre' check (frequency in ('sempre','diaria','semanal')),
  window_days int check (window_days is null or window_days in (7,14,30,60,90)),
  params jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array' and jsonb_array_length(recipients) <= 20),
  updated_at timestamptz not null default now(), updated_by uuid,
  primary key (org_id, rule)
);
create trigger audit_biz_alert_config after insert or update or delete on public.biz_alert_config for each row execute function private.audit_row('rule','enabled','priority','frequency','window_days');
create table public.biz_alert_config_history (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule text not null, action text not null check (action in ('update','reset')),
  changed_at timestamptz not null default now(), changed_by uuid,
  old_cfg jsonb, new_cfg jsonb
);
create index biz_alert_config_history_org on public.biz_alert_config_history (org_id, changed_at desc);
alter table public.biz_alert_config enable row level security; alter table public.biz_alert_config_history enable row level security;
create policy biz_alert_config_admin_read on public.biz_alert_config for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
create policy biz_alert_config_history_admin_read on public.biz_alert_config_history for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.biz_alert_config, public.biz_alert_config_history from anon; revoke insert, update, delete, truncate on public.biz_alert_config, public.biz_alert_config_history from authenticated;
grant select on public.biz_alert_config, public.biz_alert_config_history to authenticated;

-- configuração EFETIVA (padrões + o que a organização alterou) de todas as regras
create or replace function private.biz_alert_cfg(p_org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.rule, jsonb_build_object(
      'enabled', coalesce(o.enabled, true), 'priority', coalesce(o.priority, c.priority), 'frequency', coalesce(o.frequency, 'sempre'), 'window_days', o.window_days,
      'recipients', coalesce(o.recipients, '[]'::jsonb), 'params', c.defaults || coalesce(o.params, '{}'::jsonb), 'is_default', o.org_id is null)), '{}'::jsonb)
    from (select x ->> 'rule' rule, x ->> 'priority' priority, (select jsonb_object_agg(p ->> 'key', p -> 'def') from jsonb_array_elements(x -> 'params') p) defaults from jsonb_array_elements(private.biz_alert_catalog()) x) c
    left join public.biz_alert_config o on o.org_id = p_org and o.rule = c.rule $$;
revoke all on function private.biz_alert_catalog() from public, anon, authenticated;
revoke all on function private.biz_alert_cfg(uuid) from public, anon, authenticated;

-- textos "quando dispara" e "amostra mínima" montados com os valores efetivos
create or replace function private.biz_alert_text(p_rule text, p jsonb) returns text[] language sql immutable set search_path = '' as $$
  with v as (select
    (p ->> 'spend_min_brl')::numeric spend, (p ->> 'min_leads')::numeric leads, (p ->> 'min_impressions')::numeric impr, (p ->> 'ctr_drop_pct')::numeric ctr, (p ->> 'min_customers')::numeric cust, (p ->> 'cac_rise_pct')::numeric cac,
    (p ->> 'conv_drop_pct')::numeric conv, (p ->> 'min_appointments')::numeric appt, (p ->> 'noshow_rise_pp')::numeric pp, (p ->> 'hours_without_reply')::numeric hw, (p ->> 'median_minutes')::numeric med, (p ->> 'min_responded')::numeric resp,
    (p ->> 'min_conversations')::numeric convs, (p ->> 'hours_waiting')::numeric hr, (p ->> 'min_sales')::numeric sales, (p ->> 'min_origin')::numeric org, (p ->> 'divergence_pct')::numeric div)
  select case p_rule
    when 'campanha_sem_conversa' then array['Gasto ≥ ' || private.biz_brl(spend * 1000000) || ' no período e nenhuma conversa de WhatsApp ligada aos leads da campanha.', 'gasto ≥ ' || private.biz_brl(spend * 1000000)]
    when 'muitos_leads_poucas_vendas' then array[trim_scale(leads)::text || ' ou mais leads de uma campanha e nenhum contrato fechado.', trim_scale(leads)::text || ' leads']
    when 'queda_criativo' then array['CTR caiu ' || trim_scale(ctr)::text || '% ou mais (relativo) contra o período anterior, com ' || translate(to_char(impr, 'FM999,999,999,990'), ',', '.') || ' impressões ou mais nos dois períodos.', translate(to_char(impr, 'FM999,999,999,990'), ',', '.') || ' impressões em cada período']
    when 'pico_cac' then array['CAC de mídia subiu ' || trim_scale(cac)::text || '% ou mais contra o período anterior, com ' || trim_scale(cust)::text || ' ou mais clientes novos nos dois períodos.', trim_scale(cust)::text || ' clientes novos em cada período']
    when 'queda_conversao' then array['Taxa caiu ' || trim_scale(conv)::text || '% ou mais (relativo) contra o período anterior, com ' || trim_scale(leads)::text || ' ou mais leads nos dois períodos.', trim_scale(leads)::text || ' leads em cada período']
    when 'alta_no_show' then array['Taxa de faltas subiu ' || trim_scale(pp)::text || ' pontos percentuais ou mais, com ' || trim_scale(appt)::text || ' ou mais atendimentos/faltas nos dois períodos.', trim_scale(appt)::text || ' atendimentos em cada período']
    when 'leads_sem_atendimento' then array[trim_scale(leads)::text || ' ou mais leads em aberto, com mais de ' || trim_scale(hw)::text || ' h e sem primeira resposta.', trim_scale(leads)::text || ' leads']
    when 'resposta_lenta' then array['Mediana da primeira resposta acima de ' || trim_scale(med)::text || ' min, com ' || trim_scale(resp)::text || ' ou mais leads respondidos.', trim_scale(resp)::text || ' leads respondidos']
    when 'conversas_sem_retorno' then array['Conversas abertas em que a última mensagem é do cliente há mais de ' || trim_scale(hr)::text || ' h.', trim_scale(convs)::text || case when convs = 1 then ' conversa' else ' conversas' end]
    when 'melhor_retorno' then array['Maior ROAS recebido entre campanhas com ' || trim_scale(sales)::text || ' ou mais vendas creditáveis e gasto ≥ ' || private.biz_brl(spend * 1000000) || '.', trim_scale(sales)::text || ' vendas e ' || private.biz_brl(spend * 1000000)]
    when 'gargalo_funil' then array['Etapa com a menor conversão (lead → agendamento, agendamento → comparecimento, comparecimento → contrato), com ' || trim_scale(org)::text || ' ou mais na etapa de origem.', trim_scale(org)::text || ' na etapa de origem']
    when 'divergencia_atribuicao' then array[trim_scale(div)::text || '% ou mais dos leads pagos mudam de campanha entre “último toque pago” e “primeiro toque pago”, com ' || trim_scale(leads)::text || ' ou mais leads pagos.', trim_scale(leads)::text || ' leads pagos']
  end from v $$;
revoke all on function private.biz_alert_text(text, jsonb) from public, anon, authenticated;

-- catálogo de regras (agora com os valores efetivos)
create or replace function public.biz_alert_rules() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); cfg jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  cfg := private.biz_alert_cfg(v_org);
  return (select jsonb_agg(jsonb_build_object('rule', x ->> 'rule', 'name', x ->> 'name', 'when', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[1], 'min_sample', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[2],
      'severity', x ->> 'severity', 'enabled', (cfg -> (x ->> 'rule') ->> 'enabled')::boolean, 'priority', cfg -> (x ->> 'rule') ->> 'priority', 'window_days', cfg -> (x ->> 'rule') -> 'window_days') order by o)
    from jsonb_array_elements(private.biz_alert_catalog()) with ordinality t(x, o));
end $$;
revoke all on function public.biz_alert_rules() from public, anon;
grant execute on function public.biz_alert_rules() to authenticated;

-- ---------------------------------------------------------------- leitura / gravação / restauração / histórico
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
    'delivery', jsonb_build_object('active', false, 'note', 'Frequência e destinatários ficam salvos, mas o envio de avisos (e-mail ou WhatsApp) ainda não está ligado: por ora os alertas aparecem na Central. Nenhuma mensagem é enviada.'),
    'note', 'Mudar um limite muda só o que a Central mostra. Nenhuma campanha é pausada, nenhum orçamento é alterado e nenhuma mensagem é enviada.');
end $$;

create or replace function public.biz_alert_config_save(p_rule text, p_cfg jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); cat jsonb; cur jsonb; nw jsonb; k text; p jsonb; v jsonb; pm jsonb; r jsonb; new_params jsonb; rcp jsonb := '[]'::jsonb; x jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select e into cat from jsonb_array_elements(private.biz_alert_catalog()) e where e ->> 'rule' = p_rule;
  if cat is null then raise exception 'regra inválida' using errcode = '22023'; end if;
  if p_cfg is null or jsonb_typeof(p_cfg) <> 'object' then raise exception 'configuração inválida' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cfg) loop
    if k not in ('enabled', 'priority', 'frequency', 'window_days', 'recipients', 'params') then raise exception 'campo desconhecido: %', left(k, 40) using errcode = '22023'; end if;
  end loop;
  cur := private.biz_alert_cfg(v_org) -> p_rule; nw := cur - 'is_default';
  if p_cfg ? 'enabled' then
    if jsonb_typeof(p_cfg -> 'enabled') <> 'boolean' then raise exception '"enabled" deve ser verdadeiro ou falso' using errcode = '22023'; end if;
    nw := jsonb_set(nw, '{enabled}', p_cfg -> 'enabled');
  end if;
  if p_cfg ? 'priority' then
    if (p_cfg ->> 'priority') not in ('alta', 'media', 'baixa') then raise exception 'prioridade inválida' using errcode = '22023'; end if;
    nw := jsonb_set(nw, '{priority}', p_cfg -> 'priority');
  end if;
  if p_cfg ? 'frequency' then
    if (p_cfg ->> 'frequency') not in ('sempre', 'diaria', 'semanal') then raise exception 'frequência inválida' using errcode = '22023'; end if;
    nw := jsonb_set(nw, '{frequency}', p_cfg -> 'frequency');
  end if;
  if p_cfg ? 'window_days' then
    if p_cfg -> 'window_days' <> 'null'::jsonb and (jsonb_typeof(p_cfg -> 'window_days') <> 'number' or (p_cfg ->> 'window_days') not in ('7', '14', '30', '60', '90')) then raise exception 'janela inválida (7, 14, 30, 60 ou 90 dias, ou vazio para usar o período da tela)' using errcode = '22023'; end if;
    nw := jsonb_set(nw, '{window_days}', p_cfg -> 'window_days');
  end if;
  if p_cfg ? 'recipients' then
    if jsonb_typeof(p_cfg -> 'recipients') <> 'array' or jsonb_array_length(p_cfg -> 'recipients') > 20 then raise exception 'destinatários inválidos (lista de até 20 administradores)' using errcode = '22023'; end if;
    for x in select * from jsonb_array_elements(p_cfg -> 'recipients') loop
      if jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'destinatário inválido' using errcode = '22023'; end if;
      if not exists (select 1 from public.role_assignments ra where ra.org_id = v_org and ra.user_id = (x #>> '{}')::uuid and ra.role in ('manager', 'ops_admin')) then raise exception 'destinatário não é administrador desta organização' using errcode = '22023'; end if;
      if not rcp @> jsonb_build_array(x) then rcp := rcp || jsonb_build_array(x); end if;
    end loop;
    nw := jsonb_set(nw, '{recipients}', rcp);
  end if;
  if p_cfg ? 'params' then
    if jsonb_typeof(p_cfg -> 'params') <> 'object' then raise exception 'parâmetros inválidos' using errcode = '22023'; end if;
    new_params := nw -> 'params';
    for k, v in select * from jsonb_each(p_cfg -> 'params') loop
      select e into pm from jsonb_array_elements(cat -> 'params') e where e ->> 'key' = k;
      if pm is null then raise exception 'parâmetro desconhecido para esta regra: %', left(k, 40) using errcode = '22023'; end if;
      if jsonb_typeof(v) <> 'number' then raise exception '% deve ser um número', pm ->> 'label' using errcode = '22023'; end if;
      if (v #>> '{}')::numeric < (pm ->> 'min')::numeric or (v #>> '{}')::numeric > (pm ->> 'max')::numeric then raise exception '% deve ficar entre % e %', pm ->> 'label', pm ->> 'min', pm ->> 'max' using errcode = '22023'; end if;
      if pm ->> 'unit' in ('n', 'h', 'min') and (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then raise exception '% deve ser um número inteiro', pm ->> 'label' using errcode = '22023'; end if;
      new_params := jsonb_set(new_params, array[k], v);
    end loop;
    nw := jsonb_set(nw, '{params}', new_params);
  end if;
  if nw = (cur - 'is_default') then return jsonb_build_object('ok', true, 'changed', false); end if;
  insert into public.biz_alert_config as c (org_id, rule, enabled, priority, frequency, window_days, params, recipients, updated_at, updated_by)
    values (v_org, p_rule, (nw ->> 'enabled')::boolean, nw ->> 'priority', nw ->> 'frequency', nullif(nw ->> 'window_days', '')::int, nw -> 'params', nw -> 'recipients', now(), v_me)
    on conflict (org_id, rule) do update set enabled = excluded.enabled, priority = excluded.priority, frequency = excluded.frequency, window_days = excluded.window_days, params = excluded.params, recipients = excluded.recipients, updated_at = now(), updated_by = v_me;
  insert into public.biz_alert_config_history (org_id, rule, action, changed_by, old_cfg, new_cfg) values (v_org, p_rule, 'update', v_me, cur - 'is_default', nw);
  return jsonb_build_object('ok', true, 'changed', true);
end $$;

create or replace function public.biz_alert_config_reset(p_rule text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); r record; cur jsonb; n int := 0; def jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_rule is not null and not exists (select 1 from jsonb_array_elements(private.biz_alert_catalog()) e where e ->> 'rule' = p_rule) then raise exception 'regra inválida' using errcode = '22023'; end if;
  for r in select c.rule from public.biz_alert_config c where c.org_id = v_org and (p_rule is null or c.rule = p_rule) loop
    cur := private.biz_alert_cfg(v_org) -> r.rule;
    delete from public.biz_alert_config where org_id = v_org and rule = r.rule;
    def := private.biz_alert_cfg(v_org) -> r.rule;
    insert into public.biz_alert_config_history (org_id, rule, action, changed_by, old_cfg, new_cfg) values (v_org, r.rule, 'reset', v_me, cur - 'is_default', def - 'is_default');
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'restored', n);
end $$;

create or replace function public.biz_alert_config_history(p_rule text default null, p_limit int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'rule', h.rule, 'name', (select e ->> 'name' from jsonb_array_elements(private.biz_alert_catalog()) e where e ->> 'rule' = h.rule), 'action', h.action, 'changed_at', h.changed_at,
      'changed_by', (select ua.display_name from public.user_accounts ua where ua.user_id = h.changed_by and ua.org_id = h.org_id), 'old', h.old_cfg, 'new', h.new_cfg) order by h.changed_at desc, h.id desc)
    from (select * from public.biz_alert_config_history x where x.org_id = v_org and (p_rule is null or x.rule = p_rule) order by x.changed_at desc, x.id desc limit greatest(1, least(coalesce(p_limit, 50), 200))) h), '[]'::jsonb);
end $$;

revoke all on function public.biz_alert_config_get(), public.biz_alert_config_save(text, jsonb), public.biz_alert_config_reset(text), public.biz_alert_config_history(text, int) from public, anon;
grant execute on function public.biz_alert_config_get(), public.biz_alert_config_save(text, jsonb), public.biz_alert_config_reset(text), public.biz_alert_config_history(text, int) to authenticated;

-- ---------------------------------------------------------------- avaliação das regras (corpo de 271 com os limites lidos da configuração; uma janela por vez)
create or replace function private.biz_alerts_eval(p_from date, p_to date, p_model text, p_filters jsonb, p_cfg jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb); n int; pf date; pt date;
  per jsonb; cmp jsonb; kc jsonb; kp jsonb; dc jsonb; dp jsonb; ac jsonb; ap jsonb; dl jsonb; df jsonb; alerts jsonb := '[]'::jsonb; rules jsonb := '{}'::jsonb;
  p1 numeric; p2 numeric; r jsonb; r2 jsonb; hit int; cnt int; v1 numeric; v2 numeric; v3 numeric; v4 numeric; v5 numeric; tot numeric; moved numeric; best jsonb; mn numeric; mn_name text; rate numeric; den numeric;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  n := p_to - p_from + 1; pf := p_from - n; pt := p_from - 1;
  per := jsonb_build_object('from', p_from, 'to', p_to); cmp := jsonb_build_object('from', pf, 'to', pt);
  kc := public.biz_kpis(p_from, p_to, m, f); kp := public.biz_kpis(pf, pt, m, f);
  dc := public.biz_drilldown('campaign', null, p_from, p_to, m, f); ac := public.biz_drilldown('ad', null, p_from, p_to, m, f); ap := public.biz_drilldown('ad', null, pf, pt, m, f);

  -- R01 campanha com gasto e sem conversa
  if coalesce((p_cfg -> 'campanha_sem_conversa' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'campanha_sem_conversa' -> 'params' ->> 'spend_min_brl')::numeric, 50) * 1000000;

  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'spend_micros') is not null and (r ->> 'spend_micros')::numeric >= p1 then
      cnt := cnt + 1;
      if (r ->> 'conversations')::int = 0 then hit := hit + 1;
        alerts := alerts || private.biz_alert('campanha_sem_conversa', case when (r ->> 'leads')::int = 0 then 'atencao' else 'info' end, 'Campanha com gasto e sem conversas',
          jsonb_build_object('type', 'campaign', 'id', r ->> 'id', 'name', r ->> 'name'), 'conversas iniciadas', 0, null, 'n', (r ->> 'spend_micros')::numeric, p1, per, null,
          array['Gasto no período: ' || private.biz_brl((r ->> 'spend_micros')::numeric), 'Leads com origem nesta campanha: ' || (r ->> 'leads'), 'Conversas de WhatsApp ligadas a esses leads: 0'],
          case when (r ->> 'leads')::int = 0 then 'Confirme se o anúncio está entregando e se o destino (WhatsApp ou formulário) está funcionando. A decisão de pausar ou ajustar é sua; nada foi alterado.'
               else 'Há leads, mas nenhuma conversa foi ligada a eles: verifique se o destino é o WhatsApp e se a conversa está sendo vinculada à pessoa.' end);
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('campanha_sem_conversa', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com gasto ≥ ' || private.biz_brl(p1) || ' no período.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' campanha(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' campanha(s) avaliada(s)') end);
  end if;
  -- R02 muitos leads, nenhuma venda
  if coalesce((p_cfg -> 'muitos_leads_poucas_vendas' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'muitos_leads_poucas_vendas' -> 'params' ->> 'min_leads')::numeric, 20);

  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'leads')::int >= p1 then cnt := cnt + 1;
      if (r ->> 'contracts')::int = 0 then hit := hit + 1;
        alerts := alerts || private.biz_alert('muitos_leads_poucas_vendas', 'atencao', 'Muitos leads e nenhum contrato', jsonb_build_object('type', 'campaign', 'id', r ->> 'id', 'name', r ->> 'name'), 'contratos fechados', 0, null, 'n', (r ->> 'leads')::numeric, p1, per, null,
          array['Leads da campanha no período: ' || (r ->> 'leads'), 'Contratos fechados: 0', 'Agendamentos: ' || (r ->> 'scheduled') || ' · comparecimentos: ' || (r ->> 'attended')],
          'Veja onde os leads param (atendimento, agendamento ou comparecimento) na Jornada e no Funil antes de mexer no anúncio. Leads recentes ainda podem fechar.');
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('muitos_leads_poucas_vendas', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com ' || p1 || ' leads ou mais.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' campanha(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' campanha(s) avaliada(s)') end);
  end if;
  -- R03 queda de desempenho do anúncio (CTR)
  if coalesce((p_cfg -> 'queda_criativo' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'queda_criativo' -> 'params' ->> 'min_impressions')::numeric, 1000);
  p2 := coalesce((p_cfg -> 'queda_criativo' -> 'params' ->> 'ctr_drop_pct')::numeric, 30);

  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(ac -> 'rows') x loop
    select x into r2 from jsonb_array_elements(ap -> 'rows') x where x ->> 'key' = r ->> 'key' limit 1;
    if r2 is not null and (r ->> 'impressions') is not null and (r2 ->> 'impressions') is not null and (r ->> 'impressions')::numeric >= p1 and (r2 ->> 'impressions')::numeric >= p1 and (r ->> 'ctr') is not null and (r2 ->> 'ctr') is not null and (r2 ->> 'ctr')::numeric > 0 then
      cnt := cnt + 1;
      if ((r ->> 'ctr')::numeric - (r2 ->> 'ctr')::numeric) / (r2 ->> 'ctr')::numeric <= -(p2 / 100) then hit := hit + 1;
        alerts := alerts || private.biz_alert('queda_criativo', 'atencao', 'Queda de desempenho do anúncio', jsonb_build_object('type', 'ad', 'id', r ->> 'id', 'name', r ->> 'name'), 'CTR', (r ->> 'ctr')::numeric, (r2 ->> 'ctr')::numeric, 'razão', (r ->> 'impressions')::numeric, p1, per, cmp,
          array['CTR atual: ' || private.biz_pct((r ->> 'ctr')::numeric, 2) || ' · anterior: ' || private.biz_pct((r2 ->> 'ctr')::numeric, 2), 'Impressões: ' || (r ->> 'impressions') || ' agora e ' || (r2 ->> 'impressions') || ' antes',
                 'Queda relativa de ' || private.biz_pct(abs(((r ->> 'ctr')::numeric - (r2 ->> 'ctr')::numeric) / (r2 ->> 'ctr')::numeric), 0)],
          'Compare o criativo com os demais do conjunto e verifique saturação de público (frequência). Considere renovar o criativo; nada foi alterado.');
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('queda_criativo', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhum anúncio com ' || p1 || ' impressões ou mais nos dois períodos.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' anúncio(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' anúncio(s) avaliado(s)') end);
  end if;
  -- R04 pico de CAC
  if coalesce((p_cfg -> 'pico_cac' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'pico_cac' -> 'params' ->> 'min_customers')::numeric, 5);
  p2 := coalesce((p_cfg -> 'pico_cac' -> 'params' ->> 'cac_rise_pct')::numeric, 30);

  v1 := (kc #>> '{aquisicao,cac_midia,value}')::numeric; v2 := (kp #>> '{aquisicao,cac_midia,value}')::numeric; v3 := (kc #>> '{aquisicao,clientes_novos,value}')::numeric; v4 := (kp #>> '{aquisicao,clientes_novos,value}')::numeric;
  if v1 is null or v2 is null or v2 <= 0 or v3 < p1 or v4 < p1 then
    rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de CAC e de ' || p1 || ' ou mais clientes novos nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif (v1 - v2) / v2 >= p2 / 100 then
    alerts := alerts || private.biz_alert('pico_cac', 'atencao', 'CAC de mídia em alta', jsonb_build_object('type', 'org'), 'CAC de mídia', v1, v2, 'micros', v3, p1, per, cmp,
      array['CAC atual: ' || private.biz_brl(v1) || ' · anterior: ' || private.biz_brl(v2), 'Aumento de ' || private.biz_pct((v1 - v2) / v2, 0), 'Clientes novos: ' || v3 || ' agora e ' || v4 || ' antes'],
      'Veja em Campanhas qual delas puxou o aumento (gasto crescente sem clientes novos) antes de decidir. O CAC considera só mídia.');
    rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', 'disparada', 'note', 'CAC +' || private.biz_pct((v1 - v2) / v2, 0)));
  else rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', 'ok', 'note', 'Variação de ' || private.biz_pct((v1 - v2) / v2, 0))); end if;
  end if;
  -- R05 queda da conversão lead → contrato
  if coalesce((p_cfg -> 'queda_conversao' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'queda_conversao' -> 'params' ->> 'min_leads')::numeric, 30);
  p2 := coalesce((p_cfg -> 'queda_conversao' -> 'params' ->> 'conv_drop_pct')::numeric, 25);

  v1 := (kc #>> '{conversao,lead_para_contrato,value}')::numeric; v2 := (kp #>> '{conversao,lead_para_contrato,value}')::numeric; v3 := (kc #>> '{funil,leads,value}')::numeric; v4 := (kp #>> '{funil,leads,value}')::numeric;
  if v1 is null or v2 is null or v2 <= 0 or v3 < p1 or v4 < p1 then
    rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de ' || p1 || ' ou mais leads nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif (v1 - v2) / v2 <= -(p2 / 100) then
    alerts := alerts || private.biz_alert('queda_conversao', 'atencao', 'Queda da conversão de lead em contrato', jsonb_build_object('type', 'org'), 'lead → contrato', v1, v2, 'razão', v3, p1, per, cmp,
      array['Conversão atual: ' || private.biz_pct(v1, 1) || ' · anterior: ' || private.biz_pct(v2, 1), 'Queda relativa de ' || private.biz_pct(abs((v1 - v2) / v2), 0), 'Leads: ' || v3 || ' agora e ' || v4 || ' antes. Leads recentes ainda podem fechar (a conversão da coorte atual costuma subir com o tempo).'],
      'Compare com a primeira resposta e o no-show do período; se o atendimento piorou, comece por ele. Nada foi alterado.');
    rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', 'disparada', 'note', 'queda relativa de ' || private.biz_pct(abs((v1 - v2) / v2), 0)));
  else rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', 'ok', 'note', 'Variação relativa de ' || private.biz_pct((v1 - v2) / v2, 0))); end if;
  end if;
  -- R06 alta de no-show
  if coalesce((p_cfg -> 'alta_no_show' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'alta_no_show' -> 'params' ->> 'min_appointments')::numeric, 20);
  p2 := coalesce((p_cfg -> 'alta_no_show' -> 'params' ->> 'noshow_rise_pp')::numeric, 10);

  v1 := (kc #>> '{conversao,no_show,value}')::numeric; v2 := (kp #>> '{conversao,no_show,value}')::numeric; v3 := (kc #>> '{conversao,no_show,n}')::numeric; v4 := (kp #>> '{conversao,no_show,n}')::numeric;
  if v1 is null or v2 is null or v3 < p1 or v4 < p1 then
    rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de ' || p1 || ' ou mais atendimentos/faltas nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif v1 - v2 >= p2 / 100 then
    alerts := alerts || private.biz_alert('alta_no_show', 'atencao', 'Faltas em alta', jsonb_build_object('type', 'org'), 'no-show', v1, v2, 'razão', v3, p1, per, cmp,
      array['No-show atual: ' || private.biz_pct(v1, 1) || ' · anterior: ' || private.biz_pct(v2, 1), 'Aumento de ' || private.biz_pct(v1 - v2, 1) || ' pontos percentuais', 'Atendimentos + faltas: ' || v3 || ' agora e ' || v4 || ' antes'],
      'Revise a confirmação de consultas (lembretes) e o tempo entre o agendamento e a consulta. Nenhuma mensagem foi enviada.');
    rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', 'disparada', 'note', 'no-show +' || private.biz_pct(v1 - v2, 1) || ' p.p.'));
  else rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', 'ok', 'note', 'Variação de ' || private.biz_pct(v1 - v2, 1) || ' p.p.')); end if;
  end if;
  -- R07 leads em aberto há mais de 24 h sem primeira resposta
  if coalesce((p_cfg -> 'leads_sem_atendimento' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'leads_sem_atendimento' -> 'params' ->> 'min_leads')::numeric, 3);
  p2 := coalesce((p_cfg -> 'leads_sem_atendimento' -> 'params' ->> 'hours_without_reply')::numeric, 24);

  select count(*), coalesce(round(max(extract(epoch from (now() - o.created_at)) / 3600)), 0) into cnt, v1
    from private.biz_opp_facts(v_org, p_from, p_to, m, null, f) o join public.opportunities op on op.id = o.opp_id where o.responded_at is null and op.status = 'open' and o.created_at < now() - make_interval(hours => p2::int);
  if cnt >= p1 then
    alerts := alerts || private.biz_alert('leads_sem_atendimento', 'atencao', 'Leads sem atendimento', jsonb_build_object('type', 'org'), 'leads sem primeira resposta', cnt, null, 'n', cnt, p1, per, null,
      array[cnt || ' lead(s) em aberto há mais de ' || p2 || ' h sem primeira resposta registrada', 'O mais antigo espera há ' || v1 || ' h'], 'Abra os registros em Atendimento, distribua os leads e registre a primeira resposta. Nenhuma mensagem foi enviada.');
    rules := rules || jsonb_build_object('leads_sem_atendimento', jsonb_build_object('status', 'disparada', 'note', cnt || ' lead(s)'));
  else rules := rules || jsonb_build_object('leads_sem_atendimento', jsonb_build_object('status', 'ok', 'note', cnt || ' lead(s) nessa situação (limite: ' || p1 || ')')); end if;
  end if;
  -- R08 primeira resposta lenta
  if coalesce((p_cfg -> 'resposta_lenta' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'resposta_lenta' -> 'params' ->> 'median_minutes')::numeric, 60);
  p2 := coalesce((p_cfg -> 'resposta_lenta' -> 'params' ->> 'min_responded')::numeric, 10);

  v1 := (kc #>> '{atendimento,primeira_resposta_horas,value}')::numeric;
  select count(*) into cnt from private.biz_opp_facts(v_org, p_from, p_to, m, null, f) o where o.responded_at is not null;
  if v1 is null or cnt < p2 then
    rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', case when v1 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de ' || p2 || ' ou mais leads respondidos (agora: ' || cnt || ').'));
  elsif v1 > p1 / 60.0 then
    alerts := alerts || private.biz_alert('resposta_lenta', 'atencao', 'Primeira resposta lenta', jsonb_build_object('type', 'org'), 'primeira resposta (mediana, horas)', v1, (kp #>> '{atendimento,primeira_resposta_horas,value}')::numeric, 'horas', cnt, p2, per, cmp,
      array['Mediana atual: ' || round(v1 * 60) || ' min', 'Anterior: ' || coalesce(round((kp #>> '{atendimento,primeira_resposta_horas,value}')::numeric * 60)::text || ' min', 'sem dados'), 'Leads respondidos: ' || cnt],
      'Veja em Atendimento quem tem as maiores esperas e se há horários sem cobertura.');
    rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', 'disparada', 'note', 'mediana de ' || round(v1 * 60) || ' min'));
  else rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', 'ok', 'note', 'mediana de ' || round(v1 * 60) || ' min')); end if;
  end if;
  -- R09 conversas abertas em que o cliente falou por último há mais de 24 h
  if coalesce((p_cfg -> 'conversas_sem_retorno' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'conversas_sem_retorno' -> 'params' ->> 'min_conversations')::numeric, 1);
  p2 := coalesce((p_cfg -> 'conversas_sem_retorno' -> 'params' ->> 'hours_waiting')::numeric, 24);

  select count(*), coalesce(round(max(extract(epoch from (now() - c.last_message_at)) / 3600)), 0) into cnt, v1 from public.crm_conversations c
   where c.org_id = v_org and c.status in ('open', 'pending') and c.last_message_direction = 'inbound' and c.last_message_at < now() - make_interval(hours => p2::int) and (nullif(f ->> 'unit', '') is null or c.unit_id = (f ->> 'unit')::uuid);
  if cnt >= p1 then
    alerts := alerts || private.biz_alert('conversas_sem_retorno', 'atencao', 'Conversas sem retorno', jsonb_build_object('type', 'org'), 'conversas aguardando resposta', cnt, null, 'n', cnt, p1, per, null,
      array[cnt || ' conversa(s) aberta(s) em que a última mensagem é do cliente há mais de ' || p2 || ' h', 'A mais antiga espera há ' || v1 || ' h'], 'Abra Conversas, filtre as não respondidas e retome o contato (dentro das regras de consentimento e da janela do WhatsApp).');
    rules := rules || jsonb_build_object('conversas_sem_retorno', jsonb_build_object('status', 'disparada', 'note', cnt || ' conversa(s)'));
  else rules := rules || jsonb_build_object('conversas_sem_retorno', jsonb_build_object('status', 'ok', 'note', 'Nenhuma conversa aguardando há mais de ' || p2 || ' h')); end if;
  end if;
  -- R10 campanha com melhor retorno (recomendação positiva)
  if coalesce((p_cfg -> 'melhor_retorno' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'melhor_retorno' -> 'params' ->> 'min_sales')::numeric, 3);
  p2 := coalesce((p_cfg -> 'melhor_retorno' -> 'params' ->> 'spend_min_brl')::numeric, 100) * 1000000;

  best := null; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'sales')::int >= p1 and (r ->> 'spend_micros') is not null and (r ->> 'spend_micros')::numeric >= p2 and (r ->> 'roas_received') is not null then cnt := cnt + 1;
      if best is null or (r ->> 'roas_received')::numeric > (best ->> 'roas_received')::numeric then best := r; end if;
    end if;
  end loop;
  if best is null then rules := rules || jsonb_build_object('melhor_retorno', jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com ' || p1 || ' ou mais vendas creditáveis e gasto ≥ ' || private.biz_brl(p2) || '.'));
  else
    alerts := alerts || private.biz_alert('melhor_retorno', 'positivo', 'Campanha com melhor retorno', jsonb_build_object('type', 'campaign', 'id', best ->> 'id', 'name', best ->> 'name'), 'ROAS recebido (só mídia)', (best ->> 'roas_received')::numeric, null, 'x', (best ->> 'sales')::numeric, p1, per, null,
      array['ROAS recebido: ' || (best ->> 'roas_received') || '×', 'Gasto: ' || private.biz_brl((best ->> 'spend_micros')::numeric) || ' · vendas creditáveis: ' || (best ->> 'sales'), 'Entre ' || cnt || ' campanha(s) com amostra suficiente'],
      'Candidata a receber mais atenção do time de mídia. O ROAS usa só a mídia no denominador e a receita recebida até hoje; confirme a margem antes de ampliar o investimento.');
    rules := rules || jsonb_build_object('melhor_retorno', jsonb_build_object('status', 'disparada', 'note', best ->> 'name')); end if;
  end if;
  -- R11 gargalo do funil
  if coalesce((p_cfg -> 'gargalo_funil' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'gargalo_funil' -> 'params' ->> 'min_origin')::numeric, 20);

  mn := null;
  for hit in 1..3 loop
    den := case hit when 1 then (kc #>> '{funil,leads,value}')::numeric when 2 then (kc #>> '{funil,agendamentos,value}')::numeric else (kc #>> '{funil,comparecimentos,value}')::numeric end;
    v5 := case hit when 1 then (kc #>> '{funil,agendamentos,value}')::numeric when 2 then (kc #>> '{funil,comparecimentos,value}')::numeric else (kc #>> '{funil,contratos,value}')::numeric end;
    if den >= p1 and v5 is not null then rate := v5 / den;
      if mn is null or rate < mn then mn := rate; mn_name := case hit when 1 then 'lead → agendamento' when 2 then 'agendamento → comparecimento' else 'comparecimento → contrato' end; v3 := den; v4 := v5; end if;
    end if;
  end loop;
  if mn is null then rules := rules || jsonb_build_object('gargalo_funil', jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma etapa com ' || p1 || ' ou mais na origem.'));
  else
    alerts := alerts || private.biz_alert('gargalo_funil', 'info', 'Maior gargalo do funil: ' || mn_name, jsonb_build_object('type', 'org'), 'conversão da etapa', mn, null, 'razão', v3, p1, per, null,
      array['Conversão ' || mn_name || ': ' || private.biz_pct(mn, 1) || ' (' || v4 || ' de ' || v3 || ')', 'É a menor entre as etapas com amostra suficiente'],
      'É onde há mais perda relativa; confira os registros da etapa e os motivos de perda. As etapas não são obrigatoriamente sequenciais: a leitura é uma pista, não um veredito.');
    rules := rules || jsonb_build_object('gargalo_funil', jsonb_build_object('status', 'disparada', 'note', mn_name)); end if;
  end if;
  -- R12 divergência entre modelos de atribuição
  if coalesce((p_cfg -> 'divergencia_atribuicao' ->> 'enabled')::boolean, true) then
  p1 := coalesce((p_cfg -> 'divergencia_atribuicao' -> 'params' ->> 'divergence_pct')::numeric, 15);
  p2 := coalesce((p_cfg -> 'divergencia_atribuicao' -> 'params' ->> 'min_leads')::numeric, 20);

  dl := public.biz_drilldown('campaign', null, p_from, p_to, 'last_paid_touch', f); df := public.biz_drilldown('campaign', null, p_from, p_to, 'first_paid_touch', f);
  select coalesce(sum((x ->> 'leads')::numeric), 0) into tot from jsonb_array_elements(dl -> 'rows') x;
  select coalesce(sum(abs(coalesce((a ->> 'leads')::numeric, 0) - coalesce((b ->> 'leads')::numeric, 0))), 0) / 2 into moved
    from jsonb_array_elements(dl -> 'rows') a full join jsonb_array_elements(df -> 'rows') b on a ->> 'key' = b ->> 'key';
  if tot < p2 then rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', case when tot = 0 then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de ' || p2 || ' ou mais leads pagos (agora: ' || tot || ').'));
  elsif moved / tot >= p1 / 100 then
    alerts := alerts || private.biz_alert('divergencia_atribuicao', 'info', 'Os modelos de atribuição discordam', jsonb_build_object('type', 'org'), 'leads que mudam de campanha', moved / tot, null, 'razão', tot, p2, per, null,
      array[private.biz_pct(moved / tot, 0) || ' dos leads pagos (' || round(moved) || ' de ' || tot || ') mudam de campanha entre “último toque pago” e “primeiro toque pago”'],
      'O resultado por campanha depende do modelo: compare os dois na Central antes de decidir cortar ou ampliar uma campanha. O modelo padrão continua sendo o último toque pago (30 dias).');
    rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', 'disparada', 'note', private.biz_pct(moved / tot, 0)));
  else rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', 'ok', 'note', private.biz_pct(moved / tot, 0) || ' dos leads pagos mudam de campanha')); end if;
  end if;

  return jsonb_build_object('alerts', alerts, 'rules', rules);
end $$;
revoke all on function private.biz_alerts_eval(date, date, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.biz_alerts(p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); cfg jsonb; w record; sub jsonb; res jsonb; alerts jsonb := '[]'::jsonb; rules jsonb := '{}'::jsonb; n int; per jsonb; cmp jsonb; k text;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  n := p_to - p_from + 1; per := jsonb_build_object('from', p_from, 'to', p_to); cmp := jsonb_build_object('from', p_from - n, 'to', p_from - 1);
  cfg := private.biz_alert_cfg(v_org);
  -- regras com a mesma janela de análise rodam juntas (janela vazia = o período escolhido na tela)
  for w in select distinct nullif(e.value ->> 'window_days', '')::int win from jsonb_each(cfg) e where (e.value ->> 'enabled')::boolean loop
    sub := (select jsonb_object_agg(e.key, case when nullif(e.value ->> 'window_days', '')::int is not distinct from w.win then e.value else jsonb_set(e.value, '{enabled}', 'false'::jsonb) end) from jsonb_each(cfg) e);
    res := private.biz_alerts_eval(case when w.win is null then p_from else p_to - w.win + 1 end, p_to, m, p_filters, sub);
    alerts := alerts || (res -> 'alerts');
    rules := rules || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(res -> 'rules') e where (cfg -> e.key ->> 'enabled')::boolean and nullif(cfg -> e.key ->> 'window_days', '')::int is not distinct from w.win), '{}'::jsonb);
  end loop;
  for k in select e.key from jsonb_each(cfg) e where not (e.value ->> 'enabled')::boolean loop
    rules := rules || jsonb_build_object(k, jsonb_build_object('status', 'desativada', 'note', 'Regra desativada nas configurações de alertas.'));
  end loop;
  alerts := coalesce((select jsonb_agg(a || jsonb_build_object('priority', cfg -> (a ->> 'rule') ->> 'priority') order by case cfg -> (a ->> 'rule') ->> 'priority' when 'alta' then 1 when 'media' then 2 else 3 end, o)
                        from jsonb_array_elements(alerts) with ordinality t(a, o)), '[]'::jsonb);
  return jsonb_build_object('period', per, 'comparison_period', cmp, 'model', m, 'alerts', alerts, 'rules', rules, 'automatic_actions', false,
    'note', 'Estas são análises para apoiar sua decisão. Nenhuma campanha foi pausada, nenhum orçamento foi alterado e nenhuma mensagem foi enviada.');
end $$;
revoke all on function public.biz_alerts(date, date, text, jsonb) from public, anon;
grant execute on function public.biz_alerts(date, date, text, jsonb) to authenticated;

-- HP Group Hub · Sprint 03.7 — PREPARAÇÃO PARA AGENTES DE IA (OpenBot) E OUTROS CANAIS. SÓ ESTRUTURA: nenhuma integração, nenhum agente, nenhum envio.
-- · biz_agents: cadastro de quem atende (humano, IA, sistema) — nasce vazio.
-- · biz_agent_activity: uma linha por atendimento de um agente numa conversa (canal, início/fim, repasse humano↔IA, tokens, custo). Só o servidor (função interna) grava; hoje ninguém grava.
-- · biz_agent_summary(): leitura administrativa por agente e por canal; sem atividade registrada devolve "sem dados" (nunca zero inventado).
-- Canais previstos: whatsapp (existe), instagram_direct, messenger, phone, email, other. O check de crm_conversations.channel NÃO é alterado aqui (Sprint 04+).

create table public.biz_agents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('human','ai','system')),
  display_name text not null check (length(btrim(display_name)) between 2 and 120),
  user_id uuid references auth.users(id) on delete set null,                      -- agente humano = usuário da equipe
  provider text check (provider is null or length(provider) <= 60),             -- agente de IA: fornecedor (rótulo)
  model_label text check (model_label is null or length(model_label) <= 80),    -- agente de IA: modelo (rótulo)
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((kind = 'human') or user_id is null),
  check ((kind = 'ai') or (provider is null and model_label is null))
);
create unique index biz_agents_user_uq on public.biz_agents (org_id, user_id) where user_id is not null;
alter table public.biz_agents enable row level security;
create policy biz_agents_admin_read on public.biz_agents for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.biz_agents from anon; revoke insert, update, delete, truncate on public.biz_agents from authenticated; grant select on public.biz_agents to authenticated;
create trigger audit_biz_agents after insert or update on public.biz_agents for each row execute function private.audit_row('kind','display_name','active');

create table public.biz_agent_activity (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  conversation_id uuid not null references public.crm_conversations(id) on delete cascade,
  agent_id uuid not null references public.biz_agents(id) on delete restrict,
  channel text not null check (channel in ('whatsapp','instagram_direct','messenger','phone','email','other')),
  started_at timestamptz not null,
  ended_at timestamptz,
  handoff_from_agent_id uuid references public.biz_agents(id) on delete set null,   -- quem passou a conversa (IA → humano ou humano → IA)
  handoff_reason text check (handoff_reason is null or length(handoff_reason) <= 200),
  tokens_input int check (tokens_input is null or tokens_input >= 0),               -- só para agentes de IA; nulo = não medido
  tokens_output int check (tokens_output is null or tokens_output >= 0),
  cost_micros bigint check (cost_micros is null or cost_micros >= 0),               -- custo do agente (modelo/infra); nulo = não medido
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  check (handoff_from_agent_id is null or handoff_from_agent_id <> agent_id)
);
create index biz_agent_activity_org_start on public.biz_agent_activity (org_id, started_at desc);
create index biz_agent_activity_conv on public.biz_agent_activity (conversation_id, started_at);
alter table public.biz_agent_activity enable row level security;
create policy biz_agent_activity_admin_read on public.biz_agent_activity for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.biz_agent_activity from anon; revoke insert, update, delete, truncate on public.biz_agent_activity from authenticated; grant select on public.biz_agent_activity to authenticated;
create trigger audit_biz_agent_activity after insert on public.biz_agent_activity for each row execute function private.audit_row('agent_id','channel');

-- gravação INTERNA (futuro OpenBot / HP Chat, pelo servidor): valida que agente e conversa são da mesma organização.
create or replace function private.biz_agent_log(p_org uuid, p_conv uuid, p_agent uuid, p_channel text, p_start timestamptz, p_end timestamptz default null, p_from_agent uuid default null, p_reason text default null,
  p_tok_in int default null, p_tok_out int default null, p_cost_micros bigint default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_unit uuid; v_id uuid;
begin
  select unit_id into v_unit from public.crm_conversations where id = p_conv and org_id = p_org;
  if not found then raise exception 'conversa não encontrada nesta organização'; end if;
  if not exists (select 1 from public.biz_agents where id = p_agent and org_id = p_org) then raise exception 'agente não encontrado nesta organização'; end if;
  if p_from_agent is not null and not exists (select 1 from public.biz_agents where id = p_from_agent and org_id = p_org) then raise exception 'agente de origem não encontrado nesta organização'; end if;
  insert into public.biz_agent_activity (org_id, unit_id, conversation_id, agent_id, channel, started_at, ended_at, handoff_from_agent_id, handoff_reason, tokens_input, tokens_output, cost_micros)
    values (p_org, v_unit, p_conv, p_agent, p_channel, p_start, p_end, p_from_agent, p_reason, p_tok_in, p_tok_out, p_cost_micros) returning id into v_id;
  return v_id;
end $$;
revoke all on function private.biz_agent_log(uuid, uuid, uuid, text, timestamptz, timestamptz, uuid, text, int, int, bigint) from public, anon, authenticated;

-- leitura administrativa: por agente e por canal
create or replace function public.biz_agent_summary(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_a timestamptz; v_b timestamptz; v_n bigint; v_agents jsonb; v_channels jsonb; v_conv jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  v_a := (p_from::timestamp at time zone 'America/Sao_Paulo'); v_b := ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo');
  select count(*) into v_n from public.biz_agent_activity where org_id = v_org and started_at >= v_a and started_at < v_b;

  select coalesce(jsonb_agg(r order by r ->> 'name'), '[]'::jsonb) into v_agents from (
    select jsonb_build_object('id', g.id, 'name', g.display_name, 'kind', g.kind, 'active', g.active,
      'conversations', count(distinct x.conversation_id), 'activities', count(x.id),
      'handoffs_in', count(x.id) filter (where x.handoff_from_agent_id is not null),
      'handoffs_out', (select count(*) from public.biz_agent_activity h where h.org_id = v_org and h.handoff_from_agent_id = g.id and h.started_at >= v_a and h.started_at < v_b),
      'tokens_input', case when g.kind = 'ai' and count(x.tokens_input) > 0 then sum(x.tokens_input) end, 'tokens_output', case when g.kind = 'ai' and count(x.tokens_output) > 0 then sum(x.tokens_output) end,
      'cost_micros', case when count(x.cost_micros) > 0 then sum(x.cost_micros) end, 'cost_unmeasured_activities', count(x.id) filter (where x.cost_micros is null),
      'contracts', count(distinct o.id) filter (where o.status = 'won'),
      'contracted_cents', 0,
      'state', case when count(x.id) = 0 then 'sem_dados' else 'ok' end) r
    from public.biz_agents g
    left join public.biz_agent_activity x on x.agent_id = g.id and x.org_id = v_org and x.started_at >= v_a and x.started_at < v_b
    left join public.crm_conversations cv on cv.id = x.conversation_id
    left join public.opportunities o on o.id = cv.opportunity_id
    where g.org_id = v_org group by g.id) q(r);
  v_agents := coalesce((select jsonb_agg((e - 'contracted_cents') || jsonb_build_object('contracted_cents', coalesce((
      select sum(s.total_cents) from public.sales s where s.org_id = v_org and s.status = 'confirmed' and s.opportunity_id in (
        select cv.opportunity_id from public.biz_agent_activity x join public.crm_conversations cv on cv.id = x.conversation_id
         where x.org_id = v_org and x.agent_id = (e ->> 'id')::uuid and x.started_at >= v_a and x.started_at < v_b and cv.opportunity_id is not null)), 0)::bigint) order by e ->> 'name')
    from jsonb_array_elements(v_agents) e), '[]'::jsonb);

  select coalesce(jsonb_agg(jsonb_build_object('channel', c.ch, 'conversations', c.n, 'supported', c.ch = 'whatsapp') order by c.n desc), '[]'::jsonb) into v_channels
    from (select channel ch, count(*) n from public.crm_conversations where org_id = v_org and created_at >= v_a and created_at < v_b group by channel) c;

  return jsonb_build_object('period', jsonb_build_object('from', p_from, 'to', p_to), 'has_data', v_n > 0, 'agents', v_agents, 'channels', v_channels,
    'channels_planned', jsonb_build_array('whatsapp', 'instagram_direct', 'messenger', 'phone', 'email', 'other'), 'channels_active', jsonb_build_array('whatsapp'),
    'note', 'Estrutura preparatória: nenhum agente de IA está integrado e nenhum atendimento é registrado automaticamente. Sem atividade registrada, os números aparecem como "sem dados".',
    'rules', jsonb_build_array('Contratos e receita contratada do agente = oportunidades/vendas ligadas às conversas que ele atendeu no período (um contrato pode aparecer para mais de um agente que participou; não some entre agentes).',
      'Tokens e custo só aparecem quando medidos; atividade sem medição é contada em cost_unmeasured_activities.'));
end $$;
revoke all on function public.biz_agent_summary(date, date) from public, anon; grant execute on function public.biz_agent_summary(date, date) to authenticated;

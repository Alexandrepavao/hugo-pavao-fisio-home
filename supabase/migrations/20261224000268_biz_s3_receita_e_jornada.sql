-- HP Group Hub · Sprint 03.3 — RECEITA E JORNADA (somente leitura; aditiva).
-- • classifica cada venda: aquisição · reativação · remarketing · renovação · venda adicional (receita da base NÃO é creditada ao último anúncio);
-- • receita em visões SEPARADAS (contratada, recebida, por competência, recorrente, projetada, cancelada, estornos, inadimplência, margem de contribuição) — nunca somadas entre si;
-- • linha do tempo comercial de UMA pessoa, a partir dos eventos que os módulos já registram. NENHUM dado clínico (prontuário, exame, diagnóstico, anotação de sessão) é lido.

-- ---------------------------------------------------------------- classificação da venda
create or replace function private.biz_sale_class(p_sale uuid, p_reactivation_days int default 180) returns text language plpgsql stable security definer set search_path = '' as $$
declare s public.sales; v_at timestamptz; v_prev_last timestamptz; v_first_sale timestamptz; v_touch_at timestamptz; v_has_prev boolean;
begin
  select * into s from public.sales where id = p_sale; if s.id is null or s.status <> 'confirmed' then return null; end if;
  v_at := coalesce(s.sold_at, s.created_at);
  select max(coalesce(x.sold_at, x.created_at)), min(coalesce(x.sold_at, x.created_at)), count(*) > 0 into v_prev_last, v_first_sale, v_has_prev
    from public.sales x where x.org_id = s.org_id and x.person_id = s.person_id and x.id <> s.id and x.status = 'confirmed' and coalesce(x.sold_at, x.created_at) < v_at;
  if not v_has_prev then return 'aquisicao'; end if;
  if v_at - v_prev_last >= make_interval(days => greatest(p_reactivation_days, 1)) then return 'reativacao'; end if;
  select t.touched_at into v_touch_at from public.mkt_sale_attributions sa join public.mkt_touches t on t.id = sa.touch_id where sa.sale_id = s.id and sa.outcome = 'attributed';
  if v_touch_at is not null and v_touch_at > v_first_sale then return 'remarketing'; end if;                       -- campanha paga alcançou quem já era cliente
  if exists (select 1 from public.sale_items si where si.sale_id = s.id and exists (select 1 from public.sale_items pi join public.sales ps on ps.id = pi.sale_id
              where ps.org_id = s.org_id and ps.person_id = s.person_id and ps.id <> s.id and ps.status = 'confirmed' and coalesce(ps.sold_at, ps.created_at) < v_at and pi.product_id = si.product_id)) then return 'renovacao'; end if;
  return 'venda_adicional';
end $$;
revoke all on function private.biz_sale_class(uuid, int) from public, anon, authenticated;

-- só aquisição, reativação e remarketing podem ser creditadas a uma campanha; renovação e venda adicional são receita da base
create or replace function private.biz_class_creditable(p_class text) returns boolean language sql immutable set search_path = '' as $$ select p_class in ('aquisicao', 'reativacao', 'remarketing') $$;

-- ---------------------------------------------------------------- receita (visões separadas)
create or replace function public.biz_revenue(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); t0 timestamptz; t1 timestamptz; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_any boolean;
  v_contracted bigint; v_cls jsonb; v_cls_attr jsonb; v_cancelled bigint; v_pay bigint; v_ref bigint; v_comp bigint; v_mrr_end bigint; v_mrr_start bigint; v_contracts int; v_proj bigint; v_over bigint; v_over_base bigint;
  v_costs bigint; v_net bigint; v_rec jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  t0 := (p_from::timestamp at time zone 'America/Sao_Paulo'); t1 := ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo');
  v_any := exists (select 1 from public.sales where org_id = v_org) or exists (select 1 from public.payments where org_id = v_org) or exists (select 1 from public.recurring_contracts where org_id = v_org);

  select coalesce(sum(s.total_cents), 0)::bigint into v_contracted from public.sales s where s.org_id = v_org and s.status = 'confirmed' and coalesce(s.sold_at, s.created_at) >= t0 and coalesce(s.sold_at, s.created_at) < t1;
  select coalesce(jsonb_object_agg(x.cls, x.cents), '{}'::jsonb) into v_cls from (
    select coalesce(private.biz_sale_class(s.id), 'sem_classe') cls, sum(s.total_cents)::bigint cents from public.sales s
     where s.org_id = v_org and s.status = 'confirmed' and coalesce(s.sold_at, s.created_at) >= t0 and coalesce(s.sold_at, s.created_at) < t1 group by 1) x;
  select coalesce(sum(s.total_cents), 0)::bigint into v_cancelled from public.sales s where s.org_id = v_org and s.status = 'cancelled' and s.cancelled_at >= t0 and s.cancelled_at < t1;
  select coalesce(sum(case when kind = 'payment' then amount_cents end), 0)::bigint, coalesce(sum(case when kind = 'refund' then amount_cents end), 0)::bigint into v_pay, v_ref
    from public.payments where org_id = v_org and paid_at >= t0 and paid_at < t1;
  select coalesce(sum(amount_cents), 0)::bigint into v_comp from public.receivables where org_id = v_org and competence_month between date_trunc('month', p_from)::date and date_trunc('month', p_to)::date;

  select coalesce(sum(m.monthly_cents), 0)::bigint, count(*)::int into v_mrr_end, v_contracts from private.contract_state_at(p_to) m join public.recurring_contracts c on c.id = m.contract_id where c.org_id = v_org and m.status = 'active';
  select coalesce(sum(m.monthly_cents), 0)::bigint into v_mrr_start from private.contract_state_at(p_from - 1) m join public.recurring_contracts c on c.id = m.contract_id where c.org_id = v_org and m.status = 'active';

  with r as (
    select rc.id, rc.amount_cents, rc.due_date, rc.status,
           greatest(rc.amount_cents - coalesce((select sum(case p.kind when 'payment' then p.amount_cents when 'refund' then -p.amount_cents else 0 end) from public.payments p where p.receivable_id = rc.id), 0), 0) remaining
      from public.receivables rc where rc.org_id = v_org and rc.status in ('open', 'partial'))
  select coalesce(sum(remaining) filter (where due_date >= v_today), 0)::bigint, coalesce(sum(remaining) filter (where due_date < v_today), 0)::bigint into v_proj, v_over from r;
  select coalesce(sum(amount_cents), 0)::bigint into v_over_base from public.receivables where org_id = v_org and due_date < v_today and status in ('open', 'partial', 'paid');

  select sum(amount_micros) filter (where category in ('midia', 'mensagens')) into v_costs from private.biz_cost_daily(v_org, p_from, p_to);
  v_net := v_pay - v_ref;

  return jsonb_build_object('from', p_from, 'to', p_to, 'currency', 'BRL', 'has_data', v_any,
    'contratada', jsonb_build_object('cents', case when v_any then v_contracted end, 'by_class', v_cls, 'source', 'sales (confirmadas, data da venda)',
      'definition', 'Soma do valor total das vendas confirmadas no período. É compromisso fechado, NÃO é dinheiro recebido.',
      'creditable_cents', (select coalesce(sum((e.value)::bigint) filter (where private.biz_class_creditable(e.key)), 0) from jsonb_each_text(v_cls) e),
      'creditable_note', 'Só aquisição, reativação e remarketing podem ser creditadas a uma campanha; renovação e venda adicional são receita da base.'),
    'recebida', jsonb_build_object('gross_cents', case when v_any then v_pay end, 'refunds_cents', case when v_any then v_ref end, 'net_cents', case when v_any then v_net end, 'source', 'payments (data do pagamento)',
      'definition', 'Dinheiro que entrou no período (pagamentos) menos estornos. Independe de quando a venda foi fechada.'),
    'competencia', jsonb_build_object('cents', case when v_any then v_comp end, 'source', 'receivables (mês de competência)', 'definition', 'Parcelas cuja competência cai nos meses do período, pagas ou não.'),
    'recorrente', jsonb_build_object('mrr_start_cents', case when v_any then v_mrr_start end, 'mrr_end_cents', case when v_any then v_mrr_end end, 'arr_cents', case when v_any then v_mrr_end * 12 end, 'active_contracts', v_contracts,
      'source', 'recurring_contracts + recurring_contract_changes (contratos explícitos, não vendas parceladas)', 'definition', 'MRR = valor mensal líquido dos contratos recorrentes ativos no último dia do período; ARR = MRR × 12. Pagamento em atraso não cancela contrato.'),
    'projetada', jsonb_build_object('cents', case when v_any then v_proj end, 'source', 'receivables em aberto/parciais com vencimento de hoje em diante, menos o já pago', 'definition', 'O que ainda deve entrar das parcelas a vencer (não é receita garantida).'),
    'cancelada', jsonb_build_object('cents', case when v_any then v_cancelled end, 'source', 'sales (canceladas no período)', 'definition', 'Valor das vendas canceladas no período.'),
    'estornos', jsonb_build_object('cents', case when v_any then v_ref end, 'source', 'payments (kind refund)', 'definition', 'Dinheiro devolvido no período.'),
    'inadimplencia', jsonb_build_object('overdue_cents', case when v_any then v_over end, 'rate', case when v_over_base > 0 then round(v_over::numeric / v_over_base, 4) end, 'source', 'receivables vencidas, abertas ou parciais',
      'definition', 'Saldo vencido ÷ valor de todas as parcelas já vencidas (taxa), posição de hoje.'),
    'margem_contribuicao', jsonb_build_object('cents', case when v_any and v_costs is not null then v_net - round(v_costs / 10000.0)::bigint end, 'monitored_costs_cents', round(v_costs / 10000.0)::bigint, 'monitored_costs_micros', v_costs, 'partial', true,
      'definition', 'Recebida líquida − custos comerciais MONITORADOS (mídia e mensagens). É parcial: IA e outros custos comerciais ainda não são monitorados.',
      'source', 'recebida líquida (centavos) − custos monitorados de biz_costs (micros ÷ 10.000 = centavos)'));
end $$;
revoke all on function public.biz_revenue(date, date) from public, anon;
grant execute on function public.biz_revenue(date, date) to authenticated;

-- ---------------------------------------------------------------- linha do tempo comercial de uma pessoa
create or replace function public.biz_journey(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_events jsonb; v_metrics jsonb; v_first_opp timestamptz; v_first_touch timestamptz; v_first_resp timestamptz; v_first_sched timestamptz; v_first_att timestamptz; v_closed timestamptz; v_first_pay timestamptz;
  v_msg_cost bigint; v_msg_unk int; v_owners jsonb; v_origins jsonb; v_rev bigint; v_recv bigint; v_cpl bigint; v_camp uuid;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from public.people where id = p_person and org_id = v_org) then raise exception 'pessoa não encontrada'; end if;

  with ev as (
    select t.touched_at "at", case when t.is_paid then 'toque_pago' else 'toque' end kind,
           case when t.is_paid then 'Contato vindo de anúncio pago' else 'Contato' end || coalesce(' — ' || (select c.name from public.mkt_campaigns c where c.id = t.campaign_id), '') label,
           jsonb_build_object('tipo', t.kind, 'plataforma', t.platform, 'pago', t.is_paid, 'anuncio', (select a.name from public.mkt_ads a where a.id = t.ad_id)) data
      from public.mkt_touches t where t.org_id = v_org and t.person_id = p_person
    union all select o.occurred_at, 'clique_anuncio', 'Clicou no anúncio e abriu o WhatsApp', jsonb_build_object('tipo_origem', o.source_type, 'ligado_a_anuncio_importado', o.ad_id is not null)
      from public.chat_conversation_origin o where o.org_id = v_org and o.person_id = p_person
    union all select c.created_at, 'entrada_whatsapp', 'Entrou pelo WhatsApp', '{}'::jsonb from public.crm_conversations c where c.org_id = v_org and c.person_id = p_person and c.channel = 'whatsapp'
    union all select p.created_at, 'cadastro', 'Cadastro do contato', jsonb_build_object('origem', nullif(p.origin, '')) from public.people p where p.id = p_person
    union all select o.created_at, 'oportunidade', 'Oportunidade criada', jsonb_build_object('origem_texto', o.source, 'responsavel', (select u.display_name from public.user_accounts u where u.user_id = o.owner_user_id)) from public.opportunities o where o.org_id = v_org and o.person_id = p_person
    union all select o.first_response_at, 'primeira_resposta', 'Primeira resposta da equipe', '{}'::jsonb from public.opportunities o where o.org_id = v_org and o.person_id = p_person and o.first_response_at is not null
    union all select e.created_at, 'etapa', 'Etapa: ' || coalesce((select s.name from public.pipeline_stages s where s.id = e.to_stage_id), '—'),
           jsonb_build_object('de', (select s.name from public.pipeline_stages s where s.id = e.from_stage_id), 'para', (select s.name from public.pipeline_stages s where s.id = e.to_stage_id), 'por', (select u.display_name from public.user_accounts u where u.user_id = e.actor_user_id))
      from public.opportunity_events e join public.opportunities o on o.id = e.opportunity_id where o.org_id = v_org and o.person_id = p_person and e.kind = 'stage_changed' and e.to_stage_id is distinct from e.from_stage_id
    union all select o.closed_at, 'perda', 'Oportunidade perdida', jsonb_build_object('motivo', (select r.name from public.loss_reasons r where r.id = o.lost_reason_id))
      from public.opportunities o where o.org_id = v_org and o.person_id = p_person and o.status = 'lost' and o.closed_at is not null
    union all select a.created_at, 'agendamento', 'Agendamento criado', jsonb_build_object('para', lower(a.period)) from public.appointments a where a.org_id = v_org and a.person_id = p_person
    union all select a.patient_confirmed_at, 'confirmacao', 'Paciente confirmou', jsonb_build_object('via', a.patient_confirmed_via) from public.appointments a where a.org_id = v_org and a.person_id = p_person and a.patient_confirmed_at is not null
    union all select lower(a.period), 'comparecimento', 'Compareceu', '{}'::jsonb from public.appointments a where a.org_id = v_org and a.person_id = p_person and a.status = 'attended'
    union all select lower(a.period), 'falta', 'Faltou', '{}'::jsonb from public.appointments a where a.org_id = v_org and a.person_id = p_person and a.status in ('no_show')
    union all select a.updated_at, 'cancelamento', 'Agendamento cancelado', jsonb_build_object('por', case a.status when 'cancelled_by_patient' then 'paciente' else 'clínica' end)
      from public.appointments a where a.org_id = v_org and a.person_id = p_person and a.status in ('cancelled_by_patient', 'cancelled_by_clinic')
    union all select pe.activated_at, 'inicio_do_plano', 'Plano iniciado', '{}'::jsonb from public.patient_enrollments pe where pe.org_id = v_org and pe.person_id = p_person and pe.activated_at is not null
    union all select s.created_at, 'proposta', 'Proposta/venda registrada', jsonb_build_object('valor_cents', s.total_cents, 'situacao', s.status) from public.sales s where s.org_id = v_org and s.person_id = p_person
    union all select coalesce(s.sold_at, s.created_at), 'venda', 'Venda confirmada', jsonb_build_object('valor_cents', s.total_cents, 'classe', private.biz_sale_class(s.id)) from public.sales s where s.org_id = v_org and s.person_id = p_person and s.status = 'confirmed'
    union all select s.cancelled_at, 'venda_cancelada', 'Venda cancelada', jsonb_build_object('valor_cents', s.total_cents) from public.sales s where s.org_id = v_org and s.person_id = p_person and s.status = 'cancelled' and s.cancelled_at is not null
    union all select c.created_at, 'contrato', 'Contrato gerado', '{}'::jsonb from public.contracts c where c.org_id = v_org and c.person_id = p_person
    union all select ch.effective_on::timestamptz, 'contrato_recorrente', case ch.change_type when 'start' then 'Contrato recorrente iniciado' when 'expansion' then 'Contrato recorrente ampliado' when 'contraction' then 'Contrato recorrente reduzido'
              when 'pause' then 'Contrato recorrente pausado' when 'resume' then 'Contrato recorrente retomado' else 'Contrato recorrente cancelado' end,
           jsonb_build_object('mensal_cents', ch.gross_monthly_cents - ch.discount_monthly_cents)
      from public.recurring_contract_changes ch join public.recurring_contracts rc on rc.id = ch.contract_id where rc.org_id = v_org and rc.person_id = p_person
    union all select p.paid_at, case when p.kind = 'refund' then 'estorno' else 'pagamento' end, case when p.kind = 'refund' then 'Estorno' else 'Pagamento recebido' end, jsonb_build_object('valor_cents', p.amount_cents)
      from public.payments p join public.receivables r on r.id = p.receivable_id where p.org_id = v_org and r.person_id = p_person)
  select coalesce(jsonb_agg(jsonb_build_object('at', e."at", 'kind', e.kind, 'label', e.label, 'data', e.data) order by e."at", e.kind), '[]'::jsonb) into v_events from ev e where e."at" is not null;

  select min(created_at) into v_first_opp from public.opportunities where org_id = v_org and person_id = p_person;
  select min(touched_at) into v_first_touch from public.mkt_touches where org_id = v_org and person_id = p_person;
  select min(first_response_at) into v_first_resp from public.opportunities where org_id = v_org and person_id = p_person;
  select min(created_at) into v_first_sched from public.appointments where org_id = v_org and person_id = p_person and (v_first_opp is null or created_at >= v_first_opp);
  select min(lower(period)) into v_first_att from public.appointments where org_id = v_org and person_id = p_person and status = 'attended' and (v_first_opp is null or lower(period) >= v_first_opp);
  select min(closed_at) into v_closed from public.opportunities where org_id = v_org and person_id = p_person and status = 'won';
  select min(p.paid_at) into v_first_pay from public.payments p join public.receivables r on r.id = p.receivable_id where p.org_id = v_org and r.person_id = p_person and p.kind = 'payment';
  select coalesce(sum(c.amount_micros) filter (where c.amount_micros is not null), 0)::bigint, count(*) filter (where c.amount_micros is null or c.level = 'desconhecido')::int into v_msg_cost, v_msg_unk
    from public.chat_message_cost c join public.crm_conversations cv on cv.id = c.conversation_id where c.org_id = v_org and cv.person_id = p_person;
  select coalesce(jsonb_agg(distinct u.display_name) filter (where u.display_name is not null), '[]'::jsonb) into v_owners from public.opportunities o join public.user_accounts u on u.user_id = o.owner_user_id where o.org_id = v_org and o.person_id = p_person;
  select coalesce(jsonb_agg(jsonb_build_object('at', t.touched_at, 'tipo', t.kind, 'plataforma', t.platform, 'pago', t.is_paid, 'campanha', (select c.name from public.mkt_campaigns c where c.id = t.campaign_id)) order by t.touched_at), '[]'::jsonb) into v_origins
    from public.mkt_touches t where t.org_id = v_org and t.person_id = p_person;
  select coalesce(sum(s.total_cents), 0)::bigint into v_rev from public.sales s where s.org_id = v_org and s.person_id = p_person and s.status = 'confirmed';
  select coalesce(sum(case p.kind when 'payment' then p.amount_cents when 'refund' then -p.amount_cents else 0 end), 0)::bigint into v_recv from public.payments p join public.receivables r on r.id = p.receivable_id where p.org_id = v_org and r.person_id = p_person;
  -- custo de mídia por lead (ESTIMADO): gasto total da campanha do toque que originou a primeira oportunidade atribuída ÷ oportunidades atribuídas a ela
  select t.campaign_id into v_camp from public.mkt_attributions a join public.mkt_touches t on t.id = a.touch_id where a.org_id = v_org and a.person_id = p_person and a.outcome = 'attributed' order by a.opp_created_at limit 1;
  if v_camp is not null then
    select (round((select nullif(sum(spend), 0) from public.mkt_spend_daily where org_id = v_org and campaign_id = v_camp and resolution = 'active' and currency = 'BRL') * 1000000)
            / nullif((select count(*) from public.mkt_attributions a2 join public.mkt_touches t2 on t2.id = a2.touch_id where a2.org_id = v_org and a2.outcome = 'attributed' and t2.campaign_id = v_camp), 0))::bigint into v_cpl;
  end if;

  v_metrics := jsonb_build_object(
    'first_response_hours', case when v_first_resp is not null and v_first_opp is not null then round(extract(epoch from (v_first_resp - v_first_opp)) / 3600, 2) end,
    'first_schedule_hours', case when v_first_sched is not null and v_first_opp is not null then round(extract(epoch from (v_first_sched - v_first_opp)) / 3600, 2) end,
    'first_attendance_days', case when v_first_att is not null and v_first_opp is not null then round(extract(epoch from (v_first_att - v_first_opp)) / 86400, 2) end,
    'close_days', case when v_closed is not null and v_first_opp is not null then round(extract(epoch from (v_closed - v_first_opp)) / 86400, 2) end,
    'first_payment_days', case when v_first_pay is not null and coalesce(v_first_touch, v_first_opp) is not null then round(extract(epoch from (v_first_pay - coalesce(v_first_touch, v_first_opp))) / 86400, 2) end,
    'owners', v_owners, 'origin_history', v_origins,
    'costs', jsonb_build_object('messages_micros', v_msg_cost, 'messages_unknown_items', v_msg_unk, 'media_per_lead_micros_estimated', v_cpl,
      'note', 'Mensagens: soma do que tem valor conhecido. Mídia por lead: ESTIMADO (gasto total da campanha ÷ oportunidades atribuídas a ela).'),
    'revenue', jsonb_build_object('contracted_cents', v_rev, 'received_net_cents', v_recv, 'note', 'Contratada e recebida são medidas diferentes e não se somam.'));
  return jsonb_build_object('person_id', p_person, 'events', v_events, 'metrics', v_metrics, 'privacy', 'Sem dados clínicos: prontuários, exames, diagnósticos e anotações de sessão não são lidos.');
end $$;
revoke all on function public.biz_journey(uuid) from public, anon;
grant execute on function public.biz_journey(uuid) to authenticated;

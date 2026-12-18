-- HP Group Hub · Sprint 03.0 — AUDITORIA DE DADOS E IDENTIDADE (somente leitura; aditiva).
-- Responde, com números reais da organização, quanto do caminho "anúncio → conversa → lead → agendamento → venda → receita" está LIGADO por chave
-- (e quanto ainda depende de inferência). Nada é escrito; nenhum dado pessoal é devolvido (só contagens e somas).
-- A função "private" é uma única consulta SQL (language sql) para poder ser rodada também em produção como leitura (supabase/tools/auditoria-identidade.mjs).

create or replace function private.biz_identity_audit(p_org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with
  ppl as (select p.id, p.origin from public.people p where p.org_id = p_org and p.merged_into_id is null and p.archived_at is null),
  ph as (select c.person_id, c.normalized from public.person_contacts c join ppl on ppl.id = c.person_id where c.org_id = p_org and c.type = 'phone' and c.normalized is not null and not coalesce(c.is_shared, false)),
  dup as (select normalized from ph group by normalized having count(distinct person_id) > 1),
  conv as (select * from public.crm_conversations where org_id = p_org and channel = 'whatsapp'),
  opp as (select * from public.opportunities where org_id = p_org),
  att as (select a.* from public.mkt_attributions a where a.org_id = p_org),
  sl as (select * from public.sales where org_id = p_org and status = 'confirmed'),
  sat as (select * from public.mkt_sale_attributions where org_id = p_org),
  pay as (select coalesce(sum(case when kind = 'payment' then amount_cents when kind = 'refund' then -amount_cents else 0 end), 0)::bigint net_cents,
                 coalesce(sum(case when kind = 'refund' then amount_cents else 0 end), 0)::bigint refund_cents, count(*) filter (where kind = 'refund') refunds
            from public.payments where org_id = p_org),
  rcv as (select * from public.receivables where org_id = p_org)
  select jsonb_build_object(
    'org_id', p_org, 'generated_at', now(),
    'pessoas', jsonb_build_object(
      'ativas', (select count(*) from ppl),
      'com_telefone_normalizado', (select count(distinct person_id) from ph),
      'com_email', (select count(distinct c.person_id) from public.person_contacts c join ppl on ppl.id = c.person_id where c.org_id = p_org and c.type = 'email'),
      'telefones_repetidos_entre_pessoas', (select count(*) from dup),
      'pessoas_em_telefone_repetido', (select count(distinct person_id) from ph where normalized in (select normalized from dup)),
      'com_origem_no_cadastro', (select count(*) from ppl where nullif(trim(coalesce(ppl.origin, '')), '') is not null),
      'com_origem_do_hp_growth', (select count(*) from public.mkt_person_origin po join ppl on ppl.id = po.person_id where po.org_id = p_org)),
    'conversas_whatsapp', jsonb_build_object(
      'total', (select count(*) from conv), 'com_pessoa', (select count(*) from conv where person_id is not null), 'com_oportunidade', (select count(*) from conv where opportunity_id is not null),
      'com_origem_de_anuncio', 0, 'nota_origem', 'a captura da origem do clique (Click-to-WhatsApp) é da etapa 03.1; antes dela nenhuma conversa tem origem de anúncio registrada'),
    'oportunidades', jsonb_build_object(
      'total', (select count(*) from opp), 'com_pessoa', (select count(*) from opp where person_id is not null),
      'com_origem_texto', (select count(*) from opp where nullif(trim(coalesce(source, '')), '') is not null),
      'com_campanha_texto', (select count(*) from opp where nullif(trim(coalesce(campaign, '')), '') is not null),
      'com_atribuicao_calculada', (select count(*) from att), 'atribuidas_a_anuncio_pago', (select count(*) from att where outcome = 'attributed'),
      'organicas', (select count(*) from att where outcome = 'organic'), 'sem_toque', (select count(*) from att where outcome = 'no_touch'),
      'sem_atribuicao_calculada', (select count(*) from opp o where not exists (select 1 from att a where a.opportunity_id = o.id)),
      'com_primeira_resposta', (select count(*) from opp where first_response_at is not null),
      'ganhas', (select count(*) from opp where status = 'won'),
      'ganhas_com_venda', (select count(*) from opp o where o.status = 'won' and exists (select 1 from sl where sl.opportunity_id = o.id)),
      'perdidas', (select count(*) from opp where status = 'lost'), 'perdidas_com_motivo', (select count(*) from opp where status = 'lost' and lost_reason_id is not null)),
    'toques_hp_growth', jsonb_build_object(
      'total', (select count(*) from public.mkt_touches where org_id = p_org), 'pagos', (select count(*) from public.mkt_touches where org_id = p_org and is_paid),
      'pagos_com_anuncio', (select count(*) from public.mkt_touches where org_id = p_org and is_paid and ad_id is not null),
      'pagos_com_conjunto', (select count(*) from public.mkt_touches where org_id = p_org and is_paid and adset_id is not null),
      'pagos_com_campanha', (select count(*) from public.mkt_touches where org_id = p_org and is_paid and campaign_id is not null),
      'com_pessoa', (select count(*) from public.mkt_touches where org_id = p_org and person_id is not null),
      'com_oportunidade', (select count(*) from public.mkt_touches where org_id = p_org and opportunity_id is not null),
      'com_identificador_de_clique', (select count(*) from public.mkt_touches where org_id = p_org and click_id is not null),
      'com_identificador_e_consentimento', (select count(*) from public.mkt_touches where org_id = p_org and click_id is not null and coalesce(click_consent, false)),
      'tipo_click_to_whatsapp', (select count(*) from public.mkt_touches where org_id = p_org and kind = 'click_to_whatsapp')),
    'agendamentos', jsonb_build_object(
      'total', (select count(*) from public.appointments where org_id = p_org), 'com_oportunidade', (select count(*) from public.appointments where org_id = p_org and opportunity_id is not null),
      'comparecidos', (select count(*) from public.appointments where org_id = p_org and status = 'attended'),
      'comparecidos_com_oportunidade', (select count(*) from public.appointments where org_id = p_org and status = 'attended' and opportunity_id is not null),
      'faltas_do_paciente', (select count(*) from public.appointments where org_id = p_org and status = 'no_show'),
      'com_pacote', (select count(*) from public.appointments where org_id = p_org and client_package_id is not null)),
    'vendas', jsonb_build_object(
      'confirmadas', (select count(*) from sl), 'valor_total_cents', (select coalesce(sum(total_cents), 0)::bigint from sl),
      'com_oportunidade', (select count(*) from sl where opportunity_id is not null), 'sem_pessoa', (select count(*) from sl where person_id is null),
      'com_atribuicao_calculada', (select count(*) from sat),
      'novas', (select count(*) from sat where customer_type = 'new'), 'recorrentes', (select count(*) from sat where customer_type = 'repeat'), 'expansao', (select count(*) from sat where customer_type = 'expansion'),
      'atribuidas_a_anuncio_pago', (select count(*) from sat where outcome = 'attributed'),
      'valor_atribuido_a_anuncio_pago_cents', (select coalesce(sum(s.total_cents), 0)::bigint from sat join sl s on s.id = sat.sale_id where sat.outcome = 'attributed'),
      'valor_organico_cents', (select coalesce(sum(s.total_cents), 0)::bigint from sat join sl s on s.id = sat.sale_id where sat.outcome = 'organic'),
      'valor_sem_oportunidade_cents', (select coalesce(sum(s.total_cents), 0)::bigint from sat join sl s on s.id = sat.sale_id where sat.outcome = 'no_opportunity'),
      'valor_sem_toque_cents', (select coalesce(sum(s.total_cents), 0)::bigint from sat join sl s on s.id = sat.sale_id where sat.outcome = 'no_touch')),
    'recebimento', jsonb_build_object(
      'recebido_liquido_cents', (select net_cents from pay), 'estornos_cents', (select refund_cents from pay), 'estornos_quantidade', (select refunds from pay),
      'parcelas', (select count(*) from rcv), 'parcelas_sem_venda', (select count(*) from rcv where sale_id is null),
      'em_aberto_cents', (select coalesce(sum(amount_cents), 0)::bigint from rcv where status in ('open', 'partial')),
      'vencidas_cents', (select coalesce(sum(amount_cents), 0)::bigint from rcv where status in ('open', 'partial') and due_date < (now() at time zone 'America/Sao_Paulo')::date)),
    'contratos', jsonb_build_object(
      'contratos_de_venda', (select count(*) from public.contracts where org_id = p_org), 'recorrentes', (select count(*) from public.recurring_contracts where org_id = p_org),
      'recorrentes_com_venda_de_origem', (select count(*) from public.recurring_contracts where org_id = p_org and source_sale_id is not null),
      'contratos_administrativos', (select count(*) from public.adm_contracts where org_id = p_org)),
    'midia_paga', jsonb_build_object(
      'dias_de_gasto_por_campanha', (select count(*) from public.mkt_spend_daily where org_id = p_org), 'gasto_total_por_campanha', (select coalesce(sum(spend), 0) from public.mkt_spend_daily where org_id = p_org),
      'linhas_diarias_por_entidade', (select count(*) from public.mkt_entity_daily where org_id = p_org), 'linhas_no_nivel_anuncio', (select count(*) from public.mkt_entity_daily where org_id = p_org and level = 'ad'),
      'campanhas', (select count(*) from public.mkt_campaigns where org_id = p_org), 'conjuntos', (select count(*) from public.mkt_adsets where org_id = p_org),
      'anuncios', (select count(*) from public.mkt_ads where org_id = p_org), 'anuncios_com_criativo', (select count(*) from public.mkt_ads where org_id = p_org and nullif(trim(coalesce(creative_ref, '')), '') is not null)),
    'custos_de_mensagem', jsonb_build_object(
      'linhas', (select count(*) from public.chat_message_cost where org_id = p_org), 'desconhecidas', (select count(*) from public.chat_message_cost where org_id = p_org and level = 'desconhecido'),
      'com_conversa', (select count(*) from public.chat_message_cost where org_id = p_org and conversation_id is not null))
  )
$$;
revoke all on function private.biz_identity_audit(uuid) from public, anon, authenticated;

create or replace function public.biz_identity_audit() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return private.biz_identity_audit(v_org);
end $$;
revoke all on function public.biz_identity_audit() from public, anon;
grant execute on function public.biz_identity_audit() to authenticated;

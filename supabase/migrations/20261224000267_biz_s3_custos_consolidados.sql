-- HP Group Hub · Sprint 03.2 — CONSOLIDAÇÃO DE CUSTOS COMERCIAIS (somente leitura; aditiva).
-- Une, SEM DUPLICAR, o que custa para trazer e atender um paciente:
--   mídia paga      → mkt_spend_daily (nível campanha, resolução 'active'). mkt_entity_daily (conjunto/anúncio) NÃO entra na soma: é a MESMA verba em outro nível (somá-las triplicaria o gasto);
--   mensagens       → chat_message_cost (livro de custos do HP Chat; melhor valor conhecido; "desconhecido" é contado, nunca vira R$ 0);
--   IA/OpenBot      → sem fonte ainda (estrutura na 03.7)           → "não monitorado";
--   outros comerciais → sem fonte ainda                              → "não monitorado".
-- Moeda: só entra o que está na moeda de cobrança da organização; o resto é contado à parte (nunca convertido em silêncio).
-- Dinheiro em micros (1 real = 1.000.000), como o resto do HP Chat.

create or replace function private.biz_cost_daily(p_org uuid, p_from date, p_to date) returns table (day date, category text, amount_micros bigint, items int, estimated_items int, unknown_items int, foreign_items int)
language sql stable security definer set search_path = '' as $$
  with b as (select coalesce((select currency from public.chat_billing_account where org_id = p_org), 'BRL') cur),
  media as (
    select s.day, 'midia'::text as category, round(sum(s.spend) filter (where s.currency = b.cur) * 1000000)::bigint as amt, (count(*) filter (where s.currency = b.cur))::int as items,
           0 as est, 0 as unk, (count(*) filter (where s.currency <> b.cur))::int as foreign_items
      from public.mkt_spend_daily s, b where s.org_id = p_org and s.resolution = 'active' and s.day between p_from and p_to group by s.day),
  msg as (
    select (c.bucket_at at time zone 'America/Sao_Paulo')::date as day, 'mensagens'::text as category,
           (sum(c.amount_micros) filter (where c.currency = b.cur and c.amount_micros is not null))::bigint as amt,
           (count(*) filter (where c.currency = b.cur and c.amount_micros is not null))::int as items,
           (count(*) filter (where c.level = 'estimado'))::int as est, (count(*) filter (where c.amount_micros is null or c.level = 'desconhecido'))::int as unk, (count(*) filter (where c.currency <> b.cur))::int as foreign_items
      from public.chat_message_cost c, b where c.org_id = p_org and (c.bucket_at at time zone 'America/Sao_Paulo')::date between p_from and p_to group by 1)
  select * from media union all select * from msg
$$;
revoke all on function private.biz_cost_daily(uuid, date, date) from public, anon, authenticated;

-- custo de mensagens ALOCADO à campanha/conjunto/anúncio do toque que originou a oportunidade da conversa (somente atribuição "anúncio pago").
-- O que não tem como ser alocado fica em "sem campanha" — alocado + sem campanha = total de mensagens (conferido em teste).
create or replace function private.biz_message_cost_alloc(p_org uuid, p_from date, p_to date) returns table (campaign_id uuid, adset_id uuid, ad_id uuid, amount_micros bigint, items int, unknown_items int)
language sql stable security definer set search_path = '' as $$
  with b as (select coalesce((select currency from public.chat_billing_account where org_id = p_org), 'BRL') cur),
  m as (
    select c.conversation_id, c.amount_micros, c.level from public.chat_message_cost c, b
     where c.org_id = p_org and c.currency = b.cur and (c.bucket_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
  j as (
    select m.amount_micros, m.level, t.campaign_id, t.adset_id, t.ad_id
      from m left join public.crm_conversations cv on cv.id = m.conversation_id
             left join public.mkt_attributions a on a.opportunity_id = cv.opportunity_id and a.outcome = 'attributed'
             left join public.mkt_touches t on t.id = a.touch_id)
  select j.campaign_id, j.adset_id, j.ad_id, coalesce(sum(j.amount_micros), 0)::bigint, count(*) filter (where j.amount_micros is not null)::int, count(*) filter (where j.amount_micros is null or j.level = 'desconhecido')::int
    from j group by j.campaign_id, j.adset_id, j.ad_id
$$;
revoke all on function private.biz_message_cost_alloc(uuid, date, date) from public, anon, authenticated;

create or replace function public.biz_costs(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_cur text; v_media bigint; v_media_rows int; v_media_foreign int; v_msg bigint; v_msg_items int; v_msg_est int; v_msg_unk int; v_msg_foreign int;
  v_alloc bigint; v_daily jsonb; v_has_media boolean; v_has_msg boolean;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  v_cur := coalesce((select currency from public.chat_billing_account where org_id = v_org), 'BRL');
  select sum(amount_micros) filter (where category = 'midia'), coalesce(sum(items) filter (where category = 'midia'), 0), coalesce(sum(foreign_items) filter (where category = 'midia'), 0),
         sum(amount_micros) filter (where category = 'mensagens'), coalesce(sum(items) filter (where category = 'mensagens'), 0), coalesce(sum(estimated_items) filter (where category = 'mensagens'), 0),
         coalesce(sum(unknown_items) filter (where category = 'mensagens'), 0), coalesce(sum(foreign_items) filter (where category = 'mensagens'), 0)
    into v_media, v_media_rows, v_media_foreign, v_msg, v_msg_items, v_msg_est, v_msg_unk, v_msg_foreign from private.biz_cost_daily(v_org, p_from, p_to);
  v_has_media := exists (select 1 from public.mkt_spend_daily where org_id = v_org and resolution = 'active');
  v_has_msg := exists (select 1 from public.chat_message_cost where org_id = v_org);
  select coalesce(sum(amount_micros), 0) into v_alloc from private.biz_message_cost_alloc(v_org, p_from, p_to) where campaign_id is not null or adset_id is not null or ad_id is not null;
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'midia_micros', d.midia, 'mensagens_micros', d.msg) order by d.day), '[]'::jsonb) into v_daily
    from (select x.day, sum(x.amount_micros) filter (where x.category = 'midia') midia, sum(x.amount_micros) filter (where x.category = 'mensagens') msg from private.biz_cost_daily(v_org, p_from, p_to) x group by x.day) d;
  return jsonb_build_object('from', p_from, 'to', p_to, 'currency', v_cur,
    'categories', jsonb_build_object(
      'midia', jsonb_build_object('label', 'Mídia paga (anúncios)', 'monitored', v_has_media, 'amount_micros', v_media, 'rows', v_media_rows, 'foreign_currency_rows', v_media_foreign,
        'source', 'mkt_spend_daily (nível campanha, resolução ativa)', 'note', 'Conjuntos e anúncios mostram a mesma verba em outro nível e não entram na soma.',
        'state', case when not v_has_media then 'sem_fonte' when v_media_rows = 0 then 'sem_dados_no_periodo' else 'real' end),
      'mensagens', jsonb_build_object('label', 'Mensagens do WhatsApp', 'monitored', v_has_msg, 'amount_micros', v_msg, 'known_items', v_msg_items, 'estimated_items', v_msg_est, 'unknown_items', v_msg_unk, 'foreign_currency_rows', v_msg_foreign,
        'allocated_to_campaign_micros', v_alloc, 'unallocated_micros', coalesce(v_msg, 0) - v_alloc, 'source', 'chat_message_cost (melhor valor conhecido)',
        'state', case when not v_has_msg then 'sem_fonte' when v_msg_items = 0 and v_msg_unk = 0 then 'sem_dados_no_periodo' when v_msg_unk > 0 then 'parcial' when v_msg_est > 0 then 'estimado' else 'real' end),
      'ia', jsonb_build_object('label', 'IA / OpenBot', 'monitored', false, 'amount_micros', null, 'state', 'nao_monitorado', 'note', 'Ainda sem fonte de custo de IA; a estrutura é preparada na Sprint 03.7.'),
      'outros', jsonb_build_object('label', 'Outros custos comerciais', 'monitored', false, 'amount_micros', null, 'state', 'nao_monitorado', 'note', 'Equipe comercial, ferramentas e comissões ainda não são monitoradas por esta tela.')),
    'monitored_total_micros', case when v_media is null and v_msg is null then null else coalesce(v_media, 0) + coalesce(v_msg, 0) end,
    'complete', false, 'complete_note', 'O total cobre só as categorias monitoradas. O CAC completo exige todas as categorias monitoradas e só é exibido nesse caso.',
    'daily', v_daily);
end $$;
revoke all on function public.biz_costs(date, date) from public, anon;
grant execute on function public.biz_costs(date, date) to authenticated;

-- HP Chat · Sprint 02.1 — lista da Central de Conversas. 100% ADITIVA: não altera, não renomeia e não remove nada.
-- A tela antiga continua usando crm_conversations_inbox (migration 077); a nova usa as duas funções abaixo (reversão = voltar o site; nada a desfazer no banco).
--  · crm_conversations_inbox_v2: mesma lista, agora com busca por telefone, filtro de não lidas, "carregar mais" por cursor (p_before),
--    e com o estado real da última mensagem (delivery/status/tipo) — é o que corrige o "WhatsApp aberto:" em mensagens enviadas pela API.
--  · crm_conversations_counts: contadores das abas (Minhas, Fila, Não lidas), calculados no banco e respeitando a RLS de quem pergunta.
-- Sem p_status, a lista mostra só conversas ATIVAS (não encerradas); com busca, procura também nas encerradas. SECURITY INVOKER: a RLS decide o que cada pessoa vê.

create or replace function public.crm_conversations_inbox_v2(
  p_scope text default 'mine', p_status text default null, p_search text default null, p_unread boolean default false,
  p_before timestamptz default null, p_limit int default 50)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_res jsonb; v_q text := nullif(btrim(p_search), ''); v_digits text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
begin
  if p_scope not in ('mine','queue','all') then raise exception 'escopo inválido'; end if;
  if p_status is not null and p_status not in ('open','pending','resolved') then raise exception 'estado inválido'; end if;
  select coalesce(jsonb_agg(x.j order by x.sortkey desc, x.id desc), '[]'::jsonb) into v_res from (
    select coalesce(c.last_message_at, c.created_at) as sortkey, c.id, jsonb_build_object(
      'id', c.id, 'person_id', c.person_id, 'full_name', p.full_name, 'opportunity_id', c.opportunity_id, 'opportunity_title', o.title,
      'niche', pl.kind, 'stage', st.name, 'status', c.status, 'channel', c.channel, 'unit_id', c.unit_id,
      'sort_at', coalesce(c.last_message_at, c.created_at),
      'last_message_at', c.last_message_at, 'last_message_preview', c.last_message_preview, 'last_message_direction', c.last_message_direction,
      'last_message_delivery', lm.delivery, 'last_message_status', lm.status, 'last_message_type', lm.message_type,
      'unread', (c.last_inbound_at is not null and (r.last_read_at is null or r.last_read_at < c.last_inbound_at)),
      'unread_count', (select count(*) from (select 1 from public.crm_messages m where m.conversation_id = c.id and m.direction = 'inbound' and (r.last_read_at is null or m.created_at > r.last_read_at) limit 99) u),
      'phone', (select pc.normalized from public.person_contacts pc where pc.person_id = c.person_id and pc.type = 'phone' order by pc.is_primary desc, pc.created_at limit 1),
      'participants', coalesce((select jsonb_agg(jsonb_build_object('user_id', cp.user_id, 'name', private.user_label(cp.user_id), 'role', cp.role) order by cp.role desc, cp.added_at) from public.crm_conversation_participants cp where cp.conversation_id = c.id), '[]'::jsonb),
      'scheduled_pending', (select count(*) from public.crm_scheduled_messages s where s.conversation_id = c.id and s.status = 'scheduled')
    ) as j
    from public.crm_conversations c
    join public.people p on p.id = c.person_id
    left join public.opportunities o on o.id = c.opportunity_id
    left join public.pipelines pl on pl.id = o.pipeline_id
    left join public.pipeline_stages st on st.id = o.stage_id
    left join public.crm_conversation_reads r on r.conversation_id = c.id and r.user_id = v_me
    left join lateral (select m.delivery, m.status, m.message_type from public.crm_messages m where m.conversation_id = c.id and m.direction in ('inbound','outbound') order by m.created_at desc, m.id desc limit 1) lm on true
    where (case when p_status is not null then c.status = p_status when v_q is not null then true else c.status <> 'resolved' end)
      and (v_q is null
           or p.full_name ilike '%' || v_q || '%' or c.last_message_preview ilike '%' || v_q || '%'
           or (length(v_digits) >= 3 and exists (select 1 from public.person_contacts pc where pc.person_id = c.person_id and pc.type = 'phone' and regexp_replace(pc.normalized, '\D', '', 'g') like '%' || v_digits || '%')))
      and (not coalesce(p_unread, false) or (c.last_inbound_at is not null and (r.last_read_at is null or r.last_read_at < c.last_inbound_at)))
      and (p_before is null or coalesce(c.last_message_at, c.created_at) < p_before)
      and case p_scope
            when 'mine' then exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id and cp.user_id = v_me)
            when 'queue' then not exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id) and c.status <> 'resolved'
            else true end
    order by coalesce(c.last_message_at, c.created_at) desc, c.id desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) x;
  return v_res;
end $$;

create or replace function public.crm_conversations_counts() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'mine', count(*) filter (where c.status <> 'resolved' and mine.has),
    'queue', count(*) filter (where c.status <> 'resolved' and not exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id)),
    'unread', count(*) filter (where c.status <> 'resolved' and c.last_inbound_at is not null and (r.last_read_at is null or r.last_read_at < c.last_inbound_at)
                                      and (mine.has or not exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id))))
  from public.crm_conversations c
  left join public.crm_conversation_reads r on r.conversation_id = c.id and r.user_id = (select auth.uid())
  cross join lateral (select exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id and cp.user_id = (select auth.uid())) as has) mine $$;

revoke all on function public.crm_conversations_inbox_v2(text, text, text, boolean, timestamptz, int) from public, anon;
grant execute on function public.crm_conversations_inbox_v2(text, text, text, boolean, timestamptz, int) to authenticated;
revoke all on function public.crm_conversations_counts() from public, anon;
grant execute on function public.crm_conversations_counts() to authenticated;

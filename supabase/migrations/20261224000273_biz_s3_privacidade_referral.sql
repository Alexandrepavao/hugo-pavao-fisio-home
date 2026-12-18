-- HP Group Hub · Sprint 03 (homologação) — PRIVACIDADE DO REFERRAL (Click-to-WhatsApp). Aditiva; captura continua DESLIGADA por padrão.
-- Problema auditado: o webhook enfileirava o objeto referral (source_id, headline, source_url) mesmo com a captura da organização desligada, e o log do banco repetia a mensagem de erro da captura.
-- Correção em camadas: (1) a função hp-chat só repassa o referral se CHAT_CAPTURE_CTWA_ORIGIN=1 (e o ctwa_clid só com CHAT_CAPTURE_CTWA_CLID=1); (2) chat_events_enqueue descarta o referral se a organização não ligou a captura
-- e reduz o que sobra aos campos permitidos (URL sem credenciais, fragmento e parâmetros que não sejam UTM; ctwa_clid só com a chave jurídica); (3) chat_apply_message registra só o código de falha da captura, nunca o conteúdo.
-- Substitui DUAS funções existentes: public.chat_events_enqueue (migration 252) e private.chat_apply_message (migration 266).

-- Reduz o objeto "referral" da Meta ao mínimo permitido (usado ANTES de gravar na fila). Nada de texto/imagem/vídeo do anúncio, credenciais, fragmento ou parâmetros que não sejam UTM.
-- p_clid = a organização ligou o identificador de clique E registrou a validação jurídica; senão ctwa_clid é descartado.
create or replace function private.biz_referral_clean(p_ref jsonb, p_clid boolean) returns jsonb language plpgsql immutable set search_path = '' as $$
declare v_url text; v_base text; v_q text; kv text; k text; v text; v_keep text[] := '{}'; v_id text; v_head text; v_type text; v_clid text; out jsonb;
begin
  if jsonb_typeof(p_ref) <> 'object' then return null; end if;
  v_type := case lower(coalesce(p_ref ->> 'source_type', '')) when 'ad' then 'ad' when 'post' then 'post' else 'unknown' end;
  v_id := case when coalesce(p_ref ->> 'source_id', '') ~ '^[0-9]{5,25}$' then p_ref ->> 'source_id' end;
  v_head := nullif(left(btrim(regexp_replace(coalesce(p_ref ->> 'headline', ''), '[[:cntrl:]<>]', '', 'g')), 150), '');
  v_url := btrim(coalesce(p_ref ->> 'source_url', ''));
  if v_url ~* '^https?://' then
    v_base := regexp_replace(split_part(split_part(v_url, '#', 1), '?', 1), '^(https?://)[^/@]*@', '\1', 'i');       -- sem credenciais nem fragmento
    v_q := substring(split_part(v_url, '#', 1) from '\?(.*)$');
    foreach kv in array string_to_array(coalesce(v_q, ''), '&') loop
      k := lower(split_part(kv, '=', 1)); v := split_part(kv, '=', 2);
      if k in ('utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id') and v ~ '^[A-Za-z0-9_.~%+-]{1,100}$' then v_keep := v_keep || (k || '=' || v); end if;   -- fbclid, tokens e demais parâmetros caem aqui
    end loop;
    v_url := left(v_base || case when cardinality(v_keep) > 0 then '?' || array_to_string(v_keep, '&') else '' end, 300);
  else v_url := null; end if;
  v_clid := case when p_clid and coalesce(p_ref ->> 'ctwa_clid', '') ~ '^[A-Za-z0-9_.-]{10,255}$' then p_ref ->> 'ctwa_clid' end;
  if v_id is null and v_head is null and v_url is null then return null; end if;
  out := jsonb_build_object('source_type', v_type, 'source_id', v_id, 'headline', v_head, 'source_url', v_url);
  if v_clid is not null then out := out || jsonb_build_object('ctwa_clid', v_clid); end if;
  return out;
end $$;
revoke all on function private.biz_referral_clean(jsonb, boolean) from public, anon, authenticated;

create or replace function public.chat_events_enqueue(p_events jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_acc uuid; v_new int := 0; v_dup int := 0; v_ign int := 0; v_id uuid; v_org uuid; v_st public.biz_commercial_settings; v_pl jsonb; v_ref jsonb;
begin
  if jsonb_typeof(p_events) <> 'array' then raise exception 'eventos inválidos'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    select id, org_id into v_acc, v_org from public.chat_accounts where phone_number_id = e ->> 'phone_number_id' and active;
    if v_acc is null or (e ->> 'kind') not in ('message','status') or coalesce(length(e ->> 'key'), 0) not between 3 and 200 then v_ign := v_ign + 1; continue; end if;
    v_pl := e -> 'payload';
    -- PRIVACIDADE DO REFERRAL: a origem do anúncio só entra na fila se a ORGANIZAÇÃO ligou a captura; o identificador de clique, só com a chave jurídica; e sempre reduzida aos campos permitidos
    if (e ->> 'kind') = 'message' and jsonb_typeof(v_pl) = 'object' and v_pl ? 'referral' then
      select * into v_st from public.biz_commercial_settings where org_id = v_org;
      if v_st.org_id is null or not v_st.ctwa_origin_enabled then v_pl := v_pl - 'referral';
      else
        v_ref := private.biz_referral_clean(v_pl -> 'referral', v_st.ctwa_click_id_enabled and v_st.click_id_legal_validated_at is not null);
        v_pl := case when v_ref is null then v_pl - 'referral' else jsonb_set(v_pl, '{referral}', v_ref) end;
      end if;
    end if;
    insert into public.chat_events (event_key, account_id, kind, payload) values (e ->> 'key', v_acc, e ->> 'kind', v_pl)
      on conflict (event_key) do nothing returning id into v_id;
    if v_id is null then v_dup := v_dup + 1; else v_new := v_new + 1; end if;
    v_id := null;
  end loop;
  return jsonb_build_object('new', v_new, 'duplicates', v_dup, 'ignored', v_ign);
end $$;
revoke all on function public.chat_events_enqueue(jsonb) from public, anon, authenticated;
grant execute on function public.chat_events_enqueue(jsonb) to service_role;

create or replace function private.chat_apply_message(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.chat_accounts; pl jsonb := e.payload; v_digits text; v_wamid text; v_type text; v_text text; v_name text; v_person uuid; v_conv uuid; v_opp uuid;
  v_pipe uuid; v_stage uuid; v_owner uuid; v_at timestamptz; v_body text; v_new_person boolean := false; v_cs public.crm_conversations; v_msg uuid; v_mid uuid; v_media jsonb := pl -> 'media'; v_mime text; v_reply uuid;
begin
  select * into a from public.chat_accounts where id = e.account_id;
  if a.id is null or not a.active then raise exception 'conta inativa ou removida'; end if;
  v_wamid := pl ->> 'wamid'; v_digits := regexp_replace(coalesce(pl ->> 'from', ''), '\D', '', 'g');
  if v_wamid is null or length(v_wamid) > 200 or length(v_digits) not between 8 and 15 then raise exception 'mensagem sem identificador ou remetente válido'; end if;
  if exists (select 1 from public.crm_messages where provider_message_id = v_wamid) then return; end if;           -- repetição (outro caminho de entrega)
  v_type := coalesce(pl ->> 'type', 'unsupported');
  v_type := case when v_type in ('text','image','audio','video','document','sticker','location','contacts','interactive','reaction') then v_type else 'unsupported' end;
  v_text := nullif(btrim(left(coalesce(pl ->> 'text', ''), 4000)), '');
  v_body := case when v_type = 'text' and v_text is not null then v_text
    when v_type in ('image','audio','video','document') and v_text is not null then v_text                   -- legenda do arquivo
    else case v_type when 'image' then '[imagem recebida]' when 'audio' then '[áudio recebido]'
      when 'video' then '[vídeo recebido]' when 'document' then '[documento recebido]'
      when 'sticker' then '[figurinha recebida]' when 'location' then '[localização recebida]' when 'contacts' then '[contato recebido]'
      when 'interactive' then coalesce('[resposta: ' || left(v_text, 200) || ']', '[resposta a botão recebida]') when 'reaction' then '[reação recebida]' else '[mensagem de tipo não suportado]' end end;
  v_at := least(coalesce(to_timestamp(nullif(pl ->> 'ts', '')::bigint), clock_timestamp()), clock_timestamp());

  v_person := private.chat_find_person(a.org_id, a.unit_id, v_digits);
  if v_person is null then
    v_name := nullif(btrim(regexp_replace(left(coalesce(pl ->> 'name', ''), 120), '[[:cntrl:]<>]', '', 'g')), '');
    if v_name is not null and length(v_name) < 2 then v_name := null; end if;
    insert into public.people (org_id, unit_id, full_name) values (a.org_id, a.unit_id, coalesce(v_name, 'WhatsApp ' || right(v_digits, 4))) returning id into v_person;
    insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (a.org_id, v_person, 'phone', '+' || v_digits, true);
    insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;
    v_new_person := true;
  end if;

  select * into v_cs from public.crm_conversations where org_id = a.org_id and person_id = v_person and channel = 'whatsapp' for update;
  v_conv := v_cs.id;
  if v_conv is null then
    select o.id into v_opp from public.opportunities o where o.org_id = a.org_id and o.unit_id = a.unit_id and o.person_id = v_person and o.status = 'open' order by o.created_at desc limit 1;
    if v_opp is null and v_new_person then
      v_pipe := coalesce((select id from public.pipelines where id = a.pipeline_id and org_id = a.org_id and active),
                         (select id from public.pipelines where org_id = a.org_id and kind = 'patients' and active order by created_at limit 1));
      select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
      if v_pipe is not null and v_stage is not null then
        v_owner := private.pick_owner(a.org_id, a.unit_id);
        insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, owner_user_id, title, source)
          values (a.org_id, a.unit_id, v_person, v_pipe, v_stage, v_owner, left('WhatsApp — ' || (select full_name from public.people where id = v_person), 200), 'WhatsApp') returning id into v_opp;
        insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
          values (a.org_id, v_person, a.unit_id, v_opp, 'system', 'Primeiro contato recebido pelo WhatsApp (HP Chat).');
        if v_owner is not null then
          insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
            values (a.org_id, a.unit_id, v_opp, v_person, v_owner, 'first_contact', left('Responder contato do WhatsApp — ' || (select full_name from public.people where id = v_person), 200), now() + interval '1 hour', 'chat:' || v_opp)
            on conflict do nothing;
        end if;
      end if;
    end if;
    insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (a.org_id, a.unit_id, v_person, v_opp, 'whatsapp')
      on conflict (org_id, person_id, channel) do nothing returning id into v_conv;
    if v_conv is null then select id into v_conv from public.crm_conversations where org_id = a.org_id and person_id = v_person and channel = 'whatsapp'; end if;
  end if;

  -- citação feita pelo contato: só vale se a mensagem citada é desta mesma conversa
  v_reply := (select m.id from public.crm_messages m where m.conversation_id = v_conv and m.direction in ('inbound', 'outbound') and m.provider_message_id = nullif(left(coalesce(pl ->> 'reply_to', ''), 200), '') limit 1);
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, status_at, message_type, chat_account_id, created_at, reply_to_id)
    select c.org_id, c.unit_id, c.id, 'inbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', v_wamid, 'received', v_at, v_type, a.id, v_at, v_reply from public.crm_conversations c where c.id = v_conv;
  -- origem do clique (Click-to-WhatsApp): só se a organização ligou a captura (padrão desligado); guarda campos permitidos, nunca o payload completo
  if jsonb_typeof(pl -> 'referral') = 'object' then
    begin
      perform private.biz_ctwa_capture(a.org_id, a.unit_id, v_conv, v_person, (select c.opportunity_id from public.crm_conversations c where c.id = v_conv), v_wamid, v_at, pl -> 'referral');
    exception when others then raise warning 'biz_ctwa_capture: falha %', sqlstate;                      -- falha na origem NUNCA impede o recebimento da mensagem; o log guarda só o código (nunca o conteúdo do referral)
    end;
  end if;
  -- arquivo recebido (imagem, áudio, vídeo, documento, figurinha): registra os metadados e deixa PENDENTE; a função hp-chat baixa e guarda no armazenamento privado
  if v_type in ('image','audio','video','document','sticker') and jsonb_typeof(v_media) = 'object' and (v_media ->> 'id') ~ '^[0-9]{5,40}$' then
    select id into v_msg from public.crm_messages where provider_message_id = v_wamid;
    v_mid := gen_random_uuid(); v_mime := lower(left(coalesce(nullif(v_media ->> 'mime', ''), 'application/octet-stream'), 100));
    insert into public.chat_media (id, org_id, unit_id, conversation_id, message_id, direction, media_type, mime, filename, provider_media_id, sha256, voice, status, storage_path)
      values (v_mid, a.org_id, a.unit_id, v_conv, v_msg, 'inbound', v_type, v_mime, nullif(left(btrim(coalesce(v_media ->> 'filename', '')), 200), ''), v_media ->> 'id',
              nullif(left(coalesce(v_media ->> 'sha256', ''), 100), ''), coalesce((v_media ->> 'voice')::boolean, false), 'pending',
              a.org_id::text || '/' || a.unit_id::text || '/' || v_conv::text || '/' || v_mid::text || private.chat_media_ext(v_mime))
      on conflict do nothing;
  end if;
  update public.crm_conversations set
    last_message_at = case when last_message_at is null or v_at >= last_message_at then v_at else last_message_at end,
    last_message_preview = case when last_message_at is null or v_at >= last_message_at then left(v_body, 160) else last_message_preview end,
    last_message_direction = case when last_message_at is null or v_at >= last_message_at then 'inbound' else last_message_direction end,
    last_inbound_at = greatest(coalesce(last_inbound_at, v_at), v_at),
    last_customer_message_at = greatest(coalesce(last_customer_message_at, v_at), v_at),
    status = case when status = 'resolved' then 'open' else status end
   where id = v_conv;

  insert into public.chat_contact_state (person_id, org_id, wa_id) values (v_person, a.org_id, v_digits)
    on conflict (person_id) do update set wa_id = excluded.wa_id, updated_at = now();
  -- pedido de descadastro (mensagem inteira = palavra-chave): para de receber mensagens iniciadas pela empresa
  if v_type = 'text' and upper(btrim(coalesce(v_text, ''))) in ('PARAR','STOP','SAIR','DESCADASTRAR') then
    update public.chat_contact_state set opted_out_at = now(), opted_out_reason = 'palavra_chave', updated_at = now() where person_id = v_person;
    insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery)
      select c.org_id, c.unit_id, c.id, 'system', 'O contato pediu para não receber mensagens (palavra-chave). Envios iniciados pela empresa ficam bloqueados.', 'registered' from public.crm_conversations c where c.id = v_conv;
  end if;
end $$;
revoke all on function private.chat_apply_message(public.chat_events) from public, anon, authenticated;

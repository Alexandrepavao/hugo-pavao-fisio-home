-- HP Group Hub · Sprint 03.1 — ORIGEM DAS CONVERSAS (Click-to-WhatsApp). Aditiva.
-- • captura, quando LIGADA pela organização (padrão: DESLIGADA), os campos permitidos do objeto "referral" que a Meta envia na primeira mensagem de quem clicou num anúncio
--   (source_id, source_type, headline, source_url → UTMs e página). Nunca guarda o payload completo, o texto do anúncio, imagem, nem dado clínico;
-- • o identificador de clique da Meta (ctwa_clid) fica atrás de OUTRA chave, desligada, que só liga com validação jurídica registrada — clique em anúncio NÃO é consentimento;
-- • reutiliza o HP Growth: grava um toque (mkt_touches, kind click_to_whatsapp) pelo mesmo caminho dos formulários; a atribuição "último toque pago, 30 dias" é a do motor existente;
-- • nunca sobrescreve a origem original: cada clique é uma linha nova (histórico); a atribuição da oportunidade continua calculada uma vez.

alter table public.mkt_touches drop constraint mkt_touches_kind_check;
alter table public.mkt_touches add constraint mkt_touches_kind_check check (kind in ('form','quiz','lead_ad','click_to_whatsapp'));

-- ---------------------------------------------------------------- configuração comercial da organização
create table public.biz_commercial_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  ctwa_origin_enabled boolean not null default false,            -- captura dos campos permitidos do referral
  ctwa_click_id_enabled boolean not null default false,          -- guarda o ctwa_clid (exige validação jurídica registrada)
  click_id_legal_note text check (click_id_legal_note is null or length(click_id_legal_note) between 20 and 1000),
  click_id_legal_validated_at timestamptz, click_id_legal_validated_by uuid references auth.users(id) on delete set null,
  attribution_model text not null default 'last_paid_touch' check (attribution_model in ('last_paid_touch','first_touch','first_paid_touch','last_touch')),
  attribution_window_days int not null default 30 check (attribution_window_days between 1 and 365),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now(),
  check (not ctwa_click_id_enabled or (click_id_legal_validated_at is not null and ctwa_origin_enabled))
);
insert into public.biz_commercial_settings (org_id) select id from public.organizations on conflict do nothing;
alter table public.biz_commercial_settings enable row level security;
create policy biz_settings_admin_read on public.biz_commercial_settings for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.biz_commercial_settings from anon; revoke insert, update, delete, truncate on public.biz_commercial_settings from authenticated; grant select on public.biz_commercial_settings to authenticated;
create trigger audit_biz_commercial_settings after insert or update on public.biz_commercial_settings for each row execute function private.audit_row('ctwa_origin_enabled','ctwa_click_id_enabled','click_id_legal_validated_at','attribution_model','attribution_window_days');

-- ---------------------------------------------------------------- origem de cada clique que virou conversa
create table public.chat_conversation_origin (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  conversation_id uuid not null references public.crm_conversations(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  provider_message_id text not null unique check (length(provider_message_id) between 5 and 200),     -- 1 origem por mensagem (idempotência do webhook)
  occurred_at timestamptz not null,
  source_type text not null check (source_type in ('ad','post','unknown')),
  source_id text check (source_id is null or source_id ~ '^[0-9]{5,25}$'),                             -- id do anúncio (ad) ou da publicação (post) na Meta
  headline text check (headline is null or length(headline) <= 150),
  landing_page text check (landing_page is null or length(landing_page) <= 200),                      -- endereço + caminho, sem query nem credenciais
  utm jsonb not null default '{}'::jsonb,                                                              -- só UTMs permitidas e limpas
  ctwa_clid text check (ctwa_clid is null or ctwa_clid ~ '^[A-Za-z0-9_.-]{10,255}$'),                 -- só com a chave jurídica ligada
  campaign_id uuid references public.mkt_campaigns(id) on delete set null,
  adset_id uuid references public.mkt_adsets(id) on delete set null,
  ad_id uuid references public.mkt_ads(id) on delete set null,
  link_basis text not null default 'none' check (link_basis in ('none','ad_id')),                      -- só liga a anúncio importado, por id exato
  touch_id uuid references public.mkt_touches(id) on delete set null,
  created_at timestamptz not null default now()
);
create index chat_conv_origin_conv on public.chat_conversation_origin (conversation_id, occurred_at);
create index chat_conv_origin_org_time on public.chat_conversation_origin (org_id, occurred_at);
create index chat_conv_origin_ad on public.chat_conversation_origin (ad_id) where ad_id is not null;
alter table public.chat_conversation_origin enable row level security;
create policy chat_conv_origin_admin_read on public.chat_conversation_origin for select to authenticated using (org_id = private.current_org() and private.mkt_admin());
revoke all on public.chat_conversation_origin from anon; revoke insert, update, delete, truncate on public.chat_conversation_origin from authenticated; grant select on public.chat_conversation_origin to authenticated;
create trigger audit_chat_conversation_origin after insert on public.chat_conversation_origin for each row execute function private.audit_row('source_type','source_id','link_basis');

-- ---------------------------------------------------------------- captura (chamada pelo processador de mensagens recebidas)
create or replace function private.biz_ctwa_capture(p_org uuid, p_unit uuid, p_conv uuid, p_person uuid, p_opp uuid, p_wamid text, p_at timestamptz, p_ref jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  st public.biz_commercial_settings; v_type text; v_src text; v_head text; v_url text; v_query text; v_utm jsonb := '{}'::jsonb; v_clid text; v_ad public.mkt_ads; v_camp text; v_set text; v_id uuid; v_touch uuid; t public.mkt_touches; kv text; k text; v text;
  u jsonb := '{}'::jsonb;
begin
  select * into st from public.biz_commercial_settings where org_id = p_org;
  if st.org_id is null or not st.ctwa_origin_enabled then return null; end if;                                            -- desligado: nada é guardado
  if jsonb_typeof(p_ref) <> 'object' or p_wamid is null then return null; end if;
  v_type := case lower(coalesce(p_ref ->> 'source_type', '')) when 'ad' then 'ad' when 'post' then 'post' else 'unknown' end;
  v_src := case when coalesce(p_ref ->> 'source_id', '') ~ '^[0-9]{5,25}$' then p_ref ->> 'source_id' end;
  v_head := nullif(left(btrim(regexp_replace(coalesce(p_ref ->> 'headline', ''), '[[:cntrl:]<>]', '', 'g')), 150), '');
  v_url := p_ref ->> 'source_url';
  if v_url is not null and v_url ~ '\?' then                                                                               -- UTMs vêm do endereço do anúncio; nenhum outro parâmetro é guardado
    v_query := substring(v_url from '\?([^#]*)');
    foreach kv in array string_to_array(coalesce(v_query, ''), '&') loop
      k := lower(split_part(kv, '=', 1)); v := split_part(kv, '=', 2);
      if k in ('utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id') and v <> '' then
        v := replace(replace(v, '+', ' '), '%20', ' ');
        if v ~ '%' then continue; end if;                                                                                 -- outras codificações: descartadas (não decodificamos entrada externa)
        v_utm := v_utm || jsonb_build_object(k, v);
      end if;
    end loop;
    v_utm := private.mkt_clean_utm(v_utm);
  end if;
  if st.ctwa_click_id_enabled and st.click_id_legal_validated_at is not null and coalesce(p_ref ->> 'ctwa_clid', '') ~ '^[A-Za-z0-9_.-]{10,255}$' then v_clid := p_ref ->> 'ctwa_clid'; end if;
  if v_src is not null and v_type = 'ad' then
    select a.* into v_ad from public.mkt_ads a join public.mkt_ad_accounts ac on ac.id = a.account_id where a.org_id = p_org and ac.platform = 'meta' and a.external_id = v_src limit 1;
  end if;

  insert into public.chat_conversation_origin (org_id, unit_id, conversation_id, person_id, opportunity_id, provider_message_id, occurred_at, source_type, source_id, headline, landing_page, utm, ctwa_clid, campaign_id, adset_id, ad_id, link_basis)
    values (p_org, p_unit, p_conv, p_person, p_opp, p_wamid, p_at, v_type, v_src, v_head, private.mkt_clean_url(v_url), v_utm, v_clid, v_ad.campaign_id, v_ad.adset_id, v_ad.id, case when v_ad.id is not null then 'ad_id' else 'none' end)
    on conflict (provider_message_id) do nothing returning id into v_id;
  if v_id is null then return null; end if;                                                                                -- repetição do webhook

  -- toque no HP Growth: anúncio = pago (Meta); publicação = toque da Meta SEM marcar como pago (não sabemos se foi impulsionada)
  u := v_utm || jsonb_build_object('utm_source', coalesce(v_utm ->> 'utm_source', 'meta'));
  if v_type = 'ad' then u := u || jsonb_build_object('utm_medium', coalesce(v_utm ->> 'utm_medium', 'paid_social')); end if;
  if v_src is not null and v_type = 'ad' then u := u || jsonb_build_object('hp_ad_id', v_src); end if;
  if v_ad.id is not null then
    select c.external_id into v_camp from public.mkt_campaigns c where c.id = v_ad.campaign_id;
    select s.external_id into v_set from public.mkt_adsets s where s.id = v_ad.adset_id;
    if v_camp ~ '^[0-9]{5,25}$' then u := u || jsonb_build_object('hp_campaign_id', v_camp); end if;
    if v_set ~ '^[0-9]{5,25}$' then u := u || jsonb_build_object('hp_adset_id', v_set); end if;
  end if;
  v_touch := private.mkt_touch_upsert(p_org, p_unit, p_person, p_opp, p_at, 'click_to_whatsapp', 'ctwa:' || coalesce(v_src, 'desconhecido'), v_id, u, 'wa.me', '/whatsapp');
  update public.chat_conversation_origin set touch_id = v_touch where id = v_id;
  return v_id;
end $$;
revoke all on function private.biz_ctwa_capture(uuid, uuid, uuid, uuid, uuid, text, timestamptz, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- configuração (somente administrador)
create or replace function public.biz_settings_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); s public.biz_commercial_settings;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  select * into s from public.biz_commercial_settings where org_id = v_org;
  return jsonb_build_object('ctwa_origin_enabled', coalesce(s.ctwa_origin_enabled, false), 'ctwa_click_id_enabled', coalesce(s.ctwa_click_id_enabled, false), 'click_id_legal_validated_at', s.click_id_legal_validated_at,
    'attribution_model', coalesce(s.attribution_model, 'last_paid_touch'), 'attribution_window_days', coalesce(s.attribution_window_days, 30));
end $$;

create or replace function public.biz_ctwa_settings_save(p_origin boolean, p_click_id boolean, p_legal_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); s public.biz_commercial_settings;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  insert into public.biz_commercial_settings (org_id) values (v_org) on conflict do nothing;
  select * into s from public.biz_commercial_settings where org_id = v_org;
  if coalesce(p_click_id, false) and not coalesce(p_origin, false) then return jsonb_build_object('ok', false, 'reason', 'origem_desligada', 'message', 'Ligue primeiro a captura da origem do anúncio.'); end if;
  if coalesce(p_click_id, false) and s.click_id_legal_validated_at is null and length(btrim(coalesce(p_legal_note, ''))) < 20 then
    return jsonb_build_object('ok', false, 'reason', 'validacao_juridica', 'message', 'O identificador de clique só pode ser guardado depois da validação jurídica. Registre a base legal validada (mínimo de 20 caracteres).');
  end if;
  update public.biz_commercial_settings set ctwa_origin_enabled = coalesce(p_origin, false), ctwa_click_id_enabled = coalesce(p_click_id, false),
         click_id_legal_note = case when coalesce(p_click_id, false) and s.click_id_legal_validated_at is null then left(btrim(p_legal_note), 1000) else click_id_legal_note end,
         click_id_legal_validated_at = case when coalesce(p_click_id, false) and s.click_id_legal_validated_at is null then now() else click_id_legal_validated_at end,
         click_id_legal_validated_by = case when coalesce(p_click_id, false) and s.click_id_legal_validated_at is null then v_me else click_id_legal_validated_by end,
         updated_by = v_me, updated_at = now() where org_id = v_org;
  return jsonb_build_object('ok', true);
end $$;

-- resumo (contagens): quantos contatos vieram de clique em anúncio e quantos foram ligados a um anúncio importado
create or replace function public.biz_origin_summary(p_days int default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object('enabled', coalesce((select ctwa_origin_enabled from public.biz_commercial_settings where org_id = v_org), false),
    'total', (select count(*) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from),
    'ads', (select count(*) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from and source_type = 'ad'),
    'posts', (select count(*) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from and source_type = 'post'),
    'linked_to_imported_ad', (select count(*) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from and ad_id is not null),
    'not_linked', (select count(*) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from and source_type = 'ad' and ad_id is null),
    'contacts', (select count(distinct conversation_id) from public.chat_conversation_origin where org_id = v_org and occurred_at >= v_from));
end $$;

revoke all on function public.biz_settings_get(), public.biz_ctwa_settings_save(boolean, boolean, text), public.biz_origin_summary(int) from public, anon;
grant execute on function public.biz_settings_get(), public.biz_ctwa_settings_save(boolean, boolean, text), public.biz_origin_summary(int) to authenticated;

-- ---------------------------------------------------------------- processador de mensagens recebidas (definição mais recente = migration 258, mais a captura da origem)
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
    exception when others then raise warning 'biz_ctwa_capture: %', sqlerrm;                             -- falha na origem NUNCA impede o recebimento da mensagem (fica no log do banco)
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

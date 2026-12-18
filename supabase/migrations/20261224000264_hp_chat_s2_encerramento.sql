-- HP Chat · Encerramento da Sprint 02 (aditiva; nada é apagado).
-- 1) correspondência oficial entre o ID de fuso da Meta e o fuso IANA (confirmação do fuso operacional);
-- 2) mensagens históricas sem informação de cobrança passam a existir no livro de custos como "desconhecido" (valor NULO — nunca R$ 0);
-- 3) sincronização AUTOMÁTICA dos custos da Meta preparada e DESLIGADA (padrão da organização e Vault sem segredo = nada roda).

-- ---------------------------------------------------------------- 1) fuso: ID da Meta → IANA (lista oficial de IDs de fuso da Marketing API; o nome do ID é TZ_ + nome IANA)
create table if not exists public.chat_meta_timezones (
  meta_id text primary key check (meta_id ~ '^[0-9]{1,4}$'),
  iana text not null,
  meta_name text not null,
  source text not null
);
insert into public.chat_meta_timezones (meta_id, iana, meta_name, source)
values ('25', 'America/Sao_Paulo', 'TZ_AMERICA_SAO_PAULO', 'https://developers.facebook.com/docs/marketing-api/reference/ad-account/timezone-ids')
on conflict (meta_id) do nothing;
alter table public.chat_meta_timezones enable row level security;
revoke all on public.chat_meta_timezones from anon, authenticated, public;

create or replace function public.chat_billing_timezone_check() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return coalesce((select jsonb_build_object('meta_id', a.meta_timezone_id, 'meta_name', t.meta_name, 'iana', t.iana, 'billing_timezone', a.billing_timezone, 'matches', t.iana = a.billing_timezone,
                    'confirmed', a.timezone_source <> 'assumida' and t.iana = a.billing_timezone, 'source', t.source)
                   from public.chat_billing_account a join public.chat_meta_timezones t on t.meta_id = a.meta_timezone_id where a.org_id = v_org),
                  jsonb_build_object('meta_id', (select a.meta_timezone_id from public.chat_billing_account a where a.org_id = v_org), 'matches', false, 'confirmed', false));
end $$;

-- confirma o fuso operacional quando o ID informado pela Meta corresponde, na lista oficial, ao fuso adotado (não inventa correspondência)
create or replace function public.chat_billing_timezone_confirm() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); n int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  update public.chat_billing_account a set timezone_source = 'meta', verified_at = now(), verified_by = v_me, updated_at = now()
   where a.org_id = v_org and exists (select 1 from public.chat_meta_timezones t where t.meta_id = a.meta_timezone_id and t.iana = a.billing_timezone);
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'reason', 'sem_correspondencia', 'message', 'O ID de fuso informado pela Meta não corresponde, na lista oficial, ao fuso adotado (ou ainda não foi lido). Consulte a Meta primeiro.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- a leitura da conta na Meta já confirma o fuso quando há correspondência oficial
create or replace function public.chat_billing_meta_set(p_currency text, p_meta_timezone_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then return jsonb_build_object('ok', false, 'reason', 'moeda'); end if;
  insert into public.chat_billing_account (org_id, currency, currency_source, meta_timezone_id, verified_at, verified_by) values (v_org, p_currency, 'meta', left(p_meta_timezone_id, 40), now(), v_me)
  on conflict (org_id) do update set currency = excluded.currency, currency_source = 'meta', meta_timezone_id = coalesce(excluded.meta_timezone_id, public.chat_billing_account.meta_timezone_id), verified_at = now(), verified_by = v_me, updated_at = now();
  update public.chat_billing_account a set timezone_source = 'meta' where a.org_id = v_org and exists (select 1 from public.chat_meta_timezones t where t.meta_id = a.meta_timezone_id and t.iana = a.billing_timezone);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- 2) mensagens históricas sem informação de cobrança
-- Mensagem enviada e entregue ANTES do livro de custos não tem categoria nem tarifa: entra como "desconhecido" (valor nulo). R$ 0 fica só para gratuidade identificada.
create or replace function private.chat_cost_backfill_history(p_org uuid) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, message_id, conversation_id, author_user_id, dest_digits, level, amount_micros, is_free, est_basis, bucket_at)
  select a.org_id, a.id, a.unit_id, m.provider_message_id, m.id, m.conversation_id, m.author_user_id, nullif(private.chat_dest_digits(m.conversation_id), ''), 'desconhecido', null, false,
         jsonb_build_object('historico', true, 'motivo', 'mensagem anterior ao registro de custos: sem categoria nem tarifa disponíveis'), coalesce(m.status_at, m.created_at)
    from public.crm_messages m join public.chat_accounts a on a.id = m.chat_account_id
   where a.org_id = p_org and m.direction = 'outbound' and m.provider = 'whatsapp_cloud' and m.provider_message_id is not null and length(m.provider_message_id) between 5 and 200
     and m.status in ('accepted', 'sent', 'delivered', 'read')
     and not exists (select 1 from public.chat_message_cost c where c.provider_message_id = m.provider_message_id)
  on conflict (provider_message_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.chat_cost_backfill_history(uuid) from public, anon, authenticated;

create or replace function public.chat_cost_backfill_history() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true, 'registered', private.chat_cost_backfill_history(v_org));
end $$;

-- uma vez por organização, na publicação (idempotente: só cria o que não existe)
do $$ declare o record; begin for o in select id from public.organizations loop perform private.chat_cost_backfill_history(o.id); end loop; end $$;

-- ---------------------------------------------------------------- 3) sincronização automática dos custos da Meta (preparada, DESLIGADA)
-- Funções de SERVIÇO (só o servidor da função hp-chat, com a chave de serviço, chama). A organização precisa ter ligado "auto_enabled" (padrão: desligado) e o Vault precisa ter URL e segredo.
create or replace function public.chat_meta_auto_due() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  return coalesce((select jsonb_agg(jsonb_build_object('org_id', s.org_id, 'from', (v_today - 3)::text, 'to', v_today::text))
                     from public.chat_meta_sync_settings s
                    where s.auto_enabled and not exists (select 1 from public.chat_meta_runs r where r.org_id = s.org_id and r.trigger = 'automatica' and r.started_at > now() - make_interval(hours => s.auto_interval_hours))), '[]'::jsonb);
end $$;

create or replace function public.chat_meta_auto_start(p_org uuid, p_from date, p_to date) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.chat_meta_sync_settings s where s.org_id = p_org and s.auto_enabled) then return null; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 31 then raise exception 'período inválido'; end if;
  insert into public.chat_meta_runs (org_id, mode, trigger, period_from, period_to, granularity, requested_by) values (p_org, 'real', 'automatica', p_from, p_to, 'DAILY', null) returning id into v_id;
  return v_id;
end $$;

create or replace function public.chat_meta_auto_ingest(p_org uuid, p_run uuid, p_waba text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.chat_meta_runs; n int := 0; x jsonb; v_cur text;
begin
  select * into r from public.chat_meta_runs where id = p_run and org_id = p_org and mode = 'real' and trigger = 'automatica' and status = 'em_andamento';
  if r.id is null then raise exception 'execução não encontrada ou já encerrada'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'lote inválido'; end if;
  select currency into v_cur from private.chat_billing(p_org);
  for x in select * from jsonb_array_elements(p_rows) loop
    insert into public.chat_meta_pricing as m (org_id, waba_id, run_id, simulated, granularity, start_at, end_at, country, category, pricing_type, tier, phone, volume, cost_micros, currency)
      values (p_org, nullif(p_waba, ''), p_run, false, r.granularity, (x ->> 'start')::timestamptz, (x ->> 'end')::timestamptz, upper(nullif(x ->> 'country', '')), lower(replace(nullif(x ->> 'category', ''), '-', '_')), lower(nullif(x ->> 'type', '')), nullif(x ->> 'tier', ''), nullif(x ->> 'phone', ''),
              greatest(coalesce((x ->> 'volume')::bigint, 0), 0), (x ->> 'cost_micros')::bigint, v_cur)
    on conflict (org_id, simulated, granularity, start_at, coalesce(country, ''), coalesce(category, ''), coalesce(pricing_type, ''), coalesce(tier, ''), coalesce(phone, ''))
    do update set volume = excluded.volume, cost_micros = excluded.cost_micros, end_at = excluded.end_at, run_id = excluded.run_id, fetched_at = now(), currency = excluded.currency;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'upserted', n);
end $$;

create or replace function public.chat_meta_auto_finish(p_org uuid, p_run uuid, p_status text, p_pages int, p_rows int, p_http int, p_code text, p_message text, p_retries int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('ok','parcial','erro') then raise exception 'estado inválido'; end if;
  update public.chat_meta_runs set status = p_status, pages = greatest(coalesce(p_pages, 0), 0), rows_count = greatest(coalesce(p_rows, 0), 0), retries = greatest(coalesce(p_retries, 0), 0), http_status = p_http,
         error_code = left(nullif(p_code, ''), 40), error_message = left(nullif(regexp_replace(coalesce(p_message, ''), '[[:cntrl:]]', ' ', 'g'), ''), 300), finished_at = now()
   where id = p_run and org_id = p_org and trigger = 'automatica' and status = 'em_andamento';
end $$;

-- agendador: de hora em hora; sem segredo no Vault, sem organização com a opção ligada, ou sem execução vencida = não faz nada
create or replace function private.chat_meta_sync_tick() returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if public.chat_meta_auto_due() = '[]'::jsonb then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'chat_sync_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'chat_sync_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', v_secret), body := '{"kind":"scheduled"}'::jsonb, timeout_milliseconds := 5000);
end $$;
revoke all on function private.chat_meta_sync_tick() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'chat-meta-sync-hourly') then perform cron.unschedule('chat-meta-sync-hourly'); end if;
  perform cron.schedule('chat-meta-sync-hourly', '17 * * * *', 'select private.chat_meta_sync_tick()');
end $$;

-- ---------------------------------------------------------------- permissões (repetidas por definição; funções de serviço só para service_role)
revoke all on function public.chat_billing_timezone_check(), public.chat_billing_timezone_confirm(), public.chat_billing_meta_set(text, text), public.chat_cost_backfill_history() from public, anon;
grant execute on function public.chat_billing_timezone_check(), public.chat_billing_timezone_confirm(), public.chat_billing_meta_set(text, text), public.chat_cost_backfill_history() to authenticated;
revoke all on function public.chat_meta_auto_due(), public.chat_meta_auto_start(uuid, date, date), public.chat_meta_auto_ingest(uuid, uuid, text, jsonb), public.chat_meta_auto_finish(uuid, uuid, text, int, int, int, text, text, int) from public, anon, authenticated;
grant execute on function public.chat_meta_auto_due(), public.chat_meta_auto_start(uuid, date, date), public.chat_meta_auto_ingest(uuid, uuid, text, jsonb), public.chat_meta_auto_finish(uuid, uuid, text, int, int, int, text, text, int) to service_role;

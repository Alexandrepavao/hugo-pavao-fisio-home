-- HP Group Hub — 180 HP Oportunidades: adaptador InfinitePay (checkout hospedado, SEM chave de API) — estrutura no banco. O PAGAMENTO REAL CONTINUA TRAVADO.
-- Contrato (documentação oficial da InfinitePay, conferida em 02/12/2026):
--   · criar link: POST https://api.checkout.infinitepay.io/links  com `handle` (InfiniteTag SEM o "$"), `items` (preço em CENTAVOS), `order_nsu`, `redirect_url`, `webhook_url`;
--   · o webhook NÃO tem assinatura nem campo de tipo de evento: o corpo do webhook (e os parâmetros do redirect) NUNCA provam pagamento — só acionam a RECONSULTA
--     (POST /payment_check com handle + order_nsu + transaction_nsu + slug → success/paid/amount/paid_amount). `paid_amount` pode ser MAIOR que o preço (taxas repassadas);
--   · não existe sandbox, estorno nem cancelamento por API: o único teste real é uma cobrança real de R$ 1,00 (só por ordem do dono) e o reembolso é feito à mão no app da InfinitePay.
-- Regras aqui: crédito = valor do PEDIDO (nunca o paid_amount do webhook), uma única vez (idempotência por transaction_nsu e por pedido), com pedido/valor/moeda/recebedor reconciliados.
-- Numeração: nasceu como 20261202000166, que colidiu com a 20261202000166_payout_disputes (PR #49); renumerada para 20261204000180. É reaplicável (o Dev já tinha a versão antiga).
-- A TRAVA: `private.mkt_real_payments_open()` devolve FALSE. Enquanto for falso, nenhum pedido com provedor real nasce e `real_payments_enabled` não liga. Abrir = trocar essa função
-- (supabase/pendentes/20261204000181_abrir_pagamento_real.sql — NÃO é migration, não vai no `promover`).

create or replace function private.mkt_real_payments_open() returns boolean language sql stable set search_path = '' as $$ select false $$;
revoke all on function private.mkt_real_payments_open() from public, anon, authenticated;
grant execute on function private.mkt_real_payments_open() to authenticated;      -- usada em CHECK/trigger: precisa ser executável por quem escreve (as escritas são por função definer)

-- ---------------------------------------------------------------- configuração (o handle NÃO é segredo; a chave de API nem é usada)
alter table public.marketplace_settings add column if not exists infinitepay_handle text check (infinitepay_handle is null or infinitepay_handle ~ '^[A-Za-z0-9._-]{2,60}$');
alter table public.marketplace_settings drop constraint if exists mkt_real_payments_blocked;
alter table public.marketplace_settings add constraint mkt_real_payments_blocked check (not real_payments_enabled or private.mkt_real_payments_open());

-- ---------------------------------------------------------------- pedidos: provedor real passa a ser possível NA ESTRUTURA, mas só nasce com a trava aberta
alter table public.credit_payment_orders drop constraint if exists credit_payment_orders_provider_check;
alter table public.credit_payment_orders drop constraint if exists credit_payment_orders_is_sandbox_check;
alter table public.credit_payment_orders add constraint credit_payment_orders_provider_check check (provider in ('sandbox', 'infinitepay'));
alter table public.credit_payment_orders drop constraint if exists credit_payment_orders_sandbox_matches;
alter table public.credit_payment_orders add constraint credit_payment_orders_sandbox_matches check (is_sandbox = (provider = 'sandbox'));
alter table public.credit_payment_orders add column if not exists checkout_url text check (checkout_url is null or checkout_url ~ '^https://'),
  add column if not exists checkout_link_keys text,                         -- NOMES dos campos da resposta do /links (o do link não é documentado): registra qual apareceu
  add column if not exists transaction_nsu text, add column if not exists invoice_slug text, add column if not exists paid_amount_cents bigint,
  add column if not exists capture_method text, add column if not exists receipt_url text check (receipt_url is null or receipt_url ~ '^https://'),
  add column if not exists verified_at timestamptz, add column if not exists refund_reference text;
create unique index if not exists credit_orders_transaction_uq on public.credit_payment_orders (provider, transaction_nsu) where transaction_nsu is not null;

create or replace function private.credit_order_real_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.provider <> 'sandbox' and not private.mkt_real_payments_open() then raise exception 'pagamento real bloqueado' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists credit_orders_real_guard on public.credit_payment_orders;
create trigger credit_orders_real_guard before insert on public.credit_payment_orders for each row execute function private.credit_order_real_guard();
revoke all on function private.credit_order_real_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------- admin: handle (editável) e reembolso MANUAL registrado
create or replace function public.mkt_settings_provider_update(p_handle text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); v text := nullif(btrim(coalesce(p_handle, '')), '');
begin
  if v is not null then
    v := regexp_replace(v, '^\$', '');                                                -- a documentação pede o handle SEM o "$"
    if v !~ '^[A-Za-z0-9._-]{2,60}$' then raise exception 'handle inválido: use só letras, números, ponto, hífen e sublinhado (sem espaços)'; end if;
  end if;
  update public.marketplace_settings set infinitepay_handle = v, updated_by = (select auth.uid()), updated_at = now() where org_id = v_org;
  if not found then raise exception 'configuração não encontrada'; end if;
end $$;

-- Reembolso feito NO APP da InfinitePay (não existe API de estorno): o sistema só registra o resultado e tira da carteira os créditos NÃO consumidos.
create or replace function public.mkt_order_refund_manual(p_order uuid, p_reason text, p_reference text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); o public.credit_payment_orders;
begin
  if not private.mkt_has_finance() then raise exception 'exige a permissão financeira do módulo' using errcode = '42501'; end if;
  if coalesce(btrim(p_reference), '') = '' then raise exception 'informe a referência do reembolso feito no app da InfinitePay'; end if;
  select * into o from public.credit_payment_orders where id = p_order and org_id = v_org for update;
  if o.id is null then raise exception 'pedido não encontrado'; end if;
  update public.credit_payment_orders set refund_reference = left(btrim(p_reference), 120) where id = o.id;
  return public.mkt_order_refund(p_order, 'Reembolso manual (ref. ' || left(btrim(p_reference), 60) || '): ' || coalesce(p_reason, ''));
end $$;

-- ---------------------------------------------------------------- comprador: pedido por checkout hospedado (só existe com a trava aberta)
create or replace function public.credit_order_create_checkout(p_package uuid, p_idempotency_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); j jsonb; s public.marketplace_settings; pv public.credit_package_versions; pk public.credit_packages; v_pr public.credit_price_versions;
  o public.credit_payment_orders; v_wallet uuid; v_id uuid := gen_random_uuid();
begin
  if coalesce(btrim(p_idempotency_key), '') = '' or length(p_idempotency_key) > 100 then raise exception 'chave de idempotência inválida'; end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  if not coalesce(s.real_payments_enabled, false) or not private.mkt_real_payments_open() then raise exception 'pagamento real indisponível' using errcode = '42501'; end if;
  if s.infinitepay_handle is null then raise exception 'handle da InfinitePay não configurado' using errcode = '42501'; end if;
  select * into o from public.credit_payment_orders where org_id = v_org and person_id = v_p and idempotency_key = p_idempotency_key;
  if o.id is not null then
    return jsonb_build_object('order_id', o.id, 'order_nsu', o.provider_ref, 'status', o.status, 'amount_cents', o.amount_cents, 'description', o.package_name, 'handle', s.infinitepay_handle, 'checkout_url', o.checkout_url, 'repeated', true);
  end if;
  j := private.mkt_eligibility(v_p);
  if not (j ->> 'can_buy_credits')::boolean then raise exception 'compra de créditos indisponível: %', j ->> 'reasons' using errcode = '42501'; end if;
  select * into pk from public.credit_packages where id = p_package and org_id = v_org and active;
  if pk.id is null then raise exception 'pacote indisponível'; end if;
  select * into pv from public.credit_package_versions x where x.package_id = pk.id and x.valid_from <= now() and x.active order by x.version desc limit 1;
  if pv.id is null then raise exception 'pacote sem versão vigente'; end if;
  if pv.price_cents < 100 then raise exception 'valor abaixo do mínimo do provedor (R$ 1,00)'; end if;
  select * into v_pr from public.credit_price_versions where id = pv.price_version_id;
  v_wallet := private.credit_wallet_get(v_org, v_p);
  insert into public.credit_payment_orders (id, org_id, wallet_id, person_id, package_version_id, package_code, package_name, credits, bonus_credits, amount_cents, credit_value_cents, provider, is_sandbox, provider_ref, receiver, idempotency_key, expires_at)
    values (v_id, v_org, v_wallet, v_p, pv.id, pk.code, pk.name, pv.credits, pv.bonus_credits, pv.price_cents, v_pr.credit_value_cents, 'infinitepay', false, v_id::text, 'infinitepay:' || lower(s.infinitepay_handle), p_idempotency_key, now() + interval '24 hours')
    returning * into o;
  return jsonb_build_object('order_id', o.id, 'order_nsu', o.provider_ref, 'status', o.status, 'amount_cents', o.amount_cents, 'description', o.package_name, 'handle', s.infinitepay_handle, 'checkout_url', null, 'repeated', false);
end $$;

-- ---------------------------------------------------------------- servidor (Edge Function, service_role): contexto, link, confirmação e rejeição
create or replace function public.credit_infinitepay_context(p_order_nsu text, p_user uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.credit_payment_orders; s public.marketplace_settings; v_person uuid;
begin
  select * into o from public.credit_payment_orders where provider = 'infinitepay' and provider_ref = left(coalesce(p_order_nsu, ''), 80);
  if o.id is null then return jsonb_build_object('found', false); end if;
  if p_user is not null then
    select person_id into v_person from public.user_accounts where user_id = p_user and org_id = o.org_id and status = 'active';
    if v_person is distinct from o.person_id then return jsonb_build_object('found', false, 'reason', 'pedido de outra pessoa'); end if;
  end if;
  select * into s from public.marketplace_settings where org_id = o.org_id;
  return jsonb_build_object('found', true, 'order_id', o.id, 'status', o.status, 'credited', o.credited_at is not null, 'amount_cents', o.amount_cents, 'handle', s.infinitepay_handle,
    'receiver', o.receiver, 'checkout_url', o.checkout_url, 'package_name', o.package_name);
end $$;

create or replace function public.credit_order_attach_checkout(p_order uuid, p_url text, p_keys text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_url, '') !~ '^https://' or length(p_url) > 600 then raise exception 'URL do checkout inválida'; end if;
  update public.credit_payment_orders set checkout_url = p_url, checkout_link_keys = left(p_keys, 200) where id = p_order and provider = 'infinitepay' and credited_at is null;
  if not found then raise exception 'pedido não encontrado ou já creditado'; end if;
end $$;

-- Confirmação DEPOIS da reconsulta positiva (a Edge Function só chama isto se o payment_check devolveu success e paid). Reconciliação aqui também (defesa em profundidade):
--   · `amount` da reconsulta tem que ser IGUAL ao valor do pedido e `paid_amount` ≥ valor do pedido; credita o valor do PEDIDO, nunca o paid_amount;
--   · mesmo transaction_nsu = evento repetido ("duplicate"); outro pagamento no mesmo pedido já creditado vira "ignored" e fica marcado para reembolso manual.
create or replace function public.credit_infinitepay_confirm(p_order_nsu text, p_transaction_nsu text, p_slug text, p_amount bigint, p_paid_amount bigint, p_capture_method text, p_receipt_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.credit_payment_orders; v_ev uuid; v_res text; v_key text := 'ip:' || left(coalesce(p_transaction_nsu, ''), 100);
begin
  if coalesce(btrim(p_transaction_nsu), '') = '' or coalesce(btrim(p_order_nsu), '') = '' then raise exception 'dados da reconsulta incompletos'; end if;
  select * into o from public.credit_payment_orders where provider = 'infinitepay' and provider_ref = left(p_order_nsu, 80) for update;
  if o.id is null then return jsonb_build_object('status', 'rejected', 'reason', 'pedido não encontrado'); end if;
  if exists (select 1 from public.credit_webhook_events where provider = 'infinitepay' and provider_event_id = v_key) then return jsonb_build_object('status', 'duplicate'); end if;
  if p_amount is distinct from o.amount_cents or coalesce(p_paid_amount, 0) < o.amount_cents then
    insert into public.credit_webhook_events (org_id, provider, provider_event_id, event_type, provider_ref, order_id, occurred_at, amount_cents, currency, receiver, processing_status, result, processed_at)
      values (o.org_id, 'infinitepay', v_key, 'payment.confirmed', o.provider_ref, o.id, now(), p_amount, 'BRL', o.receiver, 'rejected', 'divergência de valor na reconsulta (pedido ' || o.amount_cents || ', reconsulta ' || coalesce(p_amount::text, '?') || ', pago ' || coalesce(p_paid_amount::text, '?') || ')', now());
    return jsonb_build_object('status', 'rejected', 'reason', 'valor divergente');
  end if;
  insert into public.credit_webhook_events (org_id, provider, provider_event_id, event_type, provider_ref, order_id, occurred_at, amount_cents, currency, receiver)
    values (o.org_id, 'infinitepay', v_key, 'payment.confirmed', o.provider_ref, o.id, now(), o.amount_cents, 'BRL', o.receiver) returning id into v_ev;   -- credita o valor do PEDIDO
  v_res := private.credit_apply_event(v_ev);
  if v_res = 'processed' then
    update public.credit_payment_orders set transaction_nsu = left(p_transaction_nsu, 100), invoice_slug = left(p_slug, 100), paid_amount_cents = p_paid_amount, capture_method = left(p_capture_method, 30),
      receipt_url = case when p_receipt_url ~ '^https://' then left(p_receipt_url, 500) end, verified_at = now() where id = o.id;
  elsif v_res = 'ignored' then
    update public.credit_webhook_events set result = 'pagamento adicional no mesmo pedido (já creditado): se foi cobrado de novo, reembolsar no app da InfinitePay e registrar' where id = v_ev;
  end if;
  return jsonb_build_object('status', v_res, 'event_id', v_ev);
end $$;

-- Reconsulta NEGATIVA (webhook forjado, não pago ou divergente): fica registrado e NÃO credita.
create or replace function public.credit_infinitepay_reject(p_order_nsu text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare o public.credit_payment_orders;
begin
  select * into o from public.credit_payment_orders where provider = 'infinitepay' and provider_ref = left(coalesce(p_order_nsu, ''), 80);
  insert into public.credit_webhook_events (org_id, provider, provider_event_id, event_type, provider_ref, order_id, occurred_at, currency, processing_status, result, processed_at)
    values (o.org_id, 'infinitepay', 'ip-rej:' || gen_random_uuid(), 'payment.confirmed', left(p_order_nsu, 80), o.id, now(), 'BRL', 'rejected', left('reconsulta não confirmou: ' || coalesce(p_reason, '?'), 300), now());
end $$;

-- ---------------------------------------------------------------- leituras do comprador (modo de pagamento e link)
create or replace function public.mkt_my_wallet() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); w public.credit_wallets; v_cv bigint; s public.marketplace_settings;
begin
  select * into w from public.credit_wallets where org_id = v_org and person_id = v_p;
  select * into s from public.marketplace_settings where org_id = v_org;
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  return jsonb_build_object('exists', w.id is not null, 'balance_credits', w.balance_credits, 'reserved_credits', w.reserved_credits, 'available_credits', w.balance_credits - w.reserved_credits,
    'credit_value_cents', v_cv, 'sandbox_payments_enabled', coalesce(s.sandbox_payments_enabled, false), 'payment_mode', case when coalesce(s.real_payments_enabled, false) then 'infinitepay' else 'sandbox' end,
    'pending_orders', (select count(*) from public.credit_payment_orders where person_id = v_p and org_id = v_org and status = 'pending' and expires_at > now()));
end $$;
create or replace function public.mkt_my_orders() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'created_at', o.created_at, 'status', o.status, 'package_name', o.package_name, 'credits', o.credits, 'bonus_credits', o.bonus_credits,
      'amount_cents', o.amount_cents, 'expires_at', o.expires_at, 'paid_at', o.paid_at, 'is_sandbox', o.is_sandbox, 'provider', o.provider, 'checkout_url', case when o.status = 'pending' then o.checkout_url end,
      'receipt_url', o.receipt_url, 'expired', o.status = 'pending' and o.expires_at <= now()) order by o.created_at desc)
    from (select * from public.credit_payment_orders where org_id = v_org and person_id = v_p order by created_at desc limit 100) o), '[]'::jsonb);
end $$;

-- o motivo do lançamento só diz "(sandbox)" quando o pedido É de teste (mesma função da 161; única mudança)
create or replace function private.credit_apply_event(p_event uuid) returns text language plpgsql security definer set search_path = '' as $$
declare ev public.credit_webhook_events; o public.credit_payment_orders; v_led bigint; v_res text; r record; v_pers public.people;
begin
  select * into ev from public.credit_webhook_events where id = p_event for update;
  select * into o from public.credit_payment_orders where provider = ev.provider and provider_ref = ev.provider_ref for update;
  if o.id is null then
    update public.credit_webhook_events set processing_status = 'rejected', result = 'pedido não encontrado', processed_at = now() where id = ev.id; return 'rejected';
  end if;
  update public.credit_webhook_events set order_id = o.id, org_id = o.org_id where id = ev.id;
  -- reconciliação: moeda, recebedor e (na confirmação/estorno) o valor têm de bater com o pedido
  if ev.currency is distinct from o.currency or ev.receiver is distinct from o.receiver
     or (ev.event_type in ('payment.confirmed', 'payment.refunded', 'payment.chargeback') and ev.amount_cents is distinct from o.amount_cents) then
    update public.credit_webhook_events set processing_status = 'rejected', result = 'divergência de valor, moeda ou recebedor', processed_at = now() where id = ev.id; return 'rejected';
  end if;
  if ev.event_type = 'payment.confirmed' then
    if o.credited_at is not null then v_res := 'ignored';
      update public.credit_webhook_events set processing_status = 'ignored', result = 'pedido já creditado', processed_at = now() where id = ev.id;
    else
      v_led := private.credit_post(o.wallet_id, 'recharge', o.credits + o.bonus_credits, 'recharge:' || o.id, 'Recarga ' || o.package_name || case when o.is_sandbox then ' (sandbox)' else '' end, o.id, null, null, null, o.is_sandbox, o.amount_cents);
      update public.credit_payment_orders set status = 'paid', paid_at = ev.occurred_at, credited_at = now(), ledger_id = v_led where id = o.id returning * into o;
      update public.credit_webhook_events set processing_status = 'processed', result = 'creditado', processed_at = now() where id = ev.id; v_res := 'processed';
      perform private.emit_event(o.org_id, 'credit.recharge.confirmed', 'credit_order', o.id, jsonb_build_object('order_id', o.id, 'amount_cents', o.amount_cents, 'credits', o.credits + o.bonus_credits, 'sandbox', o.is_sandbox), 'credit.recharge:' || o.id);
      perform private.credit_notify(o.org_id, o.person_id, 'credit_recharge', 'Recarga confirmada — HP Oportunidades',
        format('Sua recarga de %s créditos foi confirmada e já está no seu saldo. Pedido %s%s.', o.credits + o.bonus_credits, left(o.id::text, 8), case when o.is_sandbox then ' (ambiente de testes: sem cobrança real)' else '' end), '/academy/oportunidades?aba=carteira', 'credit_recharge:' || o.id);
      -- eventos que chegaram antes do pagamento (estorno/chargeback fora de ordem) são aplicados agora, na ordem em que aconteceram
      for r in select id from public.credit_webhook_events where order_id = o.id and processing_status = 'held' order by occurred_at, received_at loop perform private.credit_apply_event(r.id); end loop;
    end if;
  elsif ev.event_type in ('payment.failed', 'payment.expired') then
    if o.status = 'pending' then
      update public.credit_payment_orders set status = case when ev.event_type = 'payment.failed' then 'failed' else 'expired' end where id = o.id;
      update public.credit_webhook_events set processing_status = 'processed', result = 'pedido atualizado', processed_at = now() where id = ev.id; v_res := 'processed';
    else
      update public.credit_webhook_events set processing_status = 'ignored', result = 'evento ignorado: pedido já em outra situação (nunca rebaixa pedido pago)', processed_at = now() where id = ev.id; v_res := 'ignored';
    end if;
  else   -- refunded | chargeback
    if o.credited_at is null then
      update public.credit_webhook_events set processing_status = 'held', result = 'aguardando a confirmação do pagamento (evento fora de ordem)', processed_at = null where id = ev.id; v_res := 'held';
    else
      perform private.credit_reverse_order(o, case when ev.event_type = 'payment.chargeback' then 'chargeback' else 'refund' end, 'Evento do provedor: ' || ev.event_type);
      update public.credit_webhook_events set processing_status = 'processed', result = 'estorno aplicado', processed_at = now() where id = ev.id; v_res := 'processed';
    end if;
  end if;
  return v_res;
end $$;
revoke all on function private.credit_apply_event(uuid) from public, anon, authenticated;

-- o botão de teste só paga pedido de TESTE (mesma função da 161; única mudança: recusa pedido do provedor real)
create or replace function public.credit_sandbox_pay(p_order uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); o public.credit_payment_orders; s public.marketplace_settings;
begin
  select * into s from public.marketplace_settings where org_id = private.current_org();
  if not coalesce(s.sandbox_payments_enabled, false) then raise exception 'pagamento sandbox desligado' using errcode = '42501'; end if;
  select * into o from public.credit_payment_orders where id = p_order and person_id = v_p and org_id = s.org_id;
  if o.id is null then raise exception 'pedido não encontrado'; end if;
  if o.provider <> 'sandbox' then raise exception 'este pedido não é de teste: só o provedor confirma' using errcode = '42501'; end if;     -- pedido REAL nunca é pago pelo botão de teste
  if (private.mkt_eligibility(v_p) ->> 'can_buy_credits')::boolean is not true and o.credited_at is null then raise exception 'compra de créditos indisponível' using errcode = '42501'; end if;
  return private.credit_sandbox_event(o);
end $$;
revoke all on function public.credit_sandbox_pay(uuid) from public, anon;
grant execute on function public.credit_sandbox_pay(uuid) to authenticated;

-- ---------------------------------------------------------------- grants
revoke all on function public.mkt_settings_provider_update(text), public.mkt_order_refund_manual(uuid, text, text), public.credit_order_create_checkout(uuid, text), public.credit_infinitepay_context(text, uuid),
  public.credit_order_attach_checkout(uuid, text, text), public.credit_infinitepay_confirm(text, text, text, bigint, bigint, text, text), public.credit_infinitepay_reject(text, text), public.mkt_my_wallet(), public.mkt_my_orders() from public, anon, authenticated;
grant execute on function public.mkt_settings_provider_update(text), public.mkt_order_refund_manual(uuid, text, text), public.credit_order_create_checkout(uuid, text), public.mkt_my_wallet(), public.mkt_my_orders() to authenticated;
grant execute on function public.credit_infinitepay_context(text, uuid), public.credit_order_attach_checkout(uuid, text, text), public.credit_infinitepay_confirm(text, text, text, bigint, bigint, text, text), public.credit_infinitepay_reject(text, text) to service_role;

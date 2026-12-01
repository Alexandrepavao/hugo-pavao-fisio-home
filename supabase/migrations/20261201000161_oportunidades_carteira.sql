-- HP Group Hub — 161 HP Oportunidades (2/4): carteira de créditos, EXTRATO IMUTÁVEL, pedidos de recarga, webhook de pagamento (idempotente, reconciliado, com eventos fora de ordem), estorno/chargeback.
-- Princípios:
--   · crédito só nasce de confirmação AUTENTICADA do provedor (assinatura verificada na Edge Function `credits-webhook`) ou do SANDBOX interno; retorno do navegador/URL/estado do front nunca credita;
--   · o saldo da carteira só muda pela função `private.credit_post`, junto com um lançamento do extrato; o extrato não admite UPDATE/DELETE; correções = lançamentos COMPENSATÓRIOS;
--   · saldo nunca negativo (check + função); idempotência por chave em recarga, consumo, estorno e ajuste.

create table public.credit_wallets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete restrict,
  balance_credits bigint not null default 0 check (balance_credits >= 0),
  reserved_credits bigint not null default 0 check (reserved_credits >= 0 and reserved_credits <= balance_credits),   -- reservas ainda não usadas: o desbloqueio é atômico
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, person_id), unique (id, org_id)
);
create trigger credit_wallets_touch before update on public.credit_wallets for each row execute function private.touch_updated_at();

create table public.credit_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  wallet_id uuid not null,
  person_id uuid not null,
  entry_type text not null check (entry_type in ('recharge', 'consumption', 'opportunity_refund', 'recharge_reversal', 'chargeback', 'adjustment_credit', 'adjustment_debit', 'promo_grant')),
  credits bigint not null check (credits <> 0),                              -- com sinal: + entra, − sai
  balance_after bigint not null check (balance_after >= 0),
  value_cents bigint,                                                        -- valor de referência no momento (créditos × valor do crédito vigente); informativo
  order_id uuid, purchase_id uuid, review_id uuid,
  related_ledger_id bigint references public.credit_ledger(id),              -- lançamento compensado
  reason text,
  actor_user_id uuid,
  is_sandbox boolean not null default true,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (org_id, idempotency_key),
  foreign key (wallet_id, org_id) references public.credit_wallets (id, org_id) on delete restrict,
  check ((entry_type in ('recharge', 'opportunity_refund', 'adjustment_credit', 'promo_grant') and credits > 0) or (entry_type in ('consumption', 'recharge_reversal', 'chargeback', 'adjustment_debit') and credits < 0))
);
create index credit_ledger_wallet_idx on public.credit_ledger (wallet_id, id desc);
create index credit_ledger_order_idx on public.credit_ledger (order_id) where order_id is not null;
create or replace function private.credit_ledger_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'o extrato é imutável: use um lançamento compensatório'; end $$;
create trigger credit_ledger_no_change before update or delete on public.credit_ledger for each row execute function private.credit_ledger_immutable();
create trigger credit_ledger_no_truncate before truncate on public.credit_ledger for each statement execute function private.credit_ledger_immutable();

create table public.credit_payment_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  wallet_id uuid not null,
  person_id uuid not null references public.people(id) on delete restrict,
  package_version_id uuid not null references public.credit_package_versions(id) on delete restrict,
  package_code text not null, package_name text not null,
  credits bigint not null check (credits > 0), bonus_credits bigint not null default 0 check (bonus_credits >= 0),
  amount_cents bigint not null check (amount_cents > 0), currency text not null default 'BRL' check (currency = 'BRL'),
  credit_value_cents bigint not null,                                        -- valor do crédito da versão de preço usada (preserva a condição da época)
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired', 'cancelled', 'refunded', 'chargeback')),
  provider text not null default 'sandbox' check (provider = 'sandbox'),     -- provedor real só por migration futura, após homologação
  is_sandbox boolean not null default true check (is_sandbox),
  provider_ref text not null,
  receiver text not null,                                                    -- recebedor esperado (conferido no evento)
  idempotency_key text not null,
  expires_at timestamptz not null default now() + interval '2 hours',
  paid_at timestamptz, credited_at timestamptz, ledger_id bigint references public.credit_ledger(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (provider, provider_ref), unique (org_id, person_id, idempotency_key),
  foreign key (wallet_id, org_id) references public.credit_wallets (id, org_id) on delete restrict
);
create index credit_orders_person_idx on public.credit_payment_orders (person_id, created_at desc);
create trigger credit_orders_touch before update on public.credit_payment_orders for each row execute function private.touch_updated_at();

create table public.credit_webhook_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  provider text not null, provider_event_id text not null,
  event_type text not null check (event_type in ('payment.confirmed', 'payment.failed', 'payment.expired', 'payment.refunded', 'payment.chargeback')),
  provider_ref text, order_id uuid references public.credit_payment_orders(id) on delete set null,
  occurred_at timestamptz not null,
  amount_cents bigint, currency text, receiver text,
  processing_status text not null default 'received' check (processing_status in ('received', 'processed', 'held', 'ignored', 'rejected')),
  result text,
  received_at timestamptz not null default now(), processed_at timestamptz,
  unique (provider, provider_event_id)                                      -- idempotência: o mesmo evento nunca é processado duas vezes
);
create index credit_webhook_order_idx on public.credit_webhook_events (order_id) where order_id is not null;

create table public.credit_chargebacks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid not null references public.credit_payment_orders(id) on delete restrict,
  wallet_id uuid not null, person_id uuid not null,
  kind text not null check (kind in ('refund', 'chargeback')),
  credits_total bigint not null, credits_debited bigint not null, shortfall_credits bigint not null default 0 check (shortfall_credits >= 0),   -- parte já consumida: tratada pela administração
  status text not null default 'open' check (status in ('open', 'resolved')),
  acquisition_blocked boolean not null default false,
  note text, resolved_by uuid references auth.users(id) on delete set null, resolved_at timestamptz, resolution_note text,
  created_at timestamptz not null default now(),
  unique (order_id, kind)
);
create trigger audit_credit_chargebacks after insert or update on public.credit_chargebacks for each row execute function private.audit_row('kind', 'status', 'shortfall_credits', 'acquisition_blocked');

-- quem enxerga o dinheiro: administração do módulo OU quem recebeu a permissão financeira específica
create or replace function private.mkt_can_see_money() returns boolean language sql stable security definer set search_path = '' as $$
  select private.mkt_is_admin() or private.mkt_has_finance()
$$;

-- ---------------------------------------------------------------- RLS (leitura do dono e da administração; escrita só por função)
alter table public.credit_wallets enable row level security; alter table public.credit_ledger enable row level security; alter table public.credit_payment_orders enable row level security;
alter table public.credit_webhook_events enable row level security; alter table public.credit_chargebacks enable row level security;
revoke all on public.credit_wallets, public.credit_ledger, public.credit_payment_orders, public.credit_webhook_events, public.credit_chargebacks from public, anon, authenticated;
create policy cw_read on public.credit_wallets for select to authenticated using (org_id = private.current_org() and (person_id = private.current_person() or private.mkt_can_see_money()));
create policy cl_read on public.credit_ledger for select to authenticated using (org_id = private.current_org() and (person_id = private.current_person() or private.mkt_can_see_money()));
create policy co_read on public.credit_payment_orders for select to authenticated using (org_id = private.current_org() and (person_id = private.current_person() or private.mkt_can_see_money()));
create policy cwe_read on public.credit_webhook_events for select to authenticated using (org_id = private.current_org() and private.mkt_is_admin());
create policy cc_read on public.credit_chargebacks for select to authenticated using (org_id = private.current_org() and (person_id = private.current_person() or private.mkt_can_see_money()));
grant select on public.credit_wallets, public.credit_ledger, public.credit_payment_orders, public.credit_webhook_events, public.credit_chargebacks to authenticated;

-- ---------------------------------------------------------------- núcleo: lançamento no extrato (única porta de alteração do saldo)
create or replace function private.credit_wallet_get(p_org uuid, p_person uuid, p_lock boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.credit_wallets (org_id, person_id) values (p_org, p_person) on conflict (org_id, person_id) do nothing;
  if p_lock then select id into v_id from public.credit_wallets where org_id = p_org and person_id = p_person for update;
  else select id into v_id from public.credit_wallets where org_id = p_org and person_id = p_person; end if;
  return v_id;
end $$;

-- Retorna o id do lançamento. Chave já usada → devolve o lançamento original (idempotência), sem mexer no saldo. Saldo insuficiente → erro 'saldo insuficiente'.
create or replace function private.credit_post(p_wallet uuid, p_type text, p_credits bigint, p_key text, p_reason text, p_order uuid default null, p_purchase uuid default null,
  p_review uuid default null, p_related bigint default null, p_sandbox boolean default true, p_value_cents bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare w public.credit_wallets; v_id bigint; v_new bigint;
begin
  select * into w from public.credit_wallets where id = p_wallet for update;
  if w.id is null then raise exception 'carteira não encontrada'; end if;
  select id into v_id from public.credit_ledger where org_id = w.org_id and idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  v_new := w.balance_credits + p_credits;
  if v_new < 0 then raise exception 'saldo insuficiente' using errcode = 'P0001'; end if;
  if v_new < w.reserved_credits then raise exception 'saldo insuficiente (créditos reservados)' using errcode = 'P0001'; end if;
  insert into public.credit_ledger (org_id, wallet_id, person_id, entry_type, credits, balance_after, value_cents, order_id, purchase_id, review_id, related_ledger_id, reason, actor_user_id, is_sandbox, idempotency_key)
    values (w.org_id, w.id, w.person_id, p_type, p_credits, v_new, p_value_cents, p_order, p_purchase, p_review, p_related, left(p_reason, 300), (select auth.uid()), p_sandbox, p_key) returning id into v_id;
  update public.credit_wallets set balance_credits = v_new where id = w.id;
  return v_id;
end $$;
revoke all on function private.credit_wallet_get(uuid, uuid, boolean), private.credit_post(uuid, text, bigint, text, text, uuid, uuid, uuid, bigint, boolean, bigint), private.credit_ledger_immutable() from public, anon, authenticated;

-- reconciliação: saldo da carteira × soma do extrato (nenhuma divergência é aceitável)
create or replace function public.mkt_wallet_reconcile() returns table (wallet_id uuid, person_id uuid, balance_credits bigint, ledger_sum bigint, diff bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin();
begin
  return query select w.id, w.person_id, w.balance_credits, coalesce(sum(l.credits), 0)::bigint, w.balance_credits - coalesce(sum(l.credits), 0)::bigint
    from public.credit_wallets w left join public.credit_ledger l on l.wallet_id = w.id where w.org_id = v_org group by w.id having w.balance_credits <> coalesce(sum(l.credits), 0);
end $$;

-- ---------------------------------------------------------------- pedido de recarga (servidor define preço, pacote e recebedor; o front só escolhe o pacote)
create or replace function public.credit_order_create(p_package uuid, p_idempotency_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); j jsonb; v_wallet uuid; pv public.credit_package_versions; pk public.credit_packages; v_pr public.credit_price_versions; o public.credit_payment_orders; s public.marketplace_settings;
begin
  if coalesce(btrim(p_idempotency_key), '') = '' or length(p_idempotency_key) > 100 then raise exception 'chave de idempotência inválida'; end if;
  select * into o from public.credit_payment_orders where org_id = v_org and person_id = v_p and idempotency_key = p_idempotency_key;
  if o.id is not null then return jsonb_build_object('order_id', o.id, 'status', o.status, 'provider_ref', o.provider_ref, 'amount_cents', o.amount_cents, 'credits', o.credits, 'bonus_credits', o.bonus_credits, 'sandbox', true, 'repeated', true); end if;
  j := private.mkt_eligibility(v_p);
  if not (j ->> 'can_buy_credits')::boolean then raise exception 'compra de créditos indisponível: %', j ->> 'reasons' using errcode = '42501'; end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into pk from public.credit_packages where id = p_package and org_id = v_org and active;
  if pk.id is null then raise exception 'pacote indisponível'; end if;
  select * into pv from public.credit_package_versions x where x.package_id = pk.id and x.valid_from <= now() and x.active order by x.version desc limit 1;
  if pv.id is null then raise exception 'pacote sem versão vigente'; end if;
  select * into v_pr from public.credit_price_versions where id = pv.price_version_id;
  v_wallet := private.credit_wallet_get(v_org, v_p);
  insert into public.credit_payment_orders (org_id, wallet_id, person_id, package_version_id, package_code, package_name, credits, bonus_credits, amount_cents, credit_value_cents, provider_ref, receiver, idempotency_key)
    values (v_org, v_wallet, v_p, pv.id, pk.code, pk.name, pv.credits, pv.bonus_credits, pv.price_cents, v_pr.credit_value_cents, 'sbx_' || replace(gen_random_uuid()::text, '-', ''), 'hp-sandbox:' || v_org::text, p_idempotency_key)
    returning * into o;
  return jsonb_build_object('order_id', o.id, 'status', o.status, 'provider_ref', o.provider_ref, 'amount_cents', o.amount_cents, 'credits', o.credits, 'bonus_credits', o.bonus_credits, 'sandbox', true, 'repeated', false,
    'sandbox_payment_available', s.sandbox_payments_enabled);
end $$;

create or replace function public.credit_order_cancel(p_order uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me();
begin
  update public.credit_payment_orders set status = 'cancelled' where id = p_order and person_id = v_p and org_id = private.current_org() and status = 'pending' and credited_at is null;
  if not found then raise exception 'pedido não pode ser cancelado'; end if;
end $$;

-- ---------------------------------------------------------------- confirmação: UMA única função processa eventos (webhook real e sandbox passam por aqui)
create or replace function private.credit_notify(p_org uuid, p_person uuid, p_kind text, p_title text, p_body text, p_url text, p_key text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_queue (org_id, person_id, recipient_person_id, channel, kind, title, body, url, dedupe_key) values (p_org, p_person, p_person, 'email', p_kind, p_title, p_body, p_url, p_key) on conflict do nothing;
exception when others then null;       -- falha de notificação nunca desfaz crédito
end $$;
revoke all on function private.credit_notify(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
alter table public.notification_queue drop constraint if exists notification_queue_kind_check;
alter table public.notification_queue add constraint notification_queue_kind_check check (kind in ('appointment', 'training', 'checkin', 'credit_recharge', 'opportunity_unlock'));

create or replace function private.credit_reverse_order(p_order public.credit_payment_orders, p_kind text, p_reason text, p_actor_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.credit_wallets; v_total bigint := p_order.credits + p_order.bonus_credits; v_deb bigint; v_short bigint; v_blocked boolean := false; s public.marketplace_settings; v_led bigint;
begin
  select * into w from public.credit_wallets where id = p_order.wallet_id for update;
  if exists (select 1 from public.credit_chargebacks where order_id = p_order.id and kind = p_kind) then return jsonb_build_object('result', 'already_reversed'); end if;
  v_deb := least(v_total, greatest(w.balance_credits - w.reserved_credits, 0)); v_short := v_total - v_deb;
  if v_deb > 0 then
    v_led := private.credit_post(w.id, case when p_kind = 'chargeback' then 'chargeback' else 'recharge_reversal' end, -v_deb, p_kind || ':' || p_order.id, p_reason, p_order.id, null, null, p_order.ledger_id, p_order.is_sandbox, v_deb * p_order.credit_value_cents);
  end if;
  select * into s from public.marketplace_settings where org_id = p_order.org_id;
  if p_kind = 'chargeback' and s.chargeback_blocks_acquisition then
    update public.marketplace_enablements set acquisition_blocked = true, block_reason = 'Chargeback registrado: aguarda tratamento administrativo' where org_id = p_order.org_id and person_id = p_order.person_id;
    v_blocked := true;
  end if;
  insert into public.credit_chargebacks (org_id, order_id, wallet_id, person_id, kind, credits_total, credits_debited, shortfall_credits, acquisition_blocked, note)
    values (p_order.org_id, p_order.id, p_order.wallet_id, p_order.person_id, p_kind, v_total, v_deb, v_short, v_blocked, p_actor_note);
  update public.credit_payment_orders set status = case when p_kind = 'chargeback' then 'chargeback' else 'refunded' end where id = p_order.id;
  return jsonb_build_object('result', 'reversed', 'debited', v_deb, 'shortfall', v_short, 'blocked', v_blocked);
end $$;
revoke all on function private.credit_reverse_order(public.credit_payment_orders, text, text, text) from public, anon, authenticated;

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
      v_led := private.credit_post(o.wallet_id, 'recharge', o.credits + o.bonus_credits, 'recharge:' || o.id, 'Recarga ' || o.package_name || ' (sandbox)', o.id, null, null, null, o.is_sandbox, o.amount_cents);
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

-- Entrada do webhook (SÓ service_role: a Edge Function verifica a assinatura ANTES de chamar). Duplicado → 'duplicate', sem reprocessar.
create or replace function public.credit_webhook_ingest(p_provider text, p_event_id text, p_type text, p_ref text, p_occurred timestamptz, p_amount bigint, p_currency text, p_receiver text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_res text;
begin
  if p_provider <> 'sandbox' then raise exception 'provedor não habilitado'; end if;        -- provedor real: por migration futura, após homologação
  insert into public.credit_webhook_events (provider, provider_event_id, event_type, provider_ref, occurred_at, amount_cents, currency, receiver)
    values (p_provider, left(p_event_id, 120), p_type, left(p_ref, 120), p_occurred, p_amount, p_currency, left(p_receiver, 160)) on conflict (provider, provider_event_id) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status', 'duplicate'); end if;
  v_res := private.credit_apply_event(v_id);
  return jsonb_build_object('status', v_res, 'event_id', v_id);
end $$;
revoke all on function public.credit_webhook_ingest(text, text, text, text, timestamptz, bigint, text, text) from public, anon, authenticated;
grant execute on function public.credit_webhook_ingest(text, text, text, text, timestamptz, bigint, text, text) to service_role;

-- SANDBOX: simula o provedor. Só para o dono do pedido, só com o sandbox ligado pela HP, e o crédito sai pelo MESMO caminho do webhook (extrato, notificação, evento).
-- Não é "retorno do navegador": o navegador só pede para o servidor simular um pagamento de TESTE; tudo é marcado como sandbox e fica fora dos indicadores reais.
create or replace function public.credit_sandbox_pay(p_order uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); o public.credit_payment_orders; s public.marketplace_settings;
begin
  select * into s from public.marketplace_settings where org_id = private.current_org();
  if not coalesce(s.sandbox_payments_enabled, false) then raise exception 'pagamento sandbox desligado' using errcode = '42501'; end if;
  select * into o from public.credit_payment_orders where id = p_order and person_id = v_p and org_id = s.org_id;
  if o.id is null then raise exception 'pedido não encontrado'; end if;
  if (private.mkt_eligibility(v_p) ->> 'can_buy_credits')::boolean is not true and o.credited_at is null then raise exception 'compra de créditos indisponível' using errcode = '42501'; end if;
  return private.credit_sandbox_event(o);
end $$;
create or replace function private.credit_sandbox_event(o public.credit_payment_orders) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_res text;
begin
  insert into public.credit_webhook_events (provider, provider_event_id, event_type, provider_ref, occurred_at, amount_cents, currency, receiver)
    values ('sandbox', 'sbx_evt_' || replace(gen_random_uuid()::text, '-', ''), 'payment.confirmed', o.provider_ref, now(), o.amount_cents, o.currency, o.receiver) returning id into v_id;
  v_res := private.credit_apply_event(v_id);
  return jsonb_build_object('status', v_res, 'event_id', v_id);
end $$;
revoke all on function private.credit_sandbox_event(public.credit_payment_orders) from public, anon, authenticated;
revoke all on function public.credit_sandbox_pay(uuid), public.credit_order_create(uuid, text), public.credit_order_cancel(uuid), public.mkt_wallet_reconcile() from public, anon;
grant execute on function public.credit_sandbox_pay(uuid), public.credit_order_create(uuid, text), public.credit_order_cancel(uuid), public.mkt_wallet_reconcile() to authenticated;

-- ---------------------------------------------------------------- minha carteira
create or replace function public.mkt_my_wallet() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); w public.credit_wallets; v_cv bigint;
begin
  select * into w from public.credit_wallets where org_id = v_org and person_id = v_p;
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = v_org and valid_from <= now() order by version desc limit 1;
  return jsonb_build_object('exists', w.id is not null, 'balance_credits', w.balance_credits, 'reserved_credits', w.reserved_credits, 'available_credits', w.balance_credits - w.reserved_credits,
    'credit_value_cents', v_cv, 'sandbox_payments_enabled', coalesce((select sandbox_payments_enabled from public.marketplace_settings where org_id = v_org), false), 'pending_orders', (select count(*) from public.credit_payment_orders where person_id = v_p and org_id = v_org and status = 'pending' and expires_at > now()));
end $$;
revoke all on function public.mkt_my_wallet() from public, anon; grant execute on function public.mkt_my_wallet() to authenticated;

-- ---------------------------------------------------------------- administração financeira: reembolso da recarga, tratamento de chargeback e AJUSTE compensatório
create or replace function public.mkt_order_refund(p_order uuid, p_reason text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.credit_payment_orders; w public.credit_wallets; v_org uuid := private.current_org();
begin
  if not private.mkt_has_finance() then raise exception 'exige a permissão financeira do módulo' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'informe o motivo'; end if;
  select * into o from public.credit_payment_orders where id = p_order and org_id = v_org for update;
  if o.id is null or o.credited_at is null or o.status <> 'paid' then raise exception 'só recargas pagas e creditadas podem ser reembolsadas'; end if;
  select * into w from public.credit_wallets where id = o.wallet_id for update;
  if w.balance_credits - w.reserved_credits < o.credits + o.bonus_credits then raise exception 'créditos desta recarga já foram consumidos: trate como ajuste/chargeback'; end if;
  return private.credit_reverse_order(o, 'refund', 'Reembolso financeiro: ' || left(p_reason, 200), left(p_reason, 300));
end $$;
create or replace function public.mkt_chargeback_resolve(p_id uuid, p_note text, p_unblock boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c public.credit_chargebacks;
begin
  if not private.mkt_has_finance() then raise exception 'exige a permissão financeira do módulo' using errcode = '42501'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'informe o tratamento dado'; end if;
  select * into c from public.credit_chargebacks where id = p_id and org_id = private.current_org() for update;
  if c.id is null or c.status <> 'open' then raise exception 'ocorrência não encontrada ou já tratada'; end if;
  update public.credit_chargebacks set status = 'resolved', resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = left(btrim(p_note), 400) where id = c.id;
  if p_unblock then update public.marketplace_enablements set acquisition_blocked = false, block_reason = null where org_id = c.org_id and person_id = c.person_id; end if;
end $$;
create or replace function public.mkt_wallet_adjust(p_wallet uuid, p_credits bigint, p_reason text, p_idempotency_key text, p_related bigint default null) returns bigint language plpgsql security definer set search_path = '' as $$
declare w public.credit_wallets; v_cv bigint; v_s boolean;
begin
  if not private.mkt_has_finance() then raise exception 'exige a permissão financeira do módulo' using errcode = '42501'; end if;
  if p_credits = 0 or coalesce(btrim(p_reason), '') = '' or coalesce(btrim(p_idempotency_key), '') = '' then raise exception 'informe créditos (≠ 0), motivo e chave'; end if;
  select * into w from public.credit_wallets where id = p_wallet and org_id = private.current_org();
  if w.id is null then raise exception 'carteira não encontrada'; end if;
  select credit_value_cents into v_cv from public.credit_price_versions where org_id = w.org_id and valid_from <= now() order by version desc limit 1;
  select not real_payments_enabled into v_s from public.marketplace_settings where org_id = w.org_id;
  return private.credit_post(w.id, case when p_credits > 0 then 'adjustment_credit' else 'adjustment_debit' end, p_credits, 'adj:' || p_idempotency_key, 'Ajuste manual: ' || left(p_reason, 250), null, null, null, p_related, coalesce(v_s, true), abs(p_credits) * v_cv);
end $$;
revoke all on function public.mkt_order_refund(uuid, text), public.mkt_chargeback_resolve(uuid, text, boolean), public.mkt_wallet_adjust(uuid, bigint, text, text, bigint) from public, anon;
grant execute on function public.mkt_order_refund(uuid, text), public.mkt_chargeback_resolve(uuid, text, boolean), public.mkt_wallet_adjust(uuid, bigint, text, text, bigint) to authenticated;

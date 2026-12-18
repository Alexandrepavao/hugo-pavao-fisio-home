-- HP Chat · Sprint 02.7 — conciliação financeira com a fatura da Meta.
-- Reaproveita o financeiro existente (payables, finance_categories, cost_centers, can_finance, audit_row). NÃO cria financeiro paralelo.
-- Faturas importadas à mão (documento em bucket privado), motor de conciliação por mês, ajustes auditáveis, fechamento/reabertura com histórico,
-- e PROPOSTAS de lançamento de despesa (revisão humana; a conversão para contas a pagar fica DESLIGADA por padrão; nunca paga nem altera a DRE).
-- A fatura é um valor AGREGADO: nenhum valor individual de mensagem é marcado como "faturado". Valores em "micros" (R$ 1 = 1.000.000), inteiros.
-- Aditiva. Aplicar só no Dev (fsvtzowcwhvwtluwrhnb). Reversão: rollback-263.sql.

-- ---------------------------------------------------------------- permissão (única, para poder ser ajustada em um lugar só)
create or replace function private.chat_fin_ok() returns boolean language sql stable security definer set search_path = '' as $$ select private.mkt_admin() $$;
create or replace function private.chat_fin_manager() returns boolean language sql stable security definer set search_path = '' as $$ select private.has_org_role(array['manager']::public.app_role[]) $$;
create or replace function private.chat_append_only() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'registro histórico: não pode ser alterado nem apagado'; end $$;

-- ---------------------------------------------------------------- configuração
create table public.chat_recon_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  tolerance_micros bigint not null default 50000 check (tolerance_micros between 0 and 100000000),          -- R$ 0,05
  tolerance_pct numeric(6,3) not null default 0.500 check (tolerance_pct between 0 and 100),
  conversion_enabled boolean not null default false,                                                         -- converter proposta em conta a pagar: desligado por padrão
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now()
);
create trigger audit_chat_recon_settings after insert or update on public.chat_recon_settings for each row execute function private.audit_row('tolerance_micros','tolerance_pct','conversion_enabled');

-- ---------------------------------------------------------------- faturas
create table public.chat_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  billing_account text not null check (length(billing_account) between 1 and 60),
  invoice_number text not null check (invoice_number ~ '^[A-Za-z0-9._/-]{1,80}$'),
  period_from date not null, period_to date not null, competence date not null check (competence = date_trunc('month', competence)::date),
  issue_date date, due_date date,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  original_micros bigint not null check (original_micros >= 0), taxes_micros bigint not null default 0 check (taxes_micros >= 0),
  credits_micros bigint not null default 0 check (credits_micros >= 0), adjustments_micros bigint not null default 0, total_micros bigint not null check (total_micros >= 0),
  fx_rate numeric(18,8) not null default 1 check (fx_rate > 0 and fx_rate <= 1000), fx_source text check (fx_source is null or length(fx_source) <= 120), fx_date date,
  original_brl_micros bigint not null, taxes_brl_micros bigint not null, credits_brl_micros bigint not null, adjustments_brl_micros bigint not null,
  net_brl_micros bigint not null, total_brl_micros bigint not null,                       -- congelados na importação (mudar o câmbio depois não reescreve fatura antiga)
  document_path text unique, document_sha256 text check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'), document_name text check (document_name is null or length(document_name) <= 200),
  document_size bigint check (document_size is null or document_size between 1 and 10485760), document_mime text check (document_mime is null or length(document_mime) <= 100),
  source text not null default 'manual' check (source in ('manual','csv')), note text check (note is null or length(note) <= 500),
  imported_by uuid references auth.users(id) on delete set null, imported_at timestamptz not null default clock_timestamp(),
  check (period_from <= period_to), check (date_trunc('month', period_from) = date_trunc('month', period_to)),
  check (currency = 'BRL' or fx_source is not null)
);
create unique index chat_invoices_number on public.chat_invoices (org_id, lower(billing_account), lower(invoice_number));
create unique index chat_invoices_hash on public.chat_invoices (org_id, document_sha256) where document_sha256 is not null;
create index chat_invoices_comp on public.chat_invoices (org_id, competence);
create trigger audit_chat_invoices after insert or update or delete on public.chat_invoices for each row execute function private.audit_row('billing_account','invoice_number','competence','currency','total_micros','total_brl_micros','document_sha256','source');
create trigger chat_invoices_no_edit before update or delete on public.chat_invoices for each row execute function private.chat_append_only();        -- fatura importada não muda; erro → ajuste na conciliação

-- ---------------------------------------------------------------- conciliação mensal
create table public.chat_reconciliations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  period date not null check (period = date_trunc('month', period)::date),
  status text not null default 'aguardando_dados' check (status in ('aguardando_dados','estimado','classificado','conferido_analytics','aguardando_fatura','conciliado','parcialmente_conciliado','divergente','em_revisao')),
  review_flag boolean not null default false,
  closed_at timestamptz, closed_by uuid references auth.users(id) on delete set null, closed_note text check (closed_note is null or length(closed_note) <= 500), snapshot jsonb,
  reopened_count int not null default 0, updated_at timestamptz not null default now(),
  unique (org_id, period), check ((closed_at is null) = (snapshot is null))
);
create trigger audit_chat_reconciliations after insert or update on public.chat_reconciliations for each row execute function private.audit_row('status','review_flag','closed_at','closed_by','reopened_count');

create table public.chat_recon_adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  recon_id uuid not null references public.chat_reconciliations(id) on delete cascade,
  kind text not null check (kind in ('arredondamento','credito','imposto','cambio','taxa_meta','outro')),
  amount_micros bigint not null check (amount_micros <> 0 and abs(amount_micros) <= 100000000000),
  reason text not null check (length(reason) between 5 and 500),
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default clock_timestamp()
);
create trigger audit_chat_recon_adjustments after insert on public.chat_recon_adjustments for each row execute function private.audit_row('kind','amount_micros','reason');
create trigger chat_recon_adj_append_only before update or delete on public.chat_recon_adjustments for each row execute function private.chat_append_only();

create table public.chat_recon_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  recon_id uuid not null references public.chat_reconciliations(id) on delete cascade,
  event text not null check (event in ('aberta','fatura','ajuste','status','revisao','fechada','reaberta','proposta')),
  from_status text, to_status text, note text check (note is null or length(note) <= 500), details jsonb,
  by_user uuid references auth.users(id) on delete set null, at timestamptz not null default clock_timestamp()
);
create index chat_recon_events_idx on public.chat_recon_events (recon_id, at);
create trigger chat_recon_ev_append_only before update or delete on public.chat_recon_events for each row execute function private.chat_append_only();

-- ---------------------------------------------------------------- propostas de lançamento de despesa (rascunho humano; só vira conta a pagar por ação explícita)
create table public.chat_expense_proposals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.chat_invoices(id) on delete restrict,
  period date not null,
  supplier text not null default 'Meta Platforms', category_name text not null default 'Tecnologia e comunicação', subcategory_name text not null default 'WhatsApp Business API', business_line text not null default 'shared' check (business_line in ('physio','academy','shared','unclassified')),
  description text not null check (length(description) between 5 and 300),
  amount_cents bigint not null check (amount_cents > 0), due_date date,
  status text not null default 'rascunho' check (status in ('rascunho','aprovada','devolvida','descartada','convertida')),
  note text check (note is null or length(note) <= 500), reviewed_by uuid references auth.users(id) on delete set null, reviewed_at timestamptz,
  payable_ids uuid[] not null default '{}', converted_at timestamptz, converted_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default clock_timestamp(),
  unique (org_id, invoice_id)                                                          -- uma proposta por fatura: não duplica lançamento
);
create trigger audit_chat_expense_proposals after insert or update on public.chat_expense_proposals for each row execute function private.audit_row('status','amount_cents','supplier','category_name','reviewed_by','converted_by');
create table public.chat_expense_proposal_lines (
  proposal_id uuid not null references public.chat_expense_proposals(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete restrict,
  cost_center_name text not null check (length(cost_center_name) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0),
  primary key (proposal_id, unit_id)
);

alter table public.chat_recon_settings enable row level security; alter table public.chat_invoices enable row level security; alter table public.chat_reconciliations enable row level security;
alter table public.chat_recon_adjustments enable row level security; alter table public.chat_recon_events enable row level security; alter table public.chat_expense_proposals enable row level security; alter table public.chat_expense_proposal_lines enable row level security;
revoke all on public.chat_recon_settings, public.chat_invoices, public.chat_reconciliations, public.chat_recon_adjustments, public.chat_recon_events, public.chat_expense_proposals, public.chat_expense_proposal_lines from anon, authenticated, public;

-- ---------------------------------------------------------------- documentos: bucket PRIVADO, acesso temporário só para quem pode
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('chat-finance-docs', 'chat-finance-docs', false, 10485760, array['application/pdf','text/csv','image/png','image/jpeg'])
  on conflict (id) do nothing;
create policy chat_fin_docs_read on storage.objects for select to authenticated using (bucket_id = 'chat-finance-docs' and private.chat_fin_ok() and (storage.foldername(name))[1] = private.current_org()::text);
create policy chat_fin_docs_insert on storage.objects for insert to authenticated with check (bucket_id = 'chat-finance-docs' and private.chat_fin_ok() and (storage.foldername(name))[1] = private.current_org()::text);
-- quem usa o app não lê a tabela de faturas diretamente (só por função): a política consulta por esta função mínima, que devolve apenas verdadeiro/falso
create or replace function private.chat_doc_in_use(p_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_invoices i where i.document_path = p_path)
$$;
revoke all on function private.chat_doc_in_use(text) from public, anon;
grant execute on function private.chat_doc_in_use(text) to authenticated;
drop policy if exists chat_fin_docs_delete on storage.objects;
create policy chat_fin_docs_delete on storage.objects for delete to authenticated using (bucket_id = 'chat-finance-docs' and private.chat_fin_ok() and (storage.foldername(name))[1] = private.current_org()::text
  and not private.chat_doc_in_use(name));               -- documento já usado por uma fatura nunca é apagado

-- as políticas do bucket chamam esta função com o papel de quem pediu: ela precisa poder ser executada (devolve só verdadeiro/falso; os dados continuam protegidos)
grant execute on function private.chat_fin_ok() to authenticated;

-- ---------------------------------------------------------------- motor de conciliação
create or replace function private.chat_recon_settings_of(p_org uuid) returns table (tol_abs bigint, tol_pct numeric, conv boolean) language sql stable security definer set search_path = '' as $$
  select coalesce(s.tolerance_micros, 50000), coalesce(s.tolerance_pct, 0.5), coalesce(s.conversion_enabled, false) from (select 1) x left join public.chat_recon_settings s on s.org_id = p_org $$;

create or replace function private.chat_recon_row(p_org uuid, p_period date) returns public.chat_reconciliations language plpgsql security definer set search_path = '' as $$
declare r public.chat_reconciliations;
begin
  insert into public.chat_reconciliations (org_id, period) values (p_org, p_period) on conflict (org_id, period) do nothing;
  if found then insert into public.chat_recon_events (org_id, recon_id, event, to_status, by_user) select p_org, id, 'aberta', status, (select auth.uid()) from public.chat_reconciliations where org_id = p_org and period = p_period; end if;
  select * into r from public.chat_reconciliations where org_id = p_org and period = p_period for update;
  return r;
end $$;

-- cálculo do mês: valores internos × analytics da Meta × fatura(s). Mês fechado devolve o retrato gravado (histórico não muda).
create or replace function private.chat_recon_calc(p_org uuid, p_period date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text; v_t0 timestamptz; v_t1 timestamptz; v_days int := ((p_period + interval '1 month')::date - p_period); v_cur_month date;
  rec public.chat_reconciliations; s record; led record; win record; mt record; inv record; v_adj bigint; v_covered int; v_partial boolean;
  v_rem bigint; v_tol bigint; v_within boolean; v_status text; v_pending jsonb := '[]'::jsonb; v_meta_ok boolean; v_out jsonb;
begin
  select * into rec from public.chat_reconciliations where org_id = p_org and period = p_period;
  if rec.closed_at is not null then return rec.snapshot || jsonb_build_object('closed', true, 'closed_at', rec.closed_at, 'closed_note', rec.closed_note, 'review_flag', rec.review_flag); end if;
  select tz into v_tz from private.chat_billing(p_org); select * into s from private.chat_recon_settings_of(p_org);
  v_t0 := p_period::timestamp at time zone v_tz; v_t1 := (p_period + interval '1 month')::timestamp at time zone v_tz; v_cur_month := date_trunc('month', now() at time zone v_tz)::date;
  select count(*) filter (where level <> 'nao_cobrada') n, coalesce(sum(est_micros) filter (where est_done_at is not null and level <> 'nao_cobrada'), 0) est,
         coalesce(sum(cls_micros) filter (where cls_done_at is not null and level <> 'nao_cobrada'), 0) cls, count(*) filter (where cls_done_at is not null and level <> 'nao_cobrada') cls_n,
         coalesce(sum(amount_micros) filter (where level <> 'nao_cobrada'), 0) ref, count(*) filter (where level = 'desconhecido') unk
    into led from public.chat_message_cost where org_id = p_org and bucket_at >= v_t0 and bucket_at < v_t1;
  select count(*) n, case when count(*) = 0 then null else sum(cost_micros) end cost, coalesce(sum(volume), 0) vol, coalesce(bool_or(cost_micros is null), false) incomplete
    into mt from public.chat_meta_pricing where org_id = p_org and not simulated and start_at >= v_t0 and start_at < v_t1;
  select count(*) n, coalesce(sum(original_brl_micros), 0) orig, coalesce(sum(credits_brl_micros), 0) credits, coalesce(sum(adjustments_brl_micros), 0) adjs, coalesce(sum(net_brl_micros), 0) net,
         coalesce(sum(taxes_brl_micros), 0) taxes, coalesce(sum(total_brl_micros), 0) total, min(due_date) due, array_agg(invoice_number order by invoice_number) numbers
    into inv from public.chat_invoices where org_id = p_org and competence = p_period;
  select count(*) into v_covered from generate_series(0, v_days - 1) g(i) where exists (select 1 from public.chat_invoices i where i.org_id = p_org and i.competence = p_period and (p_period + g.i) between i.period_from and i.period_to);
  v_partial := inv.n > 0 and v_covered < v_days;
  -- janela da fatura: só as mensagens dos dias cobertos por ela (comparação do mesmo com o mesmo)
  select count(*) n, coalesce(sum(c.est_micros) filter (where c.est_done_at is not null), 0) est, coalesce(sum(c.amount_micros), 0) ref, count(*) filter (where c.level = 'desconhecido') unk
    into win from public.chat_message_cost c where c.org_id = p_org and c.level <> 'nao_cobrada' and c.bucket_at >= v_t0 and c.bucket_at < v_t1
     and exists (select 1 from public.chat_invoices i where i.org_id = p_org and i.competence = p_period and (c.bucket_at at time zone v_tz)::date between i.period_from and i.period_to);
  select coalesce(sum(a.amount_micros), 0) into v_adj from public.chat_recon_adjustments a where a.recon_id = rec.id;
  v_rem := case when inv.n > 0 then inv.net - (win.ref + v_adj) end;
  v_tol := case when inv.n > 0 then greatest(s.tol_abs, round(abs(inv.net) * s.tol_pct / 100)::bigint) else greatest(s.tol_abs, round(abs(led.est) * s.tol_pct / 100)::bigint) end;
  v_within := v_rem is not null and abs(v_rem) <= v_tol;
  v_meta_ok := mt.n > 0 and not mt.incomplete and abs(led.est - mt.cost) <= greatest(s.tol_abs, round(abs(mt.cost) * s.tol_pct / 100)::bigint);
  if inv.n > 0 then
    v_status := case when coalesce(rec.review_flag, false) then 'em_revisao' when v_within and v_partial then 'parcialmente_conciliado' when v_within then 'conciliado' when v_partial then 'parcialmente_conciliado' else 'divergente' end;
    if v_partial then v_pending := v_pending || to_jsonb(format('A fatura cobre %s de %s dias do mês.', v_covered, v_days)); end if;
    if win.unk > 0 then v_pending := v_pending || to_jsonb(format('%s mensagem(ns) com custo desconhecido no período da fatura.', win.unk)); end if;
    if not v_within then v_pending := v_pending || to_jsonb('Diferença acima da tolerância: confira as mensagens, registre um ajuste justificado ou coloque em revisão.'::text); end if;
  elsif coalesce(rec.review_flag, false) then v_status := 'em_revisao';
  elsif led.n = 0 and mt.n = 0 then v_status := 'aguardando_dados';
  elsif p_period < v_cur_month then v_status := 'aguardando_fatura'; v_pending := v_pending || to_jsonb('Mês encerrado sem fatura importada.'::text);
  elsif v_meta_ok then v_status := 'conferido_analytics';
  elsif led.n > 0 and led.cls_n = led.n then v_status := 'classificado';
  else v_status := 'estimado'; end if;
  if led.unk > 0 and inv.n = 0 then v_pending := v_pending || to_jsonb(format('%s mensagem(ns) com custo desconhecido neste mês.', led.unk)); end if;
  v_out := jsonb_build_object('period', p_period, 'status', v_status, 'closed', false, 'review_flag', coalesce(rec.review_flag, false), 'timezone', v_tz, 'currency', 'BRL',
    'ledger', jsonb_build_object('messages', led.n, 'estimate_micros', led.est, 'classified_micros', led.cls, 'classified_messages', led.cls_n, 'classified_coverage_pct', case when led.n > 0 then round(led.cls_n * 100.0 / led.n, 1) end, 'reference_micros', led.ref, 'unknown_messages', led.unk),
    'meta', jsonb_build_object('rows', mt.n, 'cost_micros', mt.cost, 'volume', mt.vol, 'incomplete', mt.incomplete),
    'invoices', jsonb_build_object('count', inv.n, 'numbers', coalesce(to_jsonb(inv.numbers), '[]'::jsonb), 'original_micros', inv.orig, 'credits_micros', inv.credits, 'adjustments_micros', inv.adjs, 'net_micros', inv.net, 'taxes_micros', inv.taxes, 'total_micros', inv.total,
      'covered_days', v_covered, 'days', v_days, 'partial', v_partial, 'due_date', inv.due),
    'window', jsonb_build_object('messages', win.n, 'estimate_micros', win.est, 'reference_micros', win.ref),
    'adjustments_micros', v_adj, 'remaining_micros', v_rem, 'tolerance_micros', v_tol, 'within_tolerance', v_within, 'pending', v_pending);
  return v_out;
end $$;

-- grava o estado calculado e o evento de mudança (todas as escritas passam por aqui)
create or replace function private.chat_recon_touch(p_org uuid, p_period date, p_event text, p_note text, p_details jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare rec public.chat_reconciliations; v jsonb; v_new text; v_old text;
begin
  rec := private.chat_recon_row(p_org, p_period); v_old := rec.status; v := private.chat_recon_calc(p_org, p_period); v_new := v ->> 'status';
  if v_new <> v_old and rec.closed_at is null then update public.chat_reconciliations set status = v_new, updated_at = now() where id = rec.id; end if;
  insert into public.chat_recon_events (org_id, recon_id, event, from_status, to_status, note, details, by_user) values (p_org, rec.id, p_event, v_old, v_new, left(p_note, 500), p_details, (select auth.uid()));
  return v;
end $$;

-- ---------------------------------------------------------------- configuração
create or replace function public.chat_recon_settings_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  if private.current_org() is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into s from private.chat_recon_settings_of(private.current_org());
  return jsonb_build_object('org_id', private.current_org(), 'tolerance_micros', s.tol_abs, 'tolerance_pct', s.tol_pct, 'conversion_enabled', s.conv, 'can_manage', private.chat_fin_manager());
end $$;
create or replace function public.chat_recon_settings_save(p_tolerance_micros bigint, p_tolerance_pct numeric, p_conversion boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_tolerance_micros is null or p_tolerance_micros < 0 or p_tolerance_micros > 100000000 or p_tolerance_pct is null or p_tolerance_pct < 0 or p_tolerance_pct > 100 then return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'Confira as tolerâncias.'); end if;
  if p_conversion is not null and not private.chat_fin_manager() and p_conversion is distinct from (select conv from private.chat_recon_settings_of(v_org)) then
    return jsonb_build_object('ok', false, 'reason', 'permissao', 'message', 'Só o gestor pode ligar ou desligar a conversão em conta a pagar.'); end if;
  insert into public.chat_recon_settings (org_id, tolerance_micros, tolerance_pct, conversion_enabled, updated_by) values (v_org, p_tolerance_micros, p_tolerance_pct, coalesce(p_conversion, false), (select auth.uid()))
    on conflict (org_id) do update set tolerance_micros = excluded.tolerance_micros, tolerance_pct = excluded.tolerance_pct, conversion_enabled = coalesce(p_conversion, public.chat_recon_settings.conversion_enabled), updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- faturas: verificação, importação, lista, acesso ao documento
create or replace function public.chat_invoice_check(p_account text, p_number text, p_sha256 text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); i public.chat_invoices;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into i from public.chat_invoices where org_id = v_org and ((lower(billing_account) = lower(btrim(coalesce(p_account, ''))) and lower(invoice_number) = lower(btrim(coalesce(p_number, '')))) or (p_sha256 is not null and document_sha256 = p_sha256)) limit 1;
  if i.id is null then return jsonb_build_object('duplicate', false); end if;
  return jsonb_build_object('duplicate', true, 'invoice_id', i.id, 'invoice_number', i.invoice_number, 'imported_at', i.imported_at, 'by', case when lower(i.invoice_number) = lower(btrim(p_number)) then 'numero' else 'documento' end);
end $$;

create or replace function public.chat_invoice_import(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_acc text := btrim(coalesce(p ->> 'account', '')); v_num text := btrim(coalesce(p ->> 'number', '')); v_cur text := upper(btrim(coalesce(p ->> 'currency', 'BRL')));
  v_from date; v_to date; v_issue date; v_due date; v_fxd date; v_fx numeric; v_o bigint; v_t bigint; v_c bigint; v_a bigint; v_tot bigint; v_doc jsonb := p -> 'document'; v_path text; v_sha text;
  v_comp date; v_id uuid; dup jsonb; v_calc jsonb; m numeric := 1000000;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  begin
    v_from := (p ->> 'period_from')::date; v_to := (p ->> 'period_to')::date; v_issue := nullif(p ->> 'issue_date', '')::date; v_due := nullif(p ->> 'due_date', '')::date; v_fxd := nullif(p ->> 'fx_date', '')::date;
    v_o := round((p ->> 'original')::numeric * m); v_t := round(coalesce(nullif(p ->> 'taxes', '')::numeric, 0) * m); v_c := round(coalesce(nullif(p ->> 'credits', '')::numeric, 0) * m);
    v_a := round(coalesce(nullif(p ->> 'adjustments', '')::numeric, 0) * m); v_tot := round((p ->> 'total')::numeric * m); v_fx := case when v_cur = 'BRL' then 1 else (p ->> 'fx_rate')::numeric end;
  exception when others then return jsonb_build_object('ok', false, 'reason', 'formato', 'message', 'Confira datas e valores (use ponto como separador decimal).'); end;
  if length(v_acc) not between 1 and 60 or v_num !~ '^[A-Za-z0-9._/-]{1,80}$' then return jsonb_build_object('ok', false, 'reason', 'identificacao', 'message', 'Informe a conta de cobrança e o número da fatura (letras, números e . _ / -).'); end if;
  if v_from is null or v_to is null or v_from > v_to or date_trunc('month', v_from) <> date_trunc('month', v_to) then return jsonb_build_object('ok', false, 'reason', 'periodo', 'message', 'O período da fatura precisa estar dentro de um único mês (separe faturas de meses diferentes).'); end if;
  if v_cur !~ '^[A-Z]{3}$' or (v_cur <> 'BRL' and (v_fx is null or v_fx <= 0 or v_fx > 1000 or coalesce(btrim(p ->> 'fx_source'), '') = '')) then return jsonb_build_object('ok', false, 'reason', 'cambio', 'message', 'Fatura em outra moeda precisa de câmbio e da fonte do câmbio.'); end if;
  if v_o < 0 or v_t < 0 or v_c < 0 or v_tot < 0 then return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'Valores não podem ser negativos (créditos entram como valor positivo; ajustes podem ter sinal).'); end if;
  if abs(v_tot - (v_o - v_c + v_a + v_t)) > 10000 then return jsonb_build_object('ok', false, 'reason', 'total', 'message', 'O total não confere com valor original − créditos + ajustes + impostos.', 'expected_micros', v_o - v_c + v_a + v_t); end if;
  v_path := nullif(v_doc ->> 'path', ''); v_sha := nullif(lower(v_doc ->> 'sha256'), '');
  if v_path is not null and (split_part(v_path, '/', 1) <> v_org::text or not exists (select 1 from storage.objects where bucket_id = 'chat-finance-docs' and name = v_path)) then return jsonb_build_object('ok', false, 'reason', 'documento', 'message', 'O documento não foi encontrado no armazenamento privado.'); end if;
  if v_sha is not null and v_sha !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'reason', 'documento', 'message', 'Documento inválido.'); end if;
  dup := public.chat_invoice_check(v_acc, v_num, v_sha);
  if (dup ->> 'duplicate')::boolean then return jsonb_build_object('ok', false, 'reason', 'duplicada', 'message', 'Esta fatura já foi importada (' || (dup ->> 'by') || ').', 'invoice_id', dup ->> 'invoice_id'); end if;
  v_comp := date_trunc('month', v_to)::date;
  insert into public.chat_invoices (org_id, billing_account, invoice_number, period_from, period_to, competence, issue_date, due_date, currency, original_micros, taxes_micros, credits_micros, adjustments_micros, total_micros,
      fx_rate, fx_source, fx_date, original_brl_micros, taxes_brl_micros, credits_brl_micros, adjustments_brl_micros, net_brl_micros, total_brl_micros,
      document_path, document_sha256, document_name, document_size, document_mime, source, note, imported_by)
    values (v_org, v_acc, v_num, v_from, v_to, v_comp, v_issue, v_due, v_cur, v_o, v_t, v_c, v_a, v_tot, v_fx, nullif(btrim(p ->> 'fx_source'), ''), v_fxd,
      round(v_o * v_fx), round(v_t * v_fx), round(v_c * v_fx), round(v_a * v_fx), round(v_o * v_fx) - round(v_c * v_fx) + round(v_a * v_fx), round(v_o * v_fx) + round(v_t * v_fx) - round(v_c * v_fx) + round(v_a * v_fx),
      v_path, v_sha, left(v_doc ->> 'name', 200), nullif(v_doc ->> 'size', '')::bigint, left(v_doc ->> 'mime', 100), case when p ->> 'source' = 'csv' then 'csv' else 'manual' end, left(nullif(p ->> 'note', ''), 500), v_me) returning id into v_id;
  v_calc := private.chat_recon_touch(v_org, v_comp, 'fatura', 'Fatura ' || v_num || ' importada', jsonb_build_object('invoice_id', v_id, 'number', v_num, 'total_brl_micros', round(v_o * v_fx) + round(v_t * v_fx) - round(v_c * v_fx) + round(v_a * v_fx)));
  return jsonb_build_object('ok', true, 'invoice_id', v_id, 'competence', v_comp, 'status', v_calc ->> 'status');
end $$;

create or replace function public.chat_invoice_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'account', i.billing_account, 'number', i.invoice_number, 'period_from', i.period_from, 'period_to', i.period_to, 'competence', i.competence, 'issue_date', i.issue_date, 'due_date', i.due_date,
      'currency', i.currency, 'original_micros', i.original_micros, 'taxes_micros', i.taxes_micros, 'credits_micros', i.credits_micros, 'adjustments_micros', i.adjustments_micros, 'total_micros', i.total_micros, 'fx_rate', i.fx_rate, 'fx_source', i.fx_source, 'fx_date', i.fx_date,
      'net_brl_micros', i.net_brl_micros, 'total_brl_micros', i.total_brl_micros, 'has_document', i.document_path is not null, 'document_name', i.document_name, 'source', i.source, 'note', i.note, 'imported_at', i.imported_at, 'by', ua.display_name,
      'proposal_status', (select p.status from public.chat_expense_proposals p where p.invoice_id = i.id)) order by i.competence desc, i.invoice_number)
    from public.chat_invoices i left join public.user_accounts ua on ua.user_id = i.imported_by where i.org_id = v_org), '[]'::jsonb);
end $$;

create or replace function public.chat_invoice_doc_access(p_invoice uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); i public.chat_invoices;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into i from public.chat_invoices where id = p_invoice and org_id = v_org;
  if i.id is null or i.document_path is null then return jsonb_build_object('ok', false, 'reason', 'sem_documento'); end if;
  insert into public.audit_log (org_id, actor_user_id, action, entity_type, entity_id, new_values) values (v_org, (select auth.uid()), 'document_view', 'chat_invoice', i.id, jsonb_build_object('number', i.invoice_number));
  return jsonb_build_object('ok', true, 'path', i.document_path, 'name', i.document_name, 'mime', i.document_mime);
end $$;

-- ---------------------------------------------------------------- conciliação: visão mensal, detalhe, ajustes, revisão, fechamento, reabertura
create or replace function public.chat_recon_overview(p_months int default 12) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_tz text; v_cur date; m date; v jsonb; out jsonb := '[]'::jsonb; rec public.chat_reconciliations; pr record;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select tz into v_tz from private.chat_billing(v_org); v_cur := date_trunc('month', now() at time zone v_tz)::date;
  for m in select (v_cur - make_interval(months => g.i))::date from generate_series(0, greatest(1, least(coalesce(p_months, 12), 36)) - 1) g(i) loop
    v := private.chat_recon_calc(v_org, m); select * into rec from public.chat_reconciliations where org_id = v_org and period = m;
    select count(*) n, string_agg(distinct p.status, ',') st into pr from public.chat_expense_proposals p where p.org_id = v_org and p.period = m;
    out := out || jsonb_build_object('period', m, 'status', v ->> 'status', 'closed', coalesce((v ->> 'closed')::boolean, false), 'estimate_micros', v -> 'ledger' -> 'estimate_micros', 'classified_micros', v -> 'ledger' -> 'classified_micros',
      'classified_coverage_pct', v -> 'ledger' -> 'classified_coverage_pct', 'meta_micros', v -> 'meta' -> 'cost_micros', 'invoice_count', v -> 'invoices' -> 'count', 'invoiced_net_micros', v -> 'invoices' -> 'net_micros', 'invoiced_total_micros', v -> 'invoices' -> 'total_micros',
      'taxes_micros', v -> 'invoices' -> 'taxes_micros', 'adjustments_micros', v -> 'adjustments_micros', 'remaining_micros', v -> 'remaining_micros', 'pending', v -> 'pending', 'proposal_status', pr.st, 'closed_at', rec.closed_at,
      'closed_by', (select ua.display_name from public.user_accounts ua where ua.user_id = rec.closed_by), 'reopened_count', coalesce(rec.reopened_count, 0));
  end loop;
  return out;
end $$;

create or replace function public.chat_recon_detail(p_period date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); rec public.chat_reconciliations; p date := date_trunc('month', p_period)::date;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into rec from public.chat_reconciliations where org_id = v_org and period = p;
  return jsonb_build_object('calc', private.chat_recon_calc(v_org, p),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'amount_micros', a.amount_micros, 'reason', a.reason, 'at', a.created_at, 'by', ua.display_name) order by a.created_at) from public.chat_recon_adjustments a left join public.user_accounts ua on ua.user_id = a.created_by where a.recon_id = rec.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'from', e.from_status, 'to', e.to_status, 'note', e.note, 'at', e.at, 'by', ua.display_name) order by e.at desc) from public.chat_recon_events e left join public.user_accounts ua on ua.user_id = e.by_user where e.recon_id = rec.id), '[]'::jsonb));
end $$;

create or replace function public.chat_recon_adjust(p_period date, p_kind text, p_amount_micros bigint, p_reason text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); p date := date_trunc('month', p_period)::date; rec public.chat_reconciliations; v jsonb;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  rec := private.chat_recon_row(v_org, p);
  if rec.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'fechado', 'message', 'O mês está fechado. Reabra com justificativa para ajustar.'); end if;
  if not exists (select 1 from public.chat_invoices where org_id = v_org and competence = p) then return jsonb_build_object('ok', false, 'reason', 'sem_fatura', 'message', 'Só é possível ajustar depois de importar a fatura do mês.'); end if;
  if p_kind not in ('arredondamento','credito','imposto','cambio','taxa_meta','outro') or p_amount_micros is null or p_amount_micros = 0 or abs(p_amount_micros) > 100000000000 or length(btrim(coalesce(p_reason, ''))) < 5 then
    return jsonb_build_object('ok', false, 'reason', 'dados', 'message', 'Informe o tipo, um valor diferente de zero e a justificativa (mínimo de 5 caracteres).'); end if;
  insert into public.chat_recon_adjustments (org_id, recon_id, kind, amount_micros, reason, created_by) values (v_org, rec.id, p_kind, p_amount_micros, btrim(p_reason), (select auth.uid()));
  v := private.chat_recon_touch(v_org, p, 'ajuste', btrim(p_reason), jsonb_build_object('kind', p_kind, 'amount_micros', p_amount_micros));
  return jsonb_build_object('ok', true, 'status', v ->> 'status', 'remaining_micros', v -> 'remaining_micros');
end $$;

create or replace function public.chat_recon_review(p_period date, p_on boolean, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); p date := date_trunc('month', p_period)::date; rec public.chat_reconciliations; v jsonb;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  rec := private.chat_recon_row(v_org, p);
  if rec.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'fechado', 'message', 'O mês está fechado.'); end if;
  update public.chat_reconciliations set review_flag = coalesce(p_on, false), updated_at = now() where id = rec.id;
  v := private.chat_recon_touch(v_org, p, 'revisao', p_note, jsonb_build_object('on', coalesce(p_on, false)));
  return jsonb_build_object('ok', true, 'status', v ->> 'status');
end $$;

create or replace function public.chat_recon_close(p_period date, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); p date := date_trunc('month', p_period)::date; rec public.chat_reconciliations; v jsonb; v_st text;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  rec := private.chat_recon_row(v_org, p);
  if rec.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'fechado', 'message', 'O mês já está fechado.'); end if;
  v := private.chat_recon_calc(v_org, p); v_st := v ->> 'status';
  if v_st = 'conciliado' then null;
  elsif v_st = 'divergente' and length(btrim(coalesce(p_note, ''))) >= 10 then null;                          -- fechar com diferença exige justificativa escrita
  else return jsonb_build_object('ok', false, 'reason', 'estado', 'status', v_st, 'message', case when v_st = 'divergente' then 'Para fechar com diferença, escreva a justificativa (mínimo de 10 caracteres).' else 'Só é possível fechar um mês conciliado (ou divergente, com justificativa).' end); end if;
  update public.chat_reconciliations set status = v_st, closed_at = now(), closed_by = (select auth.uid()), closed_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500), snapshot = v - 'closed', updated_at = now() where id = rec.id;
  insert into public.chat_recon_events (org_id, recon_id, event, from_status, to_status, note, details, by_user) values (v_org, rec.id, 'fechada', rec.status, v_st, left(p_note, 500), jsonb_build_object('remaining_micros', v -> 'remaining_micros', 'invoiced_total_micros', v -> 'invoices' -> 'total_micros'), (select auth.uid()));
  return jsonb_build_object('ok', true, 'status', v_st);
end $$;

create or replace function public.chat_recon_reopen(p_period date, p_reason text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); p date := date_trunc('month', p_period)::date; rec public.chat_reconciliations; v jsonb;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if not private.chat_fin_manager() then return jsonb_build_object('ok', false, 'reason', 'permissao', 'message', 'Só o gestor pode reabrir um mês fechado.'); end if;
  select * into rec from public.chat_reconciliations where org_id = v_org and period = p for update;
  if rec.id is null or rec.closed_at is null then return jsonb_build_object('ok', false, 'reason', 'aberto', 'message', 'O mês não está fechado.'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then return jsonb_build_object('ok', false, 'reason', 'justificativa', 'message', 'Explique o motivo da reabertura (mínimo de 10 caracteres).'); end if;
  insert into public.chat_recon_events (org_id, recon_id, event, from_status, to_status, note, details, by_user) values (v_org, rec.id, 'reaberta', rec.status, rec.status, left(btrim(p_reason), 500), jsonb_build_object('snapshot_before', rec.snapshot, 'closed_at', rec.closed_at), (select auth.uid()));
  update public.chat_reconciliations set closed_at = null, closed_by = null, closed_note = null, snapshot = null, reopened_count = reopened_count + 1, updated_at = now() where id = rec.id;
  v := private.chat_recon_touch(v_org, p, 'status', 'Recalculado após reabertura', null);
  return jsonb_build_object('ok', true, 'status', v ->> 'status');
end $$;

-- ---------------------------------------------------------------- propostas de lançamento de despesa
create or replace function private.chat_proposal_issues(p_org uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pr public.chat_expense_proposals; v jsonb := '[]'::jsonb; cat record; calc jsonb; n int; l record; s record;
begin
  select * into pr from public.chat_expense_proposals where id = p_id and org_id = p_org;
  if pr.id is null then return jsonb_build_array(jsonb_build_object('severity', 'bloqueante', 'code', 'inexistente', 'text', 'Proposta não encontrada.')); end if;
  select * into s from private.chat_recon_settings_of(p_org);
  select id, dre_classification into cat from public.finance_categories where org_id = p_org and name = pr.category_name and kind = 'expense' and active limit 1;
  if cat.id is null then v := v || jsonb_build_object('severity', 'bloqueante', 'code', 'categoria', 'text', format('A categoria “%s” não existe no plano de contas. Um gestor precisa criá-la (ação explícita) antes da conversão.', pr.category_name)); end if;
  if cat.id is not null and cat.dre_classification is null then v := v || jsonb_build_object('severity', 'aviso', 'code', 'dre', 'text', 'A categoria não tem classificação de DRE; a despesa ficaria em “não classificado”.'); end if;
  v := v || jsonb_build_object('severity', 'aviso', 'code', 'subcategoria', 'text', format('O plano de contas não tem subcategoria: “%s” será registrada na descrição.', pr.subcategory_name));
  select count(*) into n from public.chat_expense_proposal_lines where proposal_id = pr.id;
  if n = 0 then v := v || jsonb_build_object('severity', 'bloqueante', 'code', 'rateio', 'text', 'Sem consumo por unidade no período da fatura para ratear o valor.'); end if;
  if coalesce((select sum(amount_cents) from public.chat_expense_proposal_lines where proposal_id = pr.id), 0) <> pr.amount_cents then v := v || jsonb_build_object('severity', 'bloqueante', 'code', 'soma', 'text', 'A soma do rateio não bate com o valor da proposta.'); end if;
  for l in select pl.cost_center_name from public.chat_expense_proposal_lines pl where pl.proposal_id = pr.id and not exists (select 1 from public.cost_centers c where c.org_id = p_org and c.name = pl.cost_center_name and c.active) loop
    v := v || jsonb_build_object('severity', 'aviso', 'code', 'centro_de_custo', 'text', format('O centro de custo “%s” não existe; a conta a pagar ficaria sem centro de custo.', l.cost_center_name)); end loop;
  calc := private.chat_recon_calc(p_org, pr.period);
  if calc ->> 'status' <> 'conciliado' then v := v || jsonb_build_object('severity', 'bloqueante', 'code', 'conciliacao', 'text', format('O mês %s ainda não está conciliado (situação: %s).', to_char(pr.period, 'MM/YYYY'), calc ->> 'status')); end if;
  if not s.conv then v := v || jsonb_build_object('severity', 'bloqueante', 'code', 'conversao_desligada', 'text', 'A conversão em conta a pagar está desligada nas configurações.'); end if;
  return v;
end $$;

create or replace function public.chat_expense_proposal_build(p_invoice uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); i public.chat_invoices; pr public.chat_expense_proposals; v_cents bigint; v_id uuid; v_tz text; v_t0 timestamptz; v_t1 timestamptz; v_desc text; n int;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into i from public.chat_invoices where id = p_invoice and org_id = v_org;
  if i.id is null then return jsonb_build_object('ok', false, 'reason', 'fatura', 'message', 'Fatura não encontrada.'); end if;
  select * into pr from public.chat_expense_proposals where org_id = v_org and invoice_id = i.id for update;
  if pr.id is not null and pr.status in ('aprovada', 'convertida') then return jsonb_build_object('ok', false, 'reason', 'ja_existe', 'message', 'A proposta desta fatura já foi aprovada ou convertida.', 'proposal_id', pr.id); end if;
  v_cents := round(i.total_brl_micros / 10000.0)::bigint;
  if v_cents <= 0 then return jsonb_build_object('ok', false, 'reason', 'valor', 'message', 'A fatura tem valor zero: não há despesa para propor.'); end if;
  v_desc := left(format('WhatsApp Business API (Meta) — fatura %s — %s a %s', i.invoice_number, to_char(i.period_from, 'DD/MM/YYYY'), to_char(i.period_to, 'DD/MM/YYYY')), 300);
  if pr.id is null then
    insert into public.chat_expense_proposals (org_id, invoice_id, period, description, amount_cents, due_date, created_by) values (v_org, i.id, i.competence, v_desc, v_cents, i.due_date, (select auth.uid())) returning id into v_id;
  else
    v_id := pr.id; update public.chat_expense_proposals set description = v_desc, amount_cents = v_cents, due_date = i.due_date, status = 'rascunho', note = null, reviewed_by = null, reviewed_at = null where id = v_id;
    delete from public.chat_expense_proposal_lines where proposal_id = v_id;
  end if;
  select tz into v_tz from private.chat_billing(v_org); v_t0 := i.period_from::timestamp at time zone v_tz; v_t1 := (i.period_to + 1)::timestamp at time zone v_tz;
  -- rateio proporcional ao consumo da unidade na janela da fatura, em centavos exatos (a sobra vai para as maiores frações)
  with sh as (select c.unit_id, sum(coalesce(c.amount_micros, c.est_micros, 0)) w from public.chat_message_cost c where c.org_id = v_org and c.level <> 'nao_cobrada' and c.bucket_at >= v_t0 and c.bucket_at < v_t1 group by c.unit_id having sum(coalesce(c.amount_micros, c.est_micros, 0)) > 0),
       tot as (select sum(w) tw from sh), base as (select sh.unit_id, floor(v_cents::numeric * sh.w / tot.tw) fl, (v_cents::numeric * sh.w / tot.tw) - floor(v_cents::numeric * sh.w / tot.tw) fr from sh, tot),
       rem as (select v_cents - coalesce(sum(fl), 0) r from base), ranked as (select b.*, row_number() over (order by b.fr desc, b.unit_id) rn from base b)
  insert into public.chat_expense_proposal_lines (proposal_id, unit_id, cost_center_name, amount_cents)
    select v_id, r.unit_id, left('HP Chat · ' || u.name, 120), r.fl::bigint + case when r.rn <= (select rem.r from rem) then 1 else 0 end from ranked r join public.units u on u.id = r.unit_id
     where r.fl::bigint + case when r.rn <= (select rem.r from rem) then 1 else 0 end > 0;
  get diagnostics n = row_count;
  perform private.chat_recon_touch(v_org, i.competence, 'proposta', 'Proposta de lançamento preparada para a fatura ' || i.invoice_number, jsonb_build_object('proposal_id', v_id, 'amount_cents', v_cents, 'lines', n));
  return jsonb_build_object('ok', true, 'proposal_id', v_id, 'lines', n, 'amount_cents', v_cents);
end $$;

create or replace function public.chat_expense_proposals_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'invoice_id', p.invoice_id, 'invoice_number', i.invoice_number, 'period', p.period, 'supplier', p.supplier, 'category', p.category_name, 'subcategory', p.subcategory_name, 'business_line', p.business_line,
      'description', p.description, 'amount_cents', p.amount_cents, 'due_date', p.due_date, 'status', p.status, 'note', p.note, 'reviewed_at', p.reviewed_at, 'reviewer', ua.display_name, 'converted_at', p.converted_at, 'payables', cardinality(p.payable_ids),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('unit_id', l.unit_id, 'unit', u.name, 'cost_center', l.cost_center_name, 'amount_cents', l.amount_cents) order by u.name) from public.chat_expense_proposal_lines l join public.units u on u.id = l.unit_id where l.proposal_id = p.id), '[]'::jsonb),
      'issues', private.chat_proposal_issues(v_org, p.id)) order by p.period desc, i.invoice_number)
    from public.chat_expense_proposals p join public.chat_invoices i on i.id = p.invoice_id left join public.user_accounts ua on ua.user_id = p.reviewed_by where p.org_id = v_org), '[]'::jsonb);
end $$;

create or replace function public.chat_expense_proposal_review(p_id uuid, p_action text, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); pr public.chat_expense_proposals; v_new text;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into pr from public.chat_expense_proposals where id = p_id and org_id = v_org for update;
  if pr.id is null then return jsonb_build_object('ok', false, 'reason', 'inexistente', 'message', 'Proposta não encontrada.'); end if;
  if pr.status = 'convertida' then return jsonb_build_object('ok', false, 'reason', 'convertida', 'message', 'A proposta já foi convertida.'); end if;
  v_new := case p_action when 'aprovar' then 'aprovada' when 'devolver' then 'devolvida' when 'descartar' then 'descartada' else null end;
  if v_new is null then return jsonb_build_object('ok', false, 'reason', 'acao', 'message', 'Ação inválida.'); end if;
  if v_new in ('devolvida', 'descartada') and length(btrim(coalesce(p_note, ''))) < 5 then return jsonb_build_object('ok', false, 'reason', 'justificativa', 'message', 'Escreva o motivo (mínimo de 5 caracteres).'); end if;
  if v_new = 'aprovada' and exists (select 1 from jsonb_array_elements(private.chat_proposal_issues(v_org, p_id)) x where x ->> 'severity' = 'bloqueante' and x ->> 'code' in ('rateio','soma','inexistente')) then
    return jsonb_build_object('ok', false, 'reason', 'pendencias', 'message', 'Há pendências na proposta (rateio). Corrija antes de aprovar.'); end if;
  update public.chat_expense_proposals set status = v_new, note = left(nullif(btrim(coalesce(p_note, '')), ''), 500), reviewed_by = (select auth.uid()), reviewed_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'status', v_new);
end $$;

-- cria a categoria que falta no plano de contas: ação EXPLÍCITA e só do gestor (nunca feita sozinha)
create or replace function public.chat_expense_chart_ensure() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if not private.chat_fin_manager() then return jsonb_build_object('ok', false, 'reason', 'permissao', 'message', 'Só o gestor pode criar categorias no plano de contas.'); end if;
  select id into v_id from public.finance_categories where org_id = v_org and name = 'Tecnologia e comunicação' and kind = 'expense';
  if v_id is not null then return jsonb_build_object('ok', true, 'created', false); end if;
  -- SEM classificação na DRE de propósito: criar a categoria não pode mudar nenhum relatório existente. Quem decide como ela entra na DRE é o responsável financeiro (Configurações → Categorias).
  insert into public.finance_categories (org_id, name, kind) values (v_org, 'Tecnologia e comunicação', 'expense') returning id into v_id;
  insert into public.audit_log (org_id, actor_user_id, action, entity_type, entity_id, new_values) values (v_org, (select auth.uid()), 'insert', 'finance_category', v_id, jsonb_build_object('name', 'Tecnologia e comunicação', 'origem', 'hp_chat_conciliacao'));
  return jsonb_build_object('ok', true, 'created', true);
end $$;

-- converte a proposta aprovada em contas a pagar EM ABERTO (uma por unidade). Nunca paga, nunca toca o banco; a DRE só lê o que foi pago.
create or replace function public.chat_expense_proposal_convert(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); pr public.chat_expense_proposals; i public.chat_invoices; cat uuid; l record; ids uuid[] := '{}'; v_id uuid; v_cc uuid; v_due date; issues jsonb; s record;
begin
  if v_org is null or not private.chat_fin_ok() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into pr from public.chat_expense_proposals where id = p_id and org_id = v_org for update;                    -- trava a linha: duas chamadas não convertem duas vezes
  if pr.id is null then return jsonb_build_object('ok', false, 'reason', 'inexistente', 'message', 'Proposta não encontrada.'); end if;
  if pr.status = 'convertida' or cardinality(pr.payable_ids) > 0 then return jsonb_build_object('ok', false, 'reason', 'ja_convertida', 'message', 'Esta proposta já foi convertida.', 'payables', cardinality(pr.payable_ids)); end if;
  if pr.status <> 'aprovada' then return jsonb_build_object('ok', false, 'reason', 'nao_aprovada', 'message', 'A proposta precisa ser aprovada por uma pessoa antes da conversão.'); end if;
  select * into s from private.chat_recon_settings_of(v_org);
  if not s.conv then return jsonb_build_object('ok', false, 'reason', 'desligada', 'message', 'A conversão em conta a pagar está desligada nas configurações.'); end if;
  issues := private.chat_proposal_issues(v_org, p_id);
  if exists (select 1 from jsonb_array_elements(issues) x where x ->> 'severity' = 'bloqueante') then return jsonb_build_object('ok', false, 'reason', 'pendencias', 'message', 'Há pendências bloqueantes na proposta.', 'issues', issues); end if;
  for l in select unit_id from public.chat_expense_proposal_lines where proposal_id = p_id loop
    if not private.can_finance(l.unit_id) then return jsonb_build_object('ok', false, 'reason', 'permissao_unidade', 'message', 'Você não tem permissão financeira em todas as unidades do rateio.'); end if; end loop;
  select * into i from public.chat_invoices where id = pr.invoice_id;
  select id into cat from public.finance_categories where org_id = v_org and name = pr.category_name and kind = 'expense' and active limit 1;
  v_due := coalesce(pr.due_date, (pr.period + interval '1 month')::date + 30);
  for l in select pl.unit_id, pl.cost_center_name, pl.amount_cents, u.name uname from public.chat_expense_proposal_lines pl join public.units u on u.id = pl.unit_id where pl.proposal_id = p_id order by u.name loop
    select id into v_cc from public.cost_centers where org_id = v_org and name = l.cost_center_name and active limit 1;
    insert into public.payables (org_id, unit_id, category_id, cost_center_id, description, supplier, amount_cents, due_date, competence_month, status, business_line, created_by)
      values (v_org, l.unit_id, cat, v_cc, left(pr.description || ' — ' || pr.subcategory_name || ' — ' || l.uname, 300), pr.supplier, l.amount_cents, v_due, pr.period, 'open', pr.business_line, (select auth.uid())) returning id into v_id;
    ids := ids || v_id;
  end loop;
  update public.chat_expense_proposals set status = 'convertida', payable_ids = ids, converted_at = now(), converted_by = (select auth.uid()) where id = p_id;
  perform private.chat_recon_touch(v_org, pr.period, 'proposta', 'Proposta convertida em contas a pagar (em aberto)', jsonb_build_object('proposal_id', p_id, 'payables', cardinality(ids)));
  return jsonb_build_object('ok', true, 'payables', cardinality(ids), 'note', 'Contas criadas EM ABERTO. Nenhum pagamento foi feito e a DRE (regime de caixa) não mudou.');
end $$;

revoke all on function private.chat_fin_manager(), private.chat_append_only(), private.chat_recon_settings_of(uuid), private.chat_recon_row(uuid, date), private.chat_recon_calc(uuid, date), private.chat_recon_touch(uuid, date, text, text, jsonb), private.chat_proposal_issues(uuid, uuid) from public, anon, authenticated;
-- chat_fin_ok NÃO entra no revoke acima: as políticas do bucket a executam com o papel de quem pediu (só devolve verdadeiro/falso). Defeito achado no teste de rollback/reaplicação: o revoke final apagava o grant do início do arquivo.
revoke all on function private.chat_fin_ok() from public, anon;
grant execute on function private.chat_fin_ok() to authenticated;
revoke all on function public.chat_recon_settings_get(), public.chat_recon_settings_save(bigint, numeric, boolean), public.chat_invoice_check(text, text, text), public.chat_invoice_import(jsonb), public.chat_invoice_list(), public.chat_invoice_doc_access(uuid),
  public.chat_recon_overview(int), public.chat_recon_detail(date), public.chat_recon_adjust(date, text, bigint, text), public.chat_recon_review(date, boolean, text), public.chat_recon_close(date, text), public.chat_recon_reopen(date, text),
  public.chat_expense_proposal_build(uuid), public.chat_expense_proposals_list(), public.chat_expense_proposal_review(uuid, text, text), public.chat_expense_chart_ensure(), public.chat_expense_proposal_convert(uuid) from public, anon;
grant execute on function public.chat_recon_settings_get(), public.chat_recon_settings_save(bigint, numeric, boolean), public.chat_invoice_check(text, text, text), public.chat_invoice_import(jsonb), public.chat_invoice_list(), public.chat_invoice_doc_access(uuid),
  public.chat_recon_overview(int), public.chat_recon_detail(date), public.chat_recon_adjust(date, text, bigint, text), public.chat_recon_review(date, boolean, text), public.chat_recon_close(date, text), public.chat_recon_reopen(date, text),
  public.chat_expense_proposal_build(uuid), public.chat_expense_proposals_list(), public.chat_expense_proposal_review(uuid, text, text), public.chat_expense_chart_ensure(), public.chat_expense_proposal_convert(uuid) to authenticated;

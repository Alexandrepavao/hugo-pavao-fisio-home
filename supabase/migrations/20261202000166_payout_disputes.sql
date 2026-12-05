-- Portal do fisioterapeuta v2 (fase 2) — contestação de repasse.
-- O profissional contesta UM lançamento do próprio extrato (física: physio_payouts.professional_id = ele) com uma nota; a gestão financeira vê a fila, responde e encerra.
-- Não altera o lançamento, não estorna, não paga e não notifica ninguém por fora (nenhuma integração): é um registro rastreável (auditado) para a gestão agir pelo Financeiro.
-- Separado de support_tickets de propósito: aqueles chamados pertencem ao PACIENTE (ele os vê); contestação de repasse é assunto do profissional e da gestão.
-- Escrita só por função; leitura só por função; um pedido aberto por lançamento (repetir o envio não duplica: devolve o mesmo).

create table public.payout_disputes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  professional_id uuid not null references public.professionals(id) on delete restrict,
  payout_id uuid not null references public.physio_payouts(id) on delete restrict,
  note text not null check (length(btrim(note)) between 5 and 1000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  response text check (response is null or length(btrim(response)) between 1 and 1000),
  responded_by uuid references auth.users(id) on delete set null, resolved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  check ((status = 'resolved') = (resolved_at is not null))
);
create unique index payout_disputes_open_uq on public.payout_disputes (payout_id) where status = 'open';
create index payout_disputes_prof_idx on public.payout_disputes (professional_id, created_at desc);
alter table public.payout_disputes enable row level security;     -- sem política e sem GRANT: tudo por função (security definer)
revoke all on public.payout_disputes from public, anon, authenticated;
create trigger audit_payout_disputes after insert or update on public.payout_disputes for each row execute function private.audit_row('status', 'payout_id');

create or replace function public.prof_payout_dispute_open(p_payout uuid, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_prof uuid; v_id uuid;
begin
  select id into v_prof from public.professionals where user_id = v_uid and org_id = v_org and active;
  if v_prof is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  if not exists (select 1 from public.physio_payouts x where x.id = p_payout and x.org_id = v_org and x.professional_id = v_prof) then raise exception 'lançamento não encontrado entre os seus repasses'; end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'explique o motivo da contestação (mínimo de 5 caracteres)'; end if;
  select id into v_id from public.payout_disputes where payout_id = p_payout and status = 'open';
  if v_id is not null then return v_id; end if;      -- repetir o envio não duplica
  insert into public.payout_disputes (org_id, professional_id, payout_id, note, created_by) values (v_org, v_prof, p_payout, btrim(p_note), v_uid) returning id into v_id;
  return v_id;
end $$;

create or replace function public.prof_payout_disputes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_prof uuid;
begin
  select id into v_prof from public.professionals where user_id = v_uid and org_id = v_org and active;
  if v_prof is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'payout_id', d.payout_id, 'note', d.note, 'status', d.status, 'response', d.response, 'created_at', d.created_at, 'resolved_at', d.resolved_at) order by d.created_at desc)
                     from public.payout_disputes d where d.professional_id = v_prof and d.org_id = v_org), '[]'::jsonb);
end $$;

create or replace function public.payout_disputes_admin(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.has_role_any(array['manager', 'ops_admin', 'finance']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'professional', pr.display_name, 'payout_id', d.payout_id, 'amount_cents', x.amount_cents, 'kind', x.kind, 'payout_status', x.status,
                     'note', d.note, 'status', d.status, 'response', d.response, 'created_at', d.created_at, 'resolved_at', d.resolved_at) order by (d.status = 'open') desc, d.created_at desc)
                     from public.payout_disputes d join public.professionals pr on pr.id = d.professional_id join public.physio_payouts x on x.id = d.payout_id
                    where d.org_id = v_org and (p_status is null or d.status = p_status)), '[]'::jsonb);
end $$;

create or replace function public.payout_dispute_resolve(p_id uuid, p_response text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.has_role_any(array['manager', 'ops_admin', 'finance']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_response, ''))) < 1 then raise exception 'escreva a resposta ao profissional'; end if;
  update public.payout_disputes set status = 'resolved', response = btrim(p_response), responded_by = (select auth.uid()), resolved_at = now() where id = p_id and org_id = v_org and status = 'open';
  if not found then raise exception 'contestação não encontrada ou já encerrada'; end if;
end $$;

revoke all on function public.prof_payout_dispute_open(uuid, text), public.prof_payout_disputes(), public.payout_disputes_admin(text), public.payout_dispute_resolve(uuid, text) from public, anon;
grant execute on function public.prof_payout_dispute_open(uuid, text), public.prof_payout_disputes(), public.payout_disputes_admin(text), public.payout_dispute_resolve(uuid, text) to authenticated;

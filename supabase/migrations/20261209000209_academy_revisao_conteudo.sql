-- HP Academy — revisão do conteúdo antes da gravação: os gestores leem as aulas no painel e registram sugestões. Somente acréscimos; nada é mostrado a alunos.
-- O TEXTO das aulas não fica no repositório (que é público): é carregado por supabase/tools/academy-revisao.mjs, a partir de uma pasta local.

create table public.academy_review_docs (
  org_id uuid not null references public.organizations(id) on delete restrict,
  code text not null check (code ~ '^[A-Za-z0-9._-]{2,60}$'),
  track text not null check (track in ('care', 'gestao')),
  module smallint not null check (module between 0 and 7),            -- 0 = diagnóstico, projeto final e modelos
  position smallint not null,
  module_title text not null default '',
  title text not null,
  objective text not null default '',
  tabs jsonb not null check (jsonb_typeof(tabs) = 'array'),           -- [[nome da aba, HTML]]
  updated_at timestamptz not null default now(),
  primary key (org_id, code)
);
alter table public.academy_review_docs enable row level security;
revoke all on public.academy_review_docs from public, anon, authenticated;
grant select on public.academy_review_docs to authenticated;           -- escrita só pelo carregador (administrador do banco)
create policy academy_review_docs_read on public.academy_review_docs for select to authenticated
  using (private.in_org(org_id) and private.has_org_role(array['manager', 'ops_admin']::public.app_role[]));

create table public.academy_review_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  doc_code text not null,
  tab text not null check (length(tab) between 1 and 40),
  body text not null check (length(btrim(body)) between 3 and 4000),
  author_user_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by_name text,
  foreign key (org_id, doc_code) references public.academy_review_docs(org_id, code) on delete restrict
);
create index academy_review_notes_doc_idx on public.academy_review_notes (org_id, doc_code, created_at);
alter table public.academy_review_notes enable row level security;
revoke all on public.academy_review_notes from public, anon, authenticated;
grant select on public.academy_review_notes to authenticated;          -- escrita só por função
create policy academy_review_notes_read on public.academy_review_notes for select to authenticated
  using (private.in_org(org_id) and private.has_org_role(array['manager', 'ops_admin']::public.app_role[]));
create trigger audit_academy_review_notes after insert or update on public.academy_review_notes for each row execute function private.audit_row('doc_code', 'tab', 'done_at');

create or replace function public.academy_review_note_add(p_code text, p_tab text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid; v_nome text;
begin
  if not private.has_org_role(array['manager', 'ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_body, ''))) < 3 then raise exception 'escreva a sugestão'; end if;
  if length(p_body) > 4000 then raise exception 'sugestão muito longa (máximo de 4000 caracteres)'; end if;
  if not exists (select 1 from public.academy_review_docs d where d.org_id = v_org and d.code = p_code) then raise exception 'aula não encontrada'; end if;
  select coalesce(nullif(btrim(ua.display_name), ''), 'Gestor') into v_nome from public.user_accounts ua where ua.user_id = (select auth.uid());
  insert into public.academy_review_notes (org_id, doc_code, tab, body, author_user_id, author_name)
    values (v_org, p_code, left(coalesce(nullif(btrim(p_tab), ''), 'Geral'), 40), btrim(p_body), (select auth.uid()), coalesce(v_nome, 'Gestor')) returning id into v_id;
  return v_id;
end $$;

create or replace function public.academy_review_note_done(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_nome text;
begin
  if not private.has_org_role(array['manager', 'ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  select coalesce(nullif(btrim(ua.display_name), ''), 'Gestor') into v_nome from public.user_accounts ua where ua.user_id = (select auth.uid());
  update public.academy_review_notes set done_at = case when p_done then now() end, done_by_name = case when p_done then v_nome end where id = p_id and org_id = v_org;
  if not found then raise exception 'sugestão não encontrada'; end if;
end $$;

revoke all on function public.academy_review_note_add(text, text, text), public.academy_review_note_done(uuid, boolean) from public, anon;
grant execute on function public.academy_review_note_add(text, text, text), public.academy_review_note_done(uuid, boolean) to authenticated;

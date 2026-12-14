-- HP Group Academy — acesso por produto (Clínica, Gestão, Acompanhamento), vitrine pública, posição do vídeo, "Minha clínica", acompanhamento e interesse no CRM.
-- Somente acréscimos sobre a Academy que já existe (cursos, aulas, matrícula por curso, compra que libera, progresso, avaliações). Nada é cobrado nem publicado por esta migration.

-- ------------------------------------------------------------------ apresentação do curso e área do produto
alter table public.courses
  add column area text check (area is null or area in ('clinica', 'gestao')),
  add column tagline text check (tagline is null or length(tagline) <= 160),
  add column instructor text check (instructor is null or length(instructor) <= 120),
  add column cover_path text check (cover_path is null or cover_path ~ '^[0-9a-f-]{36}/'),
  add column landing boolean not null default false,      -- aparece na página pública (só se publicado e com área)
  add column position int not null default 0;
alter table public.products add column academy_area text check (academy_area is null or academy_area in ('clinica', 'gestao', 'acompanhamento'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('academy-covers', 'academy-covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy academy_cover_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'academy-covers' and private.can_manage_courses() and exists (select 1 from public.courses c where c.id = private.storage_uuid(name) and c.org_id = private.current_org()));
create policy academy_cover_delete on storage.objects for delete to authenticated
  using (bucket_id = 'academy-covers' and private.can_manage_courses() and exists (select 1 from public.courses c where c.id = private.storage_uuid(name) and c.org_id = private.current_org()));

-- ------------------------------------------------------------------ direito de acesso por produto
create table public.academy_access (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  person_id uuid not null references public.people(id) on delete cascade,
  area text not null check (area in ('clinica', 'gestao', 'acompanhamento')),
  source text not null check (source in ('purchase', 'manual')),
  source_ref uuid,
  valid_from timestamptz not null default now(), valid_until timestamptz,
  suspended_at timestamptz, suspended_reason text,
  revoked_at timestamptz, revoked_reason text,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (valid_until is null or valid_until > valid_from)
);
create unique index academy_access_active_uq on public.academy_access (person_id, area, source, coalesce(source_ref, '00000000-0000-0000-0000-000000000000'::uuid)) where revoked_at is null;
create index academy_access_person_idx on public.academy_access (person_id);
alter table public.academy_access enable row level security;
revoke all on public.academy_access from public, anon, authenticated;
grant select on public.academy_access to authenticated;             -- escrita só por função
create policy academy_access_read on public.academy_access for select to authenticated
  using (private.in_org(org_id) and (person_id = private.current_person() or private.has_org_role(array['manager', 'ops_admin']::public.app_role[])));
create trigger audit_academy_access after insert or update on public.academy_access for each row execute function private.audit_row('area', 'source', 'valid_until', 'suspended_at', 'revoked_at');

create or replace function private.has_academy_area(p_area text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.academy_access a where a.person_id = private.current_person() and a.area = p_area
                    and a.revoked_at is null and a.suspended_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()))
$$;

-- acesso ao curso = matrícula do curso (como antes) OU produto ativo da área do curso
create or replace function private.has_course_access(p_course uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.entitlements e join public.courses c on c.id = e.course_id and c.status = 'published'
                  where e.course_id = p_course and e.person_id = private.current_person() and e.revoked_at is null
                    and e.valid_from <= now() and (e.valid_until is null or e.valid_until > now()))
      or exists (select 1 from public.courses c where c.id = p_course and c.status = 'published' and c.area is not null and private.has_academy_area(c.area))
$$;

-- "tem a área": pelo produto ou por matrícula em algum curso publicado dela
create or replace function private.has_academy_track(p_area text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_academy_area(p_area) or exists (select 1 from public.courses c where c.area = p_area and c.status = 'published' and private.has_course_access(c.id))
$$;
grant execute on function private.has_academy_area(text), private.has_academy_track(text), private.has_course_access(uuid) to authenticated;

create or replace function public.academy_grant(p_person uuid, p_area text, p_valid_until timestamptz, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid;
begin
  if not private.has_org_role(array['manager', 'ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_area not in ('clinica', 'gestao', 'acompanhamento') then raise exception 'produto inválido'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'informe o motivo da liberação'; end if;
  if p_valid_until is not null and p_valid_until <= now() then raise exception 'a validade precisa ser uma data futura'; end if;
  if not exists (select 1 from public.people where id = p_person and org_id = v_org and merged_into_id is null) then raise exception 'pessoa inválida'; end if;
  insert into public.academy_access (org_id, person_id, area, source, valid_until, granted_by) values (v_org, p_person, p_area, 'manual', p_valid_until, (select auth.uid()))
    on conflict (person_id, area, source, coalesce(source_ref, '00000000-0000-0000-0000-000000000000'::uuid)) where revoked_at is null
    do update set valid_until = excluded.valid_until, suspended_at = null, suspended_reason = null, granted_by = excluded.granted_by
    returning id into v_id;
  insert into public.audit_log (org_id, actor_user_id, action, entity_type, entity_id, changed_columns) values (v_org, (select auth.uid()), 'academy_grant', 'academy_access', v_id::text, array['reason:' || btrim(p_reason)]);
  return v_id;
end $$;

create or replace function public.academy_access_change(p_id uuid, p_action text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if not private.has_org_role(array['manager', 'ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_action not in ('suspend', 'resume', 'revoke') then raise exception 'ação inválida'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'informe o motivo'; end if;
  update public.academy_access set
      suspended_at = case p_action when 'suspend' then coalesce(suspended_at, now()) when 'resume' then null else suspended_at end,
      suspended_reason = case p_action when 'suspend' then btrim(p_reason) when 'resume' then null else suspended_reason end,
      revoked_at = case when p_action = 'revoke' then now() else revoked_at end,
      revoked_reason = case when p_action = 'revoke' then btrim(p_reason) else revoked_reason end
    where id = p_id and org_id = v_org and revoked_at is null;
  if not found then raise exception 'acesso não encontrado ou já revogado'; end if;
  insert into public.audit_log (org_id, actor_user_id, action, entity_type, entity_id, changed_columns) values (v_org, (select auth.uid()), 'academy_' || p_action, 'academy_access', p_id::text, array['reason:' || btrim(p_reason)]);
end $$;

-- situação da própria pessoa (quem chama nunca escolhe a pessoa)
create or replace function public.academy_my_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_person uuid := private.current_person(); v_areas jsonb; v_courses int; v_state text; v_expired boolean;
begin
  if v_person is null then return jsonb_build_object('state', 'none', 'areas', '[]'::jsonb, 'courses', 0, 'person', null); end if;
  select coalesce(jsonb_agg(jsonb_build_object('area', x.area, 'status', x.status, 'valid_until', x.valid_until) order by x.area), '[]'::jsonb) into v_areas
  from (
    select distinct on (a.area) a.area, a.valid_until,
      case when a.revoked_at is not null then 'revoked' when a.suspended_at is not null then 'suspended'
           when a.valid_until is not null and a.valid_until <= now() then 'expired' when a.valid_from > now() then 'scheduled' else 'active' end as status
    from public.academy_access a where a.person_id = v_person
    order by a.area, (a.revoked_at is null and a.suspended_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now())) desc, (a.revoked_at is null) desc, a.created_at desc
  ) x;
  select count(*) into v_courses from public.courses c where c.status = 'published' and private.has_course_access(c.id);
  v_expired := exists (select 1 from public.entitlements e where e.person_id = v_person and e.revoked_at is null and e.valid_until is not null and e.valid_until <= now());
  v_state := case
    when v_courses > 0 or exists (select 1 from jsonb_array_elements(v_areas) e where e ->> 'status' = 'active') then 'active'
    when exists (select 1 from jsonb_array_elements(v_areas) e where e ->> 'status' = 'suspended') then 'suspended'
    when v_expired or exists (select 1 from jsonb_array_elements(v_areas) e where e ->> 'status' = 'expired') then 'expired'
    else 'none' end;
  return jsonb_build_object('state', v_state, 'areas', v_areas, 'courses', v_courses, 'person', v_person);
end $$;

-- compra confirmada: além da matrícula por curso, concede o produto (mensal estende a validade a cada pagamento da mesma venda)
create or replace function private.h_access_on_payment(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.domain_events; pay public.payments; s public.sales; it record; v_full boolean; v_until timestamptz;
begin
  select * into e from public.domain_events where id = p_event;
  select * into pay from public.payments where id = e.aggregate_id;
  if pay.kind <> 'payment' then return; end if;
  select s2.* into s from public.sales s2 join public.receivables r on r.sale_id = s2.id where r.id = pay.receivable_id;
  v_full := not exists (select 1 from public.receivables r where r.sale_id = s.id and r.status <> 'paid' and r.status <> 'cancelled');
  for it in select c.id as course_id, p.access_rule, p.validity_days from public.sale_items si join public.products p on p.id = si.product_id join public.courses c on c.product_id = p.id and c.status = 'published' where si.sale_id = s.id loop
    if it.access_rule = 'on_first_payment' or v_full then
      insert into public.entitlements (org_id, person_id, course_id, source, source_ref, valid_until)
        values (s.org_id, s.person_id, it.course_id, 'purchase', s.id, case when it.validity_days is not null then now() + make_interval(days => it.validity_days) end) on conflict do nothing;
    end if;
  end loop;
  for it in select distinct p.academy_area as area, p.access_rule, p.validity_days, p.recurrence from public.sale_items si join public.products p on p.id = si.product_id where si.sale_id = s.id and p.academy_area is not null loop
    if it.access_rule = 'on_first_payment' or v_full then
      v_until := case when it.validity_days is not null then now() + make_interval(days => it.validity_days) when it.recurrence = 'monthly' then now() + interval '31 days' end;
      insert into public.academy_access (org_id, person_id, area, source, source_ref, valid_until) values (s.org_id, s.person_id, it.area, 'purchase', s.id, v_until)
        on conflict (person_id, area, source, coalesce(source_ref, '00000000-0000-0000-0000-000000000000'::uuid)) where revoked_at is null
        do update set valid_until = case when it.recurrence = 'monthly' then greatest(public.academy_access.valid_until, excluded.valid_until) else public.academy_access.valid_until end;
    end if;
  end loop;
end $$;

create or replace function private.h_access_revoke(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.domain_events; v_sale uuid; v_net bigint;
begin
  select * into e from public.domain_events where id = p_event;
  if e.type = 'sale.cancelled' then v_sale := e.aggregate_id;
  else select r.sale_id into v_sale from public.payments p join public.receivables r on r.id = p.receivable_id where p.id = e.aggregate_id; end if;
  select coalesce(sum(private.receivable_net(r.id)), 0) into v_net from public.receivables r where r.sale_id = v_sale;
  if v_net <= 0 then
    update public.entitlements set revoked_at = now(), revoked_reason = 'estorno ou cancelamento da compra' where source = 'purchase' and source_ref = v_sale and revoked_at is null;
    update public.academy_access set revoked_at = now(), revoked_reason = 'estorno ou cancelamento da compra' where source = 'purchase' and source_ref = v_sale and revoked_at is null;
  end if;
end $$;

-- ------------------------------------------------------------------ posição do vídeo (separada da conclusão)
alter table public.lesson_progress add column position_seconds int not null default 0 check (position_seconds >= 0);

create or replace function public.lesson_position(p_lesson uuid, p_seconds int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lessons; v_person uuid := private.current_person();
begin
  select * into l from public.lessons where id = p_lesson and published;
  if not found or v_person is null or not private.has_course_access(l.course_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  insert into public.lesson_progress (person_id, lesson_id, course_id, org_id, position_seconds) values (v_person, p_lesson, l.course_id, l.org_id, greatest(coalesce(p_seconds, 0), 0))
    on conflict (person_id, lesson_id) do update set position_seconds = case when p_seconds is null then public.lesson_progress.position_seconds else greatest(p_seconds, 0) end, last_viewed_at = now();   -- greatest() ignora nulo: sem o case, reabrir zerava
end $$;

-- ------------------------------------------------------------------ Minha clínica (etapas e tarefas; execução separada das aulas)
create table public.academy_clinic_steps (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  position int not null default 0, title text not null check (length(btrim(title)) between 2 and 120), objective text check (objective is null or length(objective) <= 300),
  course_id uuid references public.courses(id) on delete set null, published boolean not null default false, created_at timestamptz not null default now()
);
create table public.academy_clinic_tasks (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  step_id uuid not null references public.academy_clinic_steps(id) on delete cascade,
  position int not null default 0, title text not null check (length(btrim(title)) between 2 and 200)
);
create table public.academy_clinic_done (
  person_id uuid not null references public.people(id) on delete cascade,
  task_id uuid not null references public.academy_clinic_tasks(id) on delete cascade,
  done_at timestamptz not null default now(), primary key (person_id, task_id)
);
alter table public.academy_clinic_steps enable row level security;
alter table public.academy_clinic_tasks enable row level security;
alter table public.academy_clinic_done enable row level security;
revoke all on public.academy_clinic_steps, public.academy_clinic_tasks, public.academy_clinic_done from public, anon, authenticated;
grant select, insert, update, delete on public.academy_clinic_steps, public.academy_clinic_tasks to authenticated;
grant select on public.academy_clinic_done to authenticated;
create policy clinic_steps_read on public.academy_clinic_steps for select to authenticated using (private.in_org(org_id) and (private.can_manage_courses() or (published and private.has_academy_track('gestao'))));
create policy clinic_steps_write on public.academy_clinic_steps for all to authenticated using (private.in_org(org_id) and private.can_manage_courses()) with check (private.in_org(org_id) and private.can_manage_courses());
create policy clinic_tasks_read on public.academy_clinic_tasks for select to authenticated using (private.in_org(org_id) and (private.can_manage_courses()
  or (private.has_academy_track('gestao') and exists (select 1 from public.academy_clinic_steps s where s.id = step_id and s.published))));
create policy clinic_tasks_write on public.academy_clinic_tasks for all to authenticated using (private.in_org(org_id) and private.can_manage_courses())
  with check (private.in_org(org_id) and private.can_manage_courses() and exists (select 1 from public.academy_clinic_steps s where s.id = step_id and s.org_id = academy_clinic_tasks.org_id));
create policy clinic_done_read on public.academy_clinic_done for select to authenticated using (person_id = private.current_person());

create or replace function public.academy_clinic_set(p_task uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_person uuid := private.current_person();
begin
  if v_person is null or not private.has_academy_track('gestao')
     or not exists (select 1 from public.academy_clinic_tasks t join public.academy_clinic_steps s on s.id = t.step_id and s.published where t.id = p_task and t.org_id = private.current_org())
  then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_done then insert into public.academy_clinic_done (person_id, task_id) values (v_person, p_task) on conflict do nothing;
  else delete from public.academy_clinic_done where person_id = v_person and task_id = p_task; end if;
end $$;

-- ponto de partida em RASCUNHO (o aluno não vê até a HP revisar e publicar), como foi feito com as trilhas
with o as (select id from public.organizations where slug = 'hp-group'),
s as (
  insert into public.academy_clinic_steps (org_id, position, title, objective)
  select o.id, v.pos, v.title, v.objective from o, (values
    (1, 'Planejamento', 'Definir o que a clínica oferece e para quem.'),
    (2, 'Posicionamento', 'Explicar com clareza por que escolher você.'),
    (3, 'Finanças e preço', 'Saber quanto custa operar e quanto cobrar.'),
    (4, 'Captação', 'Ter um processo de contato e acompanhamento.'),
    (5, 'Processos e operação', 'Padronizar as rotinas da clínica.')) as v(pos, title, objective)
  returning id, org_id, position
)
insert into public.academy_clinic_tasks (org_id, step_id, position, title)
select s.org_id, s.id, v.pos, v.title from s join (values
  (1, 1, 'Escrever a proposta em uma página'), (1, 2, 'Listar os serviços iniciais'), (1, 3, 'Definir o público principal'),
  (2, 1, 'Descrever o diferencial'), (2, 2, 'Revisar a comunicação'),
  (3, 1, 'Levantar os custos fixos'), (3, 2, 'Calcular a hora clínica'), (3, 3, 'Definir os pacotes'),
  (4, 1, 'Desenhar o funil de contato'), (4, 2, 'Definir as mensagens padrão'),
  (5, 1, 'Mapear a rotina da semana'), (5, 2, 'Listar o que precisa de responsável')) as v(step, pos, title) on v.step = s.position;

-- ------------------------------------------------------------------ Acompanhamento de Gestão (só o que a HP cadastrar)
create table public.academy_mentoring_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  person_id uuid references public.people(id) on delete cascade,           -- nulo = todos que têm o acompanhamento
  title text not null check (length(btrim(title)) between 2 and 160), details text check (details is null or length(details) <= 2000),
  scheduled_at timestamptz, link text check (link is null or link ~ '^https://'), published boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.academy_mentoring_items enable row level security;
revoke all on public.academy_mentoring_items from public, anon, authenticated;
grant select, insert, update, delete on public.academy_mentoring_items to authenticated;
create policy mentoring_read on public.academy_mentoring_items for select to authenticated using (private.in_org(org_id) and (private.has_org_role(array['manager', 'ops_admin']::public.app_role[])
  or (published and private.has_academy_area('acompanhamento') and (person_id is null or person_id = private.current_person()))));
create policy mentoring_write on public.academy_mentoring_items for all to authenticated
  using (private.in_org(org_id) and private.has_org_role(array['manager', 'ops_admin']::public.app_role[]))
  with check (private.in_org(org_id) and private.has_org_role(array['manager', 'ops_admin']::public.app_role[])
    and (person_id is null or exists (select 1 from public.people p where p.id = person_id and p.org_id = academy_mentoring_items.org_id)));

-- ------------------------------------------------------------------ vitrine pública (só curso publicado E marcado para a página; sem conteúdo de aula)
create or replace function public.academy_showcase() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'title', c.title, 'area', c.area, 'tagline', c.tagline, 'cover_path', c.cover_path, 'instructor', c.instructor,
      'modules', (select count(*) from public.course_modules m where m.course_id = c.id),
      'lessons', (select count(*) from public.lessons l where l.course_id = c.id and l.published)) order by c.position, c.title), '[]'::jsonb)
  from public.courses c join public.organizations o on o.id = c.org_id and o.slug = 'hp-group'
  where c.status = 'published' and c.landing and c.area is not null
$$;

-- ------------------------------------------------------------------ interesse (página pública) → CRM, sem conceder matrícula
create table public.academy_interests (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  person_id uuid not null references public.people(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  full_name text not null, email text not null, phone text not null,
  interest text not null check (interest in ('clinica', 'gestao', 'ambas')),
  professional_status text not null check (professional_status in ('autonomo', 'contratado', 'dono_clinica', 'estudante')),
  hp_relation text not null check (hp_relation in ('nao_parceiro', 'parceiro', 'ex_parceiro')),
  clinic_status text not null check (clinic_status in ('pretendo', 'planejando', 'tenho', 'nao_se_aplica')),
  consent_version text not null, consent_at timestamptz not null default now(),
  origin_path text, referrer text, utm jsonb not null default '{}', dedupe_key text not null, ip_hash text,
  created_at timestamptz not null default now(), unique (org_id, dedupe_key)
);
alter table public.academy_interests enable row level security;
revoke all on public.academy_interests from public, anon, authenticated;
grant select on public.academy_interests to authenticated;
create policy academy_interests_read on public.academy_interests for select to authenticated
  using (private.in_org(org_id) and private.has_org_role(array['manager', 'ops_admin']::public.app_role[]));

create or replace function public.academy_interest(
  p_name text, p_email text, p_phone text, p_interest text, p_professional text, p_relation text, p_clinic text, p_consent_version text,
  p_origin_path text default null, p_referrer text default null, p_utm jsonb default '{}', p_honeypot text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_unit uuid; v_name text; v_email text; v_phone text; v_key text; v_ip text; v_utm jsonb;
  v_person uuid; v_sim numeric; v_shared boolean := false; v_pipe uuid; v_stage uuid; v_opp uuid; v_owner uuid; v_tag uuid; v_id uuid := gen_random_uuid();
begin
  if p_honeypot is not null and btrim(p_honeypot) <> '' then return jsonb_build_object('ok', true); end if;
  select id into v_org from public.organizations where slug = 'hp-group';
  select id into v_unit from public.units where org_id = v_org order by created_at limit 1;
  v_ip := private.client_ip_hash();
  perform private.rate_limit('academy_interest:' || v_ip, interval '10 minutes', 6);
  perform private.rate_limit('academy_interestg', interval '1 hour', 300);

  v_name := nullif(btrim(coalesce(p_name, '')), '');
  v_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone := private.norm_phone(p_phone);
  if v_name is null or length(v_name) < 2 or length(v_name) > 160 then raise exception 'Informe seu nome.'; end if;
  if v_email is null or length(v_email) > 200 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido.'; end if;
  if v_phone is null then raise exception 'Telefone inválido.'; end if;
  if coalesce(btrim(p_consent_version), '') = '' then raise exception 'Autorização de contato ausente.'; end if;
  if coalesce(p_interest, '') not in ('clinica', 'gestao', 'ambas') or coalesce(p_professional, '') not in ('autonomo', 'contratado', 'dono_clinica', 'estudante')
     or coalesce(p_relation, '') not in ('nao_parceiro', 'parceiro', 'ex_parceiro') or coalesce(p_clinic, '') not in ('pretendo', 'planejando', 'tenho', 'nao_se_aplica')
  then raise exception 'Preencha todas as opções.'; end if;
  v_utm := case when jsonb_typeof(p_utm) = 'object' and length(p_utm::text) <= 1500 then p_utm else '{}'::jsonb end;

  v_key := encode(sha256(convert_to(v_email || '|' || v_phone || '|' || p_interest || '|' || current_date::text, 'UTF8')), 'hex');
  if exists (select 1 from public.academy_interests where org_id = v_org and dedupe_key = v_key) then return jsonb_build_object('ok', true); end if;

  select p.id, extensions.similarity(lower(p.full_name), lower(v_name)) into v_person, v_sim
    from public.people p join public.person_contacts c on c.person_id = p.id
   where p.org_id = v_org and p.merged_into_id is null and ((c.type = 'email' and c.normalized = v_email) or (c.type in ('phone', 'whatsapp') and c.normalized = v_phone))
   order by extensions.similarity(lower(p.full_name), lower(v_name)) desc limit 1;
  if v_person is not null and v_sim < 0.5 then v_person := null; v_shared := true; end if;
  if v_person is null then
    insert into public.people (org_id, unit_id, full_name) values (v_org, v_unit, v_name) returning id into v_person;
    insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'email', v_email, true, v_shared);
    insert into public.person_contacts (org_id, person_id, type, value, is_primary, is_shared) values (v_org, v_person, 'phone', p_phone, true, v_shared);
  end if;
  insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;
  insert into public.tags (org_id, name) values (v_org, 'Potencial Academy') on conflict (org_id, name) do nothing;
  select id into v_tag from public.tags where org_id = v_org and name = 'Potencial Academy';
  insert into public.person_tags (person_id, tag_id) values (v_person, v_tag) on conflict do nothing;

  v_owner := private.pick_owner(v_org, v_unit);
  select id into v_pipe from public.pipelines where org_id = v_org and kind = 'education' and active order by created_at limit 1;
  if v_pipe is not null then
    select o.id, o.owner_user_id into v_opp, v_owner from public.opportunities o where o.person_id = v_person and o.pipeline_id = v_pipe and o.status = 'open' limit 1;
    if v_opp is null then
      v_owner := private.pick_owner(v_org, v_unit);
      select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, owner_user_id, title, source, campaign, utm)
        values (v_org, v_unit, v_person, v_pipe, v_stage, v_owner, 'Interesse na HP Academy', 'academy:pagina', v_utm ->> 'utm_campaign', v_utm) returning id into v_opp;
    end if;
  end if;

  insert into public.academy_interests (id, org_id, person_id, opportunity_id, full_name, email, phone, interest, professional_status, hp_relation, clinic_status, consent_version, origin_path, referrer, utm, dedupe_key, ip_hash)
    values (v_id, v_org, v_person, v_opp, v_name, v_email, p_phone, p_interest, p_professional, p_relation, p_clinic, left(btrim(p_consent_version), 40), left(p_origin_path, 300), left(p_referrer, 500), v_utm, v_key, v_ip);
  insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
    values (v_org, v_person, v_unit, v_opp, 'system', 'Interesse na HP Academy: ' || case p_interest when 'clinica' then 'Clínica' when 'gestao' then 'Gestão' else 'Clínica e Gestão' end
      || ' · ' || case p_relation when 'parceiro' then 'já é parceiro' when 'ex_parceiro' then 'já foi parceiro' else 'ainda não é parceiro' end);
  insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
    values (v_org, v_unit, v_opp, v_person, v_owner, 'first_contact', 'Contatar interessado na HP Academy', now() + interval '1 day', 'academy_interest:' || v_id) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ endereço reservado do aplicativo do aluno
create or replace function private.is_reserved_slug(s text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(s) = any (array['admin','login','logout','academy','portal','api','redefinir-senha','primeiro-acesso',
    'confirmar','avaliacao','seja-parceiro','trabalhe-conosco','paciente','parceiro','pesquisas','auth','assets','static',
    'favicon.png','robots.txt','sitemap.xml','netlify','supabase','p','preview','hp','hub','sistema','aluno'])
$$;

-- ------------------------------------------------------------------ permissões (o gatilho de proteção retira anon de toda função nova: concede DEPOIS)
revoke execute on function public.academy_grant(uuid, text, timestamptz, text), public.academy_access_change(uuid, text, text), public.academy_my_access(), public.lesson_position(uuid, int), public.academy_clinic_set(uuid, boolean) from public, anon;
grant execute on function public.academy_grant(uuid, text, timestamptz, text), public.academy_access_change(uuid, text, text), public.academy_my_access(), public.lesson_position(uuid, int), public.academy_clinic_set(uuid, boolean) to authenticated;
grant execute on function public.academy_showcase() to anon, authenticated;
grant execute on function public.academy_interest(text, text, text, text, text, text, text, text, text, text, jsonb, text) to anon, authenticated;

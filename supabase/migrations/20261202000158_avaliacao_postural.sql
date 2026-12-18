-- HP Group Hub — 158 HP Avaliação Postural: fotos em vistas padrão (bucket privado), pontos e ângulos, achados, publicação ao paciente.
-- Privacidade (mesma regra da jornada 058 e da apresentação 132): quem LÊ e ESCREVE é só a fisioterapeuta com VÍNCULO assistencial ativo (papel physio + care_relationships).
-- Gestão, comercial e financeiro NÃO leem (nem por SQL). Foto do corpo exige o consentimento "imagem_video" CONCEDIDO (097) para criar foto nova. O paciente (ou o responsável com escopo "evolution")
-- vê SÓ a versão PUBLICADA: fotos marcadas para publicação, resumo em linguagem simples e, se a fisioterapeuta liberar, as marcas. Anotação interna e achados nunca saem.
-- Tabelas sem GRANT (escrita e leitura só por função). Cada abertura da avaliação grava o acesso clínico (escopo "postura").
-- NADA é enviado a serviço externo (nenhuma IA nesta versão). Valores de referência clínicos NÃO existem aqui: o ângulo mede o que foi marcado na foto, sem calibração em centímetros.

-- ---------------------------------------------------------------- 1. tabelas
create table public.posture_assessments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid references public.units(id) on delete restrict,
  person_id uuid not null references public.people(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete set null,
  assessed_on date not null default current_date,
  status text not null default 'draft' check (status in ('draft', 'finalized')),
  setup_notes text check (setup_notes is null or length(setup_notes) <= 800),          -- padronização da foto (distância, altura da câmera, roupa): texto livre, sem norma inventada
  internal_notes text check (internal_notes is null or length(internal_notes) <= 4000),  -- NUNCA publicado
  patient_summary text check (patient_summary is null or length(patient_summary) <= 2000), -- linguagem simples, é o que o paciente lê
  rev int not null default 1,
  published_version int not null default 0, patient_visible boolean not null default false, published_at timestamptz, published_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid references auth.users(id) on delete set null
);
create index posture_assessments_person_idx on public.posture_assessments (person_id, assessed_on desc);

create table public.posture_photos (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  assessment_id uuid not null references public.posture_assessments(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  view text not null check (view in ('anterior', 'posterior', 'lateral_d', 'lateral_e')),
  width int not null check (width between 64 and 8000), height int not null check (height between 64 and 8000),
  share_with_patient boolean not null default false, share_marks boolean not null default false,
  uploaded_at timestamptz,                       -- nulo = linha registrada, arquivo ainda não confirmado (não aparece em lugar nenhum)
  deleted_at timestamptz,                        -- retirada lógica (o arquivo permanece no armazenamento privado; exclusão a pedido do titular depende de revisão jurídica)
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create unique index posture_photo_view_uq on public.posture_photos (assessment_id, view) where deleted_at is null;
create index posture_photos_assessment_idx on public.posture_photos (assessment_id);

create table public.posture_marks (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  photo_id uuid not null references public.posture_photos(id) on delete cascade,
  kind text not null check (kind in ('angle3', 'line')),                  -- angle3: ângulo no 2º ponto entre 1º e 3º; line: inclinação de uma reta em relação à horizontal ou à vertical
  ref text check (ref is null or ref in ('horizontal', 'vertical')),
  label text check (label is null or length(label) <= 80),
  points jsonb not null,                                                  -- [{x,y}] normalizados 0..1 sobre a imagem
  value numeric not null,                                                 -- graus, calculado NO BANCO a partir dos pontos e do tamanho da foto
  position int not null default 1,
  check ((kind = 'line') = (ref is not null))
);
create index posture_marks_photo_idx on public.posture_marks (photo_id);

create table public.posture_findings (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  assessment_id uuid not null references public.posture_assessments(id) on delete cascade,
  view text not null default 'geral' check (view in ('anterior', 'posterior', 'lateral_d', 'lateral_e', 'geral')),
  label text not null check (length(btrim(label)) between 2 and 120), side text check (side is null or side in ('D', 'E', 'bilateral')),
  note text check (note is null or length(note) <= 500), position int not null default 1
);
create index posture_findings_assessment_idx on public.posture_findings (assessment_id);

-- catálogo de achados: NASCE VAZIO (nada é inventado); a gestão cadastra e aprova após revisão clínica; só os aprovados são sugeridos
create table public.posture_finding_catalog (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete restrict,
  label text not null check (length(btrim(label)) between 2 and 120), view text check (view is null or view in ('anterior', 'posterior', 'lateral_d', 'lateral_e', 'geral')),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  reviewed_by uuid references auth.users(id) on delete set null, reviewed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  check (status <> 'approved' or (reviewed_by is not null and reviewed_at is not null))
);
create unique index posture_catalog_label_uq on public.posture_finding_catalog (org_id, lower(label), coalesce(view, ''));

create table public.posture_publications (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.posture_assessments(id) on delete cascade, version int not null,
  payload jsonb not null, published_by uuid references auth.users(id) on delete set null, published_at timestamptz not null default now(), unique (assessment_id, version)
);

alter table public.posture_assessments enable row level security; alter table public.posture_photos enable row level security; alter table public.posture_marks enable row level security;
alter table public.posture_findings enable row level security; alter table public.posture_finding_catalog enable row level security; alter table public.posture_publications enable row level security;
revoke all on public.posture_assessments, public.posture_photos, public.posture_marks, public.posture_findings, public.posture_finding_catalog, public.posture_publications from public, anon, authenticated;

create trigger audit_posture_assessments after insert or update on public.posture_assessments for each row execute function private.audit_row('status', 'published_version', 'patient_visible');
create trigger audit_posture_photos after insert or update on public.posture_photos for each row execute function private.audit_row('view', 'share_with_patient', 'deleted_at');

-- ---------------------------------------------------------------- 2. bucket privado (JPEG, até 5 MB) e políticas por vínculo (nunca por URL difícil de adivinhar)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('posture-private', 'posture-private', false, 5242880, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

-- o caminho é SEMPRE {id da foto}/foto.jpg; a linha é criada pela função ANTES do envio
create or replace function private.posture_storage_read_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posture_photos p join public.posture_assessments a on a.id = p.assessment_id
     where p.id = private.storage_uuid(p_name) and p_name = p.id::text || '/foto.jpg' and p.uploaded_at is not null and p.deleted_at is null and p.org_id = private.current_org()
       and (private.has_care_relationship(p.person_id)
            or (a.patient_visible and p.share_with_patient
                and (p.person_id = private.real_person()
                     or exists (select 1 from public.care_representations x where x.patient_person_id = p.person_id and x.representative_person_id = private.real_person() and x.can_evolution and private.rep_active(x)))
                and exists (select 1 from public.posture_publications pub where pub.assessment_id = a.id and pub.version = a.published_version
                              and exists (select 1 from jsonb_array_elements(pub.payload -> 'photos') x where x ->> 'id' = p.id::text)))))
$$;
create or replace function private.posture_storage_write_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posture_photos p join public.posture_assessments a on a.id = p.assessment_id
     where p.id = private.storage_uuid(p_name) and p_name = p.id::text || '/foto.jpg' and p.uploaded_at is null and p.deleted_at is null and p.org_id = private.current_org()
       and p.created_by = (select auth.uid()) and a.status = 'draft' and private.has_care_relationship(p.person_id) and private.has_consent(p.person_id, 'imagem_video'))
$$;
create policy posture_obj_read on storage.objects for select to authenticated using (bucket_id = 'posture-private' and private.posture_storage_read_ok(name));
create policy posture_obj_write on storage.objects for insert to authenticated with check (bucket_id = 'posture-private' and private.posture_storage_write_ok(name));
-- sem update e sem delete: ninguém sobrescreve nem apaga foto clínica pela API de arquivos

-- ---------------------------------------------------------------- 3. auxiliares
-- avaliação carregada com trava; p_edit exige rascunho. Sempre: mesma organização + vínculo assistencial ativo.
create or replace function private.posture_load(p_id uuid, p_edit boolean) returns public.posture_assessments
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments;
begin
  if p_edit then select * into a from public.posture_assessments where id = p_id and org_id = private.current_org() for update;
  else select * into a from public.posture_assessments where id = p_id and org_id = private.current_org(); end if;   -- leitura não trava (e funciona em "ver como", somente leitura)
  if not found then raise exception 'avaliação não encontrada' using errcode = '42501'; end if;
  perform private.require_care(a.person_id);
  if p_edit and a.status <> 'draft' then raise exception 'a avaliação está finalizada: reabra para editar'; end if;
  return a;
end $$;

-- valor em graus, calculado em pixels (as coordenadas normalizadas distorceriam o ângulo se a foto não for quadrada)
create or replace function private.posture_mark_value(p_kind text, p_ref text, p_points jsonb, p_w int, p_h int) returns numeric
language plpgsql immutable set search_path = '' as $$
declare n int := jsonb_array_length(p_points); i int; x numeric[]; y numeric[]; v1x numeric; v1y numeric; v2x numeric; v2y numeric; l1 numeric; l2 numeric; c numeric; a double precision;
begin
  if p_kind = 'angle3' and n <> 3 then raise exception 'o ângulo precisa de 3 pontos'; end if;
  if p_kind = 'line' and n <> 2 then raise exception 'a reta precisa de 2 pontos'; end if;
  for i in 0 .. n - 1 loop
    if jsonb_typeof(p_points -> i -> 'x') <> 'number' or jsonb_typeof(p_points -> i -> 'y') <> 'number' then raise exception 'ponto inválido'; end if;
    x[i + 1] := (p_points -> i ->> 'x')::numeric * p_w; y[i + 1] := (p_points -> i ->> 'y')::numeric * p_h;
    if (p_points -> i ->> 'x')::numeric not between 0 and 1 or (p_points -> i ->> 'y')::numeric not between 0 and 1 then raise exception 'ponto fora da foto'; end if;
  end loop;
  if p_kind = 'angle3' then
    v1x := x[1] - x[2]; v1y := y[1] - y[2]; v2x := x[3] - x[2]; v2y := y[3] - y[2]; l1 := sqrt(v1x * v1x + v1y * v1y); l2 := sqrt(v2x * v2x + v2y * v2y);
    if l1 = 0 or l2 = 0 then raise exception 'pontos coincidentes'; end if;
    c := greatest(-1, least(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
    return round(degrees(acos(c::double precision))::numeric, 1);
  end if;
  if x[1] = x[2] and y[1] = y[2] then raise exception 'pontos coincidentes'; end if;
  -- reta: sinal + quando o 2º ponto está mais baixo (referência horizontal) ou mais à direita (referência vertical); intervalo (-90, 90]
  a := case p_ref when 'horizontal' then degrees(atan2((y[2] - y[1])::double precision, (x[2] - x[1])::double precision)) else degrees(atan2((x[2] - x[1])::double precision, (y[2] - y[1])::double precision)) end;
  if a > 90 then a := a - 180; elsif a <= -90 then a := a + 180; end if;
  return round(a::numeric, 1);
end $$;

create or replace function private.posture_marks_json(p_photo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'ref', m.ref, 'label', m.label, 'points', m.points, 'value', m.value) order by m.position), '[]'::jsonb) from public.posture_marks m where m.photo_id = p_photo
$$;

-- o que o PACIENTE verá. Sem anotação interna, sem achados; marcas só nas fotos em que a fisioterapeuta liberou.
create or replace function private.posture_patient_payload(a public.posture_assessments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('assessed_on', a.assessed_on, 'summary', a.patient_summary,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'view', p.view, 'width', p.width, 'height', p.height,
        'marks', case when p.share_marks then private.posture_marks_json(p.id) else '[]'::jsonb end) order by case p.view when 'anterior' then 1 when 'posterior' then 2 when 'lateral_d' then 3 else 4 end)
      from public.posture_photos p where p.assessment_id = a.id and p.share_with_patient and p.uploaded_at is not null and p.deleted_at is null), '[]'::jsonb))
$$;

create or replace function private.posture_staff_json(a public.posture_assessments) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_missing text[] := '{}'; v_photos jsonb; v_shared int; v_last jsonb; v_cur jsonb := private.posture_patient_payload(a);
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'view', p.view, 'width', p.width, 'height', p.height, 'path', p.id::text || '/foto.jpg', 'share_with_patient', p.share_with_patient, 'share_marks', p.share_marks,
      'marks', private.posture_marks_json(p.id)) order by case p.view when 'anterior' then 1 when 'posterior' then 2 when 'lateral_d' then 3 else 4 end), '[]'::jsonb),
    count(*) filter (where p.share_with_patient)
    into v_photos, v_shared from public.posture_photos p where p.assessment_id = a.id and p.uploaded_at is not null and p.deleted_at is null;
  if a.status <> 'finalized' then v_missing := array_append(v_missing, 'Finalize a avaliação'::text); end if;
  if v_shared = 0 then v_missing := array_append(v_missing, 'Marque ao menos uma foto para o paciente ver'::text); end if;
  if coalesce(btrim(a.patient_summary), '') = '' then v_missing := array_append(v_missing, 'Escreva o resumo para o paciente, em linguagem simples'::text); end if;
  if not private.has_consent(a.person_id, 'imagem_video') then v_missing := array_append(v_missing, 'O paciente ainda não concedeu o consentimento de imagem'::text); end if;
  select payload into v_last from public.posture_publications where assessment_id = a.id and version = a.published_version;
  return jsonb_build_object('id', a.id, 'person_id', a.person_id, 'assessed_on', a.assessed_on, 'status', a.status, 'rev', a.rev, 'setup_notes', a.setup_notes, 'internal_notes', a.internal_notes,
    'patient_summary', a.patient_summary, 'patient_visible', a.patient_visible, 'published_version', a.published_version, 'published_at', a.published_at,
    'consent_ok', private.has_consent(a.person_id, 'imagem_video'), 'photos', v_photos,
    'findings', coalesce((select jsonb_agg(jsonb_build_object('view', f.view, 'label', f.label, 'side', f.side, 'note', f.note) order by f.position) from public.posture_findings f where f.assessment_id = a.id), '[]'::jsonb),
    'missing', to_jsonb(v_missing), 'can_publish', coalesce(array_length(v_missing, 1), 0) = 0,
    'unpublished_changes', a.published_version > 0 and v_last is distinct from v_cur);
end $$;

-- ---------------------------------------------------------------- 4. fisioterapeuta: listar, criar, abrir, salvar
create or replace function public.posture_list(p_person uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_care(p_person); perform private.log_clinical_access(p_person, 'professional', 'postura');
  return jsonb_build_object('consent_ok', private.has_consent(p_person, 'imagem_video'), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'assessed_on', a.assessed_on, 'status', a.status, 'patient_visible', a.patient_visible, 'published_version', a.published_version,
      'photos', (select count(*) from public.posture_photos p where p.assessment_id = a.id and p.uploaded_at is not null and p.deleted_at is null),
      'marks', (select count(*) from public.posture_marks m join public.posture_photos p on p.id = m.photo_id where p.assessment_id = a.id and p.uploaded_at is not null and p.deleted_at is null),
      'findings', (select count(*) from public.posture_findings f where f.assessment_id = a.id),
      'professional', (select display_name from public.professionals where id = a.professional_id)) order by a.assessed_on desc, a.created_at desc)
      from public.posture_assessments a where a.person_id = p_person and a.org_id = private.current_org()), '[]'::jsonb));
end $$;

create or replace function public.posture_create(p_person uuid, p_assessed_on date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_unit uuid := private.require_care(p_person); v_id uuid; v_prof uuid;
begin
  if p_assessed_on is not null and p_assessed_on > current_date + 1 then raise exception 'a data da avaliação não pode estar no futuro'; end if;
  select id into v_prof from public.professionals where user_id = (select auth.uid()) and org_id = private.current_org();
  insert into public.posture_assessments (org_id, unit_id, person_id, professional_id, assessed_on, created_by, updated_by)
    values (private.current_org(), v_unit, p_person, v_prof, coalesce(p_assessed_on, (now() at time zone 'America/Sao_Paulo')::date), (select auth.uid()), (select auth.uid())) returning id into v_id;   -- "hoje" é o de São Paulo (o banco está em UTC: à noite current_date já é amanhã)
  perform private.log_clinical_access(p_person, 'professional', 'postura');
  return v_id;
end $$;

create or replace function public.posture_open(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments;
begin
  a := private.posture_load(p_id, false);
  perform private.log_clinical_access(a.person_id, 'professional', 'postura');
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_save(p_id uuid, p_rev int, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments; k text;
begin
  a := private.posture_load(p_id, true);
  if jsonb_typeof(p_patch) <> 'object' then raise exception 'conteúdo inválido'; end if;
  for k in select jsonb_object_keys(p_patch) loop if not (k = any (array['assessed_on', 'setup_notes', 'internal_notes', 'patient_summary'])) then raise exception 'campo não permitido: %', k; end if; end loop;
  if a.rev <> p_rev then raise exception 'EDICAO_CONFLITO: a avaliação foi alterada em outra tela (revisão % ≠ %)', a.rev, p_rev using errcode = 'P0010'; end if;
  if p_patch ? 'assessed_on' then
    if (p_patch ->> 'assessed_on')::date > current_date + 1 then raise exception 'a data da avaliação não pode estar no futuro'; end if;
    a.assessed_on := (p_patch ->> 'assessed_on')::date;
  end if;
  if p_patch ? 'setup_notes' then a.setup_notes := nullif(btrim(p_patch ->> 'setup_notes'), ''); end if;
  if p_patch ? 'internal_notes' then a.internal_notes := nullif(btrim(p_patch ->> 'internal_notes'), ''); end if;
  if p_patch ? 'patient_summary' then a.patient_summary := nullif(btrim(p_patch ->> 'patient_summary'), ''); end if;
  update public.posture_assessments set assessed_on = a.assessed_on, setup_notes = a.setup_notes, internal_notes = a.internal_notes, patient_summary = a.patient_summary,
    rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

-- ---------------------------------------------------------------- 5. fotos: registrar (exige consentimento) → enviar ao bucket → confirmar
create or replace function public.posture_photo_register(p_assessment uuid, p_view text, p_width int, p_height int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments; v_id uuid;
begin
  a := private.posture_load(p_assessment, true);
  if p_view is null or p_view not in ('anterior', 'posterior', 'lateral_d', 'lateral_e') then raise exception 'vista inválida'; end if;
  if p_width is null or p_height is null or p_width not between 64 and 8000 or p_height not between 64 and 8000 then raise exception 'tamanho de imagem inválido'; end if;
  if not private.has_consent(a.person_id, 'imagem_video') then raise exception 'CONSENTIMENTO_IMAGEM: o paciente ainda não concedeu o consentimento de uso de imagem' using errcode = 'P0011'; end if;
  -- refazer a vista: a foto anterior (ou um envio abandonado) sai de cena; as marcas dela ficam com ela
  update public.posture_photos set deleted_at = now() where assessment_id = a.id and view = p_view and deleted_at is null;
  insert into public.posture_photos (org_id, assessment_id, person_id, view, width, height, created_by) values (a.org_id, a.id, a.person_id, p_view, p_width, p_height, (select auth.uid())) returning id into v_id;
  return jsonb_build_object('photo_id', v_id, 'path', v_id::text || '/foto.jpg');
end $$;

create or replace function public.posture_photo_confirm(p_photo uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.posture_photos; a public.posture_assessments;
begin
  select * into p from public.posture_photos where id = p_photo and org_id = private.current_org() and created_by = (select auth.uid()) and deleted_at is null;
  if not found then raise exception 'foto não encontrada' using errcode = '42501'; end if;
  a := private.posture_load(p.assessment_id, true);
  if not exists (select 1 from storage.objects o where o.bucket_id = 'posture-private' and o.name = p.id::text || '/foto.jpg') then raise exception 'o arquivo da foto não foi recebido'; end if;
  update public.posture_photos set uploaded_at = coalesce(uploaded_at, now()) where id = p.id;
  update public.posture_assessments set rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_photo_flags(p_photo uuid, p_share boolean, p_share_marks boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.posture_photos; a public.posture_assessments;
begin
  select * into p from public.posture_photos where id = p_photo and org_id = private.current_org() and deleted_at is null and uploaded_at is not null;
  if not found then raise exception 'foto não encontrada' using errcode = '42501'; end if;
  a := private.posture_load(p.assessment_id, true);
  update public.posture_photos set share_with_patient = coalesce(p_share, share_with_patient), share_marks = case when coalesce(p_share, share_with_patient) then coalesce(p_share_marks, share_marks) else false end where id = p.id;
  update public.posture_assessments set rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_photo_remove(p_photo uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.posture_photos; a public.posture_assessments;
begin
  select * into p from public.posture_photos where id = p_photo and org_id = private.current_org() and deleted_at is null;
  if not found then raise exception 'foto não encontrada' using errcode = '42501'; end if;
  a := private.posture_load(p.assessment_id, true);
  update public.posture_photos set deleted_at = now(), share_with_patient = false, share_marks = false where id = p.id;
  update public.posture_assessments set rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

-- ---------------------------------------------------------------- 6. marcas e achados (substituem o conjunto inteiro, em rascunho)
create or replace function public.posture_marks_save(p_photo uuid, p_marks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.posture_photos; a public.posture_assessments; m jsonb; i int := 0;
begin
  select * into p from public.posture_photos where id = p_photo and org_id = private.current_org() and deleted_at is null and uploaded_at is not null;
  if not found then raise exception 'foto não encontrada' using errcode = '42501'; end if;
  a := private.posture_load(p.assessment_id, true);
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 30 then raise exception 'marcas inválidas (máximo 30 por foto)'; end if;
  delete from public.posture_marks where photo_id = p.id;
  for m in select * from jsonb_array_elements(p_marks) loop
    i := i + 1;
    if (m ->> 'kind') not in ('angle3', 'line') then raise exception 'tipo de marca inválido'; end if;
    if (m ->> 'kind') = 'line' and coalesce(m ->> 'ref', '') not in ('horizontal', 'vertical') then raise exception 'informe a referência da reta (horizontal ou vertical)'; end if;
    if length(coalesce(m ->> 'label', '')) > 80 then raise exception 'rótulo longo demais (máximo 80)'; end if;
    insert into public.posture_marks (org_id, photo_id, kind, ref, label, points, value, position)
      values (a.org_id, p.id, m ->> 'kind', case when (m ->> 'kind') = 'line' then m ->> 'ref' end, nullif(btrim(coalesce(m ->> 'label', '')), ''), m -> 'points',
              private.posture_mark_value(m ->> 'kind', m ->> 'ref', m -> 'points', p.width, p.height), i);
  end loop;
  update public.posture_assessments set rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_findings_save(p_assessment uuid, p_findings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments; f jsonb; i int := 0;
begin
  a := private.posture_load(p_assessment, true);
  if jsonb_typeof(p_findings) <> 'array' or jsonb_array_length(p_findings) > 60 then raise exception 'achados inválidos (máximo 60)'; end if;
  delete from public.posture_findings where assessment_id = a.id;
  for f in select * from jsonb_array_elements(p_findings) loop
    i := i + 1;
    if length(btrim(coalesce(f ->> 'label', ''))) < 2 then raise exception 'descreva o achado'; end if;
    insert into public.posture_findings (org_id, assessment_id, view, label, side, note, position)
      values (a.org_id, a.id, coalesce(nullif(f ->> 'view', ''), 'geral'), btrim(f ->> 'label'), nullif(f ->> 'side', ''), nullif(btrim(coalesce(f ->> 'note', '')), ''), i);
  end loop;
  update public.posture_assessments set rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

-- ---------------------------------------------------------------- 7. finalizar, reabrir, publicar, retirar da área do paciente
create or replace function public.posture_finalize(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments;
begin
  a := private.posture_load(p_id, true);
  if not exists (select 1 from public.posture_photos p where p.assessment_id = a.id and p.uploaded_at is not null and p.deleted_at is null) then raise exception 'inclua ao menos uma foto antes de finalizar'; end if;
  update public.posture_assessments set status = 'finalized', rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_reopen(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments;
begin
  a := private.posture_load(p_id, false);
  update public.posture_assessments set status = 'draft', rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;   -- o que o paciente já vê não muda até republicar
  return private.posture_staff_json(a);
end $$;

create or replace function public.posture_publish(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments; v_staff jsonb; v_payload jsonb; v_last jsonb; v_ver int; v_new boolean := false;
begin
  a := private.posture_load(p_id, false);
  v_staff := private.posture_staff_json(a);
  if not (v_staff ->> 'can_publish')::boolean then raise exception 'falta: %', (select string_agg(x, '; ') from jsonb_array_elements_text(v_staff -> 'missing') x); end if;
  v_payload := private.posture_patient_payload(a);
  select version, payload into v_ver, v_last from public.posture_publications where assessment_id = a.id order by version desc limit 1;
  if v_last is distinct from v_payload then
    v_ver := coalesce(v_ver, 0) + 1; v_new := true;
    insert into public.posture_publications (assessment_id, version, payload, published_by) values (a.id, v_ver, v_payload, (select auth.uid()));
  end if;
  update public.posture_assessments set patient_visible = true, published_version = v_ver, published_at = case when v_new or published_at is null then now() else published_at end, published_by = (select auth.uid()),
    rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return jsonb_build_object('version', v_ver, 'created', v_new, 'assessment', private.posture_staff_json(a));
end $$;

create or replace function public.posture_unpublish(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.posture_assessments;
begin
  a := private.posture_load(p_id, false);
  update public.posture_assessments set patient_visible = false, rev = rev + 1, updated_at = now(), updated_by = (select auth.uid()) where id = a.id returning * into a;
  return private.posture_staff_json(a);
end $$;

-- ---------------------------------------------------------------- 8. catálogo de achados (gestão cadastra e aprova; fisioterapeuta lê só os aprovados)
create or replace function public.posture_catalog_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mgr boolean;
begin
  if private.current_org() is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  v_mgr := private.has_org_role(array['manager']::public.app_role[]);
  if not v_mgr and not exists (select 1 from public.professionals pr where pr.user_id = (select auth.uid()) and pr.org_id = private.current_org() and pr.active) then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'view', c.view, 'status', c.status) order by c.label) from public.posture_finding_catalog c
                    where c.org_id = private.current_org() and (v_mgr or c.status = 'approved')), '[]'::jsonb);
end $$;

create or replace function public.posture_catalog_save(p_id uuid, p_label text, p_view text, p_status text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if private.current_org() is null or not private.has_org_role(array['manager']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_status not in ('draft', 'approved', 'retired') then raise exception 'situação inválida'; end if;
  if p_id is null then
    insert into public.posture_finding_catalog (org_id, label, view, status, reviewed_by, reviewed_at, created_by)
      values (private.current_org(), btrim(p_label), nullif(p_view, ''), p_status, case when p_status = 'approved' then (select auth.uid()) end, case when p_status = 'approved' then now() end, (select auth.uid())) returning id into v_id;
  else
    update public.posture_finding_catalog set label = btrim(p_label), view = nullif(p_view, ''), status = p_status,
      reviewed_by = case when p_status = 'approved' then (select auth.uid()) else reviewed_by end, reviewed_at = case when p_status = 'approved' then now() else reviewed_at end
     where id = p_id and org_id = private.current_org() returning id into v_id;
    if v_id is null then raise exception 'item não encontrado' using errcode = '42501'; end if;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- 9. paciente (ou responsável com escopo "evolution"): só o que foi publicado
create or replace function public.my_posture() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_person uuid; v_org uuid := private.current_org();
begin
  perform private.require_scope('evolution'); v_person := private.current_person();
  if v_person is null or v_org is null then return jsonb_build_object('items', '[]'::jsonb); end if;
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'assessed_on', a.assessed_on, 'published_at', a.published_at, 'version', a.published_version, 'content', pub.payload,
      'professional', (select display_name from public.professionals where id = a.professional_id)) order by a.assessed_on desc, a.created_at desc)
      from public.posture_assessments a join public.posture_publications pub on pub.assessment_id = a.id and pub.version = a.published_version
     where a.person_id = v_person and a.org_id = v_org and a.patient_visible), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- 10. privilégios
revoke all on function private.posture_load(uuid, boolean), private.posture_mark_value(text, text, jsonb, int, int), private.posture_marks_json(uuid), private.posture_patient_payload(public.posture_assessments),
  private.posture_staff_json(public.posture_assessments), private.posture_storage_read_ok(text), private.posture_storage_write_ok(text) from public, anon, authenticated;
grant execute on function private.posture_storage_read_ok(text), private.posture_storage_write_ok(text) to authenticated;       -- usadas dentro das políticas do bucket
revoke all on function public.posture_list(uuid), public.posture_create(uuid, date), public.posture_open(uuid), public.posture_save(uuid, int, jsonb), public.posture_photo_register(uuid, text, int, int),
  public.posture_photo_confirm(uuid), public.posture_photo_flags(uuid, boolean, boolean), public.posture_photo_remove(uuid), public.posture_marks_save(uuid, jsonb), public.posture_findings_save(uuid, jsonb),
  public.posture_finalize(uuid), public.posture_reopen(uuid), public.posture_publish(uuid), public.posture_unpublish(uuid), public.posture_catalog_list(), public.posture_catalog_save(uuid, text, text, text), public.my_posture() from public, anon;
grant execute on function public.posture_list(uuid), public.posture_create(uuid, date), public.posture_open(uuid), public.posture_save(uuid, int, jsonb), public.posture_photo_register(uuid, text, int, int),
  public.posture_photo_confirm(uuid), public.posture_photo_flags(uuid, boolean, boolean), public.posture_photo_remove(uuid), public.posture_marks_save(uuid, jsonb), public.posture_findings_save(uuid, jsonb),
  public.posture_finalize(uuid), public.posture_reopen(uuid), public.posture_publish(uuid), public.posture_unpublish(uuid), public.posture_catalog_list(), public.posture_catalog_save(uuid, text, text, text), public.my_posture() to authenticated;

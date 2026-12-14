-- HP Group Hub — 227: propostas de parceria (HP Pages → Nova parceria).
-- Cada registro é uma cópia da apresentação de parceria com os dados de um parceiro. A página pública fica no site de parceiros
-- (partners.hpfisioterapia.com.br/performance/parcerias/<slug>) e lê só o que está publicado, pelo endereço exato.
-- Só acrescenta: tabela, bucket de imagens e três funções. Nada de dado pessoal nem de custo interno da HP.

create table public.partner_proposals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  slug text not null unique check (length(slug) between 2 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 2 and 80),
  data jsonb not null default '{}',
  logo_path text,
  facade_path text,
  interior_path text,
  published boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index partner_proposals_org_idx on public.partner_proposals (org_id, updated_at desc);
create trigger partner_proposals_touch before update on public.partner_proposals for each row execute function private.touch_updated_at();
create trigger audit_partner_proposals after insert or update or delete on public.partner_proposals for each row execute function private.audit_row('name', 'slug', 'published');

create or replace function private.can_manage_partner_proposals() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(array['manager', 'ops_admin', 'sales']::public.app_role[])
$$;

alter table public.partner_proposals enable row level security;
revoke all on public.partner_proposals from anon, authenticated;
grant select on public.partner_proposals to authenticated;
create policy partner_proposals_read on public.partner_proposals for select to authenticated
  using (org_id = private.current_org() and private.can_manage_partner_proposals());

-- Imagens públicas (a página é aberta). Sem SVG: um SVG aberto direto pode executar código.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('partner-proposals', 'partner-proposals', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy partner_proposals_image_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-proposals' and private.can_manage_partner_proposals() and (storage.foldername(name))[1] = private.current_org()::text);

-- O que pode entrar em data. Chave fora da lista é recusada: o conteúdo vai para uma página aberta.
create or replace function private.partner_proposal_check(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb;
  bad constant text := 'dados da proposta inválidos';
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 20000 then raise exception '%', bad using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p) loop
    if k <> all (array['draft', 'location', 'notes', 'contact', 'premises', 'terms', 'proposal']) then raise exception '%: %', bad, k using errcode = '22023'; end if;
  end loop;
  if p ? 'draft' and jsonb_typeof(p -> 'draft') <> 'boolean' then raise exception '%: draft', bad using errcode = '22023'; end if;
  if p ? 'location' and (jsonb_typeof(p -> 'location') <> 'string' or length(p ->> 'location') > 200) then raise exception '%: local', bad using errcode = '22023'; end if;
  if p ? 'notes' and (jsonb_typeof(p -> 'notes') <> 'string' or length(p ->> 'notes') > 2000) then raise exception '%: observações', bad using errcode = '22023'; end if;
  if p ? 'contact' then
    v := p -> 'contact';
    if jsonb_typeof(v) <> 'object' or length(coalesce(v ->> 'label', '')) not between 1 and 40
       or coalesce(v ->> 'url', '') !~ '^https://[^\s"<>]+$' or length(v ->> 'url') > 300 or v - 'label' - 'url' <> '{}'::jsonb then
      raise exception '%: contato (o link precisa começar com https://)', bad using errcode = '22023';
    end if;
  end if;
  if p ? 'premises' then
    if jsonb_typeof(p -> 'premises') <> 'object' or (p -> 'premises') - 'students' - 'conversionPct' - 'ticket' - 'equipmentInvestment' <> '{}'::jsonb
       or exists (select 1 from jsonb_each(p -> 'premises') e where jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric not between 0 and 100000000)
       or coalesce((p -> 'premises' ->> 'conversionPct')::numeric, 0) > 100 then
      raise exception '%: números', bad using errcode = '22023';
    end if;
  end if;
  if p ? 'terms' then
    v := p -> 'terms';
    if jsonb_typeof(v) <> 'object' or v - 'revenue' <> '{}'::jsonb or coalesce(jsonb_typeof(v -> 'revenue'), '') <> 'object'
       or (v -> 'revenue') - 'academySharePct' <> '{}'::jsonb or coalesce(jsonb_typeof(v -> 'revenue' -> 'academySharePct'), '') <> 'number'
       or (v -> 'revenue' ->> 'academySharePct')::numeric not between 0 and 100 then
      raise exception '%: participação', bad using errcode = '22023';
    end if;
  end if;
  if p ? 'proposal' then
    if jsonb_typeof(p -> 'proposal') <> 'object' or (p -> 'proposal') - 'contractMonths' - 'pilotDays' <> '{}'::jsonb
       or exists (select 1 from jsonb_each(p -> 'proposal') e where jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric not between 1 and 3650) then
      raise exception '%: prazos', bad using errcode = '22023';
    end if;
  end if;
end $$;

-- Caminho de imagem: só dentro da pasta da própria organização.
create or replace function private.partner_image_ok(p_path text, p_org uuid) returns boolean
language sql immutable set search_path = '' as $$
  select p_path is null or p_path ~ ('^' || p_org::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')
$$;

create or replace function public.partner_proposal_save(p_id uuid, p_name text, p_slug text, p_data jsonb,
  p_logo text default null, p_facade text default null, p_interior text default null, p_published boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid;
begin
  if v_org is null or not private.can_manage_partner_proposals() then raise exception 'sem permissão' using errcode = '42501'; end if;
  perform private.partner_proposal_check(p_data);
  if not (private.partner_image_ok(p_logo, v_org) and private.partner_image_ok(p_facade, v_org) and private.partner_image_ok(p_interior, v_org)) then
    raise exception 'imagem inválida' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.partner_proposals (org_id, slug, name, data, logo_path, facade_path, interior_path, published, created_by)
      values (v_org, p_slug, btrim(p_name), p_data, p_logo, p_facade, p_interior, coalesce(p_published, true), (select auth.uid()))
      returning id into v_id;
  else
    update public.partner_proposals set slug = p_slug, name = btrim(p_name), data = p_data, logo_path = p_logo, facade_path = p_facade,
      interior_path = p_interior, published = coalesce(p_published, true)
      where id = p_id and org_id = v_org returning id into v_id;
    if v_id is null then raise exception 'proposta inexistente' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

-- Leitura pública: uma proposta publicada, pelo endereço exato. Não há listagem.
create or replace function public.partner_proposal_public(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', p.name, 'slug', p.slug, 'data', p.data, 'logo', p.logo_path, 'facade', p.facade_path, 'interior', p.interior_path)
    from public.partner_proposals p where p.slug = lower(p_slug) and p.published
$$;

revoke all on function private.can_manage_partner_proposals(), private.partner_proposal_check(jsonb), private.partner_image_ok(text, uuid) from public, anon, authenticated;
grant execute on function private.can_manage_partner_proposals() to authenticated;
revoke all on function public.partner_proposal_save(uuid, text, text, jsonb, text, text, text, boolean), public.partner_proposal_public(text) from public, anon, authenticated;
grant execute on function public.partner_proposal_save(uuid, text, text, jsonb, text, text, text, boolean) to authenticated;
grant execute on function public.partner_proposal_public(text) to anon, authenticated;

-- HP Group Hub — 221: endereços permanentes de QR Code (/go/<código>) com destino editável no Hub.
-- Somente ADICIONA (duas tabelas, duas funções, dois endereços reservados). Não altera dados nem tabelas existentes.
-- Regras:
--  · o endereço impresso não muda; o destino pode ser trocado por gestor/administrativo;
--  · destino restrito a páginas do próprio site ou a um subdomínio de hpfisioterapia.com.br (sem redirecionamento aberto);
--  · a contagem de acessos é um total por dia, sem IP, aparelho ou qualquer dado pessoal;
--  · acesso ao QR não é lead: lead só existe depois de um envio válido do formulário.

create or replace function private.is_reserved_slug(s text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(s) = any (array['admin','login','logout','academy','portal','api','redefinir-senha','primeiro-acesso',
    'confirmar','avaliacao','seja-parceiro','trabalhe-conosco','paciente','parceiro','pesquisas','auth','assets','static',
    'favicon.png','robots.txt','sitemap.xml','netlify','supabase','p','preview','hp','hub','sistema','aluno','privacidade',
    'care','performance','eventos','go'])
$$;

create or replace function private.site_destino_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and length(p) <= 300 and p !~ '[[:space:]\\@#]' and (
    p ~ '^/($|[a-z0-9][a-z0-9_./?=&-]*$)'
    or p ~ '^https://([a-z0-9-]+\.)?hpfisioterapia\.com\.br(/[a-z0-9_./?=&-]*)?$')
$$;

create table public.site_go_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  campaign_id uuid references public.site_campaigns(id) on delete set null,
  code text not null check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(code) between 2 and 30),
  label text not null check (length(btrim(label)) between 2 and 80),
  destination text not null check (private.site_destino_ok(destination)),
  utm_source text check (utm_source ~ '^[a-z0-9_-]{1,60}$'),
  utm_medium text check (utm_medium ~ '^[a-z0-9_-]{1,60}$'),
  utm_campaign text check (utm_campaign ~ '^[a-z0-9_-]{1,60}$'),
  utm_content text check (utm_content ~ '^[a-z0-9_-]{1,60}$'),
  link_code text check (link_code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(link_code) between 2 and 30),   -- ponto da campanha (?p=)
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create trigger site_go_links_touch before update on public.site_go_links for each row execute function private.touch_updated_at();
create trigger audit_site_go_links after insert or update or delete on public.site_go_links
  for each row execute function private.audit_row('code','destination','active');

create table public.site_go_hits (
  go_id uuid not null references public.site_go_links(id) on delete cascade,
  day date not null,
  hits bigint not null default 0,
  primary key (go_id, day)
);

alter table public.site_go_links enable row level security;
alter table public.site_go_hits enable row level security;
revoke all on public.site_go_links, public.site_go_hits from anon, authenticated, public;
grant select on public.site_go_links, public.site_go_hits to authenticated;
create policy site_go_links_read on public.site_go_links for select to authenticated
  using (private.in_org(org_id) and private.has_any_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[]));
create policy site_go_hits_read on public.site_go_hits for select to authenticated
  using (exists (select 1 from public.site_go_links g where g.id = go_id));

-- público: devolve o destino atual e conta o acesso (p_count = false para pré-visualizadores que só pedem o cabeçalho)
create or replace function public.site_go_resolve(p_code text, p_count boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare g public.site_go_links; v_query text;
begin
  select * into g from public.site_go_links where code = lower(btrim(coalesce(p_code, ''))) and active
    and org_id = (select id from public.organizations where slug = 'hp-group');
  if g.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if p_count then
    insert into public.site_go_hits (go_id, day, hits) values (g.id, (now() at time zone 'America/Sao_Paulo')::date, 1)
      on conflict (go_id, day) do update set hits = public.site_go_hits.hits + 1;
  end if;
  v_query := concat_ws('&',
    'utm_source=' || g.utm_source, 'utm_medium=' || g.utm_medium, 'utm_campaign=' || g.utm_campaign, 'utm_content=' || g.utm_content,
    'p=' || g.link_code);
  return jsonb_build_object('status', 'ok', 'url',
    g.destination || case when v_query = '' then '' when position('?' in g.destination) > 0 then '&' || v_query else '?' || v_query end);
end $$;

create or replace function public.site_go_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); g public.site_go_links; v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if v_org is null or not private.has_org_role(array['manager','ops_admin']::public.app_role[]) then raise exception 'sem permissão' using errcode = '42501'; end if;
  if v_id is not null then
    select * into g from public.site_go_links where id = v_id and org_id = v_org;
    if g.id is null then raise exception 'endereço inexistente'; end if;
  else
    g.code := lower(btrim(coalesce(p ->> 'code', '')));
  end if;
  g.label := btrim(coalesce(p ->> 'label', g.label));
  g.destination := btrim(coalesce(p ->> 'destination', g.destination));
  g.active := coalesce((p ->> 'active')::boolean, g.active, true);
  g.campaign_id := case when p ? 'campaign_id' then nullif(p ->> 'campaign_id', '')::uuid else g.campaign_id end;
  g.utm_source := case when p ? 'utm_source' then nullif(lower(btrim(p ->> 'utm_source')), '') else g.utm_source end;
  g.utm_medium := case when p ? 'utm_medium' then nullif(lower(btrim(p ->> 'utm_medium')), '') else g.utm_medium end;
  g.utm_campaign := case when p ? 'utm_campaign' then nullif(lower(btrim(p ->> 'utm_campaign')), '') else g.utm_campaign end;
  g.utm_content := case when p ? 'utm_content' then nullif(lower(btrim(p ->> 'utm_content')), '') else g.utm_content end;
  g.link_code := case when p ? 'link_code' then nullif(lower(btrim(p ->> 'link_code')), '') else g.link_code end;
  if g.campaign_id is not null then perform private.site_load_campaign(g.campaign_id); end if;
  if not private.site_destino_ok(g.destination) then
    raise exception 'Destino não permitido: use um caminho do site (começa com /) ou um endereço https de hpfisioterapia.com.br.';
  end if;
  if v_id is null then
    insert into public.site_go_links (org_id, campaign_id, code, label, destination, utm_source, utm_medium, utm_campaign, utm_content, link_code, active)
      values (v_org, g.campaign_id, g.code, g.label, g.destination, g.utm_source, g.utm_medium, g.utm_campaign, g.utm_content, g.link_code, g.active)
      returning id into v_id;
  else
    update public.site_go_links set label = g.label, destination = g.destination, active = g.active, campaign_id = g.campaign_id,
        utm_source = g.utm_source, utm_medium = g.utm_medium, utm_campaign = g.utm_campaign, utm_content = g.utm_content, link_code = g.link_code
      where id = v_id;
  end if;
  return v_id;
end $$;

revoke all on function private.site_destino_ok(text) from public, anon, authenticated;
revoke all on function public.site_go_resolve(text, boolean), public.site_go_save(jsonb) from public, anon, authenticated;
grant execute on function public.site_go_resolve(text, boolean) to anon, authenticated;
grant execute on function public.site_go_save(jsonb) to authenticated;

-- nomes dos interesses iguais aos do formulário (usados no histórico do CRM e nas métricas)
create or replace function private.site_interest_label(p text) returns text language sql immutable set search_path = '' as $$
  select case p when 'performance' then 'Performance esportiva (HP Performance)' when 'care' then 'Atendimento domiciliar (HP Care)'
    when 'academy_clinica' then 'Formação clínica (HP Academy)' when 'academy_gestao' then 'Gestão e abertura de clínica (HP Academy)'
    when 'parceria' then 'Parceria profissional' end
$$;
revoke all on function private.site_interest_label(text) from public, anon, authenticated;

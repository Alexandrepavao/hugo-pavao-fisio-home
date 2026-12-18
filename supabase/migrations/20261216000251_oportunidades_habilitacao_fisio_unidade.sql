-- HP Oportunidades: salvar a habilitação aceita o fisioterapeuta com papel POR UNIDADE (defeito achado no teste de produção de 16/12: has_org_role só vê papel da organização inteira) e o aluno com acesso por produto. Reaplicável.

create or replace function public.mkt_enablement_save(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); e public.marketplace_enablements; v_areas text[]; v_cities text[]; v_mod text[]; v_av text[]; s public.marketplace_settings; v_uf text;
begin
  if not exists (select 1 from public.marketplace_settings where org_id = v_org and module_enabled) then raise exception 'módulo indisponível' using errcode = '42501'; end if;
  -- o papel de fisioterapeuta costuma ser POR UNIDADE (unit_id preenchido): vale em qualquer unidade, como na elegibilidade (migration 250); aluno também vale pelo acesso por produto
  if not (private.has_org_role(array['partner', 'member']::public.app_role[])
          or exists (select 1 from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id and ua.status = 'active'
                      where ua.person_id = v_p and ra.role in ('physio', 'partner') and ra.revoked_at is null and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now()))
          or exists (select 1 from public.entitlements en where en.person_id = v_p and en.revoked_at is null)
          or exists (select 1 from public.academy_access a where a.person_id = v_p and a.revoked_at is null and a.suspended_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()))) then
    raise exception 'sem acesso ao módulo' using errcode = '42501';
  end if;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = v_p for update;
  if e.id is not null and e.status in ('submitted', 'approved', 'suspended') then raise exception 'cadastro já enviado: alterações passam pela revisão da HP' using errcode = '42501'; end if;
  select coalesce(array_agg(x), '{}') into v_areas from jsonb_array_elements_text(coalesce(p_data -> 'areas', '[]')) x where x in (select jsonb_array_elements_text(s.areas));
  select coalesce(array_agg(left(btrim(x), 80)), '{}') into v_cities from jsonb_array_elements_text(coalesce(p_data -> 'service_cities', '[]')) x where btrim(x) <> '';
  select coalesce(array_agg(x), '{}') into v_mod from jsonb_array_elements_text(coalesce(p_data -> 'modalities', '[]')) x where x in ('presencial', 'domiciliar', 'online');
  select coalesce(array_agg(x), '{}') into v_av from jsonb_array_elements_text(coalesce(p_data -> 'availability', '[]')) x where x in ('manha', 'tarde', 'noite', 'fim_de_semana');
  v_uf := nullif(upper(btrim(coalesce(p_data ->> 'council_uf', ''))), '');
  if v_uf is not null and v_uf !~ '^[A-Z]{2}$' then raise exception 'UF do conselho inválida'; end if;
  insert into public.marketplace_enablements (org_id, person_id, council_number, council_uf, areas, service_cities, modalities, availability, status)
    values (v_org, v_p, nullif(left(btrim(coalesce(p_data ->> 'council_number', '')), 30), ''), v_uf, v_areas, v_cities, v_mod, v_av, 'draft')
  on conflict (org_id, person_id) do update set council_number = excluded.council_number, council_uf = excluded.council_uf, areas = excluded.areas, service_cities = excluded.service_cities,
    modalities = excluded.modalities, availability = excluded.availability, status = case when public.marketplace_enablements.status = 'rejected' then 'draft' else public.marketplace_enablements.status end
  returning id into e.id;
  return e.id;
end $$;

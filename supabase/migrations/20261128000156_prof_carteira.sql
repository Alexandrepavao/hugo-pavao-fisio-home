-- Portal do fisioterapeuta v2 — carteira de pacientes do PRÓPRIO profissional (somente leitura).
-- Uma linha por paciente com vínculo assistencial ativo (mesmo critério de prof_home, para os totais baterem), com:
--   · estado da matrícula (pendente / ativo / sem matrícula) — vem de patient_enrollments, que só é legível por função;
--   · último atendimento REALIZADO e próxima consulta marcada;
--   · plano ativo: sessões previstas e realizadas desde o início do plano (os mesmos números de prof_home → "plano perto do fim").
-- Não devolve contato, endereço nem conteúdo clínico. Quem não é profissional ativo da organização recebe 42501.
-- Referências de pessoa: person_id (nunca cria nem duplica pessoa). Sem escrita.

create or replace function public.prof_carteira() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_out jsonb;
begin
  if v_uid is null or v_org is null or not exists (select 1 from public.professionals p where p.user_id = v_uid and p.org_id = v_org and p.active) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;

  with mine as (
    select distinct on (r.person_id) r.person_id, r.unit_id, r.valid_from
      from public.care_relationships r
     where r.professional_user_id = v_uid and r.org_id = v_org and r.revoked_at is null and r.valid_from <= now() and (r.valid_until is null or r.valid_until > now())
     order by r.person_id, r.valid_from desc)
  select coalesce(jsonb_agg(jsonb_build_object(
      'person_id', m.person_id, 'name', pe.full_name, 'birth_year', extract(year from pe.birth_date)::int,
      'unit_id', m.unit_id, 'unit', u.name, 'since', m.valid_from,
      'enrollment', coalesce(en.status, 'none'), 'enrollment_since', coalesce(en.activated_at, en.pending_at),
      'last_attended', la.last_at, 'next_at', nx.next_at,
      'plan_planned', pl.planned_sessions,
      'plan_done', case when pl.id is null then null else (select count(*) from public.appointments a where a.person_id = m.person_id and a.org_id = v_org and a.status = 'attended' and lower(a.period)::date >= pl.started_on) end
    ) order by pe.full_name, m.valid_from), '[]'::jsonb) into v_out
    from mine m
    join public.people pe on pe.id = m.person_id
    left join public.units u on u.id = m.unit_id
    left join lateral (select e.status, e.activated_at, e.pending_at from public.patient_enrollments e where e.org_id = v_org and e.person_id = m.person_id and e.status in ('pending', 'active') limit 1) en on true
    left join lateral (select max(lower(a.period)) last_at from public.appointments a where a.person_id = m.person_id and a.org_id = v_org and a.status = 'attended') la on true
    left join lateral (select min(lower(a.period)) next_at from public.appointments a where a.person_id = m.person_id and a.org_id = v_org and a.status in ('scheduled', 'confirmed') and lower(a.period) > now()) nx on true
    left join lateral (select p.id, p.planned_sessions, p.started_on from public.patient_plans p where p.person_id = m.person_id and p.org_id = v_org and p.status = 'active' limit 1) pl on true;
  return v_out;
end $$;

revoke all on function public.prof_carteira() from public, anon;
grant execute on function public.prof_carteira() to authenticated;

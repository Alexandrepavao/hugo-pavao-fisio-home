-- Portal do fisioterapeuta v2 (fase 2) — indicadores que faltavam, SOMENTE LEITURA e só do próprio profissional (mesmo vínculo de prof_home / prof_kpis).
--   · objetivos: alcançados no período (closed_at) e em acompanhamento hoje, dos pacientes com vínculo ativo;
--   · chamados clínicos dos MEUS pacientes: abertos, resolvidos no período e tempo médio da 1ª resposta (só chamados abertos no período e já respondidos; n explícito);
--   · avaliação → contratação: matrículas (avaliações) minhas criadas no período; as que tiveram a oportunidade ganha no CRM (contratação) e as ativadas por pagamento
--     (1ª parcela quitada) — separadas; tempo médio avaliação → ativação só entre as ativadas (n explícito); nada vira zero inventado: sem avaliação no período = null;
--   · ocupação semana a semana (minutos marcados ÷ minutos de disponibilidade cadastrada); semana sem disponibilidade = pct null.
-- Fuso America/Sao_Paulo. Não devolve nome de paciente nem conteúdo clínico.

create or replace function public.prof_kpis_extra(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_prof uuid; v_tz text := 'America/Sao_Paulo';
  v_from date := coalesce(p_from, private.today_sp() - 29); v_to date := coalesce(p_to, private.today_sp()); v_goals jsonb; v_tk jsonb; v_conv jsonb;
begin
  select id into v_prof from public.professionals where user_id = v_uid and org_id = v_org and active;
  if v_prof is null then raise exception 'sem permissão' using errcode = '42501'; end if;

  with mine as (select r.person_id from public.care_relationships r where r.professional_user_id = v_uid and r.org_id = v_org and r.revoked_at is null and r.valid_from <= now() and (r.valid_until is null or r.valid_until > now()))
  select jsonb_build_object(
      'achieved', count(*) filter (where g.status = 'achieved' and (g.closed_at at time zone v_tz)::date between v_from and v_to),
      'tracked', count(*) filter (where g.status = 'active'))
    into v_goals from public.patient_goals g join mine on mine.person_id = g.person_id where g.org_id = v_org;

  with mine as (select r.person_id from public.care_relationships r where r.professional_user_id = v_uid and r.org_id = v_org and r.revoked_at is null and r.valid_from <= now() and (r.valid_until is null or r.valid_until > now()))
  select jsonb_build_object(
      'opened', count(*) filter (where (t.created_at at time zone v_tz)::date between v_from and v_to),
      'resolved', count(*) filter (where (t.resolved_at at time zone v_tz)::date between v_from and v_to),
      'open_now', count(*) filter (where t.status in ('open', 'in_progress', 'waiting_patient')),
      'answered', count(*) filter (where (t.created_at at time zone v_tz)::date between v_from and v_to and t.first_response_at is not null),
      'avg_first_response_h', case when count(*) filter (where (t.created_at at time zone v_tz)::date between v_from and v_to and t.first_response_at is not null) = 0 then null
        else round((avg(extract(epoch from t.first_response_at - t.created_at) / 3600) filter (where (t.created_at at time zone v_tz)::date between v_from and v_to and t.first_response_at is not null))::numeric, 1) end)
    into v_tk from public.support_tickets t join mine on mine.person_id = t.person_id where t.org_id = v_org and t.category = 'clinica';

  select jsonb_build_object(
      'evaluations', count(*),
      'contracted', count(*) filter (where o.status = 'won'),
      'activated', count(*) filter (where e.status = 'active'),
      'avg_days_to_activation', case when count(*) filter (where e.status = 'active' and e.activated_at is not null) = 0 then null
        else round((avg(extract(epoch from e.activated_at - e.pending_at) / 86400) filter (where e.status = 'active' and e.activated_at is not null))::numeric, 1) end)
    into v_conv from public.patient_enrollments e left join public.opportunities o on o.id = e.opportunity_id
   where e.org_id = v_org and e.professional_id = v_prof and (e.pending_at at time zone v_tz)::date between v_from and v_to;

  return jsonb_build_object('from', v_from, 'to', v_to, 'goals', v_goals, 'tickets', v_tk,
    'conversion', case when (v_conv ->> 'evaluations')::int = 0 then null else v_conv end);
end $$;

create or replace function public.prof_occupancy_weekly(p_weeks int default 8) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_prof uuid; v_tz text := 'America/Sao_Paulo'; v_n int := least(greatest(coalesce(p_weeks, 8), 1), 26);
  v_today date := private.today_sp(); v_w0 date; v_out jsonb;
begin
  select id into v_prof from public.professionals where user_id = v_uid and org_id = v_org and active;
  if v_prof is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  v_w0 := (v_today - ((extract(isodow from v_today)::int) - 1)) - (v_n - 1) * 7;   -- segunda-feira da 1ª semana
  select coalesce(jsonb_agg(jsonb_build_object('week_start', w.ws, 'booked_min', w.booked, 'available_min', w.avail,
           'pct', case when w.avail > 0 then round((100 * w.booked / w.avail)::numeric, 1) else null end) order by w.ws), '[]'::jsonb) into v_out
    from (select s.ws,
            coalesce((select sum(extract(epoch from upper(a.period) - lower(a.period)) / 60) from public.appointments a where a.professional_id = v_prof and a.org_id = v_org
                       and a.status in ('scheduled', 'confirmed', 'attended') and (lower(a.period) at time zone v_tz)::date between s.ws and s.ws + 6), 0) booked,
            coalesce((select sum(extract(epoch from (r.end_time - r.start_time)) / 60 * (select count(*) from generate_series(s.ws, s.ws + 6, interval '1 day') g(d)
                       where extract(dow from g.d)::int = r.weekday and (r.valid_from is null or g.d::date >= r.valid_from) and (r.valid_until is null or g.d::date <= r.valid_until)))
                       from public.availability_rules r where r.professional_id = v_prof), 0) avail
            from (select (v_w0 + (i * 7))::date ws from generate_series(0, v_n - 1) i) s) w;
  return v_out;
end $$;

revoke all on function public.prof_kpis_extra(date, date), public.prof_occupancy_weekly(int) from public, anon;
grant execute on function public.prof_kpis_extra(date, date), public.prof_occupancy_weekly(int) to authenticated;

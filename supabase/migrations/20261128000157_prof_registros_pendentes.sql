-- Portal do fisioterapeuta v2 — "O que preciso registrar": atendimentos MEUS marcados como realizados, nos últimos N dias (padrão 14), que ainda não têm
-- nenhum registro de sessão (session_notes.appointment_id). Somente leitura; não devolve conteúdo clínico, só quem/quando para abrir o registro.
-- Definição única usada pelo cartão "Pendências" do Início e pela lista de detalhe (os dois somam o mesmo número).
create or replace function public.prof_registros_pendentes(p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid := private.current_org(); v_prof uuid; v_days int := least(greatest(coalesce(p_days, 14), 1), 90);
begin
  select id into v_prof from public.professionals where user_id = v_uid and org_id = v_org and active;
  if v_prof is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('appointment_id', a.id, 'starts_at', lower(a.period), 'person_id', a.person_id, 'patient', pe.full_name, 'service', s.name) order by lower(a.period) desc)
      from public.appointments a
      join public.people pe on pe.id = a.person_id
      join public.services s on s.id = a.service_id
     where a.professional_id = v_prof and a.org_id = v_org and a.status = 'attended'
       and lower(a.period) >= now() - make_interval(days => v_days) and lower(a.period) <= now()
       and not exists (select 1 from public.session_notes n where n.appointment_id = a.id)
  ), '[]'::jsonb);
end $$;
revoke all on function public.prof_registros_pendentes(int) from public, anon;
grant execute on function public.prof_registros_pendentes(int) to authenticated;

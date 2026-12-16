-- HP Oportunidades: o fisioterapeuta da casa vale como parceiro na elegibilidade (parceiro = fisioterapeuta parceiro da HP). Reaplicável. Não liga nada: módulo, habilitação e trava de pagamento seguem como estão.

create or replace function private.mkt_eligibility(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.marketplace_enablements; s public.marketplace_settings; v_org uuid; v_partner boolean; v_enrolled boolean; v_enrolled_ever boolean; v_reasons text[] := '{}'; v_ok boolean;
begin
  select org_id into v_org from public.people where id = p_person;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = p_person;
  -- parceiro = fisioterapeuta parceiro da HP: a parceria ativa OU o papel de fisioterapeuta (ativo, não revogado, na validade) valem como vínculo; a habilitação continua obrigatória
  v_partner := exists (select 1 from public.partner_profiles pp where pp.person_id = p_person and pp.status = 'active')
    or exists (select 1 from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id and ua.status = 'active'
                where ua.person_id = p_person and ra.role = 'physio' and ra.revoked_at is null and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now()));
  v_enrolled := exists (select 1 from public.entitlements en join public.courses c on c.id = en.course_id and c.status = 'published'
                         where en.person_id = p_person and en.revoked_at is null and en.valid_from <= now() and (en.valid_until is null or en.valid_until > now()))
    or exists (select 1 from public.academy_access a where a.person_id = p_person and a.revoked_at is null and a.suspended_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()));
  v_enrolled_ever := exists (select 1 from public.entitlements en where en.person_id = p_person) or exists (select 1 from public.academy_access a where a.person_id = p_person);
  if s.org_id is null or not s.module_enabled then v_reasons := array_append(v_reasons, 'module_disabled'::text); end if;
  if e.id is null then v_reasons := array_append(v_reasons, 'no_enablement'::text);
  elsif e.status in ('draft', 'submitted') then v_reasons := array_append(v_reasons, 'enablement_pending'::text);
  elsif e.status = 'rejected' then v_reasons := array_append(v_reasons, 'enablement_rejected'::text);
  elsif e.status = 'suspended' then v_reasons := array_append(v_reasons, 'suspended'::text); end if;
  if e.acquisition_blocked then v_reasons := array_append(v_reasons, 'acquisition_blocked'::text); end if;
  if not (v_partner or v_enrolled) then v_reasons := array_append(v_reasons, 'no_partnership_or_enrollment'::text); end if;
  v_ok := coalesce(array_length(v_reasons, 1), 0) = 0;
  return jsonb_build_object('person_id', p_person, 'org_id', v_org, 'partner_active', v_partner, 'enrollment_active', v_enrolled, 'enrolled_ever', v_enrolled_ever,
    'enablement_id', e.id, 'enablement_status', coalesce(e.status, 'none'), 'can_buy_credits', v_ok, 'can_acquire', v_ok, 'reasons', to_jsonb(v_reasons),
    'academy_benefit', false);                                    -- benefício educacional: estrutura existe, desligada
end $$;
revoke all on function private.mkt_eligibility(uuid) from public, anon, authenticated;

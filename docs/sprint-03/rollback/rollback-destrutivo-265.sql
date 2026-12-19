-- Sprint 03 · rollback DESTRUTIVO da migration 265. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_identity_audit(p_org uuid);
drop function if exists public.biz_identity_audit();
commit;

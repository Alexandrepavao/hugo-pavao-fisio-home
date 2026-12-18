-- ROLLBACK da migration 256 (HP Chat Sprint 02.3 — tempo real). NÃO é migration: só roda com autorização.
-- Tira as três tabelas da publicação do Realtime (nenhum dado é apagado) e o frontend volta a depender só das buscas periódicas.
-- O aviso de sistema corrigido em crm_conversation_assume é só texto; não precisa voltar.
begin;
alter publication supabase_realtime drop table public.crm_messages, public.crm_conversations, public.crm_conversation_participants;
commit;

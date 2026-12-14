-- NOVO — N25: pedido de parceria B2B pelo site público (migration 191). Transação sempre desfeita. Somente Dev/teste.
--  · visitante sem login cria empresa, contato e oportunidade na primeira etapa do funil de empresas, com histórico e tarefa
--  · reenvio idêntico não duplica; nova mensagem entra no histórico da mesma oportunidade
--  · nome de empresa repetido por outro contato não altera o cadastro existente e pede revisão
--  · campo isca, dados inválidos, falta de autorização e excesso de envios são recusados; o visitante não lê o CRM
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.send(p_name text, p_email text, p_phone text, p_company text, p_message text default null, p_segment text default 'tennis', p_consent text default 'b2b-v1', p_honeypot text default null) returns text
language sql as $$ select pg_temp.err(format('select public.b2b_lead_submit(p_name => %L, p_email => %L, p_phone => %L, p_company => %L, p_segment => %L, p_contact_consent_version => %L, p_message => %L, p_city => ''Santo André'', p_uf => ''sp'', p_role => ''Dono'', p_honeypot => %L)', p_name, p_email, p_phone, p_company, p_segment, p_consent, p_message, p_honeypot)) $$;
do $$
declare
  rep text := ''; v_org uuid; v_pipe uuid; v_first uuid; v_opp uuid; v_ent uuid; r text; n int;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select id into v_pipe from public.pipelines where org_id = v_org and kind = 'companies' limit 1;
  select id into v_first from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;

  set local role anon;
  r := pg_temp.send('Marina Teste N25', 'marina@n25.local', '(11) 90000-0001', 'Arena N25', 'Quero levar a HP para as quadras');
  reset role;
  rep := rep || pg_temp.chk(r is null, 'visitante sem login envia o pedido ' || coalesce(r, ''));
  select o.id, o.legal_entity_id into v_opp, v_ent from public.opportunities o join public.legal_entities e on e.id = o.legal_entity_id where e.legal_name = 'Arena N25';
  rep := rep || pg_temp.chk((select pipeline_id = v_pipe and stage_id = v_first and status = 'open' and source = 'site:parcerias' and title = 'Parceria Tênis — Arena N25' from public.opportunities where id = v_opp), 'oportunidade na primeira etapa do funil de empresas');
  rep := rep || pg_temp.chk((select origin = 'Site de parcerias' and city = 'Santo André' and state_uf = 'SP' from public.legal_entities where id = v_ent), 'empresa criada com cidade, UF e origem');
  rep := rep || pg_temp.chk(exists (select 1 from public.legal_entity_representatives where legal_entity_id = v_ent and is_primary and role_title = 'Dono'), 'contato principal ligado à empresa');
  rep := rep || pg_temp.chk((select count(*) = 1 and bool_and(summary like '%Quero levar a HP para as quadras%' and summary like '%Autorização de contato: b2b-v1%') from public.interactions where opportunity_id = v_opp), 'histórico com mensagem e autorização');
  rep := rep || pg_temp.chk((select count(*) from public.crm_tasks where opportunity_id = v_opp and kind = 'first_contact' and done_at is null) = 1, 'tarefa de primeiro contato');
  rep := rep || pg_temp.chk((select last_contact_at is null from public.opportunities where id = v_opp), 'envio do site não conta como contato feito');

  set local role anon;
  r := pg_temp.send('Marina Teste N25', 'marina@n25.local', '(11) 90000-0001', 'Arena N25', 'Quero levar a HP para as quadras');
  reset role;
  rep := rep || pg_temp.chk(r is null and (select count(*) from public.interactions where opportunity_id = v_opp) = 1 and (select count(*) from public.legal_entities where legal_name = 'Arena N25') = 1, 'reenvio idêntico não duplica nada');

  set local role anon;
  r := pg_temp.send('Marina Teste N25', 'marina@n25.local', '(11) 90000-0001', 'arena n25', 'Posso na quinta');
  reset role;
  rep := rep || pg_temp.chk(r is null and (select count(*) from public.interactions where opportunity_id = v_opp) = 2 and (select count(*) from public.opportunities where legal_entity_id = v_ent) = 1, 'nova mensagem vai para a mesma oportunidade');

  set local role anon;
  r := pg_temp.send('Outro Contato N25', 'outro@n25.local', '(11) 90000-0002', 'Arena N25');
  reset role;
  rep := rep || pg_temp.chk(r is null and (select count(*) from public.legal_entities where legal_name = 'Arena N25') = 2, 'outro contato com o mesmo nome: cadastro separado');
  rep := rep || pg_temp.chk((select email_general = 'marina@n25.local' from public.legal_entities where id = v_ent) and (select count(*) from public.legal_entity_representatives where legal_entity_id = v_ent) = 1, 'cadastro existente não é alterado por visitante');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_tasks where kind = 'dedupe_review' and title = 'Revisar possível duplicidade — Arena N25'), 'duplicidade vira tarefa de revisão');

  set local role anon;
  r := pg_temp.send('Robô', 'robo@n25.local', '(11) 90000-0003', 'Spam N25', null, 'tennis', 'b2b-v1', 'http://spam');
  rep := rep || pg_temp.chk(r is null, 'campo isca responde sem erro');
  rep := rep || pg_temp.chk(pg_temp.send('Ana', 'sem-arroba', '(11) 90000-0004', 'X N25') like '%E-mail inválido%', 'e-mail inválido recusado');
  rep := rep || pg_temp.chk(pg_temp.send('Ana', 'ana@n25.local', '123', 'X N25') like '%WhatsApp inválido%', 'telefone inválido recusado');
  rep := rep || pg_temp.chk(pg_temp.send('Ana', 'ana@n25.local', '(11) 90000-0004', 'X N25', null, 'xadrez') like '%tipo do seu espaço%', 'tipo fora da lista recusado');
  rep := rep || pg_temp.chk(pg_temp.send('Ana', 'ana@n25.local', '(11) 90000-0004', 'X N25', null, 'tennis', '') like '%Autorização de contato%', 'sem autorização recusado');
  r := pg_temp.err('select count(*) from public.opportunities');
  rep := rep || pg_temp.chk(r like '42501%' or (select count(*) from public.opportunities) = 0, 'visitante não lê o CRM');
  reset role;
  rep := rep || pg_temp.chk(not exists (select 1 from public.legal_entities where legal_name in ('Spam N25', 'X N25')), 'nada gravado pelos envios recusados');

  set local role anon;
  r := pg_temp.send('Marina Teste N25', 'marina@n25.local', '(11) 90000-0001', 'Arena N25', 'quinto envio');
  rep := rep || pg_temp.chk(r is null, 'quinto envio do mesmo endereço ainda passa');
  r := pg_temp.send('Marina Teste N25', 'marina@n25.local', '(11) 90000-0001', 'Arena N25', 'sexto envio');
  rep := rep || pg_temp.chk(r is not null, 'sexto envio em 10 minutos é recusado');
  reset role;

  raise exception 'RELATORIO_N25%', rep;
end $$;

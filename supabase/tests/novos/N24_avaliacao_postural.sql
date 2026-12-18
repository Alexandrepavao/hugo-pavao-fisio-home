-- NOVO — N24: HP Avaliação Postural (migration 158). Transação sempre desfeita (inclusive os arquivos de teste no armazenamento). Somente Dev/teste. Dados 100% fictícios.
--  · só a fisioterapeuta com vínculo assistencial abre/edita; gestão, outra fisioterapeuta e paciente NÃO leem o rascunho (nem por SQL nem pelo bucket)
--  · foto do corpo exige o consentimento imagem_video CONCEDIDO (revogar bloqueia fotos novas); o acesso clínico fica registrado
--  · ângulos calculados no banco (referências conhecidas: 90°, 0°, reta inclinada, foto não quadrada); entradas inválidas recusadas
--  · publicar cria versão; o paciente só vê o publicado e só as fotos marcadas; anotação interna e achados nunca saem; retirar da área do paciente fecha o acesso ao arquivo
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare
  rep text := ''; v_org uuid; ua uuid; n int; j jsonb; j2 jsonb; v_a uuid; v_rev int; r jsonb; ph1 uuid; ph2 uuid; path1 text; path2 text; v_ver int; v_err text; mk jsonb;
  u_phy uuid := gen_random_uuid(); u_phy2 uuid := gen_random_uuid(); u_mgr uuid := gen_random_uuid(); u_p1 uuid := gen_random_uuid(); u_p2 uuid := gen_random_uuid();
  pe_phy uuid; pe_phy2 uuid; p1 uuid; p2 uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N24', 'n24-a') returning id into ua;
  insert into auth.users (id, aud, role, email) select x, 'authenticated', 'authenticated', x::text || '@n24.local' from unnest(array[u_phy, u_phy2, u_mgr, u_p1, u_p2]) x;
  insert into public.people (org_id, unit_id, full_name) select v_org, ua, x from unnest(array['Fisio N24', 'Fisio N24 Dois', 'Paciente N24 Um', 'Paciente N24 Dois']) x;
  select id into pe_phy from public.people where org_id = v_org and full_name = 'Fisio N24' order by created_at desc limit 1;
  select id into pe_phy2 from public.people where org_id = v_org and full_name = 'Fisio N24 Dois' order by created_at desc limit 1;
  select id into p1 from public.people where org_id = v_org and full_name = 'Paciente N24 Um' order by created_at desc limit 1;
  select id into p2 from public.people where org_id = v_org and full_name = 'Paciente N24 Dois' order by created_at desc limit 1;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_phy, v_org, pe_phy, 'Fisio'), (u_phy2, v_org, pe_phy2, 'Fisio2'), (u_mgr, v_org, null, 'Gestor'), (u_p1, v_org, p1, 'P1'), (u_p2, v_org, p2, 'P2');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_phy, 'physio', ua), (v_org, u_phy2, 'physio', ua), (v_org, u_mgr, 'manager', null), (v_org, u_p1, 'member', null), (v_org, u_p2, 'member', null);
  insert into public.professionals (org_id, user_id, person_id, display_name) values (v_org, u_phy, pe_phy, 'Fisio N24'), (v_org, u_phy2, pe_phy2, 'Fisio N24 Dois');
  insert into public.care_relationships (org_id, unit_id, professional_user_id, person_id, granted_by) values (v_org, ua, u_phy, p1, u_phy);   -- só a fisio 1 tem vínculo com o paciente 1

  -- ---------------- 1. superfície e privacidade
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.posture_list(uuid)', 'execute') and not has_function_privilege('anon', 'public.my_posture()', 'execute')
    and has_function_privilege('authenticated', 'public.posture_open(uuid)', 'execute'), 'funções não ficam abertas ao anônimo; só ao usuário autenticado');
  rep := rep || pg_temp.chk((select count(*) from public.posture_finding_catalog where org_id = v_org and created_by is null) = 0 and (select public from storage.buckets where id = 'posture-private') = false
    and (select file_size_limit from storage.buckets where id = 'posture-private') = 5242880, 'catálogo de achados nasce vazio (nada inventado); bucket privado com limite de 5 MB');
  set local role authenticated; perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk(pg_temp.err('select count(*) from public.posture_assessments') like '42501%' and pg_temp.err('select count(*) from public.posture_photos') like '42501%'
    and pg_temp.err('select count(*) from public.posture_marks') like '42501%' and pg_temp.err('select count(*) from public.posture_publications') like '42501%', 'tabelas sem acesso direto (só funções)');
  v_a := public.posture_create(p1);
  rep := rep || pg_temp.chk((public.posture_open(v_a) ->> 'assessed_on')::date = (now() at time zone 'America/Sao_Paulo')::date, 'sem data informada, vale o "hoje" de São Paulo (e não o do relógio UTC do banco)');
  rep := rep || pg_temp.chk(v_a is not null, 'a fisioterapeuta com vínculo cria a avaliação postural');
  j := public.posture_open(v_a); v_rev := (j ->> 'rev')::int;
  rep := rep || pg_temp.chk(j ->> 'status' = 'draft' and (j ->> 'consent_ok')::boolean = false and (j ->> 'can_publish')::boolean = false and jsonb_array_length(j -> 'photos') = 0, 'nasce em rascunho, sem consentimento, sem fotos e sem poder publicar');
  perform pg_temp.as_user(u_phy2);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_open(%L)', v_a)) like '42501%' and pg_temp.err(format('select public.posture_create(%L)', p1)) like '42501%' and pg_temp.err(format('select public.posture_list(%L)', p1)) like '42501%', 'outra fisioterapeuta (sem vínculo) NÃO abre, não cria e não lista');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_open(%L)', v_a)) like '42501%' and pg_temp.err(format('select public.posture_list(%L)', p1)) like '42501%', 'gestão (sem papel de fisioterapeuta) NÃO lê');
  perform pg_temp.as_user(u_p1);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_open(%L)', v_a)) like '42501%' and (public.my_posture() -> 'items') = '[]'::jsonb, 'o paciente NÃO abre o rascunho e nada aparece antes de publicar');
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.clinical_access_log where person_id = p1 and accessed_by = u_phy and scope = 'postura'), 'o acesso clínico fica registrado (escopo postura)');

  -- ---------------- 2. consentimento e fotos
  set local role authenticated; perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_photo_register(%L, ''anterior'', 1000, 1000)', v_a)) like 'P0011%', 'sem o consentimento de imagem, a foto é recusada');
  reset role;
  insert into public.consents (org_id, person_id, kind, granted, version, text_snapshot) values (v_org, p1, 'imagem_video', true, 'v0-minuta', 'teste');
  set local role authenticated; perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_photo_register(%L, ''diagonal'', 1000, 1000)', v_a)) like 'P0001%' and pg_temp.err(format('select public.posture_photo_register(%L, ''anterior'', 10, 1000)', v_a)) like 'P0001%', 'vista e tamanho inválidos são recusados');
  r := public.posture_photo_register(v_a, 'anterior', 1000, 1000); ph1 := (r ->> 'photo_id')::uuid; path1 := r ->> 'path';
  rep := rep || pg_temp.chk(path1 = ph1::text || '/foto.jpg', 'foto registrada com caminho {id}/foto.jpg');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_photo_confirm(%L)', ph1)) like 'P0001%', 'confirmar sem o arquivo no armazenamento é recusado');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into storage.objects (bucket_id, name, owner) values (''posture-private'', ''%s/outro.jpg'', %L)', ph1, u_phy)) is not null, 'envio com nome fora do padrão é recusado pela política do bucket');
  perform pg_temp.as_user(u_phy2);
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into storage.objects (bucket_id, name, owner) values (''posture-private'', %L, %L)', path1, u_phy2)) is not null, 'outra fisioterapeuta NÃO envia arquivo para a foto de outro');
  perform pg_temp.as_user(u_phy);
  insert into storage.objects (bucket_id, name, owner) values ('posture-private', path1, u_phy);
  rep := rep || pg_temp.chk(true, 'a fisioterapeuta com vínculo envia o arquivo da foto');
  j := public.posture_photo_confirm(ph1);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'photos') = 1 and (j -> 'photos' -> 0 ->> 'view') = 'anterior' and (j ->> 'rev')::int > v_rev, 'confirmar publica a foto na avaliação e avança a revisão');
  select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 1, 'a fisioterapeuta com vínculo lê o arquivo');
  v_err := pg_temp.err('update storage.objects set name = ''x/y.jpg'' where bucket_id = ''posture-private''');         -- bloqueado com erro ou sem afetar linha: o arquivo continua no lugar
  rep := rep || pg_temp.chk((select count(*) from storage.objects where bucket_id = 'posture-private' and name = path1) = 1, 'ninguém renomeia nem sobrescreve foto pela API de arquivos (sem política de update)');
  v_err := pg_temp.err('delete from storage.objects where bucket_id = ''posture-private''');
  rep := rep || pg_temp.chk((select count(*) from storage.objects where bucket_id = 'posture-private' and name = path1) = 1, 'ninguém apaga foto pela API de arquivos (sem política de delete)');
  perform pg_temp.as_user(u_phy2); select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 0, 'outra fisioterapeuta NÃO lê o arquivo');
  perform pg_temp.as_user(u_mgr); select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 0, 'gestão NÃO lê o arquivo');
  perform pg_temp.as_user(u_p1); select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 0, 'o paciente NÃO lê o arquivo antes de publicado');

  -- ---------------- 3. ângulos (calculados no banco)
  perform pg_temp.as_user(u_phy);
  j := public.posture_marks_save(ph1, '[{"kind":"angle3","label":"Ombros e tronco","points":[{"x":0.5,"y":0},{"x":0.5,"y":0.5},{"x":1,"y":0.5}]},
    {"kind":"line","ref":"horizontal","label":"Linha dos ombros","points":[{"x":0.2,"y":0.5},{"x":0.8,"y":0.5}]},
    {"kind":"line","ref":"vertical","label":"Eixo","points":[{"x":0.5,"y":0.2},{"x":0.6,"y":0.7}]},
    {"kind":"line","ref":"horizontal","label":"Pelve","points":[{"x":0.2,"y":0.5},{"x":0.7,"y":0.6}]}]');
  mk := j -> 'photos' -> 0 -> 'marks';
  rep := rep || pg_temp.chk((mk -> 0 ->> 'value')::numeric = 90.0, 'ângulo entre ponto acima e ponto à direita do vértice = 90,0°');
  rep := rep || pg_temp.chk((mk -> 1 ->> 'value')::numeric = 0.0, 'reta horizontal sobre a horizontal = 0,0°');
  rep := rep || pg_temp.chk((mk -> 2 ->> 'value')::numeric = 11.3 and (mk -> 3 ->> 'value')::numeric = 11.3, 'inclinações conhecidas (atan 0,1/0,5 = 11,3°); + quando o 2º ponto está mais baixo/à direita');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_marks_save(%L, %L)', ph1, '[{"kind":"angle3","points":[{"x":0.1,"y":0.1},{"x":0.1,"y":0.1},{"x":0.9,"y":0.9}]}]')) like 'P0001%'
    and pg_temp.err(format('select public.posture_marks_save(%L, %L)', ph1, '[{"kind":"angle3","points":[{"x":0.1,"y":0.1},{"x":0.5,"y":0.5}]}]')) like 'P0001%'
    and pg_temp.err(format('select public.posture_marks_save(%L, %L)', ph1, '[{"kind":"line","ref":"horizontal","points":[{"x":0.1,"y":0.1},{"x":1.5,"y":0.5}]}]')) like 'P0001%'
    and pg_temp.err(format('select public.posture_marks_save(%L, %L)', ph1, '[{"kind":"line","points":[{"x":0.1,"y":0.1},{"x":0.5,"y":0.5}]}]')) like 'P0001%', 'pontos coincidentes, quantidade errada, fora da foto e reta sem referência são recusados');
  rep := rep || pg_temp.chk(jsonb_array_length(public.posture_open(v_a) -> 'photos' -> 0 -> 'marks') = 4, 'as recusas não apagam as marcas válidas (a gravação é atômica)');
  reset role;
  -- foto não quadrada: pontos normalizados (0,0)->(1,1) em 2000x1000 = reta de 26,6° (não 45°)
  insert into public.posture_photos (org_id, assessment_id, person_id, view, width, height, uploaded_at, created_by) values (v_org, v_a, p1, 'lateral_d', 2000, 1000, now(), u_phy) returning id into ph2;
  rep := rep || pg_temp.chk(private.posture_mark_value('line', 'horizontal', '[{"x":0,"y":0},{"x":1,"y":1}]', 2000, 1000) = 26.6 and private.posture_mark_value('line', 'horizontal', '[{"x":0,"y":0},{"x":1,"y":1}]', 1000, 1000) = 45.0, 'o ângulo é calculado em pixels: foto 2000×1000 não distorce (26,6° e não 45°)');
  delete from public.posture_photos where id = ph2;

  -- ---------------- 4. achados, concorrência, finalizar e publicar
  set local role authenticated; perform pg_temp.as_user(u_phy);
  j := public.posture_findings_save(v_a, '[{"view":"anterior","label":"Achado de teste A","side":"D","note":"obs"},{"label":"Achado geral de teste"}]');
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'findings') = 2 and pg_temp.err(format('select public.posture_findings_save(%L, ''[{"label":"x"}]'')', v_a)) like 'P0001%', 'achados gravados; descrição curta demais é recusada');
  v_rev := (public.posture_open(v_a) ->> 'rev')::int;
  j := public.posture_save(v_a, v_rev, '{"internal_notes":"NOTA-INTERNA-SECRETA","setup_notes":"1,5 m da parede","patient_summary":"Resumo simples para o paciente."}');
  rep := rep || pg_temp.chk((j ->> 'rev')::int = v_rev + 1, 'salvar avança a revisão');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_save(%L, %s, ''{"setup_notes":"x"}'')', v_a, v_rev)) like 'P0010%', 'edição com revisão antiga é recusada (conflito)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_save(%L, %s, ''{"status":"finalized"}'')', v_a, v_rev + 1)) like 'P0001%', 'campo não permitido é recusado');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_publish(%L)', v_a)) like 'P0001%', 'não publica sem finalizar nem marcar foto para o paciente');
  j := public.posture_photo_flags(ph1, true, true);
  j := public.posture_finalize(v_a);
  rep := rep || pg_temp.chk(j ->> 'status' = 'finalized' and (j ->> 'can_publish')::boolean and pg_temp.err(format('select public.posture_save(%L, %s, ''{"setup_notes":"y"}'')', v_a, (j ->> 'rev')::int)) like 'P0001%', 'finalizada: pode publicar e não aceita mais edição até reabrir');
  r := public.posture_publish(v_a);
  rep := rep || pg_temp.chk((r ->> 'version')::int = 1 and (r ->> 'created')::boolean, 'publicar cria a versão 1');
  rep := rep || pg_temp.chk((public.posture_publish(v_a) ->> 'created')::boolean = false, 'publicar de novo sem mudança não duplica a versão');

  -- ---------------- 5. o paciente vê só o publicado
  perform pg_temp.as_user(u_p1);
  j := public.my_posture();
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'items') = 1 and (j #>> '{items,0,content,summary}') = 'Resumo simples para o paciente.' and jsonb_array_length(j #> '{items,0,content,photos}') = 1
    and jsonb_array_length(j #> '{items,0,content,photos,0,marks}') = 4, 'o paciente vê a avaliação publicada: resumo, foto marcada e as marcas liberadas');
  rep := rep || pg_temp.chk(position('NOTA-INTERNA' in j::text) = 0 and position('Achado' in j::text) = 0 and position('setup' in j::text) = 0 and position('1,5 m' in j::text) = 0, 'anotação interna, achados e padronização NUNCA chegam ao paciente');
  select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 1, 'o paciente lê o arquivo da foto publicada');
  perform pg_temp.as_user(u_p2); select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk(n = 0 and (public.my_posture() -> 'items') = '[]'::jsonb, 'outro paciente NÃO vê arquivo nem avaliação');

  -- ---------------- 6. reabrir, mudar e republicar; retirar da área do paciente
  perform pg_temp.as_user(u_phy);
  j := public.posture_reopen(v_a);
  rep := rep || pg_temp.chk(j ->> 'status' = 'draft' and (j ->> 'patient_visible')::boolean, 'reabrir não tira da área do paciente (ele segue vendo a versão publicada)');
  j := public.posture_photo_flags(ph1, true, false);
  rep := rep || pg_temp.chk((j ->> 'unpublished_changes')::boolean, 'alteração depois de publicar fica marcada como não publicada');
  perform pg_temp.as_user(u_p1);
  rep := rep || pg_temp.chk(jsonb_array_length(public.my_posture() #> '{items,0,content,photos,0,marks}') = 4, 'enquanto não republica, o paciente continua vendo a versão antiga');
  perform pg_temp.as_user(u_phy);
  perform public.posture_finalize(v_a); r := public.posture_publish(v_a);
  rep := rep || pg_temp.chk((r ->> 'version')::int = 2, 'republicar cria a versão 2');
  perform pg_temp.as_user(u_p1);
  rep := rep || pg_temp.chk(jsonb_array_length(public.my_posture() #> '{items,0,content,photos,0,marks}') = 0, 'a versão 2 sem marcas liberadas não mostra as marcas');
  perform pg_temp.as_user(u_phy);
  j := public.posture_unpublish(v_a);
  perform pg_temp.as_user(u_p1); select count(*) into n from storage.objects where bucket_id = 'posture-private';
  rep := rep || pg_temp.chk((public.my_posture() -> 'items') = '[]'::jsonb and n = 0, 'retirar da área do paciente fecha a avaliação e o arquivo');

  -- ---------------- 7. refazer a vista, consentimento revogado, catálogo
  perform pg_temp.as_user(u_phy);
  perform public.posture_reopen(v_a);
  r := public.posture_photo_register(v_a, 'anterior', 1200, 1600);
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.posture_photos where assessment_id = v_a and view = 'anterior' and deleted_at is null) = 1 and (select deleted_at from public.posture_photos where id = ph1) is not null, 'refazer a vista retira a foto anterior (continua guardada) e registra a nova');
  insert into public.consents (org_id, person_id, kind, granted, version, text_snapshot) values (v_org, p1, 'imagem_video', false, 'v0-minuta', 'teste revogado');
  set local role authenticated; perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_photo_register(%L, ''posterior'', 1000, 1000)', v_a)) like 'P0011%', 'consentimento revogado bloqueia foto nova');
  rep := rep || pg_temp.chk((public.posture_list(p1) ->> 'consent_ok')::boolean = false and jsonb_array_length(public.posture_list(p1) -> 'items') = 1, 'a lista mostra a situação do consentimento e a avaliação existente');
  perform pg_temp.as_user(u_phy2);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.posture_catalog_save(null, ''Item'', null, ''draft'')')) like '42501%', 'fisioterapeuta NÃO cadastra no catálogo de achados');
  perform pg_temp.as_user(u_mgr);
  perform public.posture_catalog_save(null, 'Item rascunho N24', 'anterior', 'draft');
  perform public.posture_catalog_save(null, 'Item aprovado N24', null, 'approved');
  rep := rep || pg_temp.chk(jsonb_array_length(public.posture_catalog_list()) = 2, 'a gestão vê rascunhos e aprovados do catálogo');
  perform pg_temp.as_user(u_phy2);
  rep := rep || pg_temp.chk(jsonb_array_length(public.posture_catalog_list()) = 1 and (public.posture_catalog_list() -> 0 ->> 'label') = 'Item aprovado N24', 'a fisioterapeuta vê só os aprovados');
  perform pg_temp.as_user(u_p1);
  rep := rep || pg_temp.chk(pg_temp.err('select public.posture_catalog_list()') like '42501%', 'paciente NÃO lê o catálogo');
  reset role;
  raise exception 'RELATORIO_N24%', rep;
end $$;

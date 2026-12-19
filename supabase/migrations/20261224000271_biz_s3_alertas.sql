-- HP Group Hub · Sprint 03.6 — ALERTAS E RECOMENDAÇÕES COMERCIAIS EXPLICÁVEIS (somente leitura; aditiva; apenas administradores).
-- Cada alerta traz: regra, evidência (texto), período, indicador, valor atual × anterior, tamanho da amostra e ação sugerida.
-- Regras com amostra insuficiente NÃO disparam: aparecem como "amostra insuficiente" em `rules`, com o motivo. Nada é alterado automaticamente:
-- nenhuma campanha é pausada, nenhum orçamento é mudado e nenhuma mensagem é enviada (o resultado é só texto para a pessoa decidir).

create or replace function private.biz_brl(p_micros numeric) returns text language sql immutable set search_path = '' as $$
  select case when p_micros is null then 'sem dados' else 'R$ ' || translate(to_char(round(p_micros / 1000000, 2), 'FM999,999,999,990.00'), ',.', '.,') end $$;
create or replace function private.biz_pct(p_ratio numeric, p_digits int default 1) returns text language sql immutable set search_path = '' as $$
  select case when p_ratio is null then 'sem dados' else translate(to_char(round(p_ratio * 100, p_digits), case when p_digits > 0 then 'FM990.' || repeat('0', p_digits) else 'FM990' end), '.', ',') || '%' end $$;

-- catálogo das regras (mesmo texto mostrado na tela)
create or replace function public.biz_alert_rules() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_org() is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_array(
    jsonb_build_object('rule', 'campanha_sem_conversa', 'name', 'Campanha com gasto e sem conversa', 'when', 'Gasto ≥ R$ 50 no período e nenhuma conversa de WhatsApp ligada aos leads da campanha.', 'min_sample', 'gasto ≥ R$ 50', 'severity', 'atencao'),
    jsonb_build_object('rule', 'muitos_leads_poucas_vendas', 'name', 'Muitos leads e nenhuma venda', 'when', '20 ou mais leads de uma campanha e nenhum contrato fechado.', 'min_sample', '20 leads', 'severity', 'atencao'),
    jsonb_build_object('rule', 'queda_criativo', 'name', 'Queda de desempenho do anúncio', 'when', 'CTR caiu 30% ou mais (relativo) contra o período anterior, com 1.000 impressões ou mais nos dois períodos.', 'min_sample', '1.000 impressões em cada período', 'severity', 'atencao'),
    jsonb_build_object('rule', 'pico_cac', 'name', 'Aumento do CAC de mídia', 'when', 'CAC de mídia subiu 30% ou mais contra o período anterior, com 5 ou mais clientes novos nos dois períodos.', 'min_sample', '5 clientes novos em cada período', 'severity', 'atencao'),
    jsonb_build_object('rule', 'queda_conversao', 'name', 'Queda da conversão lead → contrato', 'when', 'Taxa caiu 25% ou mais (relativo) contra o período anterior, com 30 ou mais leads nos dois períodos.', 'min_sample', '30 leads em cada período', 'severity', 'atencao'),
    jsonb_build_object('rule', 'alta_no_show', 'name', 'Aumento de faltas (no-show)', 'when', 'Taxa de faltas subiu 10 pontos percentuais ou mais, com 20 ou mais atendimentos/faltas nos dois períodos.', 'min_sample', '20 atendimentos em cada período', 'severity', 'atencao'),
    jsonb_build_object('rule', 'leads_sem_atendimento', 'name', 'Leads sem atendimento', 'when', '3 ou mais leads em aberto, com mais de 24 h e sem primeira resposta.', 'min_sample', '3 leads', 'severity', 'atencao'),
    jsonb_build_object('rule', 'resposta_lenta', 'name', 'Primeira resposta lenta', 'when', 'Mediana da primeira resposta acima de 60 min, com 10 ou mais leads respondidos.', 'min_sample', '10 leads respondidos', 'severity', 'atencao'),
    jsonb_build_object('rule', 'conversas_sem_retorno', 'name', 'Conversas sem retorno', 'when', 'Conversas abertas em que a última mensagem é do cliente há mais de 24 h.', 'min_sample', '1 conversa', 'severity', 'atencao'),
    jsonb_build_object('rule', 'melhor_retorno', 'name', 'Campanha com melhor retorno', 'when', 'Maior ROAS recebido entre campanhas com 3 ou mais vendas creditáveis e gasto ≥ R$ 100.', 'min_sample', '3 vendas e R$ 100', 'severity', 'positivo'),
    jsonb_build_object('rule', 'gargalo_funil', 'name', 'Maior gargalo do funil', 'when', 'Etapa com a menor conversão (lead → agendamento, agendamento → comparecimento, comparecimento → contrato), com 20 ou mais na etapa de origem.', 'min_sample', '20 na etapa de origem', 'severity', 'info'),
    jsonb_build_object('rule', 'divergencia_atribuicao', 'name', 'Divergência entre modelos de atribuição', 'when', '15% ou mais dos leads pagos mudam de campanha entre “último toque pago” e “primeiro toque pago”, com 20 ou mais leads pagos.', 'min_sample', '20 leads pagos', 'severity', 'info'));
end $$;
revoke all on function public.biz_alert_rules() from public, anon;
grant execute on function public.biz_alert_rules() to authenticated;

create or replace function private.biz_alert(p_rule text, p_sev text, p_title text, p_entity jsonb, p_indicator text, p_cur numeric, p_prev numeric, p_unit text, p_sample numeric, p_min numeric, p_period jsonb, p_cmp jsonb, p_evidence text[], p_action text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('rule', p_rule, 'severity', p_sev, 'title', p_title, 'entity', p_entity, 'indicator', p_indicator, 'current', p_cur, 'previous', p_prev, 'unit', p_unit,
    'sample', p_sample, 'min_sample', p_min, 'period', p_period, 'comparison_period', p_cmp, 'evidence', to_jsonb(p_evidence), 'action', p_action) $$;

create or replace function public.biz_alerts(p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb); n int; pf date; pt date;
  per jsonb; cmp jsonb; kc jsonb; kp jsonb; dc jsonb; dp jsonb; ac jsonb; ap jsonb; dl jsonb; df jsonb; alerts jsonb := '[]'::jsonb; rules jsonb := '{}'::jsonb;
  r jsonb; r2 jsonb; hit int; cnt int; v1 numeric; v2 numeric; v3 numeric; v4 numeric; v5 numeric; tot numeric; moved numeric; best jsonb; mn numeric; mn_name text; rate numeric; den numeric;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  n := p_to - p_from + 1; pf := p_from - n; pt := p_from - 1;
  per := jsonb_build_object('from', p_from, 'to', p_to); cmp := jsonb_build_object('from', pf, 'to', pt);
  kc := public.biz_kpis(p_from, p_to, m, f); kp := public.biz_kpis(pf, pt, m, f);
  dc := public.biz_drilldown('campaign', null, p_from, p_to, m, f); ac := public.biz_drilldown('ad', null, p_from, p_to, m, f); ap := public.biz_drilldown('ad', null, pf, pt, m, f);

  -- R01 campanha com gasto e sem conversa
  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'spend_micros') is not null and (r ->> 'spend_micros')::numeric >= 50000000 then
      cnt := cnt + 1;
      if (r ->> 'conversations')::int = 0 then hit := hit + 1;
        alerts := alerts || private.biz_alert('campanha_sem_conversa', case when (r ->> 'leads')::int = 0 then 'atencao' else 'info' end, 'Campanha com gasto e sem conversas',
          jsonb_build_object('type', 'campaign', 'id', r ->> 'id', 'name', r ->> 'name'), 'conversas iniciadas', 0, null, 'n', (r ->> 'spend_micros')::numeric, 50000000, per, null,
          array['Gasto no período: ' || private.biz_brl((r ->> 'spend_micros')::numeric), 'Leads com origem nesta campanha: ' || (r ->> 'leads'), 'Conversas de WhatsApp ligadas a esses leads: 0'],
          case when (r ->> 'leads')::int = 0 then 'Confirme se o anúncio está entregando e se o destino (WhatsApp ou formulário) está funcionando. A decisão de pausar ou ajustar é sua; nada foi alterado.'
               else 'Há leads, mas nenhuma conversa foi ligada a eles: verifique se o destino é o WhatsApp e se a conversa está sendo vinculada à pessoa.' end);
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('campanha_sem_conversa', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com gasto ≥ R$ 50 no período.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' campanha(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' campanha(s) avaliada(s)') end);

  -- R02 muitos leads, nenhuma venda
  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'leads')::int >= 20 then cnt := cnt + 1;
      if (r ->> 'contracts')::int = 0 then hit := hit + 1;
        alerts := alerts || private.biz_alert('muitos_leads_poucas_vendas', 'atencao', 'Muitos leads e nenhum contrato', jsonb_build_object('type', 'campaign', 'id', r ->> 'id', 'name', r ->> 'name'), 'contratos fechados', 0, null, 'n', (r ->> 'leads')::numeric, 20, per, null,
          array['Leads da campanha no período: ' || (r ->> 'leads'), 'Contratos fechados: 0', 'Agendamentos: ' || (r ->> 'scheduled') || ' · comparecimentos: ' || (r ->> 'attended')],
          'Veja onde os leads param (atendimento, agendamento ou comparecimento) na Jornada e no Funil antes de mexer no anúncio. Leads recentes ainda podem fechar.');
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('muitos_leads_poucas_vendas', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com 20 leads ou mais.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' campanha(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' campanha(s) avaliada(s)') end);

  -- R03 queda de desempenho do anúncio (CTR)
  hit := 0; cnt := 0;
  for r in select x from jsonb_array_elements(ac -> 'rows') x loop
    select x into r2 from jsonb_array_elements(ap -> 'rows') x where x ->> 'key' = r ->> 'key' limit 1;
    if r2 is not null and (r ->> 'impressions') is not null and (r2 ->> 'impressions') is not null and (r ->> 'impressions')::numeric >= 1000 and (r2 ->> 'impressions')::numeric >= 1000 and (r ->> 'ctr') is not null and (r2 ->> 'ctr') is not null and (r2 ->> 'ctr')::numeric > 0 then
      cnt := cnt + 1;
      if ((r ->> 'ctr')::numeric - (r2 ->> 'ctr')::numeric) / (r2 ->> 'ctr')::numeric <= -0.30 then hit := hit + 1;
        alerts := alerts || private.biz_alert('queda_criativo', 'atencao', 'Queda de desempenho do anúncio', jsonb_build_object('type', 'ad', 'id', r ->> 'id', 'name', r ->> 'name'), 'CTR', (r ->> 'ctr')::numeric, (r2 ->> 'ctr')::numeric, 'razão', (r ->> 'impressions')::numeric, 1000, per, cmp,
          array['CTR atual: ' || private.biz_pct((r ->> 'ctr')::numeric, 2) || ' · anterior: ' || private.biz_pct((r2 ->> 'ctr')::numeric, 2), 'Impressões: ' || (r ->> 'impressions') || ' agora e ' || (r2 ->> 'impressions') || ' antes',
                 'Queda relativa de ' || private.biz_pct(abs(((r ->> 'ctr')::numeric - (r2 ->> 'ctr')::numeric) / (r2 ->> 'ctr')::numeric), 0)],
          'Compare o criativo com os demais do conjunto e verifique saturação de público (frequência). Considere renovar o criativo; nada foi alterado.');
      end if;
    end if;
  end loop;
  rules := rules || jsonb_build_object('queda_criativo', case when cnt = 0 then jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhum anúncio com 1.000 impressões ou mais nos dois períodos.') when hit > 0 then jsonb_build_object('status', 'disparada', 'note', hit || ' anúncio(s)') else jsonb_build_object('status', 'ok', 'note', cnt || ' anúncio(s) avaliado(s)') end);

  -- R04 pico de CAC
  v1 := (kc #>> '{aquisicao,cac_midia,value}')::numeric; v2 := (kp #>> '{aquisicao,cac_midia,value}')::numeric; v3 := (kc #>> '{aquisicao,clientes_novos,value}')::numeric; v4 := (kp #>> '{aquisicao,clientes_novos,value}')::numeric;
  if v1 is null or v2 is null or v2 <= 0 or v3 < 5 or v4 < 5 then
    rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de CAC e de 5 ou mais clientes novos nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif (v1 - v2) / v2 >= 0.30 then
    alerts := alerts || private.biz_alert('pico_cac', 'atencao', 'CAC de mídia em alta', jsonb_build_object('type', 'org'), 'CAC de mídia', v1, v2, 'micros', v3, 5, per, cmp,
      array['CAC atual: ' || private.biz_brl(v1) || ' · anterior: ' || private.biz_brl(v2), 'Aumento de ' || private.biz_pct((v1 - v2) / v2, 0), 'Clientes novos: ' || v3 || ' agora e ' || v4 || ' antes'],
      'Veja em Campanhas qual delas puxou o aumento (gasto crescente sem clientes novos) antes de decidir. O CAC considera só mídia.');
    rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', 'disparada', 'note', 'CAC +' || private.biz_pct((v1 - v2) / v2, 0)));
  else rules := rules || jsonb_build_object('pico_cac', jsonb_build_object('status', 'ok', 'note', 'Variação de ' || private.biz_pct((v1 - v2) / v2, 0))); end if;

  -- R05 queda da conversão lead → contrato
  v1 := (kc #>> '{conversao,lead_para_contrato,value}')::numeric; v2 := (kp #>> '{conversao,lead_para_contrato,value}')::numeric; v3 := (kc #>> '{funil,leads,value}')::numeric; v4 := (kp #>> '{funil,leads,value}')::numeric;
  if v1 is null or v2 is null or v2 <= 0 or v3 < 30 or v4 < 30 then
    rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de 30 ou mais leads nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif (v1 - v2) / v2 <= -0.25 then
    alerts := alerts || private.biz_alert('queda_conversao', 'atencao', 'Queda da conversão de lead em contrato', jsonb_build_object('type', 'org'), 'lead → contrato', v1, v2, 'razão', v3, 30, per, cmp,
      array['Conversão atual: ' || private.biz_pct(v1, 1) || ' · anterior: ' || private.biz_pct(v2, 1), 'Queda relativa de ' || private.biz_pct(abs((v1 - v2) / v2), 0), 'Leads: ' || v3 || ' agora e ' || v4 || ' antes. Leads recentes ainda podem fechar (a conversão da coorte atual costuma subir com o tempo).'],
      'Compare com a primeira resposta e o no-show do período; se o atendimento piorou, comece por ele. Nada foi alterado.');
    rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', 'disparada', 'note', 'queda relativa de ' || private.biz_pct(abs((v1 - v2) / v2), 0)));
  else rules := rules || jsonb_build_object('queda_conversao', jsonb_build_object('status', 'ok', 'note', 'Variação relativa de ' || private.biz_pct((v1 - v2) / v2, 0))); end if;

  -- R06 alta de no-show
  v1 := (kc #>> '{conversao,no_show,value}')::numeric; v2 := (kp #>> '{conversao,no_show,value}')::numeric; v3 := (kc #>> '{conversao,no_show,n}')::numeric; v4 := (kp #>> '{conversao,no_show,n}')::numeric;
  if v1 is null or v2 is null or v3 < 20 or v4 < 20 then
    rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', case when v1 is null and v2 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de 20 ou mais atendimentos/faltas nos dois períodos (agora: ' || coalesce(v3::text, '0') || ' e antes: ' || coalesce(v4::text, '0') || ').'));
  elsif v1 - v2 >= 0.10 then
    alerts := alerts || private.biz_alert('alta_no_show', 'atencao', 'Faltas em alta', jsonb_build_object('type', 'org'), 'no-show', v1, v2, 'razão', v3, 20, per, cmp,
      array['No-show atual: ' || private.biz_pct(v1, 1) || ' · anterior: ' || private.biz_pct(v2, 1), 'Aumento de ' || private.biz_pct(v1 - v2, 1) || ' pontos percentuais', 'Atendimentos + faltas: ' || v3 || ' agora e ' || v4 || ' antes'],
      'Revise a confirmação de consultas (lembretes) e o tempo entre o agendamento e a consulta. Nenhuma mensagem foi enviada.');
    rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', 'disparada', 'note', 'no-show +' || private.biz_pct(v1 - v2, 1) || ' p.p.'));
  else rules := rules || jsonb_build_object('alta_no_show', jsonb_build_object('status', 'ok', 'note', 'Variação de ' || private.biz_pct(v1 - v2, 1) || ' p.p.')); end if;

  -- R07 leads em aberto há mais de 24 h sem primeira resposta
  select count(*), coalesce(round(max(extract(epoch from (now() - o.created_at)) / 3600)), 0) into cnt, v1
    from private.biz_opp_facts(v_org, p_from, p_to, m, null, f) o join public.opportunities op on op.id = o.opp_id where o.responded_at is null and op.status = 'open' and o.created_at < now() - interval '24 hours';
  if cnt >= 3 then
    alerts := alerts || private.biz_alert('leads_sem_atendimento', 'atencao', 'Leads sem atendimento', jsonb_build_object('type', 'org'), 'leads sem primeira resposta', cnt, null, 'n', cnt, 3, per, null,
      array[cnt || ' lead(s) em aberto há mais de 24 h sem primeira resposta registrada', 'O mais antigo espera há ' || v1 || ' h'], 'Abra os registros em Atendimento, distribua os leads e registre a primeira resposta. Nenhuma mensagem foi enviada.');
    rules := rules || jsonb_build_object('leads_sem_atendimento', jsonb_build_object('status', 'disparada', 'note', cnt || ' lead(s)'));
  else rules := rules || jsonb_build_object('leads_sem_atendimento', jsonb_build_object('status', 'ok', 'note', cnt || ' lead(s) nessa situação (limite: 3)')); end if;

  -- R08 primeira resposta lenta
  v1 := (kc #>> '{atendimento,primeira_resposta_horas,value}')::numeric;
  select count(*) into cnt from private.biz_opp_facts(v_org, p_from, p_to, m, null, f) o where o.responded_at is not null;
  if v1 is null or cnt < 10 then
    rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', case when v1 is null then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de 10 ou mais leads respondidos (agora: ' || cnt || ').'));
  elsif v1 > 1 then
    alerts := alerts || private.biz_alert('resposta_lenta', 'atencao', 'Primeira resposta lenta', jsonb_build_object('type', 'org'), 'primeira resposta (mediana, horas)', v1, (kp #>> '{atendimento,primeira_resposta_horas,value}')::numeric, 'horas', cnt, 10, per, cmp,
      array['Mediana atual: ' || round(v1 * 60) || ' min', 'Anterior: ' || coalesce(round((kp #>> '{atendimento,primeira_resposta_horas,value}')::numeric * 60)::text || ' min', 'sem dados'), 'Leads respondidos: ' || cnt],
      'Veja em Atendimento quem tem as maiores esperas e se há horários sem cobertura.');
    rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', 'disparada', 'note', 'mediana de ' || round(v1 * 60) || ' min'));
  else rules := rules || jsonb_build_object('resposta_lenta', jsonb_build_object('status', 'ok', 'note', 'mediana de ' || round(v1 * 60) || ' min')); end if;

  -- R09 conversas abertas em que o cliente falou por último há mais de 24 h
  select count(*), coalesce(round(max(extract(epoch from (now() - c.last_message_at)) / 3600)), 0) into cnt, v1 from public.crm_conversations c
   where c.org_id = v_org and c.status in ('open', 'pending') and c.last_message_direction = 'inbound' and c.last_message_at < now() - interval '24 hours' and (nullif(f ->> 'unit', '') is null or c.unit_id = (f ->> 'unit')::uuid);
  if cnt >= 1 then
    alerts := alerts || private.biz_alert('conversas_sem_retorno', 'atencao', 'Conversas sem retorno', jsonb_build_object('type', 'org'), 'conversas aguardando resposta', cnt, null, 'n', cnt, 1, per, null,
      array[cnt || ' conversa(s) aberta(s) em que a última mensagem é do cliente há mais de 24 h', 'A mais antiga espera há ' || v1 || ' h'], 'Abra Conversas, filtre as não respondidas e retome o contato (dentro das regras de consentimento e da janela do WhatsApp).');
    rules := rules || jsonb_build_object('conversas_sem_retorno', jsonb_build_object('status', 'disparada', 'note', cnt || ' conversa(s)'));
  else rules := rules || jsonb_build_object('conversas_sem_retorno', jsonb_build_object('status', 'ok', 'note', 'Nenhuma conversa aguardando há mais de 24 h')); end if;

  -- R10 campanha com melhor retorno (recomendação positiva)
  best := null; cnt := 0;
  for r in select x from jsonb_array_elements(dc -> 'rows') x loop
    if (r ->> 'sales')::int >= 3 and (r ->> 'spend_micros') is not null and (r ->> 'spend_micros')::numeric >= 100000000 and (r ->> 'roas_received') is not null then cnt := cnt + 1;
      if best is null or (r ->> 'roas_received')::numeric > (best ->> 'roas_received')::numeric then best := r; end if;
    end if;
  end loop;
  if best is null then rules := rules || jsonb_build_object('melhor_retorno', jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma campanha com 3 ou mais vendas creditáveis e gasto ≥ R$ 100.'));
  else
    alerts := alerts || private.biz_alert('melhor_retorno', 'positivo', 'Campanha com melhor retorno', jsonb_build_object('type', 'campaign', 'id', best ->> 'id', 'name', best ->> 'name'), 'ROAS recebido (só mídia)', (best ->> 'roas_received')::numeric, null, 'x', (best ->> 'sales')::numeric, 3, per, null,
      array['ROAS recebido: ' || (best ->> 'roas_received') || '×', 'Gasto: ' || private.biz_brl((best ->> 'spend_micros')::numeric) || ' · vendas creditáveis: ' || (best ->> 'sales'), 'Entre ' || cnt || ' campanha(s) com amostra suficiente'],
      'Candidata a receber mais atenção do time de mídia. O ROAS usa só a mídia no denominador e a receita recebida até hoje; confirme a margem antes de ampliar o investimento.');
    rules := rules || jsonb_build_object('melhor_retorno', jsonb_build_object('status', 'disparada', 'note', best ->> 'name')); end if;

  -- R11 gargalo do funil
  mn := null;
  for hit in 1..3 loop
    den := case hit when 1 then (kc #>> '{funil,leads,value}')::numeric when 2 then (kc #>> '{funil,agendamentos,value}')::numeric else (kc #>> '{funil,comparecimentos,value}')::numeric end;
    v5 := case hit when 1 then (kc #>> '{funil,agendamentos,value}')::numeric when 2 then (kc #>> '{funil,comparecimentos,value}')::numeric else (kc #>> '{funil,contratos,value}')::numeric end;
    if den >= 20 and v5 is not null then rate := v5 / den;
      if mn is null or rate < mn then mn := rate; mn_name := case hit when 1 then 'lead → agendamento' when 2 then 'agendamento → comparecimento' else 'comparecimento → contrato' end; v3 := den; v4 := v5; end if;
    end if;
  end loop;
  if mn is null then rules := rules || jsonb_build_object('gargalo_funil', jsonb_build_object('status', 'amostra_insuficiente', 'note', 'Nenhuma etapa com 20 ou mais na origem.'));
  else
    alerts := alerts || private.biz_alert('gargalo_funil', 'info', 'Maior gargalo do funil: ' || mn_name, jsonb_build_object('type', 'org'), 'conversão da etapa', mn, null, 'razão', v3, 20, per, null,
      array['Conversão ' || mn_name || ': ' || private.biz_pct(mn, 1) || ' (' || v4 || ' de ' || v3 || ')', 'É a menor entre as etapas com amostra suficiente'],
      'É onde há mais perda relativa; confira os registros da etapa e os motivos de perda. As etapas não são obrigatoriamente sequenciais: a leitura é uma pista, não um veredito.');
    rules := rules || jsonb_build_object('gargalo_funil', jsonb_build_object('status', 'disparada', 'note', mn_name)); end if;

  -- R12 divergência entre modelos de atribuição
  dl := public.biz_drilldown('campaign', null, p_from, p_to, 'last_paid_touch', f); df := public.biz_drilldown('campaign', null, p_from, p_to, 'first_paid_touch', f);
  select coalesce(sum((x ->> 'leads')::numeric), 0) into tot from jsonb_array_elements(dl -> 'rows') x;
  select coalesce(sum(abs(coalesce((a ->> 'leads')::numeric, 0) - coalesce((b ->> 'leads')::numeric, 0))), 0) / 2 into moved
    from jsonb_array_elements(dl -> 'rows') a full join jsonb_array_elements(df -> 'rows') b on a ->> 'key' = b ->> 'key';
  if tot < 20 then rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', case when tot = 0 then 'sem_dados' else 'amostra_insuficiente' end, 'note', 'Precisa de 20 ou mais leads pagos (agora: ' || tot || ').'));
  elsif moved / tot >= 0.15 then
    alerts := alerts || private.biz_alert('divergencia_atribuicao', 'info', 'Os modelos de atribuição discordam', jsonb_build_object('type', 'org'), 'leads que mudam de campanha', moved / tot, null, 'razão', tot, 20, per, null,
      array[private.biz_pct(moved / tot, 0) || ' dos leads pagos (' || round(moved) || ' de ' || tot || ') mudam de campanha entre “último toque pago” e “primeiro toque pago”'],
      'O resultado por campanha depende do modelo: compare os dois na Central antes de decidir cortar ou ampliar uma campanha. O modelo padrão continua sendo o último toque pago (30 dias).');
    rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', 'disparada', 'note', private.biz_pct(moved / tot, 0)));
  else rules := rules || jsonb_build_object('divergencia_atribuicao', jsonb_build_object('status', 'ok', 'note', private.biz_pct(moved / tot, 0) || ' dos leads pagos mudam de campanha')); end if;

  return jsonb_build_object('period', per, 'comparison_period', cmp, 'model', m, 'alerts', alerts, 'rules', rules, 'automatic_actions', false,
    'note', 'Estas são análises para apoiar sua decisão. Nenhuma campanha foi pausada, nenhum orçamento foi alterado e nenhuma mensagem foi enviada.');
end $$;
revoke all on function public.biz_alerts(date, date, text, jsonb) from public, anon;
grant execute on function public.biz_alerts(date, date, text, jsonb) to authenticated;

revoke all on function private.biz_brl(numeric) from public, anon, authenticated;
revoke all on function private.biz_pct(numeric, int) from public, anon, authenticated;
revoke all on function private.biz_alert(text, text, text, jsonb, text, numeric, numeric, text, numeric, numeric, jsonb, jsonb, text[], text) from public, anon, authenticated;

// Dados FICTÍCIOS ("Demo N99", conta act_9990000099) para a homologação dos ESTADOS da biblioteca de criativos no Dev: imagem válida, referência expirada, vídeo sem miniatura,
// criativo pausado, criativo usado em duas campanhas, sem detalhes importados, sem investimento/conversões e anúncio sem criativo. Criados antes e removidos depois; nada vai à Meta.
export const EXPIRADA = Math.floor((Date.now() - 3 * 86_400_000) / 1000).toString(16);
export const VALIDA = Math.floor((Date.now() + 30 * 86_400_000) / 1000).toString(16);
export const CRIAR_DEMO_N99 = `
do $$
declare v_org uuid; mac uuid; cA uuid; cB uuid; sA uuid; sB uuid; a uuid; d date := current_date - 4; k int := 0; r record;
begin
  select org_id into v_org from public.user_accounts where display_name ilike 'Gestor QA%' limit 1;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_9990000099', 'Conta Demo N99', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '999000000001', 'manual', 'Campanha A Demo N99', 'ACTIVE') returning id into cA;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '999000000002', 'manual', 'Campanha B Demo N99', 'ACTIVE') returning id into cB;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cA, '999100000001', 'Conjunto A Demo N99') returning id into sA;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cB, '999100000002', 'Conjunto B Demo N99') returning id into sB;
  -- (n, criativo, nome, status do anúncio, campanha, tem investimento)
  for r in select * from (values
    (1, '9990000000001', 'Demo N99 · Imagem válida',          'ACTIVE', 'A', true),
    (2, '9990000000002', 'Demo N99 · Imagem expirada',        'ACTIVE', 'A', true),
    (3, '9990000000003', 'Demo N99 · Vídeo sem miniatura',    'ACTIVE', 'A', true),
    (4, '9990000000004', 'Demo N99 · Criativo pausado',       'PAUSED', 'A', true),
    (5, '9990000000005', 'Demo N99 · Não sincronizado',       'ACTIVE', 'A', true),
    (6, '9990000000006', 'Demo N99 · Duas campanhas',         'ACTIVE', 'A', true),
    (7, '9990000000006', 'Demo N99 · Duas campanhas',         'ACTIVE', 'B', true),
    (8, '9990000000008', 'Demo N99 · Sem investimento',       'ACTIVE', 'A', false)) t(n, ref, nome, st, camp, gasto) loop
    insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status, creative_ref, creative_name)
      values (v_org, mac, case r.camp when 'A' then cA else cB end, case r.camp when 'A' then sA else sB end, '99920000000' || lpad(r.n::text, 2, '0'), 'Anúncio Demo N99 ' || r.n, r.st, r.ref, r.nome) returning id into a;
    if r.gasto then insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks)
      values (v_org, mac, 'ad', case r.camp when 'A' then cA else cB end, case r.camp when 'A' then sA else sB end, a, d, 'BRL', 10 + r.n, 1000 * r.n, 10 * r.n); end if;
  end loop;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, platform_status) values (v_org, mac, cA, sA, '9992000000099', 'Anúncio Demo N99 sem criativo', 'ACTIVE') returning id into a;
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values (v_org, mac, 'ad', cA, sA, a, d, 'BRL', 5, 500, 5);
  insert into public.mkt_creatives (org_id, account_id, external_id, name, status, format, thumbnail_url, image_url, video_ref, body, title, cta_type) values
    (v_org, mac, '9990000000001', 'Demo N99 · Imagem válida', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n99/1.jpg?oe=${VALIDA}', null, null, 'Texto fictício 1', 'Título fictício N99 1', 'LEARN_MORE'),
    (v_org, mac, '9990000000002', 'Demo N99 · Imagem expirada', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n99/2.jpg?oe=${EXPIRADA}', null, null, 'Texto fictício 2', 'Título fictício N99 2', 'LEARN_MORE'),
    (v_org, mac, '9990000000003', 'Demo N99 · Vídeo sem miniatura', 'ACTIVE', 'video', null, null, '9990000000099', 'Texto fictício 3', 'Título fictício N99 3', 'WHATSAPP_MESSAGE'),
    (v_org, mac, '9990000000004', 'Demo N99 · Criativo pausado', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n99/4.jpg?oe=${VALIDA}', null, null, 'Texto fictício 4', 'Título fictício N99 4', 'LEARN_MORE'),
    (v_org, mac, '9990000000006', 'Demo N99 · Duas campanhas', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n99/6.jpg?oe=${VALIDA}', null, null, 'Texto fictício 6', 'Título fictício N99 6', 'LEARN_MORE'),
    (v_org, mac, '9990000000008', 'Demo N99 · Sem investimento', 'ACTIVE', 'image', 'https://scontent.xx.fbcdn.net/demo-n99/8.jpg?oe=${VALIDA}', null, null, 'Texto fictício 8', 'Título fictício N99 8', 'LEARN_MORE');
end $$;`;
export const FALHA_PERMISSAO_N99 = `insert into public.mkt_sync_runs (org_id, account_id, kind, status, started_at, finished_at, error_code, error_message)
  select org_id, id, 'scheduled', 'partial', now() + interval '10 minutes', now() + interval '11 minutes', 'detail_incomplete', 'criativos: Meta 400: (#200) Requires ads_read permission to read creatives' from public.mkt_ad_accounts where external_id = 'act_9990000099'`;
export const REMOVER_FALHA_N99 = `delete from public.mkt_sync_runs where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099')`;
export const REMOVER_DEMO_N99 = `
delete from public.mkt_sync_runs where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_entity_daily where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_creatives where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_ads where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_adsets where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_campaigns where account_id in (select id from public.mkt_ad_accounts where external_id = 'act_9990000099');
delete from public.mkt_ad_accounts where external_id = 'act_9990000099';`;

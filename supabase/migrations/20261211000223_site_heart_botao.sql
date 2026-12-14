-- Texto do botão da campanha HEART. Só troca o texto original da semeadura: se alguém já editou no Hub, fica como está.
update public.site_campaigns
   set content = jsonb_set(content, '{cta_label}', to_jsonb('Quero aproveitar a condição HEART'::text))
 where slug = 'heart'
   and content ->> 'cta_label' = 'Quero aproveitar a condição do evento';

-- A Política de Privacidade do site passa a ser a rota fixa /privacidade: o HP Pages não pode usar o mesmo endereço.
-- Mantém private.is_reserved_slug() em sincronia com src/lib/reserved-slugs.ts.
create or replace function private.is_reserved_slug(s text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(s) = any (array['admin','login','logout','academy','portal','api','redefinir-senha','primeiro-acesso',
    'confirmar','avaliacao','seja-parceiro','trabalhe-conosco','paciente','parceiro','pesquisas','auth','assets','static',
    'favicon.png','robots.txt','sitemap.xml','netlify','supabase','p','preview','hp','hub','sistema','aluno','privacidade'])
$$;

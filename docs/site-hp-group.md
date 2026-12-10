# Site institucional HP Group e landing de evento

Entregue na branch `feat/site-hp-group-performance`. **Só Dev**: nada foi promovido, nenhuma campanha foi ligada e o DNS não mudou.

**Preview:** <https://site-hp-group--hp-group-hub.netlify.app> (login da equipe Netlify; banco Dev). Evento de demonstração (fictício): `/performance/eventos/demonstracao-torneio?p=banner&utm_source=banner&utm_medium=qr&utm_campaign=demonstracao-torneio`.

## Mapa de rotas

| Endereço | O que é | Situação |
|---|---|---|
| `/` | Site HP Group: três frentes, slogan, seções, acompanhamento digital, quem está por trás, próximo passo | Novo |
| `/care` | HP Care: o conteúdo de atendimento que estava na página inicial | Novo |
| `/performance` | HP Performance, com formulário de interesse (`#contato`; `?interesse=parceria` já marca parceria) | Novo |
| `/performance/eventos/:slug` | Landing de evento configurável (`?p=código` identifica o ponto/QR) | Novo |
| `/academy`, `/academy#interesse` | HP Academy | Sem mudança |
| `/avaliacao`, `/seja-parceiro`, `/trabalhe-conosco` | Quizzes e trabalhe conosco | Sem mudança (cabeçalho e rodapé novos) |
| `/paciente`, `/fisio`, `/aluno` | Áreas com login (menu **Acessar**) | Sem mudança |
| `/admin/eventos`, `/admin/eventos/:id` | Eventos, links com QR, contatos, métricas, depoimentos/parceiros/mídia | Novo (app Pages) |

Âncoras antigas (`/#especialidades`, `/#como-funciona`, `/#cobertura`, `/#faq`, `/#sobre`) redirecionam. `care` e `performance` viraram endereços reservados do HP Pages.
`/performance/tennis/partnership` **não faz parte deste repositório** (é o site `partners.hpfisioterapia.com.br`) e não foi tocado.

## Do formulário ao CRM

1. `site_lead_submit` valida no servidor, grava o envio em `site_submissions` e só então processa o CRM. Se o CRM falhar, o envio fica como “Falhou” no painel, com **Tentar de novo**.
2. A organização vem do evento publicado (ou do site), nunca da URL. Repetir o mesmo envio não cria outro.
3. Pessoa existente é reconhecida por e-mail/telefone **e** nome parecido; telefone compartilhado com nome diferente vira cadastro novo com tarefa de conferência. Cadastro existente não é alterado.
4. Etiquetas: `origem:evento` ou `origem:site`, `evento:<slug>`, `interesse:care|performance|academy-clinica|academy-gestao|parceria`.
5. Uma oportunidade por frente no funil correspondente, tarefa de primeiro contato e histórico com a origem. Ninguém vira paciente, parceiro ou aluno.
6. Evento de domínio `site.lead_submitted` fica registrado para futuras cadências (e-mail, OpenBots). Nada é disparado hoje.

## Administrar um evento

Hub → Pages → **Eventos e site** → *Novo evento* → escreva a página, escolha os interesses e o WhatsApp, crie um link por ponto (banner, recepção, apresentação), baixe os QR codes e **Publicar**.
O QR usa o endereço em que você está: gere o material impresso a partir do domínio definitivo. Rascunho só abre para a equipe.

## Métricas e limites

Visitas, cliques e início de formulário são por navegador (sessão), só da landing; quem recusou cookies não é contado. Envios contam sempre.
Agendamentos e vendas usam a janela de atribuição do Marketing (30 dias por padrão); venda só é atribuída quando o envio do evento foi o último contato pelo site antes dela. Sem venda, o painel mostra “sem vendas”, não zero em reais.

## Falta para ir ao ar

**Conteúdo (de quem opera)**
- Logotipos oficiais de HP Group, Care, Performance e Academy (hoje: monograma HP + nome escrito).
- Fotos reais da HP (hoje: fotos de banco, ver `src/assets/site/CREDITOS.md`).
- Biografia e formação de Hugo Pavão aprovadas (cadastrar em *Depoimentos, parceiros e mídia* → Biografia).
- Depoimentos autorizados, parceiros e imprensa: sem cadastro, as seções não aparecem.
- Evento real: nome, data, local, parceiro, textos e **número de WhatsApp**.
- Confirmar o mapa de 16 cidades da rede e o texto de cobertura.

**Configuração e revisão**
- Revisão jurídica do aviso do formulário, do consentimento promocional (`consent_texts` `site-v1`, minuta) e da Política de Privacidade (cobrir este formulário e a medição da landing).
- E-mail de confirmação (Resend) **não está implementado**.
- Variáveis `SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` na função de borda continuam as mesmas; não há variável nova.
- Produção: aplicar a migration `20261210000220` (só adiciona; redefine `private.is_reserved_slug`) antes do deploy.

## Observações encontradas (fora do escopo)

- A página inicial publicada hoje mostra três depoimentos com foto e cinco estrelas sem registro de autorização. A nova página não os usa.
- `hugo-pavao.jpg` e `hugo-pavao-profile.jpg` não parecem ser fotos reais; só `ebook-capa-hp.jpg` foi usada.
- `terapia-manual.jpg` (usada na Academy) mostra o logotipo de outra empresa.
- A função de borda marca `noindex` em `/avaliacao`, `/seja-parceiro` e `/privacidade`.
- Link de evento compartilhado mostra a prévia genérica do site (sem título próprio do evento).

## Testes

`supabase/tests/novos/N55_site_eventos.sql` (27 verificações) e `e2e/novos/N55-site-hp-group.spec.ts` (7 cenários).
Capturas em `docs/screenshots/site-hp-group/`.

# Site público HP: quatro marcas e landing de evento

Redesign na branch `feat/redesign-marcas`. **Só Dev**: sem merge, sem produção, sem campanha ligada e sem mudança de DNS.

**Preview:** <https://redesign-marcas--hp-group-hub.netlify.app> (login da equipe Netlify; banco Dev). Landing: `/go/heart` ou `/eventos/heart`.

## Marcas e rotas

| Marca | Subdomínio previsto | Caminho enquanto não há DNS | Linguagem |
|---|---|---|---|
| HP Group | `hpfisioterapia.com.br` | `/` | marfim e azul profundo, serifa editorial, fios 3D que se trançam em três caminhos |
| HP Care | `care.hpfisioterapia.com.br` | `/care` | branco quente, sálvia e verde profundo, fotos em arco, um fio que acompanha a jornada |
| HP Performance | `performance.hpfisioterapia.com.br` | `/performance` | grafite e lima, títulos expandidos, fases em tela cheia que se sobrepõem |
| HP Academy | `academy.hpfisioterapia.com.br` | `/academy` | papel, azul e cobre, trilhas, estante de cursos, plataforma real |

Outras rotas:

| Endereço | O que é |
|---|---|
| `/eventos/:slug` | Landing de evento (identidade Performance, formulário logo após a abertura). `/performance/eventos/:slug` redireciona |
| `/go/:código` | Endereço permanente impresso em QR; redireciona (302) para o destino definido no Hub |
| `/performance/tennis/partnership` | Redireciona (302) para a apresentação publicada em `partners.hpfisioterapia.com.br` (que continua intacta) |
| `/avaliacao`, `/seja-parceiro`, `/trabalhe-conosco`, `/paciente`, `/fisio`, `/aluno`, `/admin/*` | Sem mudança |
| `/#especialidades`, `/#como-funciona`, `/#cobertura`, `/#faq`, `/#sobre` | Redirecionam para `/care` |

## Subdomínios (preparado, desligado)

`src/site/brands.ts` escolhe a marca pelo nome do host: no subdomínio, `/` mostra a marca e o caminho antigo dela leva a `/`.
Com `VITE_BRAND_HOSTS=on` os links e o `canonical` passam a usar os subdomínios. Para ligar:

1. DNS: `care`, `performance` e `academy` apontando para o site de produção na Netlify, cadastrados como *domain aliases*.
2. Variável `VITE_BRAND_HOSTS=on` no ambiente de produção.
3. Redirecionamentos 301 no `netlify.toml` (só depois do DNS), para não haver duas versões indexáveis:
   `https://hpfisioterapia.com.br/care` → `https://care.hpfisioterapia.com.br/` (idem `performance` e `academy`).
4. Trocar o destino de `/go/heart` no Hub para `https://performance.hpfisioterapia.com.br/eventos/heart`.
5. A sessão de login não passa de um subdomínio para outro: as áreas com login continuam no domínio principal.

## QR `/go/heart`

Endereço impresso: `https://hpfisioterapia.com.br/go/heart`. Destino inicial: `/eventos/heart` com `utm_source=heart`, `utm_medium=qr`,
`utm_campaign=heart_evento`, `utm_content=qr_principal` e `p=qr-principal`. A edição do evento ainda precisa ser confirmada.

- Só gestor ou administrativo troca o destino (Hub → Pages → Eventos e site → evento → *Links e QR*). Destinos fora de `hpfisioterapia.com.br` são recusados.
- A contagem de acessos é um total por dia, sem dado pessoal. Acessos ≠ visitantes ≠ leads.
- Se o banco não responder, a função de borda usa o destino de reserva (`netlify/edge-functions/go.ts`).

**Não distribuir o QR** antes de: rota publicada em produção; destino testado em celulares; envio criando o contato no CRM; origem e etiquetas conferidas.

## Do formulário ao CRM

1. `site_lead_submit` valida no servidor, grava o envio e só então processa o CRM. Se o CRM falhar, o envio fica como “Falhou”, com **Tentar de novo**.
2. A organização vem do evento publicado (ou do site), nunca da URL. Repetir o mesmo envio não cria outro.
3. Pessoa existente é reconhecida por e-mail/telefone **e** nome parecido; telefone compartilhado com nome diferente vira cadastro novo com tarefa de conferência.
4. Etiquetas `origem:evento|site`, `evento:<slug>`, `interesse:…`; uma oportunidade por frente, tarefa de contato e histórico. Ninguém vira paciente, parceiro ou aluno.

## O que se administra no Hub e o que não

| No Hub | No código |
|---|---|
| Eventos: textos, parceiro, data, local, foto, interesses, WhatsApp, responsável, etiquetas | Textos e imagens das páginas HP Group, Care, Performance e Academy |
| Links por ponto, QR codes e destino de `/go/…` | Endereços de subdomínio e redirecionamentos |
| Contatos, métricas, depoimentos, parceiros, mídia, biografia | Regras comerciais descritas na Academy |
| Cursos publicados (aparecem na estante da Academy) | |

## O que é demonstração

- Fotos e vídeos são de banco licenciado (Mixkit/Pexels), não são da HP.
- Telas dos aplicativos são reais, com nomes e dados fictícios.
- Evento `heart` no Dev: textos provisórios, sem data, local ou benefício. Não é o nome oficial do evento.
- Assinatura da Academy: descrita como **ainda não à venda**. O Hub não tem direito de acesso por assinatura nem cadastro gratuito com catálogo.
- E-mail de confirmação (Resend) não está implementado.

## Falta para ir ao ar

- Logotipos oficiais de Care, Performance e Academy (hoje: monograma HP + nome escrito; confirmar o logo do Group).
- Autorização para citar e usar a marca HEART Tennis Academy.
- Fotos reais da HP, biografia aprovada, depoimentos autorizados.
- Textos clínicos, comerciais e legais revisados (formulário, consentimento `site-v1`, Política de Privacidade).
- WhatsApp do evento.
- Produção: migrations `20261210000220` e `20261210000221` (só adicionam; redefinem `private.is_reserved_slug`) antes do deploy.

## Testes

- `supabase/tests/novos/N55_site_eventos.sql` (27) e `N56_site_qr.sql` (16).
- `e2e/novos/N55-site-hp-group.spec.ts` (8 cenários), mais R25, R26, R33, N46, N47, N53 e 03 (30).

## Observações fora do escopo

- A página publicada hoje mostra três depoimentos com foto e cinco estrelas sem registro de autorização. O novo site não os usa.
- `terapia-manual.jpg` (usada na Academy antiga) mostra o logotipo de outra empresa; um dos vídeos de tênis mostra uma marca de roupa na camisa.
- Link de evento compartilhado mostra a prévia genérica do site.

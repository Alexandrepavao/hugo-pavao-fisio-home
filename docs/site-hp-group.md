# Site público HP: quatro marcas e landing de evento

Redesign na branch `feat/redesign-marcas`. **Só Dev**: sem merge, sem produção, sem campanha ligada e sem mudança de DNS.

**Preview:** <https://redesign-marcas--hp-group-hub.netlify.app> (login da equipe Netlify; banco Dev). Landing da campanha: `/go/heart`.

## Marcas e rotas

| Marca | Subdomínio previsto | Caminho enquanto não há DNS | Linguagem |
|---|---|---|---|
| HP Group | `hpfisioterapia.com.br` | `/` | marfim e azul profundo, serifa editorial, fios 3D que se trançam em três caminhos |
| HP Care | `care.hpfisioterapia.com.br` | `/care` | branco quente, sálvia e verde profundo, fotos em arco, um fio que acompanha a jornada |
| HP Performance | `performance.hpfisioterapia.com.br` | `/performance` | grafite e lima, títulos expandidos, fases em tela cheia que se sobrepõem |
| HP Academy | `academy.hpfisioterapia.com.br` | `/academy` | a página própria que já existia antes do redesign (`src/academy/Landing.tsx`): abertura imersiva, formações e formulário de interesse |

Outras rotas:

| Endereço | O que é |
|---|---|
| `/eventos/:slug` | Landing de evento (identidade Performance, formulário logo após a abertura). `/performance/eventos/:slug` redireciona |
| `/go/heart` | **A própria landing da campanha HEART** (endereço impresso no banner), sem redirecionamento. `/eventos/heart` leva para cá |
| `/go/:código` | Demais endereços de QR; redirecionam (302) para o destino definido no Hub |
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
4. A sessão de login não passa de um subdomínio para outro: as áreas com login continuam no domínio principal.

## Campanha HEART em `/go/heart`

O QR do banner aponta para `https://hpfisioterapia.com.br/go/heart`. Esse endereço **é a página** (`src/site/HeartPage.tsx`): a função de borda
o exclui (`netlify/edge-functions/go.ts`) e o banco não deixa criar um redirecionamento com o código `heart`.

- **Abertura e captação:** campanha e formulário dividem a mesma cena (a bola em câmera lenta). No computador ficam lado a lado na primeira tela; no celular, a campanha vem primeiro e o botão leva ao formulário. Os fios (`src/site/motion/Threads.tsx`, SVG) correm em espaço próprio, sem cruzar texto nem campo; com movimento reduzido tudo aparece pronto. A página termina com o símbolo da HP e a frase “Não espere perder movimentos…”.
- **Fecho “movimentar”:** `src/site/motion/MovementClose.tsx` + `movement.css`, o mesmo na HEART, na HP Performance e na HP Care, cada uma na sua cor (verde, lima, areia). Dentro da palavra, cenas de tênis, corrida, futebol e preparação física em loop, sem botões (`FilmWord.tsx`): `public/site/mov-loop{,-lima,-areia}.mp4` + `.webp` (1536×224, sem áudio, 36 s); recorte em `src/assets/site/mascara-movimentar.png`. As cenas são do acervo licenciado do filme institucional (Mixkit e Pexels): trocar pelas imagens próprias da HP mantendo nome e tamanho. Toca só enquanto está na tela; com movimento reduzido ou economia de dados, mostra só a foto.
- **Contato da HP Performance:** título e cartão centralizados sobre um loop de seis esportes (`public/site/perf-esportes.mp4`; origem em `src/assets/site/CREDITOS-REDESIGN.md`).
- **Cores por marca:** a página do grupo e a HEART usam as mesmas cores do site de cada marca (Care areia e marrom, Performance verde-limão, Academy azul).
- **HP Group é azul:** o título “Conheça a HP Group” usa o azul do grupo; o rodapé da HEART segue o verde do fecho.
- **Botão:** “Quero aproveitar a condição HEART” (migration 223 troca o texto semeado; edição feita no Hub não é sobrescrita).
- **Cores das frentes:** cada bloco da página usa a paleta do site da marca: Care em creme, areia e marrom (o site da Care, a faixa final e o logo do cabeçalho passaram do verde e do azul para esses tons), Performance em grafite e verde-limão, Academy em azul-marinho e azul claro. Se uma marca mudar de cor, mude nos dois lugares.
- **Origem:** sem UTM na visita → `utm_source=evento`, `utm_medium=qr`, `utm_campaign=heart_saude_em_movimento`, `utm_content=qr_principal`, ponto
  `qr-principal`. Com UTM, o que veio na URL é preservado.
- **CRM:** etiquetas `origem:evento`, `evento:heart`, `interesse:care|performance|academy|group` e `canal:qr-banner` (só quando o envio vem do ponto do
  banner); uma oportunidade na frente escolhida; histórico com o evento e a condição informada, marcada como **não aplicada**. Ninguém vira paciente,
  aluno ou parceiro.
- **Vídeos das três frentes:** só `/go/heart` usa `public/site/heart-casa` (Care), `heart-tenis` (Performance) e `heart-academy` (origem em `src/assets/site/CREDITOS-REDESIGN.md`); as páginas das marcas seguem com os seus. Na Performance, no celular, o vídeo fica acima do texto.
- **Abertura:** a bola de tênis em câmera lenta (`public/site/perf-bola-lenta.mp4`, derivada de `perf-bola.mp4`, mesmo licenciamento Mixkit/Pexels). A página abre sempre no
  topo; no celular, o aviso de cookies fica compacto e a oferta e o botão ficam acima dele.
- **Condição:** `10 sessões` e `R$ 100 de desconto`, editáveis no Hub (Pages → Eventos e site → HEART → *Página*), junto com o produto do catálogo,
  as condições completas, textos e destinos das três frentes. Sem desconto preenchido, nada de oferta aparece. **Falta definir:** produto, preço
  final, prazo, forma de pagamento, modalidades, regras de uso e se acumula com outros descontos.
- **Sem banco ou com a campanha encerrada:** a apresentação continua; no lugar do formulário aparece um aviso com o telefone.
- Se a campanha `heart` não existir, a migration 222 a cria publicada, com os textos acima.

**Em produção ainda não funciona:** hoje `/go/heart` lá mostra "página não encontrada". Passa a abrir a landing só depois de merge, migrations
220 → 222 e deploy. Conferir em celulares e fazer um envio de teste antes de o banner ir para a rua.

## Fecho das marcas e contato da Performance

- **Fecho:** as páginas Group, Care e Performance e a landing de evento terminam com o símbolo da HP e a frase “Não espere perder movimentos…” (`Signature`, em `src/site/motion/Chrome.tsx`). A frase aparece uma vez por página.
- **Contato da Performance** (`.px-talk` em `performance.css`): vídeo em quadra ao fundo e formulário num cartão claro. É o mesmo `InterestForm`, com campos e envio inalterados; a landing de evento segue com o visual anterior (`.px-contact`).
- **Falha conhecida (anterior a esta mudança):** em *Eventos e site → Novo evento*, a lista de unidades só é pedida quando o formulário abre; clicar em “Criar rascunho” antes da resposta mostra “Cadastre uma unidade antes de criar o evento”. O teste N55 pode falhar por isso.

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
- Campanha `heart` no Dev: sem data nem local. Nome usado: "HEART — Saúde em Movimento".
- E-mail de confirmação (Resend) não está implementado.

## Falta para ir ao ar

- Logotipos oficiais de Care, Performance e Academy (hoje: monograma HP + nome escrito; confirmar o logo do Group).
- Autorização para citar e usar o nome HEART; os dois banners de referência não foram recebidos nesta sessão (comparar quando chegarem).
- Fotos reais da HP, biografia aprovada, depoimentos autorizados.
- Textos clínicos, comerciais e legais revisados (formulário, consentimento `site-v1`, Política de Privacidade).
- WhatsApp do evento.
- Produção: migrations `20261210000220` a `20261210000222` antes do deploy (não apagam dados; a 222 troca duas restrições de valores permitidos).

## Testes

- `supabase/tests/novos/N55_site_eventos.sql` (27) e `N56_site_qr.sql` (16).
- `e2e/novos/N55-site-hp-group.spec.ts` (8 cenários), `N57-heart.spec.ts` (9), mais R25, R26, R33, N46, N47, N53 e 03 (30).
- `supabase/tests/novos/N57_site_heart.sql` (16).

## Observações fora do escopo

- O novo site só mostra depoimentos com autorização registrada no Hub; os três da página atual não foram reaproveitados.
- `terapia-manual.jpg` (usada na página da Academy) mostra o logotipo de outra empresa; um dos vídeos de tênis mostra uma marca de roupa na camisa.
- Link de evento compartilhado mostra a prévia genérica do site.

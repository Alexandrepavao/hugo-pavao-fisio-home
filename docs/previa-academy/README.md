# HP Group Academy — prévia visual (04/12/2026)

**Só fora de produção.** Dados fictícios; nada é gravado no banco; nenhum acesso, matrícula ou cobrança é criado. Em produção o Vite remove a importação e a rota não existe (`src/App.tsx`, `AcademyPrevia`).

## Rotas da prévia
| Tela | Rota |
|---|---|
| Landing | `/previa/academy` |
| Início do aluno | `/previa/academy/app` |
| Formação | `/previa/academy/app/formacao/raciocinio-clinico` |
| Sala de aula | `/previa/academy/app/aula/raciocinio-clinico/rc2` |
| Minha clínica | `/previa/academy/app/minha-clinica` |
| Parceiro sem contratação | `/previa/academy?sem=1` |

## Inspeção do que já existe
| Tema | Existe | Falta |
|---|---|---|
| Conteúdo | `courses` (curso/mentoria/programa, produto, rascunho/publicado), `course_modules`, `lessons` (vídeo/texto/arquivo/ao vivo, bucket privado `academy-private`), trilhas, certificados | capa e banner, área (Clínica/Gestão), professor, destaque e ordem de prateleiras, pré-requisito |
| Acesso | `entitlements` por pessoa e **curso** (compra/turma/link/manual, validade, revogação); `entitlement_grant_manual`/`revoke` | direito por **produto** (assinatura que libera vários cursos e ferramentas), situação (suspenso/inadimplente), acompanhamento |
| Progresso | `lesson_progress` (concluída, última visualização) | posição do vídeo por usuário e aula |
| Comercial | `products` (preço, recorrência mensal, validade), `sales`/`payments`; InfinitePay em andamento em outra branch (créditos) | ofertas da Academy e liberação por pagamento confirmado no servidor |
| CRM | `submit_public_form` (deduplica por organização) | formulário de interesse da Academy com os campos pedidos |
| Aplicação prática | — | Minha clínica (etapas e tarefas por pessoa) e Acompanhamento |
| Rotas | `/academy` e `/academy/:slug` hoje são o catálogo **protegido**; `/academy/oportunidades` é o módulo de Oportunidades; `/admin/academy` administra | separar público e protegido (proposta abaixo) |

## Proposta de rotas definitivas (a confirmar)
- `/academy` — landing **pública**.
- `/aluno`, `/aluno/formacao/:slug`, `/aluno/aula/:curso/:aula`, `/aluno/minha-clinica` — aplicativo **protegido** (segue o padrão `/paciente`, `/fisio`, `/admin`).
- Redirecionar os links antigos `/academy/:slug` e mover `/academy/oportunidades` para o Portal do Fisioterapeuta (com redirecionamento).

## Fluxo de acesso (a implementar depois da aprovação)
Menu "Academy" do portal → função no servidor devolve a situação: **com acesso** (abre o app) · **sem matrícula** (`/academy`, sessão mantida) · **expirado/suspenso** (mostra situação) · **erro de consulta** (mensagem recuperável, sem liberar nem presumir) · **só paciente** (não vê o item; bloqueado no servidor).

## Pendências de conteúdo e configuração (HP)
- Fotos reais e autorizadas para capas. **Atenção:** `src/assets/hugo-pavao.jpg` não é o Hugo (não está referenciado no site); a prévia usa a foto real da apresentação. A origem/autorização das demais fotos do site não foi confirmada.
- Logo oficial em arquivo de alta resolução e fontes oficiais.
- Nomes, ementas e professores reais; preços, prazos de acesso e condições dos três produtos; ferramentas incluídas na assinatura Clínica; entregas do Acompanhamento.
- Política para mudança do vínculo de parceiro, cancelamento, reembolso e inadimplência.

## Subdomínio academy.hpfisioterapia.com.br (futuro, nada foi alterado)
1. Netlify, site `hp-group-hub-producao` › Domain management: adicionar o domínio `academy.hpfisioterapia.com.br`.
2. DNS: `CNAME academy → hp-group-hub-producao.netlify.app` (exige autorização).
3. Supabase › Auth › URL configuration: incluir `https://academy.hpfisioterapia.com.br/**`.
4. `netlify.toml`: redirecionar a raiz desse host para `/academy`. Mesma aplicação, mesmo login e identidade.

## Verificação da prévia
Playwright (Edge), 1440 e 360 px: sem rolagem horizontal do documento, um `h1` por tela, sem imagem quebrada nem erro de console; retomada da aula persiste ao recarregar; "Concluir aula" com aviso; banner com setas, indicadores e pausa; `prefers-reduced-motion` desliga a rotação e as animações. Login e rotas (`e2e/01`) continuam passando. Não verificado: leitor de tela e contraste medido ponto a ponto.

## Landing imersiva (escolha de 07/12)

`/previa/academy` abre com **Marca viva** (monograma em partículas), segue com o **Mergulho** (a rolagem entra no ambiente do aluno), mostra o destaque aprovado e troca as prateleiras de formações pela **Estante** em arco, com filtro Todas/Clínica/Gestão.

- Pedido de 07/12: as telas não mostram a forma de cobrança (mensal/único); saíram "Como funciona" e "Por dentro do ambiente". O modelo comercial do briefing não mudou.
- "Pular a abertura" leva ao destaque. Com movimento reduzido, nada gira nem exige rolagem extra.
- `/previa/academy?sem=1` (parceiro sem contratação) não mostra a abertura: vai ao aviso e às ofertas.
- A versão anterior continua em `/previa/academy/anterior` para comparação.

Estruturas de partida: designs gratuitos AXON, Laptop Portfolio e Reelmark (motionsites.ai), refeitos com a identidade, os textos e as fotos da HP, sem bibliotecas nem mídia externa.

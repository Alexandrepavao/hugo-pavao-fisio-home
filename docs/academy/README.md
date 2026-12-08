# HP Group Academy

## Rotas
| Tela | Rota | Quem entra |
|---|---|---|
| Página da Academy | `/academy` | público |
| Privacidade e termos | `/academy/privacidade`, `/academy/termos` | público |
| Aviso para conta sem contratação | `/academy?sem=1` | quem volta de `/aluno` sem produto |
| Início, formações, materiais | `/aluno`, `/aluno/formacoes`, `/aluno/materiais` | conta com acesso |
| Formação e sala de aula | `/aluno/formacao/:slug`, `/aluno/aula/:slug/:aula` | conta com acesso ao curso |
| Minha clínica, acompanhamento, conta | `/aluno/minha-clinica`, `/aluno/acompanhamento`, `/aluno/conta` | conforme o produto |
| Administração | `/admin/academy` (Cursos, Trilhas, Acessos por produto, Minha clínica, Acompanhamento) | gestão e equipe de ensino |

Links antigos `/academy/:slug` levam a `/aluno/formacao/:slug`. `/academy/oportunidades` continua como estava.

## Acesso (decidido no banco)
- `academy_my_access()` devolve `active`, `suspended`, `expired` ou `none`. Sem produto: volta à página pública, com a sessão mantida. Erro na consulta mostra "tentar de novo" e nunca é tratado como "não comprou".
- Um curso abre por matrícula individual (como antes) **ou** pelo produto da área do curso.
- O produto é concedido por pagamento confirmado (produto do Financeiro com "área da Academy") ou por liberação administrativa com motivo. Suspender, reativar e revogar ficam na auditoria. Estorno total revoga.
- Ninguém se libera sozinho: a escrita em `academy_access` só acontece pelas funções do servidor.

## Banco (migration `20261207000190_academy_produtos.sql`)
- Reaproveitado: `courses`, `course_modules`, `lessons` (bucket privado), `entitlements`, `lesson_progress`, avaliações, certificados, comunidade, trilhas, `products`/vendas/pagamentos, CRM.
- Novo: área e apresentação do curso, bucket público `academy-covers`, `academy_access`, posição do vídeo, Minha clínica (etapas e tarefas), acompanhamento, vitrine pública e `academy_interest` (formulário → oportunidade no funil de Educação; não concede acesso; não pede dado de paciente).
- Para agentes futuros: liberar, suspender e registrar interesse já são funções com permissão própria. Nenhum agente foi implementado.

## O que a HP precisa configurar
1. Cadastrar os cursos reais, marcar a área e "mostrar na página". Sem curso marcado, a página mostra os temas das duas áreas.
2. Enviar capas e fotos autorizadas. `src/assets/hugo-pavao.jpg` não é o Hugo; a página usa a foto da apresentação.
3. Ligar os produtos de venda à área (Acessos por produto › Produtos de venda) e definir preço e prazo.
4. Revisar e publicar as etapas de Minha clínica (entram como rascunho).
5. Decidir regras de parceiro, cancelamento, reembolso e inadimplência.

## Cookies
O Google Analytics só é carregado depois do "Aceitar" (`src/lib/consent.ts`, aviso em `src/components/CookieNotice.tsx`). A resposta fica em `localStorage.hp_consent_tracking` (`1`/`0`) e o rodapé tem "Preferências de cookies". Os testes entram com `0` (ver `playwright.config.ts`).

## Ainda não existe
- Razão social, CNPJ e e-mail de privacidade nas políticas (`/privacidade`, `/academy/privacidade`, `/academy/termos`; textos em `src/academy/Legal.tsx`, ainda sem revisão jurídica). O contato publicado é WhatsApp e Instagram.
- Cobrança mensal automática (cada pagamento registrado estende o acesso).
- Menu "Ferramentas" (não há ferramentas cadastradas).
- HP Oportunidades continua olhando apenas a matrícula por curso, não o produto.

## Subdomínio academy.hpfisioterapia.com.br (futuro, nada foi alterado)
1. Netlify, site `hp-group-hub-producao` › Domain management: adicionar `academy.hpfisioterapia.com.br`.
2. DNS: `CNAME academy → hp-group-hub-producao.netlify.app` (exige autorização).
3. Supabase › Auth › URL configuration: incluir `https://academy.hpfisioterapia.com.br/**`.
4. `netlify.toml`: redirecionar a raiz desse host para `/academy`.

## Testes
`e2e/novos/N46-academy-produtos.spec.ts` e `supabase/tests/novos/N24_academy_produtos.sql`.

A abertura da página parte dos designs gratuitos AXON, Laptop Portfolio e Reelmark (motionsites.ai), refeitos com a identidade, os textos e as fotos da HP, sem bibliotecas nem mídia externa.

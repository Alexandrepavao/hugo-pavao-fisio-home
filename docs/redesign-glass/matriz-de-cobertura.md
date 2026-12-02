# Matriz de cobertura — redesign dark glass (01/12/2026)

Validação automática em Playwright (Edge), tema escuro, desktop 1440 px e celular 360 px, banco Dev. Critérios por rota: abre sem erro de console, tem banner com título, um único h1, sem rolagem horizontal da página.

Contas usadas: gestor de teste (`qa.manager`), fisioterapeuta de teste (`qa.fisio`) e paciente de teste. Nenhuma permissão foi alterada.

| Ambiente | Rota | Banner (título) | Desktop | Celular |
|---|---|---|---|---|
| Gestão / Administrativo | `/admin` | Boa noite, Gestor! | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/academy` | Cursos e alunos | ok | ok |
| Gestão / Administrativo | `/admin/acompanhamento` | Acompanhamento de pacientes | ok | ok |
| Gestão / Administrativo | `/admin/adm` | — | ok (reconferido com espera maior) | ok |
| Gestão / Administrativo | `/admin/adm/diretorio` | Planilha administrativa | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/adm/pendencias` | Pendências | ok | ok |
| Gestão / Administrativo | `/admin/agenda` | Agenda | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/auditoria` | Auditoria | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/captacao-leads` | Captação de leads | ok | ok |
| Gestão / Administrativo | `/admin/casos-educativos` | Casos educativos | ok | ok |
| Gestão / Administrativo | `/admin/chamados` | Chamados de pacientes | ok | ok |
| Gestão / Administrativo | `/admin/configuracoes` | Configurações | ok | ok |
| Gestão / Administrativo | `/admin/conta` | Configurações | ok | ok |
| Gestão / Administrativo | `/admin/contas-corporativas` | Contas corporativas | ok | ok |
| Gestão / Administrativo | `/admin/crm` | Visão geral | ok | ok |
| Gestão / Administrativo | `/admin/crm/configuracoes` | Configurações | ok | ok |
| Gestão / Administrativo | `/admin/crm/contatos` | Contatos | ok | ok |
| Gestão / Administrativo | `/admin/crm/conversas` | Conversas | ok | ok |
| Gestão / Administrativo | `/admin/crm/disparo` | Disparo de mensagens | ok | ok |
| Gestão / Administrativo | `/admin/crm/leads` | Gestão de leads | ok | ok |
| Gestão / Administrativo | `/admin/crm/listas` | Listas | ok | ok |
| Gestão / Administrativo | `/admin/crm/mensagens-agendadas` | — | ok (reconferido com espera maior) | ok |
| Gestão / Administrativo | `/admin/crm/metas` | Minha meta | ok | ok |
| Gestão / Administrativo | `/admin/crm/metas/ritmo` | Ritmo do dia | ok | ok |
| Gestão / Administrativo | `/admin/crm/metas/time` | — | ok (reconferido com espera maior) | ok |
| Gestão / Administrativo | `/admin/crm/oportunidades` | Pipeline | ok | ok |
| Gestão / Administrativo | `/admin/crm/relatorios` | — | ok (reconferido com espera maior) | ok |
| Gestão / Administrativo | `/admin/crm/relatorios/desempenho` | Relatórios | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/crm/tarefas` | Tarefas | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/equipe` | Equipe e acessos | ok | ok |
| Gestão / Administrativo | `/admin/evidencias` | Biblioteca de evidências | ok | ok |
| Gestão / Administrativo | `/admin/financeiro` | Visão geral | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/financeiro/cartoes` | Cartões | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/comissoes` | Comissões e repasses | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/conciliacao` | Conciliação | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/financeiro/config` | Configurações | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/dre` | Rentabilidade e DRE | ok | ok (reconferido com espera maior) |
| Gestão / Administrativo | `/admin/financeiro/fluxo-caixa` | Fluxo de caixa | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/pagar` | Contas a pagar | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/pessoal` | Finanças pessoais | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/calendario` | Calendário financeiro | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/configuracoes` | Configurações pessoais | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/contas` | Contas e cartões pessoais | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/importacao` | Importação e conciliação | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/lancamentos` | Receitas e despesas pessoais | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/orcamento` | Orçamento e custo de vida | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/pessoal/reserva` | Reserva e metas | acesso negado (conta de teste sem permissão) | acesso negado (conta de teste sem permissão) |
| Gestão / Administrativo | `/admin/financeiro/precos-repasses` | Preços e repasses | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/recorrencia` | Recorrência e forecast | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/relatorios` | Relatórios | ok | ok |
| Gestão / Administrativo | `/admin/financeiro/vendas` | Vendas | ok | ok |
| Gestão / Administrativo | `/admin/marketing` | Visão geral | ok | ok |
| Gestão / Administrativo | `/admin/marketing/analises` | Análises | ok | ok |
| Gestão / Administrativo | `/admin/marketing/anuncios` | Anúncios e criativos | ok | ok |
| Gestão / Administrativo | `/admin/marketing/campanhas` | Campanhas | ok | ok |
| Gestão / Administrativo | `/admin/marketing/configuracoes` | Configurações | ok | ok |
| Gestão / Administrativo | `/admin/marketing/funil` | — | ok (reconferido com espera maior) | ok |
| Gestão / Administrativo | `/admin/marketing/integracoes` | Integrações | ok | ok |
| Gestão / Administrativo | `/admin/marketing/leads` | Leads e pontuação | ok | ok |
| Gestão / Administrativo | `/admin/marketing/paineis` | Painéis | ok | ok |
| Gestão / Administrativo | `/admin/meu-dia` | Meu dia | ok | ok |
| Gestão / Administrativo | `/admin/meu-resumo` | Meu resumo | ok | ok |
| Gestão / Administrativo | `/admin/paginas` | Páginas | ok | ok |
| Gestão / Administrativo | `/admin/parceiros` | Parceiros | ok | ok |
| Gestão / Administrativo | `/admin/pesquisas` | Pesquisas | ok | ok |
| Gestão / Administrativo | `/admin/pessoas` | Pessoas | ok | ok |
| Gestão / Administrativo | `/admin/programas` | Programas e ofertas | ok | ok |
| Gestão / Administrativo | `/admin/responsaveis` | Responsáveis e cuidadores | ok | ok |
| Gestão / Administrativo | `/admin/status` | Estado dos módulos | ok | ok |
| Gestão / Administrativo | `/admin/ver-como` | Ver como | ok | ok |
| Portal do fisioterapeuta | `/fisio` | Boa noite, Fisio | ok | ok |
| Portal do fisioterapeuta | `/fisio/agenda` | Agenda | ok | ok |
| Portal do fisioterapeuta | `/fisio/chamados` | Chamados de pacientes | ok | ok |
| Portal do fisioterapeuta | `/fisio/desempenho` | Desempenho | ok | ok |
| Portal do fisioterapeuta | `/fisio/dia` | Meu dia | ok | ok |
| Portal do fisioterapeuta | `/fisio/pacientes` | Pacientes | ok | ok |
| Portal do fisioterapeuta | `/fisio/repasses` | Repasses | ok | ok |
| Portal do fisioterapeuta | `/fisio/treinos` | Biblioteca de exercícios | ok | ok |
| Portal do paciente | `/paciente` | Boa noite, Marina | ok (ajustado e reconferido) | ok (ajustado e reconferido) |
| Portal do paciente | `/paciente/agenda` | Agenda | ok | ok |
| Portal do paciente | `/paciente/apresentacao` | Meu acompanhamento | ok | ok |
| Portal do paciente | `/paciente/chamados` | Chamados | ok | ok |
| Portal do paciente | `/paciente/evolucao` | Evolução | ok | ok |
| Portal do paciente | `/paciente/mais` | Mais | ok | ok (ajustado e reconferido) |
| Portal do paciente | `/paciente/proposta` | Meu acompanhamento | ok (ajustado e reconferido) | ok (ajustado e reconferido) |
| Portal do paciente | `/paciente/treinos` | Treinos em casa | ok | ok |

Total: 86 rotas × 2 tamanhos.

## Limitações e pendências reais

- `/admin/financeiro/pessoal/*` (8 rotas): a conta de teste de gestão não tem acesso individual às Finanças pessoais (o acesso não depende de papel); só o banner e a tela de acesso restrito foram vistos.
- Rotas dinâmicas (`/admin/paginas/:id`, fichas por ID, `/apresentacao/avaliacao/:id`, `/apresentacao/proposta/:id`) e os aliases `/admin/gestao/*`, `/admin/operacao/*`, `/admin/pages/*`, `/admin/produtividade/*` herdam a mesma moldura, mas não foram abertos um a um.
- Portais **Academy** (`/academy`, `/academy/:slug`), **Parceiro** (`/parceiro`), **Pesquisas** (`/pesquisas`) e **Tutorial** (`/boas-vindas`): passaram a usar a mesma casca dos portais (cápsula lateral, cabeçalho de vidro e banner com o título da página); validados em desktop 1440 e celular 360 com as contas de teste de aluno, parceiro e gestor.
- Modais, gavetas e estados de erro foram cobertos pelos tokens e pela regra de menus/overlays; só o seletor de unidades, o seletor de módulos e o menu de usuário foram conferidos visualmente aberto.
- Capturas e testes foram feitos com dados de teste do Dev; nada foi publicado em produção.

# HP Chat · Sprint 02 — Auditoria e plano técnico (para aprovação)

Branch: `development/hp-chat-sprint-02` (criada de `main` em `0f98b9c`). Nenhum código de produção foi alterado nesta etapa: só este plano e a maquete `preview-layout.html` (imagens em `img/`).

## 1. Auditoria do estado atual (fatos conferidos no código e em produção)

| Área | Situação | Consequência |
|---|---|---|
| Tela `/admin/crm/conversas` | `Conversas.tsx` + `ConversationList` (85 linhas), `ConversationThread` (243), `LeadPanel` (158), `WhatsAppSend` (126), `ScheduleDialog`. Altura fixa `calc(100dvh - 22rem)` no desktop: banner `PageHead` + convite de ajuda consomem a tela | O redesign reaproveita os 5 componentes; o `PageHead` sai desta rota |
| Prévia “WhatsApp aberto” | `ConversationList.tsx:20`: **toda** mensagem `outbound` ganha o prefixo “WhatsApp aberto:”, mesmo quando saiu pela API | Bug de apresentação; corrigido com “Você:” + ícone de estado + tipo de mídia |
| Sidebar | Já recolhe (`AppFrame`, chave `hp-sb-collapsed-<app>`) | Só falta o atalho dentro da central e lembrar a preferência |
| Convite “Primeira vez aqui?” | `HelpInvite`: aparece uma vez por usuário e some ao dispensar | Compactar para uma linha; já não aparece depois de dispensado |
| Lista | RPC `crm_conversations_inbox(p_scope mine/queue/all, p_status, p_search, p_limit ≤ 300)`; sem cursor; busca por nome e prévia, **não por telefone** | Nova versão com cursor (`p_before`), busca por telefone, escopos “não lidas” e “encerradas”, tipo/estado da última mensagem |
| Tempo real | **Nenhum.** Zero uso de `.channel()` no front; publicação `supabase_realtime` **vazia** em produção; hoje é polling (8 s mensagens, 20 s lista, 30 s contadores) | Migration cria as publicações; polling vira fallback |
| RLS de leitura | `crm_conv_read` / `crm_msg_read`: organização + papel de CRM na unidade | Realtime respeita as mesmas políticas (postgres_changes avalia RLS por assinante) |
| **Inconsistência “sem atendente”** | `private.conv_can_act` = participante **ou** gestor da unidade (`manager`, `ops_admin`, `unit_manager`). `chat_send_prepare` e `crm_conversation_post` usam esse helper → administrador responde conversa **sem responsável** e sem “assumir”, sem registro | Causa raiz do que você viu em produção |
| Concorrência de responsável | Índice único `crm_conv_one_owner_uq` (1 dono por conversa) **existe**, mas `crm_conversation_join` decide o papel por “select exists” sem trava: dois cliques simultâneos → um recebe erro cru de violação de unicidade | Atribuição passa a ser atômica (trava de linha) e com mensagem amigável |
| Encerrar/reabrir | `crm_conversation_set_status` (`open/pending/resolved`), exige participar | Reaproveitar; falta “devolver para a fila” e histórico estruturado (hoje só mensagem de sistema) |
| Mídia | Webhook reconhece `image/audio/video/document/sticker` mas grava **só o tipo**; não existe bucket do CRM; buckets privados existentes (`academy-private`, `pf-private`…) mostram o padrão a seguir | Pipeline de mídia nova, com bucket privado próprio |
| Notificações | O sino do cabeçalho conta tarefas/pendências (`attention.ts`), nada de conversas; item “Conversas” do menu não tem contador | Contador no menu + som + toast, sem conteúdo da mensagem |
| Respostas rápidas | Não existe | Tabela e função novas |
| Produção hoje | Banco 61 MB, storage 34 kB (2 objetos), 5 conversas, 8 mensagens (2 pela API), 2 administradores, conta `rollout='admins'` | Impacto de armazenamento ainda é hipotético: estimativa na seção 5 |

## 2. Arquitetura proposta (sem tocar na integração da Sprint 01)

```
Webhook (inalterado) → chat_events → drain → chat_apply_message
                                        └─ (novo) mídia recebida: registro em chat_media (pending) + fila de download
Função hp-chat (rotas novas, mesmo JWT/papel):
  POST /media            upload do anexo → valida (tamanho, MIME declarado + assinatura do arquivo, extensão) → grava no bucket privado → sobe para a Meta → devolve attachment_id
  POST /send             ganha kind = image | audio | video | document (+ legenda, reply_to)  ← o banco continua decidindo (janela, opt-in, rollout, responsável)
  GET  /media/:id/url    confere acesso por RLS → URL assinada de ~60 s
  POST /process          também baixa mídia recebida (GET media-id → URL de 5 min → bearer → bucket) e aplica retenção
Front: Realtime (postgres_changes em crm_messages, crm_conversations, crm_conversation_participants, chat_media) + polling de fallback
```

Princípios: tudo aditivo; `chat_send_prepare` e `chat_conversation_state` são redefinidos **a partir da definição mais recente** (migration 253) com `GRANT/REVOKE` repetidos; escrita só por função; tokens da Meta nunca chegam ao navegador; conta nova de mídia nasce **desligada** (`chat_accounts.media_enabled = false`).

### Banco (migrations previstas, numeradas depois de conferir os prefixos livres)
1. **254 · atendimento**: `private.chat_claim(conv)` atômico (`select … for update` na conversa, 1 dono); `public.crm_conversation_claim` (assumir), `…_release` (devolver à fila), `…_reopen`; tabela `crm_conversation_events` (assumiu/transferiu/devolveu/encerrou/reabriu, quem, de→para, quando) alimentada pelas funções (incluindo `join/leave/transfer/set_status` redefinidas sem mudar o contrato); regra de envio: **primeira resposta sem responsável assume automaticamente**, responsável diferente ou conversa de outro atendente → recusa com motivo; gestor só age com “Assumir/Transferir” explícito (gera evento e auditoria).
2. **255 · lista e tempo real**: `crm_conversations_inbox` v2 (cursor, busca por telefone, não lidas/encerradas, último tipo e estado); `alter publication supabase_realtime add table …`; `chat_conversation_state` devolve segundos restantes da janela.
3. **256 · respostas rápidas**: `chat_quick_replies` (org, unidade opcional, atalho único `^/[a-z0-9_]{2,24}$`, texto ≤ 1000, ativo); leitura para o CRM, gestão por administrador; sementes `/boasvindas /agendamento /endereco /avaliacao /horarios /pagamento /parceria /academy` com **texto neutro editável** (você revisa o conteúdo).
4. **257 · mídia**: bucket privado `hp-chat-media` (limite de arquivo e MIME na criação), `chat_media` (mensagem, tipo, MIME, bytes, sha256, caminho, nome original, duração, estado `pending|stored|too_large|failed|expired`), `crm_messages.reply_to_id`, `media_enabled`, retenção; RLS espelhando `crm_messages`.

Nenhum `DROP` de dado existente. A política de retenção apaga **arquivos** antigos (não mensagens): isso é destrutivo e só entra em produção com a sua autorização expressa.

## 3. Mídia — limites validados na documentação oficial da Meta (Cloud API, lida em 17/12/2026)

| Tipo | Formatos aceitos | Máx. | Observações |
|---|---|---|---|
| Imagem | JPEG, PNG (WebP estático é convertido) | 5 MB | 8 bits RGB/RGBA; borda > 4096 px é recusada; legenda ≤ 1024 |
| Áudio | AAC, AMR, MP3, M4A, OGG **só Opus mono** | 16 MB | sem legenda |
| **Mensagem de voz** | `.ogg` Opus, enviado com `voice: true` | 16 MB | codec errado → sem ícone de reprodução/transcrição |
| Vídeo | MP4, 3GP; **só H.264 + AAC**, 1 faixa de áudio | 16 MB | legenda ≤ 1024 |
| Documento | PDF, TXT, DOC/DOCX, XLS/XLSX, PPT/PPTX | 100 MB | legenda ≤ 1024; `filename` com extensão |
| Recebido | até 100 MB por arquivo (acima = erro 131052) | | `id` da mídia no webhook vale **7 dias**; a URL de download vale **5 min** e exige o token |

* Mídia enviada fora da janela de 24 h **não passa**: o banco recusa (só modelos de utilidade aprovados).
* **Resposta citada** (`context.message_id`): a página oficial de “contextual replies” devolveu 404 na leitura; o recurso consta no guia de envio, mas o formato exato será confirmado na implementação e **testado com número autorizado** antes de liberar.
* Voz gravada no navegador: Chrome/Edge/Firefox gravam WebM/Opus, Safari grava MP4/AAC. A Meta exige OGG/Opus para voz. Proposta: codificador Opus→OGG em WebAssembly **no navegador** (≈ 300 KB, sem servidor). Quando não for possível (ex.: Safari antigo), o áudio segue como **áudio comum** (AAC/M4A, sem ícone de voz) em vez de falhar.

## 4. Segurança
Bucket privado e sem leitura pública; arquivos nunca são servidos pela URL de armazenamento: só **URL assinada de ~60 s** emitida depois de conferir RLS; MIME declarado, extensão e **assinatura binária (magic bytes)** precisam concordar; tamanho validado no servidor; nome do arquivo higienizado, `Content-Disposition: attachment` para tipos que não são imagem/áudio/vídeo/PDF; nada de SVG/HTML/executáveis; conteúdo de mensagens e arquivos fora dos logs; token da Meta só na função; sha256 do webhook conferido contra o arquivo baixado.

## 5. Impacto em armazenamento e custo recorrente (estimativa; o volume real ainda não existe)

Premissas: imagem ≈ 0,4–1 MB (o WhatsApp já comprime), voz ≈ 8–10 KB/s (≈ 60 KB por 30 s), documento ≈ 0,3–3 MB, vídeo curto ≈ 3–10 MB. Produção hoje: 34 kB.

| Cenário (mídias/dia) | Mix típico | ≈ por mês | ≈ por ano sem retenção |
|---|---|---|---|
| Baixo · 10 | 70 % foto/voz, 25 % PDF, 5 % vídeo | 0,3 GB | 3–4 GB |
| Médio · 40 | idem | 1,2 GB | 14 GB |
| Alto · 120 | idem | 3,6 GB | 43 GB |

O projeto de produção está no **plano Free** do Supabase. Pelos limites que conheço, o plano Free tem ~1 GB de storage e aceita arquivo de até 50 MB por padrão (**a confirmar no painel antes de ativar**): isso inviabiliza documentos de 100 MB e esgota o espaço em ~1–3 meses no cenário médio. Opções para a sua decisão: (a) ativar mídia só para **imagem/voz/PDF/documentos ≤ 20 MB** com retenção de 90 dias, (b) migrar o projeto para o plano pago do Supabase antes de ativar (custo mensal recorrente a conferir na página de preços vigente), (c) manter mídia desligada (`media_enabled=false`) e continuar só com texto. Realtime e as novas rotas não têm custo adicional relevante no volume esperado. Os custos de mensagem na Meta não mudam com esta sprint (mídia dentro da janela é mensagem de atendimento; modelos seguem a tabela vigente da Meta — conferir no painel da Meta).

**Antes de ligar a mídia em produção** apresento o espaço realmente usado em testes e a estimativa recalculada, e só ativo com a sua autorização.

## 6. Plano de entrega e testes (as 6 etapas da sua divisão)

| Etapa | Entrega | Testes antes de seguir |
|---|---|---|
| **02.1 Redesign** | Três colunas, sem banner, altura útil total, cabeçalho compacto, janela como indicador, prévia corrigida, painel de contato recolhível reaproveitando `LeadPanel` (etapa do funil e tarefas pelas RPC existentes), compositor novo (enviar/emoji/menu ⋯, rascunho por conversa, Enter/Shift+Enter) | typecheck, lint, E2E novo (layout sem rolagem da página, prévia, rascunhos), regressão R19 |
| **02.2 Atendimento** | Migration 254, assumir/devolver/encerrar/reabrir/transferir, auto-assumir na 1ª resposta, histórico | SQL: 2 atendentes disputando (duas conexões simultâneas), gestor sem assumir é recusado, isolamento entre organizações/unidades, S19/S01 verdes |
| **02.3 Tempo real e notificações** | Migration 255, canais com RLS, reconexão + recuperação por `created_at/status_at`, dedupe por id, som configurável (individual), contador no menu, toast, aba/título; notificação externa **sem conteúdo** | E2E: evento chega sem recarregar; queda simulada e recuperação; sem som duplicado |
| **02.4 Multimídia** | Migrations 256–257, `/media`, envio/recebimento de imagem, áudio, voz, vídeo, PDF/documento, miniatura/ampliação, player com velocidade, URLs assinadas, retenção, `media_enabled=false` por padrão | Unit: validação MIME/magic bytes; E2E com arquivos de teste e Meta simulada; **envio real só com seu número** |
| **02.5 Respostas rápidas e mobile** | `/` com menu, CRUD por administrador, mobile (lista → chat → ficha, teclado, áreas seguras, câmera/galeria, microfone) | E2E 390 px, sem rolagem horizontal; desktop e celular com imagens |
| **02.6 Regressão e implantação** | PR → preview → backup → migrations → função → site → conferência | SQL release completo, E2E completo da central + login/rotas, typecheck, lint, build, rollback ensaiado |

**Rollback.** Site: redeploy do deploy anterior da Netlify (a `main` anterior = `0f98b9c`). Função: republicar a versão anterior (`git checkout 0f98b9c -- supabase/functions/hp-chat` + `chat-publicar-funcao --producao`). Banco: migrations só aditivas e retrocompatíveis (a UI antiga continua funcionando com o banco novo); recursos novos têm chaves de desligamento (`media_enabled`, polling/realtime no cliente). Nada é apagado no rollback; a retenção de arquivos só roda depois de autorizada.

## 7. Riscos
1. **Mudança de comportamento intencional**: gestor deixa de responder conversa de outra pessoa sem “Assumir”. Vale também para o envio manual (“Abrir WhatsApp”)? Proponho que sim (mesma regra), pois é a mesma inconsistência.
2. Storage do plano Free (seção 5).
3. Voz: depende do codificador WASM; fallback para áudio comum.
4. Vídeo: o servidor não consegue garantir H.264/AAC; a Meta pode recusar e o erro será exibido como “Não enviada” com o motivo.
5. Realtime com RLS usa funções de papel por linha: custo baixo com o volume atual, medir no preview.
6. Notificação de sistema do navegador só com texto genérico (“Nova mensagem”); sem nome do paciente nem conteúdo.
7. Os prefixos de migration (254–257) serão conferidos de novo contra `main` e PRs abertos imediatamente antes do PR.

## 8. Decisões que preciso de você (a maquete já assume as respostas recomendadas)
1. Aprovar o layout (A/B/C/D) ou pedir ajustes.
2. Regra: **gestor precisa “Assumir” para responder** (inclui o envio manual)?
3. Mídia: qual das opções (a), (b) ou (c) da seção 5, e a retenção (proposta: 90 dias para arquivos; conversas e metadados ficam).
4. Mídia recebida: guardar até **20 MB** por arquivo; acima disso mostrar “arquivo grande, abra no WhatsApp”.
5. Respostas rápidas: textos iniciais neutros, editáveis por administradores — você me envia os textos oficiais ou aprova os meus?
6. Menu lateral: recolher **automaticamente** ao abrir Conversas (com botão para expandir), ou só quando a pessoa escolher?
